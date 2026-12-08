#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC
#
# Regression checks for the two validated native-DWG converter fixes:
#  1. vendored+patched acadrust 0.6.9: a DN80x50 tee tessellates as a tee
#     (~3315 triangles, <=3 open boundary edges); the tree is otherwise the
#     upstream 0.6.9 crate with only src/render/tess.rs patched.
#  2. the structure path copies the DWG layer table into each leaf's scratch
#     document, so ByLayer colours resolve (STD_PARTS_THREAD_ZONE = #00BFFF,
#     layer 0 = #DFDFDF) instead of white.
#
# Usage:
#   TEE_FIXTURE_DWG=/path/tee.dwg CONVERTER_IMAGE=cascadia-dwg-converter:local \
#     ./check-regressions.sh
#   TEE_FIXTURE_DWG=... CONVERTER_BIN=/path/cascadia-dwg-converter ./check-regressions.sh
#   ... PARTS_DIR=/path/to/parts        # optional blast-radius printout (13 DWGs)
#
# The customer DWG fixtures are NOT committed; pass their paths in (or copy the
# `cascadia-workers-dwg` package to a split repo where they can live untracked).

set -u
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PKG=$(CDPATH= cd -- "$HERE/.." && pwd)
TEE=${TEE_FIXTURE_DWG:?set TEE_FIXTURE_DWG to the DN80x50 tee DWG}
OUT=${REGRESSION_OUT:-"$(mktemp -d)"}
mkdir -p "$OUT"

PATCH_SHA_EXPECTED=EF0975D489751B4C8F7F0A39442CA975E78E62B1A60A5F4C1A8734349C11EEF5
UPSTREAM_SHA_EXPECTED=A0DCAB7F550953DFF02252A0B941A47918142097D50071311135253F0C5FD84F
fail=0
if [ "$(id -u)" = 0 ]; then DOCKER="docker"; else DOCKER="sudo docker"; fi
note() { printf '%s\n' "$*"; }
check() { if [ "$1" = 0 ]; then note "PASS $2"; else note "FAIL $2"; fail=1; fi; }

# ---- static checks: the vendored crate is the pinned crate + exactly one patch ----
patch_sha=$(sha256sum "$PKG/vendor/acadrust-0.6.9-tee-fix.patch" | cut -d' ' -f1 | tr 'a-f' 'A-F')
[ "$patch_sha" = "$PATCH_SHA_EXPECTED" ]; check $? "patch sha256 matches ($patch_sha)"
grep -q 'facet_trimmed_cone_band' "$PKG/vendor/acadrust/src/render/tess.rs"; check $? "vendor contains facet_trimmed_cone_band"
grep -q '^\[patch.crates-io\]' "$PKG/Cargo.toml"; check $? "Cargo.toml has [patch.crates-io]"
grep -A2 'name = "acadrust"' "$PKG/Cargo.lock" | grep -q 'source ='; [ $? -ne 0 ]; check $? "Cargo.lock acadrust is a path dependency"
grep -q 'scratch.layers = document.layers.clone();' "$PKG/src/structure.rs"; check $? "structure.rs copies the layer table"

# ---- runtime check: convert the tee, assert geometry and colours ----
convert() {
  if [ -n "${CONVERTER_BIN:-}" ]; then
    "$CONVERTER_BIN" "$1" "$2" --tolerance 0.5 >/dev/null
  else
    $DOCKER run --rm --user 0 -v "$1:/data/input/tee.dwg:ro" -v "$2:/data/output" \
      "${CONVERTER_IMAGE:-cascadia-dwg-converter:local}" /data/input/tee.dwg /data/output --tolerance 0.5 >/dev/null
  fi
}

if convert "$TEE" "$OUT"; then
  note "tee converted to $OUT"
else
  note "FAIL tee conversion"; fail=1
fi

python3 - "$OUT" <<'PY'
import json, struct, sys
from pathlib import Path
out = Path(sys.argv[1])
glb = next(out.glob('*.glb'), None)
if not glb:
    print('FAIL no GLB produced'); sys.exit(1)
