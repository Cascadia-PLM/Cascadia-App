// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

//! Native DWG node tree (Phase B1/B2).
//!
//! Walks the drawing's model space: every INSERT becomes a grouping node, its
//! block content is expanded recursively (scratch-document export per geometry
//! entity, transform composed down the insert chain) and every mesh-bearing
//! entity becomes a leaf node carrying its DWG handle chain.
//!
//! Phase B2: INSERTs of xref block records expand the *staged* target drawing
//! resolved by `xref.rs` (all xrefs come from the PDM, never from the drawing's
//! own drive paths). A target that could not be staged becomes a placeholder
//! node with `xrefMissing` (or `xrefDepthTruncated` at the depth limit) and the
//! conversion still completes. Xref leaf chains are prefixed by the xref
//! insert's own handle.

use std::collections::HashMap;

use acadrust::entities::Entity;
use acadrust::io::export::gltf::{
    assemble_glb, export_document_by_entity, AssemblyNode, GlbOptions,
};
use acadrust::types::Transform;
use acadrust::{CadDocument, EntityType, Handle};
use serde_json::{json, Value};

use crate::xref::{is_xref_block, MissingMode, MissingReason, XrefResolver};

/// Vertices are written as glTF Y-up metres; the canonical frame is millimetres,
/// so the scene root gets this uniform scale and no rotation.
const ROOT_SCALE: f64 = 1000.0;
const MAX_DEPTH: usize = 32;

pub struct Structure {
    pub glb: Vec<u8>,
    pub manifest: Value,
    pub report: Value,
    pub triangles: usize,
    pub materials: usize,
    pub skipped: usize,
    pub fallbacks: usize,
    pub leaves: usize,
    pub groups: usize,
}

struct LeafRaw {
    label: String,
    path: Vec<String>,
    handles: Vec<String>,
    polygon_count: usize,
    glb: Vec<u8>,
}

struct Placeholder {
    label: String,
    path: Vec<String>,
    handles: Vec<String>,
    missing: bool,
    depth_truncated: bool,
}

enum Tree {
    Group {
        label: String,
        path: Vec<String>,
        handles: Vec<String>,
        children: Vec<Tree>,
    },
    Leaf(LeafRaw),
    Placeholder(Placeholder),
}

struct Builder<'a> {
    resolver: &'a XrefResolver,
    options: &'a GlbOptions,
    stack: Vec<(usize, String)>,
    triangles: usize,
    materials: usize,
    skipped: usize,
    fallbacks: usize,
    xref_placeholders: usize,
    xref_skipped: usize,
    xref_truncated: usize,
}

pub fn build(
    resolver: &XrefResolver,
    options: &GlbOptions,
    name: &str,
    xref_depth: usize,
    missing_mode: MissingMode,
) -> Result<Structure, String> {
    let mut builder = Builder {
        resolver,
        options,
        stack: Vec::new(),
        triangles: 0,
        materials: 0,
        skipped: 0,
        fallbacks: 0,
        xref_placeholders: 0,
        xref_skipped: 0,
        xref_truncated: 0,
    };
    let identity = Transform::identity();
    let mut roots = Vec::new();
    for entity in resolver.docs[0].doc.model_space_entities() {
        if let Some(tree) = builder.expand(0, entity, &identity, &[], &[], 0, missing_mode) {
            roots.push(tree);
        }
    }
    builder.stack.clear();

    let mut keys: HashMap<String, usize> = HashMap::new();
    let mut manifest: Vec<Value> = Vec::new();
    let mut groups = 0usize;
    let mut leaves = 0usize;
    let children: Vec<AssemblyNode> = roots
        .iter()
        .filter_map(|tree| convert(tree, &mut keys, &mut manifest, &mut groups, &mut leaves))
        .collect();
    let root = AssemblyNode {
        name: name.to_string(),
        children,
        ..AssemblyNode::default()
    };
    let glb = assemble_glb(&root).map_err(|error| format!("cannot assemble {name}: {error}"))?;
    let glb = patch_root_scale(&glb, ROOT_SCALE);

    let mut report = json!({
        "mode": "tree",
        "structure": "native-node-tree+xref",
        "triangle_count": builder.triangles,
        "materials": builder.materials,
        "skipped": builder.skipped,
        "fallbacks": builder.fallbacks,
        "nodes": leaves + groups,
        "leaves": leaves,
        "groups": groups,
        "xrefDepth": xref_depth,
        "xrefPlaceholders": builder.xref_placeholders,
        "xrefSkipped": builder.xref_skipped,
        "frame": { "scale": ROOT_SCALE, "rotation": Value::Null, "source": "acrust Y-up metres" },
        "manifest": "sidecar",
    });
    if let Some(object) = report.as_object_mut() {
        if let Value::Object(counters) = builder.resolver.counters() {
            for (key, value) in counters {
                object.insert(key, value);
            }
        }
        object.insert(
            "xrefDepthTruncatedInstances".to_string(),
            json!(builder.xref_truncated),
        );
    }
    Ok(Structure {
        glb,
        manifest: Value::Array(manifest),
        report,
        triangles: builder.triangles,
        materials: builder.materials,
        skipped: builder.skipped,
        fallbacks: builder.fallbacks,
        leaves,
        groups,
    })
}

