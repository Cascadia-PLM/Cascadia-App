// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

//! Test-only DWG/DXF to GLB converter built on `acadrust`.
//!
//! The production conversion path (`cascadia-workers-job`) reads STEP/IGES
//! through the OCCT WASM converter. This binary reads the drawing directly,
//! using acadrust's DWG parser and ACIS/ASM tessellator, and writes one GLB
//! and one report JSON per input.
//!
//! By default the GLB keeps the drawing's top-level entities as named nodes
//! (`export_document_by_entity` + `assemble_glb`). `--flat` uses the single
//! flattened scene (`export_document`) instead.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::Instant;

use acadrust::io::export::gltf::{export_document, GlbExport, GlbOptions};
use acadrust::xdata::XDataValue;
use acadrust::{CadDocument, DwgReader, DxfReader, EntityType, Handle};
use serde_json::{json, Value};

mod structure;
mod xref;

const USAGE: &str = "usage: cascadia-dwg-converter <input .dwg/.dxf or folder> <output folder> [--recursive] [--flat] [--tolerance <drawing units>] [--unit <INSUNITS>] [--xref-map <json>] [--xref-root <dir>] [--xref-depth <1-4>] [--xref-missing placeholder|skip]";

struct Args {
    input: PathBuf,
    output: PathBuf,
    recursive: bool,
    flat: bool,
    options: GlbOptions,
    xref: xref::XrefPlan,
}

/// The output of one conversion, independent of which export route wrote it.
struct Converted {
    glb: Vec<u8>,
    report: Value,
    /// Node-tree manifest (Phase B1): written next to the GLB as a sidecar and
    /// stored by the jobs worker as `cad_metadata.nodes`.
    manifest: Option<Value>,
    triangles: usize,
    materials: usize,
    skipped: usize,
    fallbacks: usize,
}

