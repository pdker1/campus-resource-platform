#!/usr/bin/env bash
# Run only on a dedicated Ubuntu cloud host. Reuse a working Docker installation.
set -euo pipefail
if [[ "$(uname -s)" != Linux ]] || [[ ! -r /etc/os-release ]]; then
  echo "Only Ubuntu hosts need bootstrap.sh" >&2
  exit 1
fi
. /etc/os-release
[[ "$ID" == ubuntu && "$VERSION_CODENAME" =~ ^(jammy|noble)$ ]] || {
  echo "Expected Ubuntu 22.04 or 24.04" >&2
  exit 1
}
if ! command -v docker >/dev/null; then
  [[ $EUID == 0 ]] || { echo "Use sudo for first installation" >&2; exit 1; }
  apt-get update
  apt-get install -y ca-certificates curl gnupg python3 git
  install -m 0755 -d /etc/apt/keyrings
  key="$(mktemp)"
  trap 'rm -f "$key"' EXIT
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$key"
  fingerprint="$(gpg --show-keys --with-colons "$key" | awk -F: '$1=="fpr" && !seen++ {print $10}')"
  [[ "$fingerprint" == 9DC858229FC7DD38854AE2D88D81803C0EBFCD88 ]] || {
    echo "Docker signing key mismatch" >&2
    exit 1
  }
  install -m 0644 "$key" /etc/apt/keyrings/campus-docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/campus-docker.asc] https://download.docker.com/linux/ubuntu %s stable\n' \
    "$(dpkg --print-architecture)" "$VERSION_CODENAME" > /etc/apt/sources.list.d/campus-docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
fi
command -v python3 git
docker info --format 'Engine {{.ServerVersion}} ({{.OSType}}/{{.Architecture}})'
docker compose version
docker buildx version
