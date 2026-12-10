#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC
#
# Smoke-test the built image on one drawing (or a folder of drawings).
#
#   ./test.sh <drawing.dwg|drawing.dxf|folder> [tolerance]
#
# Run ./build.sh (or `docker compose build`) first; this script does not build.
# Set DWGCONV_IMAGE to test a different tag, and DWGCONV_VERSION to pick the
# default tag name. Requires python3 on the host for scripts/verify_output.py.
set -euo pipefail
cd "$(dirname "$0")"

input="${1:?usage: ./test.sh <drawing.dwg|drawing.dxf|folder> [tolerance]}"
tolerance="${2:-0.5}"
image="${DWGCONV_IMAGE:-cascadia/dwg-converter:${DWGCONV_VERSION:-dev}}"

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/input" "${work}/output"
if [ -d "${input}" ]; then
  cp -R "${input}/." "${work}/input/"
else
  cp "${input}" "${work}/input/"
fi
# The container runs as uid 1000; a temporary host directory is normally owned
# by the caller, so open the disposable output directory for the smoke run.
chmod 0777 "${work}/output"

docker run --rm \
  -v "${work}/input:/data/input:ro" \
  -v "${work}/output:/data/output" \
  "${image}" /data/input /data/output --tolerance "${tolerance}"

python3 scripts/verify_output.py "${work}/output"