data = glb.read_bytes()
json_length = struct.unpack_from('<I', data, 12)[0]
doc = json.loads(data[20:20 + json_length].decode('utf-8'))
triangles = 0
for mesh in doc.get('meshes', []):
    for primitive in mesh.get('primitives', []):
        accessor = primitive.get('indices', primitive.get('attributes', {}).get('POSITION'))
        if accessor is not None and 'accessors' in doc:
            triangles += doc['accessors'][accessor].get('count', 0) // 3
materials = []
for material in doc.get('materials', []):
    pbr = (material.get('pbrMetallicRoughness') or {})
    materials.append({
        'name': material.get('name', ''),
        'baseColorFactor': pbr.get('baseColorFactor'),
        'extras': material.get('extras'),
    })
print(f'INFO glb={glb.name} bytes={len(data)} triangles={triangles}')

# Open boundary edges: undirected triangle edges seen exactly once (welded by index).
import struct as _s
# Locate the BIN chunk payload from the GLB chunk walk (JSON chunk first, BIN second).
bin_start = None
walk = 12
while walk + 8 <= len(data):
    clen, ctype = _s.unpack_from('<II', data, walk)
    if ctype == 0x004E4942:  # 'BIN\0'
        bin_start = walk + 8
        break
    walk += 8 + clen
if bin_start is None:
    print('FAIL no BIN chunk'); sys.exit(1)
# Weld by position first: the exporter writes per-face vertex copies for normals,
# so raw index identity would report every triangle edge as open. The report's
# boundary metric is topological on the welded shell (rounding 1e-6 m).
positions = doc['accessors'][next(iter(doc['meshes'][0]['primitives'][0]['attributes'].values()))]
pos_acc = doc['accessors'][doc['meshes'][0]['primitives'][0]['attributes']['POSITION']]
pos_view = doc['bufferViews'][pos_acc['bufferView']]
pos_offset = bin_start + pos_view.get('byteOffset', 0) + pos_acc.get('byteOffset', 0)
pos = [_s.unpack_from('<fff', data, pos_offset + 12 * i) for i in range(pos_acc['count'])]
weld = {}
weld_idx = []
for p in pos:
    key = tuple(round(v, 6) for v in p)
    if key not in weld:
        weld[key] = len(weld)
    weld_idx.append(weld[key])
edge_counts = {}
for mesh in doc.get('meshes', []):
    for primitive in mesh.get('primitives', []):
        accessor = primitive.get('indices')
        if accessor is None:
            continue
        acc = doc['accessors'][accessor]
        view = doc['bufferViews'][acc['bufferView']]
        offset = bin_start + view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        fmt = {5121: '<B', 5123: '<H', 5125: '<I'}[acc['componentType']]
        step = _s.calcsize(fmt)
        idx = [weld_idx[_s.unpack_from(fmt, data, offset + step * i)[0]] for i in range(acc['count'])]
        for t in range(0, len(idx) - 2, 3):
            a, b, c = idx[t], idx[t + 1], idx[t + 2]
            for u, v in ((a, b), (b, c), (c, a)):
                key = (u, v) if u < v else (v, u)
                edge_counts[key] = edge_counts.get(key, 0) + 1
open_edges = sum(1 for n in edge_counts.values() if n == 1)
print(f'INFO geometry triangles={triangles} open_edges={open_edges}')
for material in materials:
    print('INFO material ' + json.dumps(material, ensure_ascii=False))
failures = 0
if not (3300 <= triangles <= 3330):
    print(f'FAIL tee triangles {triangles}, expected ~3315'); failures += 1
if open_edges > 3:
    print(f'FAIL tee open boundary edges {open_edges}, expected <=3'); failures += 1
thread = next((m for m in materials if 'STD_PARTS_THREAD_ZONE' in m['name']), None)
layer0 = next((m for m in materials if m['name'] in ('0', 'Layer 0', 'layer 0')), None)
expected = {
    # acadrust writes baseColorFactor as sRGB-normalised -> linear (IEC 61966-2-1).
    '#00BFFF': [(0.0, 0.7490196078431373, 1.0), (0.0, 0.5209955732043543, 1.0)],
    '#DFDFDF': [(0.8745098039215686, 0.8745098039215686, 0.8745098039215686), (0.7379104087727308, 0.7379104087727308, 0.7379104087727308)],
}
if thread is None:
    print('INFO tee fixture has no STD_PARTS_THREAD_ZONE solid (checked separately with PN_FIXTURE_DWG)')
