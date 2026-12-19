#!/bin/bash
# run_real.sh: the six real sheets through the app's split worker, compared with the splits that were checked by eye
# (real-reference/<name>.txt: how many lines each answer had then). Results in real/<name>/.
E=/c/Users/SuryaPrakash/pproject/digital-paper/edge-tests
P=/c/Users/SuryaPrakash/pproject
cd $P/answergrade-digital/backend && set -a && . ./.env && set +a
export PYTHONUTF8=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
ALL=$(seq -s, 1 25); PART="$(seq -s, 1 23),24a,25"
run() {   # name, questions, file
  d=$E/real/$1; rm -rf $d; mkdir -p $d; start=$(date +%s)
  "$OCR_PYTHON" ai/worker.py split --out $d --total 25 --questions "$2" "$3" > $d/out.txt 2> $d/err.txt
  echo "$1 exit $? $(( $(date +%s) - start )) s"
  "$OCR_PYTHON" - $d/out.txt $E/real-reference/$1.txt <<'PY'
import json, sys
def blocks(f):
    t = open(f, encoding='utf8').read()
    return json.loads(t[t.index('{'):])
new, old = blocks(sys.argv[1]), blocks(sys.argv[2])
got = {b['key']: b['lines'] for b in new['blocks']}
want = {b['key']: b['lines'] for b in old['blocks']}
diff = {k: (got.get(k, 0), want.get(k, 0)) for k in sorted(set(got) | set(want), key=str) if got.get(k, 0) != want.get(k, 0)}
print('   answers', len([k for k in got if k not in ('unnumbered', 'crossed-out')]), '| lines in doubt', new.get('linesInDoubt'), '| set aside', new.get('linesSetAside'),
      '| columns', new.get('columns'), '\n   lines per answer that differ from the checked split (now, then):', diff or 'none')
print('   notes:', {b['key']: b['notes'] for b in new['blocks'] if b['notes']} or 'none')
PY
}
run english "$ALL" "$P/handwritten_sets/english_handwritten.pdf"
run hindi "$ALL" "$P/handwritten_sets/hindi_handwritten.pdf"
run telugu "$ALL" "$P/handwritten_sets/telugu handwritten.pdf"
run maths "$ALL" "$P/handwritten_sets/maths_handwritten.pdf"
run upload1 "$PART" uploads/sheets/fd1a9ff0-5344-49a8-a7f7-f863a92b788e/scan-01.pdf
run upload2 "$PART" uploads/sheets/e59a551f-4ddb-4ce7-ad9f-e6363fce065b/scan-01.pdf
echo ALL DONE
