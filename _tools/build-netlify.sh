#!/usr/bin/env bash
# Netlify 릴리즈용 폴더(dist/)를 만든다: v2 게임이 사이트 첫 화면(/)이 되고, 게임에 필요한 파일만 들어간다.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist
mkdir -p dist/Sound
cp -R v2/. dist/
cp -R Sound/BGM dist/Sound/          # index.html 이 ../Sound/BGM/ 으로 부르는 배경음악 (사이트 루트에서는 /Sound/BGM/)
rm -f dist/santa-test.html dist/.nojekyll
find dist -name '*.md' -delete