impl<'a> Builder<'a> {
    fn expand(
        &mut self,
        owner: usize,
        entity: &EntityType,
        transform: &Transform,
        names: &[String],
        handles: &[String],
        depth: usize,
        missing_mode: MissingMode,
    ) -> Option<Tree> {
        if depth > MAX_DEPTH {
            return None;
        }
        if let EntityType::Insert(insert) = entity {
            let block = insert.block_name.clone();
            // 1. A resolved xref target: walk the staged drawing's model space.
            if let Some(target) = self.resolver.target(owner, &block) {
                let world = transform.compose(&insert.get_transform());
                let mut path = names.to_vec();
                path.push(block.clone());
                let mut chain = handles.to_vec();
                chain.push(hex(insert.common.handle));
                if self.stack.contains(&(owner, block.clone())) {
                    return self.placeholder(
                        &block,
                        path,
                        chain,
                        MissingReason::Cycle,
                        missing_mode,
                    );
                }
                self.stack.push((owner, block.clone()));
                let mut children = Vec::new();
                for child in self.resolver.docs[target].doc.model_space_entities() {
                    if let Some(tree) = self.expand(
                        target,
                        child,
                        &world,
                        &path,
                        &chain,
                        depth + 1,
                        missing_mode,
                    ) {
                        children.push(tree);
                    }
                }
                self.stack.pop();
                if children.is_empty() {
                    return None;
                }
                return Some(Tree::Group {
                    label: block,
                    path,
                    handles: chain,
                    children,
                });
            }

            // 2. An xref block with no staged target: graceful placeholder/skip.
            if is_xref_block(&self.resolver.docs[owner].doc, &block) {
                let reason = self.resolver.reason(owner, &block);
                let mut path = names.to_vec();
                path.push(block.clone());
                let mut chain = handles.to_vec();
                chain.push(hex(insert.common.handle));
                return self.placeholder(&block, path, chain, reason, missing_mode);
            }

            // 3. A local block definition: expand its entities.
            let document = &self.resolver.docs[owner].doc;
            let record = document.block_records.get(&block)?;
            if record.entity_handles.is_empty() {
                return None;
            }
            let block_entities: Vec<EntityType> = record
                .entity_handles
                .iter()
                .filter_map(|handle| document.get_entity(*handle).cloned())
                .collect();
            if block_entities.is_empty() {
                return None;
            }
            let world = transform.compose(&insert.get_transform());
            let mut path = names.to_vec();
            path.push(block.clone());
            let mut chain = handles.to_vec();
            chain.push(hex(insert.common.handle));
            if self.stack.contains(&(owner, block.clone())) {
                return None;
            }
            self.stack.push((owner, block.clone()));
            let mut children = Vec::new();
            for child in &block_entities {
                if let Some(tree) =
                    self.expand(owner, child, &world, &path, &chain, depth + 1, missing_mode)
                {
                    children.push(tree);
                }
            }
            self.stack.pop();
            if children.is_empty() {
                return None;
            }
            return Some(Tree::Group {
                label: block,
                path,
                handles: chain,
                children,
            });
        }

        // A geometry entity: export it alone from a scratch document with the
        // accumulated insert transform applied. The scratch document keeps the
        // owning drawing's header (INSUNITS/INSBASE).
        let (glb, polygon_count) = self.export_leaf(owner, entity, transform)?;
        let mut chain = handles.to_vec();
        chain.push(hex(entity.common().handle));
        let mut path = names.to_vec();
        path.push(entity_label(entity));
        Some(Tree::Leaf(LeafRaw {
            label: entity_label(entity),
            path,
            handles: chain,
            polygon_count,
            glb,
        }))
    }