fn main() {
    // Packaging probe: report the crate version without a conversion input. It
    // stays ahead of the argument parser so `--version` never needs an input and
    // output pair; the release image adds its own tag as an OCI label.
    if matches!(
        std::env::args().nth(1).as_deref(),
        Some("--version") | Some("-V")
    ) {
        println!("cascadia-dwg-converter {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    // Feasibility probe (Phase A): dump the DWG's block/insert/attribute/XDATA
    // structure without converting it, for deciding whether the native path can
    // name glTF nodes like the structured OCCT writer does.
    if std::env::args().nth(1).as_deref() == Some("--dump-structure") {
        let rest: Vec<String> = std::env::args().skip(2).collect();
        if rest.len() != 2 {
            eprintln!("usage: cascadia-dwg-converter --dump-structure <input .dwg> <output .json>");
            std::process::exit(2);
        }
        match dump_structure(Path::new(&rest[0])) {
            Ok(value) => {
                match serde_json::to_string_pretty(&value)
                    .map_err(|error| error.to_string())
                    .and_then(|text| {
                        std::fs::write(&rest[1], text).map_err(|error| error.to_string())
                    }) {
                    Ok(()) => {
                        println!("structure written to {}", rest[1]);
                        return;
                    }
                    Err(message) => {
                        eprintln!("cannot write {}: {message}", rest[1]);
                        std::process::exit(2);
                    }
                }
            }
            Err(message) => {
                eprintln!("dump-structure failed: {message}");
                std::process::exit(1);
            }
        }
    }

    let args = match parse_args() {
        Ok(args) => args,
        Err(message) => {
            eprintln!("{message}");
            eprintln!("{USAGE}");
            std::process::exit(2);
        }
    };

    if let Err(message) = std::fs::create_dir_all(&args.output) {
        eprintln!("cannot create {}: {message}", args.output.display());
        std::process::exit(2);
    }

    let inputs = match collect(&args.input, args.recursive) {
        Ok(paths) => paths,
        Err(message) => {
            eprintln!("{message}");
            std::process::exit(2);
        }
    };
    if inputs.is_empty() {
        eprintln!("no .dwg or .dxf files under {}", args.input.display());
        std::process::exit(2);
    }

    let mut failures = 0usize;
    for (index, input) in inputs.iter().enumerate() {
        let output = output_path(&args.input, &args.output, input);
        let started = Instant::now();
        let result = convert(input, &args.options, args.flat, &args.xref);
        let milliseconds = started.elapsed().as_millis() as u64;
        let name = input
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();

        match result {
            Ok(mut converted) => {
                if let Some(object) = converted.report.as_object_mut() {
                    object.insert("file".to_string(), json!(input.display().to_string()));
                    object.insert("status".to_string(), json!("ok"));
                    object.insert("milliseconds".to_string(), json!(milliseconds));
                }
                if let Err(message) = write_outputs(
                    &output,
                    &converted.glb,
                    &converted.report,
                    converted.manifest.as_ref(),
                ) {
                    eprintln!("[{}/{}] failed {name}: {message}", index + 1, inputs.len());
                    failures += 1;
                    continue;
                }
                println!(
                    "[{}/{}] ok {name} {} triangles, {} materials, {} skipped, {} fallbacks, {} ms",
                    index + 1,
                    inputs.len(),
                    converted.triangles,
                    converted.materials,
                    converted.skipped,
                    converted.fallbacks,
                    milliseconds
                );
            }
            Err(message) => {
                eprintln!("[{}/{}] failed {name}: {message}", index + 1, inputs.len());
                failures += 1;
            }
        }
    }

    println!(
        "{} of {} drawings converted",
        inputs.len() - failures,
        inputs.len()
    );
    if failures > 0 {
        std::process::exit(1);
    }
}

fn parse_args() -> Result<Args, String> {
    let mut positional = Vec::new();
    let mut recursive = false;
    let mut flat = false;
    let mut options = GlbOptions::default();
    let mut xref = xref::XrefPlan::default();
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--recursive" => recursive = true,
            "--flat" => flat = true,
            "--tolerance" => {
                let value = args.next().ok_or("--tolerance needs a number")?;
                let value: f64 = value
                    .parse()
                    .map_err(|_| format!("--tolerance needs a number, got {value:?}"))?;
                if !(value.is_finite() && value > 0.0) {
                    return Err("--tolerance must be positive".to_string());
                }
                options.chord_tolerance = Some(value);
            }
            "--unit" => {
                let value = args.next().ok_or("--unit needs an INSUNITS code")?;
                let value: i16 = value
                    .parse()
                    .map_err(|_| format!("--unit needs an INSUNITS code, got {value:?}"))?;
                options.unit_override = Some(value);
            }
            "--xref-map" => {
                let value = args.next().ok_or("--xref-map needs a JSON file")?;
                xref = xref::XrefPlan::load(Path::new(&value))?;
            }
            "--xref-root" => {
                let value = args.next().ok_or("--xref-root needs a directory")?;
                xref.root = Some(PathBuf::from(value));
            }
            "--xref-depth" => {
                let value = args.next().ok_or("--xref-depth needs a number")?;
                let value: usize = value
                    .parse()
                    .map_err(|_| format!("--xref-depth needs a number, got {value:?}"))?;
                xref.depth = value.clamp(1, 4);
            }
            "--xref-missing" => {
                let value = args.next().ok_or("--xref-missing needs placeholder|skip")?;
                xref.missing = match value.as_str() {
                    "placeholder" => xref::MissingMode::Placeholder,
                    "skip" => xref::MissingMode::Skip,
                    other => {
                        return Err(format!(
                            "--xref-missing needs placeholder|skip, got {other:?}"
                        ))
                    }
                };
            }
            other if other.starts_with("--") => {
                return Err(format!("unknown option {other:?}"));
            }
            other => positional.push(PathBuf::from(other)),
        }
    }
    if positional.len() != 2 {
        return Err("expected an input and an output path".to_string());
    }
    Ok(Args {
        input: positional.remove(0),
        output: positional.remove(0),
        recursive,
        flat,
        options,
        xref,
    })
}