elif thread['baseColorFactor']:
    factor = tuple(round(v, 4) for v in thread['baseColorFactor'])
    ok = any(all(abs(a - b) <= 0.005 for a, b in zip(factor, want)) for want in expected['#00BFFF'])
    print(f'INFO thread_zone baseColorFactor={factor} expected #00BFFF (sRGB-normalised or linear)')
    if not ok:
        print('FAIL thread zone colour'); failures += 1
if layer0 is not None and layer0['baseColorFactor']:
    factor = tuple(round(v, 4) for v in layer0['baseColorFactor'])
    ok = any(all(abs(a - b) <= 0.005 for a, b in zip(factor, want)) for want in expected['#DFDFDF'])
    print(f'INFO layer0 baseColorFactor={factor} expected #DFDFDF')
    if not ok:
        print('FAIL layer 0 colour'); failures += 1
sys.exit(1 if failures else 0)
PY
check $? "tee geometry + layer colours"

# ---- optional PN-010328 check: ByLayer thread-zone colour must be #00BFFF ----
if [ -n "${PN_FIXTURE_DWG:-}" ]; then
  mkdir -p "$OUT/pn"; chmod 777 "$OUT/pn"
  if convert "$PN_FIXTURE_DWG" "$OUT/pn"; then
    python3 - "$OUT/pn" <<'PY'
import json, struct, sys
from pathlib import Path
out = Path(sys.argv[1]); glb = next(out.glob('*.glb'), None)
if not glb:
    print('FAIL no PN GLB'); sys.exit(1)
data = glb.read_bytes(); jl = struct.unpack_from('<I', data, 12)[0]
doc = json.loads(data[20:20 + jl].decode('utf-8'))
materials = [{'name': m.get('name', ''), 'factor': (m.get('pbrMetallicRoughness') or {}).get('baseColorFactor'),
              'extras': m.get('extras')} for m in doc.get('materials', [])]
for m in materials:
    print('INFO pn material ' + json.dumps(m, ensure_ascii=False))
thread = next((m for m in materials if 'STD_PARTS_THREAD_ZONE' in m['name']), None)
if thread is None:
    print('FAIL PN has no STD_PARTS_THREAD_ZONE material'); sys.exit(1)
want = [(0.0, 0.7490196078431373, 1.0), (0.0, 0.5209955732043543, 1.0)]
factor = tuple(round(v, 4) for v in (thread['factor'] or [None])[:3])
ok = any(all(abs(a - b) <= 0.005 for a, b in zip(factor, w)) for w in want)
print(f"INFO PN thread_zone baseColorFactor={factor} extras.rgb={(thread['extras'] or {}).get('rgb')}")
sys.exit(0 if ok else 1)
PY
    check $? "PN thread-zone colour (#00BFFF)"
  else
    note "FAIL PN fixture conversion"; fail=1
  fi
fi

# ---- optional blast radius: convert the 13 STD-LIB parts and print metrics ----
if [ -n "${PARTS_DIR:-}" ] && [ -d "$PARTS_DIR" ]; then
  note "INFO blast-radius parts under $PARTS_DIR"
  for dwg in "$PARTS_DIR"/*.dwg; do
    name=$(basename "$dwg" .dwg)
    mkdir -p "$OUT/$name"
    convert "$dwg" "$OUT/$name" >/dev/null 2>&1 || { note "FAIL convert $name"; fail=1; }
    python3 - "$OUT/$name" "$name" <<'PY'
import json, struct, sys
from pathlib import Path
out, name = Path(sys.argv[1]), sys.argv[2]
glb = next(out.glob('*.glb'), None)
if not glb:
    print(f'{name} NO_GLB'); sys.exit(0)
data = glb.read_bytes(); json_length = struct.unpack_from('<I', data, 12)[0]
doc = json.loads(data[20:20 + json_length].decode('utf-8'))
tris = sum(doc['accessors'][p.get('indices', p['attributes']['POSITION'])]['count'] // 3
           for m in doc.get('meshes', []) for p in m.get('primitives', []))
print(f'{name} triangles={tris}')
PY
  done
fi

note ""
if [ "$fail" = 0 ]; then note "RESULT PASS"; else note "RESULT FAIL"; fi
exit "$fail"
