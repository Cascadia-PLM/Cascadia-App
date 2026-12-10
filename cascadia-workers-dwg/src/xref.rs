// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

//! Xref resolution for the native DWG node tree (Phase B2).
//!
//! All external references come from the PDM: the worker stages the referenced
//! DWGs (from the item's BOM snapshot / item edges) into a temporary directory
//! and passes `--xref-map`, so the converter never reads a network drive. A
//! target that cannot be resolved is not an error: the conversion still
//! completes and the reference becomes a placeholder node (`xrefMissing`) or,
//! at the configured depth limit, `xrefDepthTruncated`.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use acadrust::{CadDocument, DwgReader};
use serde_json::{json, Value};

/// How an unresolved xref is represented in the tree.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MissingMode {
    Placeholder,
    Skip,
}

/// Parsed converter xref options.
#[derive(Debug, Clone)]
pub struct XrefPlan {
    pub map: HashMap<String, PathBuf>,
    pub root: Option<PathBuf>,
    pub depth: usize,
    pub missing: MissingMode,
}

impl Default for XrefPlan {
    fn default() -> Self {
        Self {
            map: HashMap::new(),
            root: None,
            depth: 1,
            missing: MissingMode::Placeholder,
        }
    }
}

impl XrefPlan {
    /// `--xref-map <json>`: either `{pathOrName: absoluteFile}` or
    /// `{"map": {...}, "root": "..."}`. Keys are matched case-insensitively
    /// against the xref path, its normalized form, the basename and the block
    /// name, so a Windows path only needs its basename mapped.
    pub fn load(map_path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(map_path)
            .map_err(|error| format!("cannot read xref map {}: {error}", map_path.display()))?;
        let value: Value = serde_json::from_str(&text)
            .map_err(|error| format!("xref map is not JSON: {error}"))?;
        let object = match value {
            Value::Object(map) => map,
            _ => return Err("xref map must be a JSON object".to_string()),
        };
        let mut plan = Self::default();
        let mut entries = object;
        if let Some(root) = entries
            .remove("root")
            .and_then(|root| root.as_str().map(str::to_string))
        {
            plan.root = Some(PathBuf::from(root));
        }
        if let Some(Value::Object(map)) = entries.remove("map") {
            entries = map;
        }
        for (key, target) in entries {
            let Some(target) = target.as_str() else {
                continue;
            };
            for variant in key_variants(&key) {
                plan.map.insert(variant, PathBuf::from(target));
            }
        }
        Ok(plan)
    }

    /// Resolve one BlockRecord's xref path to a staged file, map first.
    pub fn resolve(&self, xref_path: &str, block_name: &str) -> Option<PathBuf> {
        let mut candidates: Vec<String> = Vec::new();
        candidates.push(xref_path.to_string());
        candidates.push(normalize(xref_path));
        candidates.push(basename(xref_path));
        candidates.push(block_name.to_string());
        candidates.push(format!("{block_name}.dwg"));
        for candidate in candidates {
            for variant in key_variants(&candidate) {
                if let Some(path) = self.map.get(&variant) {
                    if path.is_file() {
                        return Some(path.clone());
                    }
                }
            }
        }
        let root = self.root.as_ref()?;
        for candidate in [normalize(xref_path), basename(xref_path)] {
            let relative = candidate.trim_start_matches('/').trim_start_matches("./");
            if relative.is_empty() || looks_absolute(&candidate) {
                continue;
            }
            let path = root.join(relative);
            if path.is_file() {
                return Some(path);
            }
        }
        None
    }
}

/// One loaded document plus how much xref depth is left below it.
pub struct LoadedDoc {
    pub doc: CadDocument,
    pub canonical: PathBuf,
    pub depth_left: usize,
}

/// Why one xref block occurrence has no target.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MissingReason {
    Missing,
    DepthTruncated,
    Cycle,
}

pub struct XrefResolver {
    pub docs: Vec<LoadedDoc>,
    /// (owner document index, block name) -> target document index.
    by_block: HashMap<(usize, String), usize>,
    /// (owner document index, block name) -> reason.
    unresolved: HashMap<(usize, String), MissingReason>,
    pub resolved: usize,
    pub missing: usize,
    pub truncated: usize,
}

impl XrefResolver {
    pub fn new(root: CadDocument, plan: &XrefPlan) -> Self {
        let canonical = PathBuf::from("<root>");
        let mut resolver = Self {
            docs: vec![LoadedDoc {
                doc: root,
                canonical,
                depth_left: plan.depth,
            }],
            by_block: HashMap::new(),
            unresolved: HashMap::new(),
            resolved: 0,
            missing: 0,
            truncated: 0,
        };
        resolver.load_levels(plan);
        resolver
    }