fn collect(input: &Path, recursive: bool) -> Result<Vec<PathBuf>, String> {
    if input.is_file() {
        return Ok(if is_drawing(input) {
            vec![input.to_path_buf()]
        } else {
            Vec::new()
        });
    }
    if !input.is_dir() {
        return Err(format!("{} is not a file or folder", input.display()));
    }
    let mut found = Vec::new();
    collect_dir(input, recursive, &mut found)
        .map_err(|error| format!("cannot read {}: {error}", input.display()))?;
    Ok(found)
}

fn collect_dir(dir: &Path, recursive: bool, found: &mut Vec<PathBuf>) -> std::io::Result<()> {
    let mut entries: Vec<PathBuf> = std::fs::read_dir(dir)?
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .collect();
    entries.sort();
    for path in entries {
        if path.is_dir() && recursive {
            collect_dir(&path, recursive, found)?;
        } else if path.is_file() && is_drawing(&path) {
            found.push(path);
        }
    }
    Ok(())
}

fn is_drawing(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("dwg" | "dxf")
    )
}

fn output_path(input_root: &Path, output_root: &Path, input: &Path) -> PathBuf {
    if input_root.is_file() {
        let stem = input
            .file_stem()
            .map(|stem| stem.to_string_lossy().to_string())
            .unwrap_or_else(|| "drawing".to_string());
        return output_root.join(format!("{stem}.glb"));
    }
    let relative = input.strip_prefix(input_root).unwrap_or(input);
    output_root.join(relative).with_extension("glb")
}

fn read_drawing(path: &Path) -> Result<CadDocument, String> {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase);
    let result = if extension.as_deref() == Some("dxf") {
        DxfReader::from_file(path).and_then(|reader| reader.read())
    } else {
        DwgReader::from_file(path).and_then(|mut reader| reader.read())
    };
    result.map_err(|error| error.to_string())
}

fn read_caught(path: &Path) -> Result<CadDocument, String> {
    match std::panic::catch_unwind(|| read_drawing(path)) {
        Ok(Ok(doc)) => Ok(doc),
        Ok(Err(error)) => Err(format!("read failed: {error}")),
        Err(panic) => Err(format!("reader panicked: {}", panic_text(&panic))),
    }
}

fn convert(
    path: &Path,
    options: &GlbOptions,
    flat: bool,
    plan: &xref::XrefPlan,
) -> Result<Converted, String> {
    let doc = read_caught(path)?;
    if flat {
        let export = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            export_document(&doc, options)
        })) {
            Ok(export) => export,
            Err(panic) => return Err(format!("export panicked: {}", panic_text(&panic))),
        };
        return Ok(flat_converted(&doc, export));
    }

    // Phase B1/B2: recursive node tree + handles manifest, xref targets staged
    // by the worker and resolved through the map (all xrefs come from the PDM).
    let name = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().to_string())
        .unwrap_or_else(|| "drawing".to_string());
    let resolver = xref::XrefResolver::new(doc, plan);
    let built = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        structure::build(&resolver, options, &name, plan.depth, plan.missing)
    })) {
        Ok(Ok(built)) => built,
        Ok(Err(message)) => return Err(message),
        Err(panic) => return Err(format!("export panicked: {}", panic_text(&panic))),
    };
    Ok(Converted {
        glb: built.glb,
        report: built.report,
        manifest: Some(built.manifest),
        triangles: built.triangles,
        materials: built.materials,
        skipped: built.skipped,
        fallbacks: built.fallbacks,
    })
}

fn flat_converted(doc: &CadDocument, export: GlbExport) -> Converted {
    let mut report =
        serde_json::from_str::<Value>(&export.report.to_json()).unwrap_or_else(|_| json!({}));
    if let Some(object) = report.as_object_mut() {
        object.insert("mode".to_string(), json!("flat"));
        object.insert("entity_count".to_string(), json!(doc.entities().count()));
    }
    Converted {
        glb: export.glb,
        manifest: None,
        report,
        triangles: export.report.triangle_count,
        materials: export.report.materials.len(),
        skipped: export.report.skipped.len(),
        fallbacks: export.report.fallbacks.len(),
    }
}

