#!/usr/bin/env bash
# sources.lock에 적힌 태그로 원본 저장소를 얕게 클론하고, 커밋이 기록과 같은지 확인한다.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p sources
grep -v '^#' sources.lock | while IFS=$'\t' read -r name repo tag sha; do
  [ -z "$name" ] && continue
  if [ ! -d "sources/$name" ]; then
    git -c advice.detachedHead=false clone -q --depth 1 --branch "$tag" "https://github.com/$repo.git" "sources/$name"
  fi
  actual="$(git -C "sources/$name" rev-parse HEAD)"
  if [ "$actual" != "$sha" ]; then
    echo "$name: 기대한 커밋 $sha, 실제 $actual" >&2
    exit 1
  fi
  echo "$name $tag $sha"
done
