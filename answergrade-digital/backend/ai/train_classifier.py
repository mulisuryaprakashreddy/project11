"""Trains the line classifier (line_classifier.py) on made-up sheets (classifier_data.py) and writes it as ONNX.

    python train_classifier.py [--windows 12000] [--epochs 2] [--batch 16] [--time]

xlm-roberta-base with a five-way head. On this machine (CPU, 16 GB) the word embeddings and the lower six layers
stay as they are and the upper six layers and the head are trained; on a GPU everything is trained. The classes
that begin something (START_Q, START_SUB, CONT_Q) weigh more in the loss, so that few of them are missed.
Writes model-storage-digital/line-classifier/splitter_xlmr.onnx (and splitter_xlmr.int8.onnx when the onnx
package is there) and train-report.json with the scores on sheets that were not trained on.
"""
import argparse
import json
import sys
import time
from pathlib import Path

# the onnx package (needed only to write the model) lives beside the model, not in the app's environment
sys.path.append(str(Path(__file__).resolve().parent / 'model-storage-digital' / 'line-classifier' / 'libs'))

import numpy as np
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

import classifier_data
from line_classifier import BASE, HOME, LABELS, MAX_TOKENS, MODEL


def batches(data, tok, size, shuffle, rng):
    order = list(range(len(data)))
    if shuffle:
        rng.shuffle(order)
    for a in range(0, len(order), size):
        part = [data[i] for i in order[a:a + size]]
        enc = tok([t for t, _ in part], truncation=True, max_length=MAX_TOKENS, padding=True, return_tensors='pt')
        yield enc['input_ids'], enc['attention_mask'], torch.tensor([l for _, l in part])


def scores(model, data, tok, device, size=64):
    model.eval()
    hit = np.zeros((len(LABELS), len(LABELS)), int)             # [truth][said]
    with torch.no_grad():
        for ids, mask, y in batches(data, tok, size, False, None):
            said = model(input_ids=ids.to(device), attention_mask=mask.to(device)).logits.argmax(1).cpu()
            for t, s in zip(y.tolist(), said.tolist()):
                hit[t][s] += 1
    f1 = []
    for k in range(len(LABELS)):
        tp, fp, fn = hit[k][k], hit[:, k].sum() - hit[k][k], hit[k].sum() - hit[k][k]
        f1.append(2 * tp / max(1, 2 * tp + fp + fn))
    return {'accuracy': round(float(np.trace(hit) / max(1, hit.sum())), 4), 'macro_f1': round(float(np.mean(f1)), 4),
            'f1': {l: round(float(v), 4) for l, v in zip(LABELS, f1)}, 'confusion': hit.tolist()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--windows', type=int, default=12000)
    ap.add_argument('--held-out', type=int, default=2000)
    ap.add_argument('--epochs', type=int, default=2)
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--lr', type=float, default=4e-5)
    ap.add_argument('--time', action='store_true', help='three steps only, to see how long a step takes')
    ap.add_argument('--resume', action='store_true', help='go on from the weights of the last finished epoch (last.pt)')
    ap.add_argument('--try-out', action='store_true', help='a few steps, then everything that follows an epoch: a test of the script')
    args = ap.parse_args()
    import random
    rng = random.Random(3)
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    torch.set_num_threads(6)
    tok = AutoTokenizer.from_pretrained(str(BASE))
    model = AutoModelForSequenceClassification.from_pretrained(str(BASE), num_labels=len(LABELS)).to(device)
    if device == 'cpu':
        for p in model.roberta.embeddings.parameters():
            p.requires_grad = False
        for layer in model.roberta.encoder.layer[:6]:
            for p in layer.parameters():
                p.requires_grad = False
    if args.resume and (HOME / 'last.pt').is_file():
        model.load_state_dict(torch.load(str(HOME / 'last.pt'), map_location=device))
    train = classifier_data.windows(args.windows, seed=11)
    held = classifier_data.windows(args.held_out, seed=977)
    count = np.bincount([l for _, l in train], minlength=len(LABELS))
    weight = torch.tensor([(len(train) / (len(LABELS) * max(1, c))) ** 0.5 for c in count], dtype=torch.float)
    weight[:3] *= 1.5                                           # a start that is missed costs more than one too many
    loss_fn = torch.nn.CrossEntropyLoss(weight=weight.to(device))
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=args.lr, weight_decay=0.01)
    steps = args.epochs * ((len(train) + args.batch - 1) // args.batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=steps, pct_start=0.1, anneal_strategy='linear')
    print(f'{device}: {len(train)} windows, classes {dict(zip(LABELS, count.tolist()))}, {steps} steps', flush=True)
    step, start, best, report = 0, time.time(), -1.0, {}
    for epoch in range(args.epochs):
        model.train()
        for ids, mask, y in batches(train, tok, args.batch, True, rng):
            loss = loss_fn(model(input_ids=ids.to(device), attention_mask=mask.to(device)).logits, y.to(device))
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step(); sched.step(); opt.zero_grad()
            step += 1
            if step % 25 == 0 or args.time:
                took = time.time() - start
                print(f'step {step}/{steps} loss {loss.item():.3f}  {took / step:.1f} s a step, about {(steps - step) * took / step / 60:.0f} min left', flush=True)
            if args.time and step == 3:
                return
            if args.try_out and step == 3:
                break
        HOME.mkdir(parents=True, exist_ok=True)
        torch.save(model.state_dict(), str(HOME / 'last.pt'))      # first of all: an epoch takes most of an hour
        report = scores(model, held, tok, device)
        print(f'epoch {epoch + 1}: held-out sheets {json.dumps(report)}', flush=True)
        if report['macro_f1'] > best:
            best = report['macro_f1']
            model.eval()
            HOME.mkdir(parents=True, exist_ok=True)
            cpu = model.to('cpu')
            ids, mask, _ = next(batches(held[:2], tok, 2, False, None))

            class Logits(torch.nn.Module):
                def __init__(self, inner):
                    super().__init__()
                    self.inner = inner

                def forward(self, input_ids, attention_mask):
                    return self.inner(input_ids=input_ids, attention_mask=attention_mask).logits

            torch.onnx.export(Logits(cpu), (ids, mask), str(MODEL), input_names=['input_ids', 'attention_mask'], output_names=['logits'],
                              dynamic_axes={'input_ids': {0: 'batch', 1: 'tokens'}, 'attention_mask': {0: 'batch', 1: 'tokens'}, 'logits': {0: 'batch'}},
                              opset_version=17, dynamo=False)
            model.to(device)
            (HOME / 'train-report.json').write_text(json.dumps(dict(report, epoch=epoch + 1, windows=len(train), minutes=round((time.time() - start) / 60)), indent=1))
            print('written', MODEL, flush=True)
    try:
        from onnxruntime.quantization import QuantType, quantize_dynamic
        quantize_dynamic(str(MODEL), str(MODEL.with_suffix('.int8.onnx')), weight_type=QuantType.QInt8)
        print('written', MODEL.with_suffix('.int8.onnx'), flush=True)
    except Exception as e:                                      # the onnx package is not in this environment
        print('no 8-bit copy:', type(e).__name__, str(e)[:120], flush=True)
    print('ALL DONE', flush=True)


if __name__ == '__main__':
    main()
