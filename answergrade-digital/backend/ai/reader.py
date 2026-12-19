"""Reads cropped lines of text with PaddleOCR-VL-1.6, in any of its 111 languages, on the CPU.

When a fine-tuned adapter is installed (ai/model-storage/paddleocr-vl-lora), it is used on top of the base model.
Each reading comes with a confidence: the mean probability the model gave to the tokens it chose.
"""
import os

import torch
from PIL import Image

from model_registry import ROOT, model_path

PROMPT = 'OCR:'
# the model's own task prompt for a formula: the answer is LaTeX, with fractions, limits and roots in their places
FORMULA_PROMPT = 'Formula Recognition:'
THREADS = min(6, os.cpu_count() or 1)
BATCH = int(os.environ.get('READER_BATCH', 1))
# every line is read at this height: what the model is fine-tuned on, and about 190 image tokens a line
HEIGHT = 96
# A formula is not squeezed to the height of a line: the small figures of a fraction or a limit would be lost.
# It is read at its own size, between these heights.
FORMULA_HEIGHTS = (72, 224)
_loaded = None
# the adapter, when one is installed, and whether its weights are added to the model's at this moment
_adapter = None
_merged = False


def _load():
    global _loaded, _adapter, _merged
    if _loaded is None:
        from transformers import AutoProcessor, PaddleOCRVLForConditionalGeneration
        torch.set_num_threads(THREADS)
        path = model_path('paddleocr-vl')
        processor = AutoProcessor.from_pretrained(path)
        processor.tokenizer.padding_side = 'left'   # generation continues from the right end of each prompt
        model = PaddleOCRVLForConditionalGeneration.from_pretrained(path, dtype=torch.float32)
        adapter = ROOT / 'paddleocr-vl-lora'
        if (adapter / 'adapter_config.json').is_file():
            from peft import PeftModel
            # The adapter's weights are added into the model's (as fast as the model alone) but can be taken
            # out again: see _with_adapter.
            model = PeftModel.from_pretrained(model, str(adapter))
            model.merge_adapter()
            _adapter, _merged = model, True
        _loaded = (processor, model.eval())
    return _loaded


def _with_adapter(wanted):
    """Adds the adapter's weights to the model's, or takes them out.

    The adapter was trained on lines of handwritten words. It reads those better and formulas worse than the
    model alone: on 25 photographed handwritten formulas (2 December 2026) it got 11.4% of the LaTeX tokens
    wrong, the model alone 7.4%, and where the two differed the model alone was the better one every time.
    So words are read with the adapter and formulas without it.
    """
    global _merged
    if _adapter is None or wanted == _merged:
        return
    if wanted:
        _adapter.base_model.enable_adapter_layers()
        _adapter.merge_adapter()
    else:
        # taken out of the weights and switched off: an adapter that is only taken out is still applied, beside the weights
        _adapter.unmerge_adapter()
        _adapter.base_model.disable_adapter_layers()
    _merged = wanted


def adapter_in_use():
    return (ROOT / 'paddleocr-vl-lora' / 'adapter_config.json').is_file()


@torch.inference_mode()
def read(crops_bgr, max_new_tokens=160, on_line=lambda done: None, formula=False):
    """[(text, confidence 0..1)] for line images (OpenCV, BGR). With `formula` the crops are formulas and the
    text is LaTeX."""
    import cv2
    processor, model = _load()
    _with_adapter(not formula)
    prompt = FORMULA_PROMPT if formula else PROMPT

    def sized(c):
        low, high = FORMULA_HEIGHTS if formula else (HEIGHT, HEIGHT)
        height = min(high, max(low, c.shape[0]))
        return cv2.resize(c, (max(16, round(c.shape[1] * height / c.shape[0])), height), interpolation=cv2.INTER_AREA if c.shape[0] > height else cv2.INTER_CUBIC)

    crops_bgr = [sized(c) for c in crops_bgr]
    out = [('', 0.0)] * len(crops_bgr)
    # lines of similar width together: less padding inside a batch
    order = sorted(range(len(crops_bgr)), key=lambda i: crops_bgr[i].shape[1] / max(1, crops_bgr[i].shape[0]))
    for start in range(0, len(order), BATCH):
        group = order[start:start + BATCH]
        conversations = [[{'role': 'user', 'content': [{'type': 'image', 'image': Image.fromarray(crops_bgr[i][:, :, ::-1])},
                                                       {'type': 'text', 'text': prompt}]}] for i in group]
        inputs = processor.apply_chat_template(conversations, add_generation_prompt=True, tokenize=True, return_dict=True,
                                               return_tensors='pt', padding=True)
        gen = model.generate(**inputs, max_new_tokens=max_new_tokens, do_sample=False, output_scores=True, return_dict_in_generate=True)
        new = gen.sequences[:, inputs['input_ids'].shape[1]:]
        probs = torch.stack([s.softmax(-1).max(-1).values for s in gen.scores], dim=1)
        for row, i in enumerate(group):
            keep = new[row] != processor.tokenizer.pad_token_id
            keep &= new[row] != processor.tokenizer.eos_token_id
            text = processor.decode(new[row], skip_special_tokens=True).strip()
            conf = float(probs[row][keep[:probs.shape[1]]].mean()) if bool(keep[:probs.shape[1]].any()) else 0.0
            out[i] = (text, conf)
        on_line(min(len(order), start + BATCH))
    return out
