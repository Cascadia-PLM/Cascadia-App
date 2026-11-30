// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which BOM nodes are circuit boards, and what the board agent is told about
 * each.
 *
 * The BOM prompt asks for every custom board as one assembly — "<function>
 * PCB Assembly" — holding the bare PCB and the parts soldered to it. That
 * convention is how boards are found; there is no flag on the node, because
 * a board is not a different kind of BOM line, only one the Electronics
 * stage has something to say about.
 */

import type { BomNodeDraft, DesignArtifacts } from '../types'

const BOARD_NAME =
  /\b(pcb|pcba|circuit board|controller board|printed circuit)\b/i
const BARE_BOARD =
  /\b(bare|blank|unpopulated|2-layer|two-layer|4-layer|fr-?4)\b/i

/**
 * Board assemblies in the BOM: a node named as a PCB that has purchased
 * children to solder to it. A leaf named "PCB" with no children is a bought
 * or bare board with nothing to design and is left alone.
 */
export function findBoardNodes(root: BomNodeDraft): Array<BomNodeDraft> {
  const boards: Array<BomNodeDraft> = []
  const walk = (node: BomNodeDraft) => {
    const isBoard =
      BOARD_NAME.test(node.name) &&
      node.children.some((child) => child.partType === 'Purchase')
    if (isBoard) {
      boards.push(node)
      return
    }
    node.children.forEach(walk)
  }
  walk(root)
  return boards
}

/** Software BOM nodes: one firmware unit each. */
export function findSoftwareNodes(root: BomNodeDraft): Array<BomNodeDraft> {
  const found: Array<BomNodeDraft> = []
  const walk = (node: BomNodeDraft) => {
    if (node.partType === 'Software') found.push(node)
    node.children.forEach(walk)
  }
  walk(root)
  return found
}

/** The parent of a node, or undefined for the root. */
export function findParent(
  root: BomNodeDraft,
  tempId: string,
): BomNodeDraft | undefined {
  for (const child of root.children) {
    if (child.tempId === tempId) return root
    const deeper = findParent(child, tempId)
    if (deeper) return deeper
  }
  return undefined
}

function outline(
  node: BomNodeDraft,
  depth: number,
  skipTempId: string,
): string {
  if (node.tempId === skipTempId) return ''
  const quantity = node.quantity > 1 ? ` ×${node.quantity}` : ''
  let text = `${'  '.repeat(depth)}- ${node.name}${quantity} [${node.partType ?? '?'}]\n`
  for (const child of node.children)
    text += outline(child, depth + 1, skipTempId)
  return text
}

/**
 * Everything the board agent needs: what the product is, what this board is
 * for, the BOM lines that go on it, what it connects to off the board, the
 * requirements it serves, and who will build it with what.
 */
export function buildBoardBrief(
  artifacts: DesignArtifacts,
  board: BomNodeDraft,
): string {
  const root = artifacts.bom?.rootAssembly
  const sections: Array<string> = []

  sections.push(`Product: ${artifacts.description}`)
  sections.push(
    `This board: ${board.name}${board.rationale ? ` — ${board.rationale}` : ''}`,
  )
  if (board.cadGenerationHint) {
    sections.push(
      `Board outline and mechanical notes: ${board.cadGenerationHint}`,
    )
  }
  if (board.interfaces && board.interfaces.length > 0) {
    sections.push(
      'Mechanical interfaces the rest of the design relies on:\n' +
        board.interfaces
          .map((i) => {
            const dims = Object.entries(i.geometry.nominalDimensions)
              .map(([k, v]) => `${k}=${v}${i.geometry.units}`)
              .join(', ')
            return `- ${i.description}${dims ? ` (${dims})` : ''} — ${i.locationHint}`
          })
          .join('\n'),
    )
  }

  const onBoard = board.children.filter((child) => !BARE_BOARD.test(child.name))
  sections.push(
    'BOM lines for this board (use each; give the matching component its bomTempId):\n' +
      onBoard
        .map(
          (child) =>
            `- ${child.name}${child.quantity > 1 ? ` ×${child.quantity}` : ''} [bomTempId ${child.tempId}]${child.rationale ? ` — ${child.rationale}` : ''}`,
        )
        .join('\n'),
  )

  if (root) {
    sections.push(
      'Rest of the product (what this board connects to and sits in):\n' +
        outline(root, 0, board.tempId).trimEnd(),
    )
  }

  const linked = new Set(board.requirementTempIds)
  for (const child of board.children) {
    for (const id of child.requirementTempIds) linked.add(id)
  }
  const requirements = artifacts.requirements.filter(
    (r) => r.reviewStatus !== 'rejected',
  )
  const relevant = requirements.filter(
    (r) =>
      linked.has(r.tempId) ||
      /electr|power|voltage|current|sensor|signal|firmware|supply|battery|usb|wireless|wi-?fi|serial|motor|led|button|display/i.test(
        `${r.name} ${r.description}`,
      ),
  )
  if (relevant.length > 0) {
    sections.push(
      'Requirements this board must meet:\n' +
        relevant
          .slice(0, 30)
          .map((r) => `- ${r.name}: ${r.description}`)
          .join('\n'),
    )
  }

  const answers = artifacts.clarifications
    .map((c) => `- Q: ${c.question}\n  A: ${c.answer}`)
    .join('\n')
  if (answers) sections.push(`What the user has said:\n${answers}`)

  if (artifacts.toolset && artifacts.toolset.tools.length > 0) {
    sections.push(
      `Tools available to build it: ${artifacts.toolset.tools.map((t) => t.name).join(', ')}. Choose footprints that can be assembled with these.`,
    )
  }

  return sections.join('\n\n')
}
