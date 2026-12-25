#!/bin/sh
# 깃허브에 올리기 전에 실행: 설정 파일과 코드에 문법 오류가 없는지 본다
set -e
cd "$(dirname "$0")/.."
python3 -c "import yaml; d = yaml.safe_load(open('.github/workflows/update.yml')); assert {'update', 'deploy'} <= set(d['jobs'])"
python3 -m py_compile scripts/*.py tests/*.py
for f in site/*.js; do node --check "$f"; done
node tests/test_rates.js
rm -rf scripts/__pycache__ tests/__pycache__
echo "올려도 됩니다"
