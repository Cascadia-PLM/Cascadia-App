#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC
#
# Build the standalone converter image.
#
#   ./build.sh [tag] [extra docker build args...]
#
# The tag defaults to cascadia/dwg-converter:${DWGCONV_VERSION:-dev}. The same
# DWGCONV_VERSION is baked into the image as org.opencontainers.image.version and
# used by docker-compose.yml, so the compose and CLI builds stay in step.
set -euo pipefail
cd "$(dirname "$0")"

version="${DWGCONV_VERSION:-dev}"
image="${1:-cascadia/dwg-converter:${version}}"
shift || true

docker build \
  --build-arg "DWGCONV_VERSION=${version}" \
  -t "${image}" \
  "$@" \
  .
echo "built ${image}"
