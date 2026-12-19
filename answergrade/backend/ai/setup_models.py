"""Explicit model download step. Runtime inference is offline and never downloads weights."""
import argparse
import json
from model_registry import MODELS, install

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('providers',nargs='+',choices=list(MODELS))
    args=parser.parse_args()
    for provider in args.providers:
        print(json.dumps(install(provider)),flush=True)