fn entity_label(doc: &CadDocument, handle: Handle) -> String {
    match doc.get_entity(handle) {
        Some(EntityType::Insert(insert)) => insert.block_name.clone(),
        Some(entity) => {
            let debug = format!("{entity:?}");
            let kind = debug.split('(').next().unwrap_or("entity");
            format!("{kind}#{handle}")
        }
        None => format!("{handle:?}"),
    }
}

fn panic_text(panic: &Box<dyn std::any::Any + Send>) -> String {
    panic
        .downcast_ref::<&str>()
        .map(|text| text.to_string())
        .or_else(|| panic.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".to_string())
}

// ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Phase A feasibility probe: DWG block/insert/attribute/XDATA structure ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬

struct BlockIdentity {
    count: u32,
    anonymous: bool,
    description: String,
    has_attributes: bool,
    tags: BTreeSet<String>,
    values: BTreeSet<String>,
    xdata_apps: BTreeSet<String>,
}

fn dump_structure(path: &Path) -> Result<Value, String> {
    let doc = read_caught(path)?;
    let mut budget: u32 = 20_000;
    let mut model_space = Vec::new();
    for entity in doc.model_space_entities() {
        model_space.push(entity_summary(&doc, entity, 0, &[], &mut budget));
        if budget == 0 {
            break;
        }
    }

    let mut blocks = Vec::new();
    for record in doc.block_records.iter() {
        blocks.push(block_summary(&doc, record));
    }

    let mut identities: BTreeMap<String, BlockIdentity> = BTreeMap::new();
    for entity in doc.model_space_entities() {
        if let EntityType::Insert(insert) = entity {
            let record = doc.block_records.get(&insert.block_name);
            let entry = identities
                .entry(insert.block_name.clone())
                .or_insert_with(|| BlockIdentity {
                    count: 0,
                    anonymous: record.map(|r| r.is_anonymous()).unwrap_or(false),
                    description: record.map(|r| r.description.clone()).unwrap_or_default(),
                    has_attributes: false,
                    tags: BTreeSet::new(),
                    values: BTreeSet::new(),
                    xdata_apps: BTreeSet::new(),
                });
            entry.count += 1;
            for attribute in &insert.attributes {
                entry.has_attributes = true;
                entry.tags.insert(attribute.tag.clone());
                entry.values.insert(attribute.value.clone());
            }
            for xdata_record in insert.common.extended_data.records() {
                entry
                    .xdata_apps
                    .insert(xdata_record.application_name.clone());
            }
        }
    }
    let identities_json: Vec<Value> = identities
        .into_iter()
        .map(|(name, identity)| {
            json!({
                "block_name": name,
                "insert_count": identity.count,
                "anonymous": identity.anonymous,
                "block_description": identity.description,
                "has_attributes": identity.has_attributes,
                "attribute_tags": identity.tags.into_iter().collect::<Vec<_>>(),
                "attribute_values_sample": identity.values.into_iter().take(40).collect::<Vec<_>>(),
                "xdata_apps": identity.xdata_apps.into_iter().collect::<Vec<_>>(),
            })
        })
        .collect();

    Ok(json!({
        "file": path.display().to_string(),
        "model_space_entity_count": doc.model_space_entities().count(),
        "block_record_count": doc.block_records.len(),
        "xref_block_count": doc
            .block_records
            .iter()
            .filter(|record| {
                record.flags.is_xref
                    || record.flags.is_xref_overlay
                    || record.flags.is_external
                    || !record.xref_path.is_empty()
            })
            .count(),
        "file_dependencies": doc
            .file_dependencies
            .iter()
            .map(|dependency| {
                json!({
                    "feature": dependency.feature,
                    "file_name": dependency.file_name,
                    "found_path": dependency.found_path,
                    "fingerprint_guid": dependency.fingerprint_guid,
                    "version_guid": dependency.version_guid,
                    "timestamp": dependency.timestamp,
                    "file_size": dependency.file_size,
                    "affects_graphics": dependency.affects_graphics,
                    "reference_count": dependency.reference_count,
                })
            })
            .collect::<Vec<_>>(),
        "model_space": model_space,
        "block_records": blocks,
        "top_level_insert_identity": identities_json,
    }))
}

/// A CAD handle in the three forms the join needs: acadrust's raw value, the
/// uppercase hex text BricsCAD's `AcDbHandle::getIntoAsciiBuffer` writes (the
/// connector's `rowEntities` path ids are read the same way), and the debug
/// form the current GLB extras carry.
fn handle_json(handle: Handle) -> Value {
    json!({
        "debug": format!("{handle:?}"),
        "value": handle.value(),
        "hex": format!("{:X}", handle.value()),
    })
}

fn entity_kind(entity: &EntityType) -> String {
    let debug = format!("{entity:?}");
    debug.split('(').next().unwrap_or("entity").to_string()
}

fn xdata_json(data: &acadrust::xdata::ExtendedData) -> Value {
    let mut records = Vec::new();
    for record in data.records() {
        let values: Vec<Value> = record
            .values
            .iter()
            .map(|value| match value {
                XDataValue::String(text)
                | XDataValue::ControlString(text)
                | XDataValue::LayerName(text) => json!(text),
                XDataValue::BinaryData(bytes) => json!({ "binary_len": bytes.len() }),
                XDataValue::Handle(handle) => json!(format!("{handle:?}")),
                XDataValue::Point3D(point)
                | XDataValue::Position3D(point)
                | XDataValue::Displacement3D(point)
                | XDataValue::Direction3D(point) => json!([point.x, point.y, point.z]),
                XDataValue::Real(value)
                | XDataValue::Distance(value)
                | XDataValue::ScaleFactor(value) => json!(value),
                XDataValue::Integer16(value) => json!(value),
                XDataValue::Integer32(value) => json!(value),
            })
            .collect();
        records.push(json!({
            "application": record.application_name,
            "values": values,
        }));
    }
    json!(records)
}

fn entity_summary(
    doc: &CadDocument,
    entity: &EntityType,
    depth: u32,
    chain: &[Handle],
    budget: &mut u32,
) -> Value {
    if *budget == 0 {
        return json!({ "truncated": true });
    }
    *budget -= 1;
    let common = entity.common();
    let mut summary = json!({
        "kind": entity_kind(entity),
        "handle": handle_json(common.handle),
        "layer": common.layer,
    });
    if !chain.is_empty() {
        summary["insert_chain"] = json!(chain
            .iter()
            .map(|handle| handle_json(*handle))
            .collect::<Vec<_>>());
    }
    let xdata = xdata_json(&common.extended_data);
    if xdata
        .as_array()
        .map(|items| !items.is_empty())
        .unwrap_or(false)
    {
        summary["xdata"] = xdata;
    }
    if let Some(dictionary) = common.xdictionary_handle {
        summary["xdictionary"] = handle_json(dictionary);
    }
    if let EntityType::Insert(insert) = entity {
        summary["block"] = json!(insert.block_name);
        summary["insert_point"] = json!([
            insert.insert_point.x,
            insert.insert_point.y,
            insert.insert_point.z
        ]);
        summary["rotation"] = json!(insert.rotation);
        summary["transform"] = json!(format!("{:?}", insert.get_transform()));
        let record = doc.block_records.get(&insert.block_name);
        summary["xref"] = json!({
            "is_xref": record
                .map(|r| r.flags.is_xref || r.flags.is_xref_overlay || r.flags.is_external)
                .unwrap_or(false),
            "xref_path": record.map(|r| r.xref_path.clone()).unwrap_or_default(),
            "description": record.map(|r| r.description.clone()).unwrap_or_default(),
            "explodable": record.map(|r| r.explodable).unwrap_or(false),
            "block_entity_count": record.map(|r| r.entity_handles.len()).unwrap_or(0),
            "insert_reference_count": record.map(|r| r.insert_handles.len()).unwrap_or(0),
        });
        let attributes: Vec<Value> = insert
            .attributes
            .iter()
            .map(|attribute| {
                json!({
                    "tag": attribute.tag,
                    "value": attribute.value,
                    "attdef_handle": handle_json(attribute.attdef_handle),
                    "handle": handle_json(attribute.common.handle),
                })
            })
            .collect();
        if !attributes.is_empty() {
            summary["attributes"] = json!(attributes);
        }
        if depth < 3 {
            summary["child_entity_count"] =
                json!(doc.entities_in_block(&insert.block_name).count());
            let mut child_chain = chain.to_vec();
            child_chain.push(insert.common.handle);
            let mut children = Vec::new();
            for child in doc.entities_in_block(&insert.block_name).take(400) {
                children.push(entity_summary(doc, child, depth + 1, &child_chain, budget));
                if *budget == 0 {
                    break;
                }
            }
            summary["children"] = json!(children);
        }
    }
    summary
}

fn block_summary(doc: &CadDocument, record: &acadrust::tables::BlockRecord) -> Value {
    let mut kinds: BTreeMap<String, u32> = BTreeMap::new();
    let mut attdef_tags: Vec<String> = Vec::new();
    let mut nested_inserts: Vec<Value> = Vec::new();
    let mut entity_handles_sample: Vec<Value> = Vec::new();
    for handle in record.entity_handles.iter().take(1000) {
        if let Some(entity) = doc.get_entity(*handle) {
            *kinds.entry(entity_kind(entity)).or_insert(0) += 1;
            if entity_handles_sample.len() < 40 {
                entity_handles_sample.push(json!({
                    "handle": handle_json(*handle),
                    "kind": entity_kind(entity),
                }));
            }
            match entity {
                EntityType::AttributeDefinition(definition) => {
                    attdef_tags.push(definition.tag.clone());
                }
                EntityType::Insert(insert) => {
                    nested_inserts.push(json!({
                        "block": insert.block_name,
                        "handle": handle_json(insert.common.handle),
                        "attributes": insert
                            .attributes
                            .iter()
                            .map(|attribute| json!({
                                "tag": attribute.tag,
                                "value": attribute.value,
                            }))
                            .collect::<Vec<_>>(),
                    }));
                }
                _ => {}
            }
        }
    }
    json!({
        "name": record.name,
        "handle": handle_json(record.handle),
        "anonymous": record.is_anonymous(),
        "units": record.units,
        "description": record.description,
        "xref_path": record.xref_path,
        "flag_is_xref": record.flags.is_xref,
        "flag_is_xref_overlay": record.flags.is_xref_overlay,
        "flag_is_external": record.flags.is_external,
        "flag_xref_unloaded": record.flags.is_xref_unloaded,
        "flag_has_attributes": record.flags.has_attributes,
        "explodable": record.explodable,
        "entity_count": record.entity_handles.len(),
        "insert_reference_count": record.insert_handles.len(),
        "base_point": [record.base_point.x, record.base_point.y, record.base_point.z],
        "entity_kinds": kinds,
        "entity_handles_sample": entity_handles_sample,
        "attdef_tags": attdef_tags,
        "nested_inserts": nested_inserts,
        "has_xdictionary": doc.extension_dictionary_handle(record.handle).is_some(),
    })
}

fn write_outputs(
    output: &Path,
    glb: &[u8],
    report: &Value,
    manifest: Option<&Value>,
) -> Result<(), String> {
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
    }
    std::fs::write(output, glb)
        .map_err(|error| format!("cannot write {}: {error}", output.display()))?;
    let report_path = output.with_extension("report.json");
    std::fs::write(
        &report_path,
        serde_json::to_string_pretty(report).unwrap_or_default(),
    )
    .map_err(|error| format!("cannot write {}: {error}", report_path.display()))?;
    if let Some(manifest) = manifest {
        let manifest_path = output.with_extension("nodes.json");
        std::fs::write(
            &manifest_path,
            serde_json::to_string_pretty(manifest).unwrap_or_default(),
        )
        .map_err(|error| format!("cannot write {}: {error}", manifest_path.display()))?;
    }
    Ok(())
}
