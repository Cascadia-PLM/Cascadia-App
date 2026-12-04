// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the wiring agent is told, and the pinouts it is held to.
 *
 * The pinouts come from the component catalog: each BOM line proposed from a
 * catalog entry carries its id, and an entry with a structured pin list is a
 * module whose terminals are known. A controller the BOM did not tie to the
 * catalog is looked up by name, because a wiring planned against a guessed
 * controller pinout is the one failure this stage exists to prevent.
 */

import { findBoardNodes } from './board-brief'
import type { KnownPinout } from './wiring-agent'
import type { BomNodeDraft, DesignArtifacts } from '../types'
import type { CatalogElectrical } from '@cascadia/commons/services/types/catalog'
import { CatalogService } from '@/services/CatalogService'

/** Pinout text for a part the catalog describes but has no pin list for. */
export interface PinoutHint {
  name: string
  text: string
}

export interface ResolvedPinouts {
  /** Structured pinouts, by BOM tempId. */
  known: Map<string, KnownPinout>
  /** Free-text pinouts, by BOM tempId: guidance, not something to check against. */
  hints: Map<string, PinoutHint>
}

function toKnown(name: string, electrical: CatalogElectrical): KnownPinout {
  return {
    name,
    pins: electrical.pins ?? [],
    platformBoard: electrical.platformBoard,
    logicVoltage: electrical.logicVoltage,
    anyPinPeripherals: electrical.anyPinPeripherals,
  }
}

function purchasedLeaves(root: BomNodeDraft): Array<BomNodeDraft> {
  const boards = new Set(findBoardNodes(root).map((n) => n.tempId))
  const out: Array<BomNodeDraft> = []
  const walk = (node: BomNodeDraft) => {
    if (boards.has(node.tempId)) return
    if (node.children.length === 0 && node.partType === 'Purchase') {
      out.push(node)
    }
    node.children.forEach(walk)
  }
  walk(root)
  return out
}

/** The catalog's pinouts for the purchased parts of a BOM. */
export async function resolvePinouts(
  root: BomNodeDraft,
  controller: BomNodeDraft,
): Promise<ResolvedPinouts> {
  const known = new Map<string, KnownPinout>()
  const hints = new Map<string, PinoutHint>()

  for (const node of purchasedLeaves(root)) {
    if (!node.catalogComponentId) continue
    try {
      const entry = await CatalogService.getById(node.catalogComponentId)
      const electrical = entry.electrical
      if (!electrical) continue
      if (electrical.pins && electrical.pins.length > 0) {
        known.set(node.tempId, toKnown(entry.name, electrical))
      } else if (electrical.pinout) {
        hints.set(node.tempId, { name: entry.name, text: electrical.pinout })
      }
    } catch {
      // An id the catalog no longer has: the part is wired as unknown.
    }
  }

  if (!known.has(controller.tempId)) {
    const { results } = await CatalogService.search(controller.name, {
      categorySlug: 'microcontrollers',
      limit: 5,
    })
    const match = results.find(
      (r) => r.electrical?.pins && r.electrical.pins.length > 0,
    )
    if (match?.electrical) {
      known.set(controller.tempId, toKnown(match.name, match.electrical))
    }
  }

  return { known, hints }
}

function pinoutText(pinout: KnownPinout): string {
  return pinout.pins
    .map((pin) => {
      const detail = [
        pin.kind.replace('_', ' '),
        pin.frameworkPin !== undefined && pin.frameworkPin !== pin.label
          ? `firmware pin ${pin.frameworkPin}`
          : '',
        (pin.capabilities ?? []).join(' '),
        pin.voltage !== undefined ? `${pin.voltage} V` : '',
        pin.note ?? '',
      ]
        .filter(Boolean)
        .join('; ')
      return `  - ${pin.label}: ${detail}`
    })
    .join('\n')
}

/**
 * Everything the wiring agent needs: what the product is, the controller and
 * its pinout, every purchased part it might wire with the pinout the catalog
 * has for it, what the firmware is to do, and what the user has said.
 */
export function buildWiringBrief(
  artifacts: DesignArtifacts,
  controller: BomNodeDraft,
  pinouts: ResolvedPinouts,
  software: Array<BomNodeDraft>,
): string {
  const root = artifacts.bom?.rootAssembly
  const sections: Array<string> = []
  sections.push(`Product: ${artifacts.description}`)

  const controllerPinout = pinouts.known.get(controller.tempId)
  sections.push(
    [
      `The controller: ${controller.name} [bomTempId ${controller.tempId}]${controller.rationale ? ` — ${controller.rationale}` : ''}`,
      controllerPinout
        ? `Catalog entry: ${controllerPinout.name}${controllerPinout.logicVoltage ? `, ${controllerPinout.logicVoltage} V logic` : ''}${controllerPinout.anyPinPeripherals ? '; I2C, SPI and UART can be routed to any free IO pin' : ''}. Pinout:\n${pinoutText(controllerPinout)}`
        : 'The catalog has no pinout for this board: send its pins, with the frameworkPin of each IO pin, from the board’s own documentation.',
    ].join('\n'),
  )

  if (software.length > 0) {
    sections.push(
      'Firmware that runs on it:\n' +
        software
          .map((s) => `- ${s.name}${s.rationale ? ` — ${s.rationale}` : ''}`)
          .join('\n'),
    )
  }

  if (root) {
    const lines = purchasedLeaves(root)
      .filter((node) => node.tempId !== controller.tempId)
      .map((node) => {
        const known = pinouts.known.get(node.tempId)
        const hint = pinouts.hints.get(node.tempId)
        const head = `- ${node.name}${node.quantity > 1 ? ` ×${node.quantity}` : ''} [bomTempId ${node.tempId}]${node.rationale ? ` — ${node.rationale.slice(0, 200)}` : ''}`
        if (known) return `${head}\n  Pinout (catalog):\n${pinoutText(known)}`
        if (hint) {
          return `${head}\n  Catalog pinout note, not a checked pin list: ${hint.text}`
        }
        return head
      })
    sections.push(
      'Purchased parts in the product (wire the ones that are electrical; a part with no pinout shown needs its pins sent):\n' +
        lines.slice(0, 150).join('\n'),
    )
  }

  const requirements = artifacts.requirements.filter(
    (r) =>
      r.reviewStatus !== 'rejected' &&
      /electr|power|voltage|current|sensor|signal|firmware|supply|battery|wiring|harness|motor|switch|stop|brake|control|joystick|button|fuse/i.test(
        `${r.name} ${r.description}`,
      ),
  )
  if (requirements.length > 0) {
    sections.push(
      'Requirements the wiring must serve:\n' +
        requirements
          .slice(0, 30)
          .map((r) => `- ${r.name}: ${r.description}`)
          .join('\n'),
    )
  }

  const answers = artifacts.clarifications
    .map((c) => `- Q: ${c.question}\n  A: ${c.answer}`)
    .join('\n')
  if (answers) sections.push(`What the user has said:\n${answers}`)

  return sections.join('\n\n')
}
