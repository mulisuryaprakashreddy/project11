"""Models the workers may use. Weights are downloaded once by setup_models.py and read offline afterwards."""
import json
import os
from pathlib import Path

# MODEL_STORAGE: the folder of the model weights, when they are kept outside this project
# (this copy of the app uses the models of the original one and does not store them twice)
ROOT = Path(os.environ.get('MODEL_STORAGE') or Path(__file__).resolve().parent / 'model-storage').resolve()

# id -> Hugging Face repository
MODELS = {
    'layout': 'PaddlePaddle/PP-DocLayoutV3_safetensors',  # finds text, tables, figures and formulas on a page
    'paddleocr-vl': 'PaddlePaddle/PaddleOCR-VL-1.6',       # reads text in 111 languages; being fine-tuned for handwriting
}
# what each model is for, shown by GET /extraction/models
PURPOSE = {
    'line-detector': 'PP-OCRv6 text detector: finds every line of text on scanned papers and handwritten sheets',
    'layout': 'PP-DocLayoutV3: finds drawings, tables and charts on handwritten sheets',
    'paddleocr-vl': 'PaddleOCR-VL-1.6: reads scanned papers and handwritten sheets, 111 languages',
}


def installed(provider):
    return (ROOT / provider / 'installed.json').is_file()


def model_path(provider):
    if not installed(provider):
        raise ValueError(f'Model {provider} is not installed. Run: python ai/setup_models.py {provider}')
    return str(ROOT / provider)


def install(provider):
    from huggingface_hub import HfApi, snapshot_download
    if provider not in MODELS:
        raise ValueError('Unknown model: ' + provider)
    repo = MODELS[provider]
    revision = HfApi().model_info(repo).sha
    path = ROOT / provider
    path.mkdir(parents=True, exist_ok=True)
    patterns = ['*.json', '*.safetensors', '*.txt', '*.model', '*.jinja', 'README.md', 'LICENSE*']
    snapshot_download(repo, revision=revision, local_dir=path, allow_patterns=patterns)
    if not list(path.glob('*.safetensors')):
        raise ValueError('No model weights were downloaded for ' + repo)
    (path / 'installed.json').write_text(json.dumps({'model': repo, 'revision': revision}), encoding='utf8')
    return {'provider': provider, 'model': repo, 'revision': revision}
