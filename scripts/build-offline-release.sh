#!/usr/bin/env bash
# Sign a staged release after acceptance. Provisioning the stage is a separate step.
set -euo pipefail
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec python3 "$repo_root/installer/local/package_release.py" "$@"
