// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * YAML frontmatter: the block between two `---` lines at the top of a
 * markdown file. `SKILL.md` and every calculation file open with one.
 */

import { parse as parseYaml } from 'yaml'

export type Frontmatter =
  { ok: true; data: unknown; body: string } | { ok: false; problem: string }

/** A byte-order mark, which an editor on Windows may put ahead of the `---`. */
const BOM = String.fromCharCode(0xfeff)

export function splitFrontmatter(text: string): Frontmatter {
  const source = text.startsWith(BOM) ? text.slice(1) : text
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(
    source,
  )
  if (!match) {
    return {
      ok: false,
      problem:
        'it does not start with YAML frontmatter (a block between two lines of ---)',
    }
  }
  try {
    return {
      ok: true,
      data: parseYaml(match[1] ?? ''),
      body: source.slice(match[0].length).trim(),
    }
  } catch (error) {
    return {
      ok: false,
      problem: `its frontmatter is not valid YAML: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
