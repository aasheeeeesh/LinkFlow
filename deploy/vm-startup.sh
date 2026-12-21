#!/bin/bash
# Runs as root on every boot of the VM (Ubuntu 24.04); only the first boot has work to do.
set -euo pipefail
if ! command -v docker >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y docker.io docker-compose-v2
fi
mkdir -p /opt/linkflow/data
