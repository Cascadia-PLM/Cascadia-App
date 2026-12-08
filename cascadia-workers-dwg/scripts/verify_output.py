#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC
"""Validate the output of a native DWG converter run.

Usage: verify_output.py <output-dir>

Walks every `<stem>.glb` under the directory and checks, against the contract in
docs/native-dwg-node-contract.md:

- the GLB container and JSON chunk are well formed;
- the scene root applies scale [1000,1000,1000] and carries no rotation (the
  canonical millimetre frame built from acadrust's Y-up metres);
- the report `<stem>.report.json` says `status: "ok"` and its triangle count
  matches the GLB (summed over the primitives);
- for the default node-tree mode, `<stem>.nodes.json` exists, is a list of
  `CadNodeManifestEntry`, carries uppercase-hex `handles` chains and its summed
  `polygonCount` equals the report triangle count.

Pure standard library, no network, no dependency on the image. Prints one PASS
or FAIL line per check plus an INFO line per drawing and exits non-zero on any
failure. It validates shape and frame only; part identity and BOM joining are the
contract sections 4/6 and are exercised by the consumer, not here.
"""
import json
import re
import struct
import sys
from pathlib import Path

HEX = re.compile(r"^[0-9A-F]+$")
GLB_MAGIC = b"glTF"
JSON_CHUNK = 0x4E4F534A
failures = []


def check(name, ok, detail=""):
    print(f"{'PASS' if ok else 'FAIL'} {name}{(' ' + detail) if detail else ''}")
    if not ok:
        failures.append(name)


def read_glb(path):
    data = path.read_bytes()
    if data[:4] != GLB_MAGIC:
        raise ValueError("not a GLB (bad magic)")
    if len(data) < 20:
        raise ValueError("GLB shorter than header")
    version, declared_length = struct.unpack_from("<II", data, 4)
    if version != 2:
        raise ValueError(f"unsupported GLB version {version}")
    if declared_length != len(data):
        raise ValueError(f"declared length {declared_length} != file length {len(data)}")
    json_length, json_type = struct.unpack_from("<II", data, 12)
    if json_type != JSON_CHUNK:
        raise ValueError("first chunk is not JSON")
    if 20 + json_length > len(data):
        raise ValueError("JSON chunk runs past end of file")
    document = json.loads(data[20 : 20 + json_length].decode("utf-8"))
    return data, document