    /// Load xrefs breadth-first up to `plan.depth`; cached per canonical path so
    /// two inserts of the same file share one document, and a cycle is marked
    /// instead of followed.
    fn load_levels(&mut self, plan: &XrefPlan) {
        let mut index = 0;
        while index < self.docs.len() {
            let depth_left = self.docs[index].depth_left;
            let xrefs = collect_xref_blocks(&self.docs[index].doc);
            for (block_name, xref_path) in xrefs {
                if depth_left == 0 {
                    continue;
                }
                let key = (index, block_name.clone());
                if self.by_block.contains_key(&key) || self.unresolved.contains_key(&key) {
                    continue;
                }
                let Some(path) = plan.resolve(&xref_path, &block_name) else {
                    self.unresolved.insert(key, MissingReason::Missing);
                    self.missing += 1;
                    continue;
                };
                let canonical = path.canonicalize().unwrap_or_else(|_| path.clone());
                if self.docs.iter().any(|doc| doc.canonical == canonical) {
                    // Already loaded (shared target) -> reuse; a true cycle is
                    // caught by the depth limit below.
                    if let Some(target) =
                        self.docs.iter().position(|doc| doc.canonical == canonical)
                    {
                        self.by_block.insert(key, target);
                        self.resolved += 1;
                        continue;
                    }
                }
                if self.docs.len() >= 64 {
                    self.unresolved.insert(key, MissingReason::Missing);
                    self.missing += 1;
                    continue;
                }
                match read_dwg(&path) {
                    Ok(doc) => {
                        let target = self.docs.len();
                        self.docs.push(LoadedDoc {
                            doc,
                            canonical,
                            depth_left: depth_left.saturating_sub(1),
                        });
                        self.by_block.insert(key, target);
                        self.resolved += 1;
                    }
                    Err(_) => {
                        self.unresolved.insert(key, MissingReason::Missing);
                        self.missing += 1;
                    }
                }
            }
            index += 1;
        }
    }

    /// Target document for an xref block occurrence, if it was resolved.
    pub fn target(&self, owner: usize, block_name: &str) -> Option<usize> {
        self.by_block.get(&(owner, block_name.to_string())).copied()
    }

    /// Why an xref block occurrence has no target (for placeholders).
    pub fn reason(&self, owner: usize, block_name: &str) -> MissingReason {
        if let Some(reason) = self.unresolved.get(&(owner, block_name.to_string())) {
            return *reason;
        }
        if self.docs.get(owner).map(|doc| doc.depth_left).unwrap_or(0) == 0 {
            MissingReason::DepthTruncated
        } else {
            MissingReason::Missing
        }
    }

    pub fn counters(&self) -> Value {
        json!({
            "xrefDocuments": self.docs.len(),
            "xrefResolved": self.resolved,
            "xrefMissing": self.missing,
            "xrefUnresolved": self.unresolved.len(),
            "xrefDepthTruncated": self.truncated,
        })
    }
}

/// Xref block records of one document: (block name, DWG path).
pub fn collect_xref_blocks(doc: &CadDocument) -> Vec<(String, String)> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for record in doc.block_records.iter() {
        let is_xref = record.flags.is_xref
            || record.flags.is_xref_overlay
            || record.flags.is_external
            || !record.xref_path.is_empty();
        if is_xref && seen.insert(record.name.clone()) {
            out.push((record.name.clone(), record.xref_path.clone()));
        }
    }
    out
}

pub fn is_xref_block(doc: &CadDocument, block_name: &str) -> bool {
    doc.block_records
        .get(block_name)
        .map(|record| {
            record.flags.is_xref
                || record.flags.is_xref_overlay
                || record.flags.is_external
                || !record.xref_path.is_empty()
        })
        .unwrap_or(false)
}

fn read_dwg(path: &Path) -> Result<CadDocument, String> {
    DwgReader::from_file(path)
        .and_then(|mut reader| reader.read())
        .map_err(|error| error.to_string())
}

fn normalize(path: &str) -> String {
    path.replace('\\', "/")
}

fn basename(path: &str) -> String {
    normalize(path)
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .to_string()
}

fn looks_absolute(path: &str) -> bool {
    path.starts_with('/')
        || path.starts_with("//")
        || path.get(1..2).map(|s| s == ":").unwrap_or(false)
}

/// Case-insensitive lookup variants for one key.
fn key_variants(key: &str) -> Vec<String> {
    let normalized = normalize(key);
    let base = basename(key);
    let mut out = vec![
        key.to_lowercase(),
        normalized.to_lowercase(),
        base.to_lowercase(),
    ];
    if let Some(stem) = Path::new(&base).file_stem().and_then(|stem| stem.to_str()) {
        out.push(stem.to_lowercase());
    }
    out.sort();
    out.dedup();
    out
}
