"""Finds the pictures, tables and formulas on a page with PP-DocLayoutV3 (Apache-2.0, 33M parameters, CPU).

It only says where things are; it never reads text. When the model is not installed the callers fall back to
the plain image-processing finder in ingest.figure_boxes.
"""
from model_registry import installed, model_path

_model = None
# layout labels that mean "keep this as a cut-out"
PICTURE = {'image', 'figure', 'chart', 'seal', 'picture'}
TABLE = {'table'}
FORMULA = {'formula', 'display_formula', 'equation'}


def available():
    return installed('layout')


def _load():
    global _model
    if _model is None:
        import torch
        from transformers import AutoImageProcessor, AutoModelForObjectDetection
        import ocr
        torch.set_num_threads(ocr.THREADS)
        path = model_path('layout')
        _model = (AutoImageProcessor.from_pretrained(path), AutoModelForObjectDetection.from_pretrained(path).eval())
    return _model


def regions(image_rgb, threshold=0.45):
    """[{'kind': 'figure' | 'table' | 'formula' | 'text', 'label', 'box': [x0, y0, x1, y1] in pixels, 'score'}]"""
    import torch
    processor, net = _load()
    inputs = processor(images=image_rgb, return_tensors='pt')
    with torch.inference_mode():
        outputs = net(**inputs)
    height, width = image_rgb.shape[:2]
    found = processor.post_process_object_detection(outputs, threshold=threshold, target_sizes=[(height, width)])[0]
    out = []
    for score, label, box in zip(found['scores'], found['labels'], found['boxes']):
        name = str(net.config.id2label[int(label)]).lower()
        kind = 'figure' if name in PICTURE else 'table' if name in TABLE else 'formula' if name in FORMULA else 'text'
        out.append({'kind': kind, 'label': name, 'box': [float(v) for v in box], 'score': float(score)})
    return out