def triangle_count(document):
    total = 0
    accessors = document.get("accessors", [])
    for mesh in document.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            accessor_index = primitive.get("indices")
            if accessor_index is None:
                accessor_index = (primitive.get("attributes") or {}).get("POSITION")
            if accessor_index is None or accessor_index >= len(accessors):
                continue
            total += int(accessors[accessor_index].get("count", 0)) // 3
    return total


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def verify_drawing(glb_path):
    stem = glb_path.with_suffix("")
    data, document = read_glb(glb_path)
    report_path = Path(str(stem) + ".report.json")
    sidecar_path = Path(str(stem) + ".nodes.json")

    nodes = document.get("nodes", [])
    meshes = document.get("meshes", [])
    materials = document.get("materials", [])
    scene_index = document.get("scene", 0)
    scenes = document.get("scenes", [{}])
    roots = scenes[scene_index].get("nodes", []) if scene_index < len(scenes) else []

    check(f"{glb_path.name} glb_container", True, f"{len(data)} B")
    root_scales = [nodes[i].get("scale") for i in roots if i < len(nodes)]
    check(
        f"{glb_path.name} root_scale_mm",
        bool(root_scales) and all(scale == [1000, 1000, 1000] for scale in root_scales),
        f"root_scales={root_scales}",
    )
    check(
        f"{glb_path.name} no_root_rotation",
        bool(roots) and all(not nodes[i].get("rotation") for i in roots if i < len(nodes)),
    )

    triangles = triangle_count(document)
    report = {}
    if report_path.exists():
        report = read_json(report_path)
        check(
            f"{glb_path.name} report_triangles",
            int(report.get("triangle_count", -1)) == triangles,
            f"report={report.get('triangle_count')} glb={triangles}",
        )
        check(
            f"{glb_path.name} report_ok",
            report.get("status") == "ok" and report.get("mode") in ("tree", "flat"),
            f"status={report.get('status')!r} mode={report.get('mode')!r}",
        )
        if report.get("mode") == "tree":
            frame = report.get("frame") or {}
            check(
                f"{glb_path.name} report_frame",
                frame.get("scale") == 1000.0 and frame.get("rotation") is None,
                f"frame={frame}",
            )
    else:
        check(f"{glb_path.name} report_present", False, str(report_path))

    sidecar = None
    if sidecar_path.exists():
        sidecar = read_json(sidecar_path)
        check(f"{glb_path.name} sidecar_is_list", isinstance(sidecar, list), f"entries={len(sidecar) if isinstance(sidecar, list) else 'n/a'}")
    elif report.get("mode") == "tree":
        check(f"{glb_path.name} sidecar_present", False, str(sidecar_path))
    else:
        # --flat is explicitly the non-node-tree route; no sidecar is the contract.
        check(f"{glb_path.name} sidecar_absent_for_flat", True)

    if isinstance(sidecar, list):
        keys = [entry.get("nodeKey") for entry in sidecar if isinstance(entry, dict)]
        check(f"{glb_path.name} sidecar_node_keys", len(keys) == len(set(keys)), f"{len(keys)} entries")
        bad_hex = [
            handle
            for entry in sidecar
            if isinstance(entry, dict)
            for handle in (entry.get("handles") or [])
            if not isinstance(handle, str) or not HEX.match(handle)
        ]
        check(f"{glb_path.name} sidecar_handles", not bad_hex, str(bad_hex[:5]))
        shapes_ok = all(
            isinstance(entry, dict)
            and isinstance(entry.get("nodeKey"), str)
            and isinstance(entry.get("name"), str)
            and isinstance(entry.get("path"), list)
            and isinstance(entry.get("handles"), list)
            and len(entry["handles"]) >= 1
            and isinstance(entry.get("polygonCount"), int)
            for entry in sidecar
        )
        check(f"{glb_path.name} sidecar_entry_shape", shapes_ok)
        if isinstance(report.get("triangle_count"), int):
            check(
                f"{glb_path.name} sidecar_polygon_sum",
                sum(entry.get("polygonCount", 0) for entry in sidecar) == report["triangle_count"],
                f"sum={sum(entry.get('polygonCount', 0) for entry in sidecar)} report={report['triangle_count']}",
            )
        if isinstance(report.get("leaves"), int):
            check(
                f"{glb_path.name} sidecar_leaf_count",
                len(sidecar) == report["leaves"],
                f"sidecar={len(sidecar)} report_leaves={report['leaves']}",
            )

    chain_lengths = {}
    if isinstance(sidecar, list):
        for entry in sidecar:
            if isinstance(entry, dict) and isinstance(entry.get("handles"), list):
                length = len(entry["handles"])
                chain_lengths[length] = chain_lengths.get(length, 0) + 1
    print(
        f"INFO {glb_path.name} bytes={len(data)} nodes={len(nodes)} meshes={len(meshes)} "
        f"materials={len(materials)} triangles={triangles} roots={len(roots)} "
        f"sidecar_entries={len(sidecar) if isinstance(sidecar, list) else 'none'} "
        f"chain_lengths={chain_lengths}"
    )


def main(argv):
    if len(argv) != 2:
        print(__doc__.strip().splitlines()[0])
        print("usage: verify_output.py <output-dir>", file=sys.stderr)
        return 2
    output = Path(argv[1])
    if not output.is_dir():
        print(f"FAIL output_dir {output} is not a directory", file=sys.stderr)
        return 1
    drawings = sorted(output.rglob("*.glb"))
    check("glb_present", bool(drawings), f"{len(drawings)} drawing(s)")
    for glb_path in drawings:
        try:
            verify_drawing(glb_path)
        except (OSError, ValueError, json.JSONDecodeError) as error:
            check(f"{glb_path.name} readable", False, str(error))
    print(f"RESULT {'PASS' if not failures else 'FAIL'} failures={failures}")
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