    fn placeholder(
        &mut self,
        block: &str,
        path: Vec<String>,
        handles: Vec<String>,
        reason: MissingReason,
        missing_mode: MissingMode,
    ) -> Option<Tree> {
        if missing_mode == MissingMode::Skip && reason == MissingReason::Missing {
            self.xref_skipped += 1;
            return None;
        }
        self.xref_placeholders += 1;
        match reason {
            MissingReason::Missing => {}
            MissingReason::DepthTruncated => self.xref_truncated += 1,
            MissingReason::Cycle => self.xref_skipped += 1,
        }
        Some(Tree::Placeholder(Placeholder {
            label: block.to_string(),
            path,
            handles,
            missing: reason == MissingReason::Missing,
            depth_truncated: reason == MissingReason::DepthTruncated,
        }))
    }

    fn export_leaf(
        &mut self,
        owner: usize,
        entity: &EntityType,
        transform: &Transform,
    ) -> Option<(Vec<u8>, usize)> {
        let document = &self.resolver.docs[owner].doc;
        let mut scratch = CadDocument::with_version(document.version);
        scratch.header = document.header.clone();
        // The scratch document is a fresh one: it needs the layer table too,
        // or resolve_style cannot find a ByLayer entity's layer and falls back
        // to white (the flat path exports the real document and was correct).
        scratch.layers = document.layers.clone();
        let mut clone = entity.clone();
        clone.common_mut().handle = Handle::NULL;
        if !is_identity(transform) {
            clone.apply_transform(transform);
        }
        if scratch.add_entity(clone).is_err() {
            return None;
        }
        let parts = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            export_document_by_entity(&scratch, self.options)
        })) {
            Ok(parts) => parts,
            Err(_) => {
                self.skipped += 1;
                return None;
            }
        };
        let mut glb = None;
        let mut triangles = 0usize;
        for (_, export) in parts {
            triangles += export.report.triangle_count;
            self.triangles += export.report.triangle_count;
            self.materials += export.report.materials.len();
            self.skipped += export.report.skipped.len();
            self.fallbacks += export.report.fallbacks.len();
            if glb.is_none() && !export.glb.is_empty() {
                glb = Some(export.glb);
            }
        }
        match glb {
            Some(glb) if triangles > 0 => Some((glb, triangles)),
            _ => None,
        }
    }
}

