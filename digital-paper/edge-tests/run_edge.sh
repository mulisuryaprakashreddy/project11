#!/bin/bash
# run_edge.sh [name...]: every edge sheet (or the named ones) through the app's own split worker. Results in out/<name>/result.
E=/c/Users/SuryaPrakash/pproject/digital-paper/edge-tests
cd /c/Users/SuryaPrakash/pproject/answergrade-digital/backend && set -a && . ./.env && set +a
export PYTHONUTF8=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
names="$@"; [ -z "$names" ] && names=$(ls $E/out)
for name in $names; do
  d=$E/out/$name; rm -rf $d/result; mkdir -p $d/result
  q=$("$OCR_PYTHON" -c "import json,sys; print(','.join(json.load(open(sys.argv[1], encoding='utf8'))['questions']))" $d/truth.json)
  start=$(date +%s)
  "$OCR_PYTHON" ai/worker.py split --out $d/result --questions "$q" $d/page-*.jpg > $d/result/out.txt 2> $d/result/err.txt
  echo "$name exit $? $(( $(date +%s) - start )) s"
done
echo ALL DONE
