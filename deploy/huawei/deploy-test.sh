#!/usr/bin/env bash
# Post-verification step on the trusted test host. Pass the reviewed pipeline SHA.
set -euo pipefail
[[ $# == 1 && "$1" =~ ^[a-f0-9]{40}$ ]] || {
  echo 'Expected one complete commit ID from a successful build.' >&2
  exit 2
}
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
[[ "$(git rev-parse HEAD)" == "$1" ]] || {
  echo 'Pipeline revision differs from the checkout.' >&2
  exit 1
}
python3 -B -m unittest discover -s deploy/huawei
python3 -B scripts/check-doc-links.py
python3 -B deploy/huawei/release.py test deploy "$1"