fn convert(
    tree: &Tree,
    keys: &mut HashMap<String, usize>,
    manifest: &mut Vec<Value>,
    groups: &mut usize,
    leaves: &mut usize,
) -> Option<AssemblyNode> {
    match tree {
        Tree::Group {
            label,
            path,
            handles,
            children,
        } => {
            let converted: Vec<AssemblyNode> = children
                .iter()
                .filter_map(|child| convert(child, keys, manifest, groups, leaves))
                .collect();
            if converted.is_empty() {
                return None;
            }
            *groups += 1;
            let base = path.join("/");
            let key = dedupe(&base, keys);
            Some(AssemblyNode {
                name: key.clone(),
                children: converted,
                extras: Some(json!({
                    "handle": handles.last(),
                    "cascadiaHandles": handles,
                    "cascadiaNodeKey": key,
                    "cascadiaPath": path,
                    "group": label,
                })),
                ..AssemblyNode::default()
            })
        }
        Tree::Leaf(leaf) => {
            *leaves += 1;
            let key = dedupe(&leaf.path.join("/"), keys);
            manifest.push(json!({
                "nodeKey": key,
                "name": key,
                "path": leaf.path,
                "handles": leaf.handles,
                "polygonCount": leaf.polygon_count,
                "partName": leaf.label,
            }));
            Some(AssemblyNode {
                name: key.clone(),
                glb: Some(leaf.glb.clone()),
                extras: Some(json!({
                    "handle": leaf.handles.last(),
                    "cascadiaHandles": leaf.handles,
                    "cascadiaNodeKey": key,
                    "cascadiaPartName": leaf.label,
                    "cascadiaPath": leaf.path,
                })),
                ..AssemblyNode::default()
            })
        }
        Tree::Placeholder(placeholder) => {
            *groups += 1;
            let key = dedupe(&placeholder.path.join("/"), keys);
            manifest.push(json!({
                "nodeKey": key,
                "name": key,
                "path": placeholder.path,
                "handles": placeholder.handles,
                "polygonCount": 0,
                "partName": placeholder.label,
                "xrefMissing": placeholder.missing,
                "xrefDepthTruncated": placeholder.depth_truncated,
            }));
            Some(AssemblyNode {
                name: key.clone(),
                extras: Some(json!({
                    "handle": placeholder.handles.last(),
                    "cascadiaHandles": placeholder.handles,
                    "cascadiaNodeKey": key,
                    "cascadiaPartName": placeholder.label,
                    "cascadiaPath": placeholder.path,
                    "xrefMissing": placeholder.missing,
                    "xrefDepthTruncated": placeholder.depth_truncated,
                })),
                ..AssemblyNode::default()
            })
        }
    }
}

fn dedupe(base: &str, keys: &mut HashMap<String, usize>) -> String {
    let count = keys.entry(base.to_string()).or_insert(0);
    let key = if *count == 0 {
        base.to_string()
    } else {
        format!("{base}#{}", *count + 1)
    };
    *count += 1;
    key
}

pub fn hex(handle: Handle) -> String {
    format!("{:X}", handle.value())
}

fn entity_label(entity: &EntityType) -> String {
    let debug = format!("{entity:?}");
    let kind = debug.split('(').next().unwrap_or("entity");
    format!("{kind}#{}", hex(entity.common().handle))
}

fn is_identity(transform: &Transform) -> bool {
    *transform == Transform::identity()
}

/// Add a uniform `scale` to the GLB scene's root node(s): the native exporter
/// writes Y-up metres, while the canonical stored frame is millimetres. No
/// rotation is added (the axis swap is already baked into the vertices).
fn patch_root_scale(glb: &[u8], scale: f64) -> Vec<u8> {
    if glb.len() < 20 || &glb[0..4] != b"glTF" {
        return glb.to_vec();
    }
    let json_length = u32::from_le_bytes([glb[12], glb[13], glb[14], glb[15]]) as usize;
    if 20 + json_length > glb.len() {
        return glb.to_vec();
    }
    let mut document: Value = match serde_json::from_slice(&glb[20..20 + json_length]) {
        Ok(document) => document,
        Err(_) => return glb.to_vec(),
    };
    let scene_index = document.get("scene").and_then(Value::as_u64).unwrap_or(0) as usize;
    let roots: Vec<usize> = document
        .get("scenes")
        .and_then(|scenes| scenes.get(scene_index))
        .and_then(|scene| scene.get("nodes"))
        .and_then(Value::as_array)
        .map(|nodes| {
            nodes
                .iter()
                .filter_map(Value::as_u64)
                .map(|index| index as usize)
                .collect()
        })
        .unwrap_or_default();
    if let Some(nodes) = document
        .get_mut("nodes")
        .and_then(|nodes| nodes.as_array_mut())
    {
        for root in roots {
            if let Some(node) = nodes.get_mut(root) {
                node["scale"] = json!([scale, scale, scale]);
            }
        }
    }
    let mut json_bytes = match serde_json::to_vec(&document) {
        Ok(bytes) => bytes,
        Err(_) => return glb.to_vec(),
    };
    while json_bytes.len() % 4 != 0 {
        json_bytes.push(b' ');
    }
    let bin = &glb[20 + json_length..];
    let total = 12 + 8 + json_bytes.len() + bin.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4E4F534Au32.to_le_bytes());
    out.extend_from_slice(&json_bytes);
    out.extend_from_slice(bin);
    out
}
