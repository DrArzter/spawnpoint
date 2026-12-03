#!/usr/bin/env bash
# Installs Spawnpoint into this AWS account; see scripts/install.sh and ADR-0112.
exec "$(dirname -- "${BASH_SOURCE[0]}")/scripts/install.sh" "$@"
