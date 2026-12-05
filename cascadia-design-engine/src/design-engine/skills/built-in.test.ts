// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The skills that ship with the engine are engineering data a design will be
 * built from, and nothing else in CI reads them: a skill whose frontmatter
 * breaks is left out of the catalog without failing anything, and a formula
 * with a slipped exponent still returns a number. Loading the shipped
 * directory here is what makes every calculation's worked examples a gate,
 * and the tables that follow from a formula are checked against it.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findBuiltInSkillsDirectory } from './catalog'
import { readSkillDirectory } from './directory'

const directory = findBuiltInSkillsDirectory()
if (!directory) throw new Error('the built-in skills directory was not found')
const { skills, problems } = await readSkillDirectory(directory, 'built-in')

const read = (relative: string) =>
  fs.readFile(path.join(directory, relative), 'utf8')

/** The rows of the first markdown table under a heading, as cells. */
function tableUnder(text: string, heading: string): Array<Array<string>> {
  const start = text.indexOf(heading)
  if (start < 0) throw new Error(`no heading "${heading}"`)
  const rows: Array<Array<string>> = []
  for (const line of text.slice(start).split('\n').slice(1)) {
    if (line.startsWith('|')) {
      rows.push(
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      )
    } else if (rows.length > 0) break
  }
  // Without the header row and the row of dashes under it.
  return rows.slice(2)
}

describe('the built-in skills', () => {
  it('all load, with nothing reported', () => {
    expect(problems).toEqual([])
    expect(skills.map((skill) => skill.name)).toEqual([
      'beam-stress-and-deflection',
      'bolted-joint-analysis',
      'engineering-materials',
      'fastener-selection',
      'fdm-print-design',
      'limits-and-fits',
      'machining-design',
      'rolling-bearing-selection',
      'shaft-and-key-design',
      'sheet-metal-design',
      'tolerance-analysis',
      'welded-joint-design',
    ])
  })

  it('every calculation carries a worked example, which loading has checked', () => {
    const calculations = skills.flatMap((skill) =>
      skill.calculations.map((calculation) => ({
        id: `${skill.name}/${calculation.name}`,
        examples: calculation.examples.length,
      })),
    )
    expect(calculations.length).toBeGreaterThan(30)
    expect(calculations.filter((entry) => entry.examples === 0)).toEqual([])
  })

  // A pointer to a file nobody carries sends a model to read something that
  // is not there, and it carries on without the table.
  it('every file a skill points to exists, in it or in a skill it names', () => {
    const dangling: Array<string> = []
    for (const skill of skills) {
      // Its own files, and those of every other skill its text names.
      const reachable = new Set(
        skills
          .filter(
            (other) =>
              other === skill || skill.body.includes(`\`${other.name}\``),
          )
          .flatMap((other) => other.files.map((file) => file.path)),
      )
      const pointers = skill.body.match(
        /\b(?:references|calculations)\/[a-z0-9-]+\.[a-z]+/g,
      )
      for (const pointer of pointers ?? []) {
        if (!reachable.has(pointer)) dangling.push(`${skill.name}: ${pointer}`)
      }
      // A calculation is named in the text by its name alone.
      for (const calculation of skill.calculations) {
        if (!skill.body.includes(calculation.name)) {
          dangling.push(`${skill.name}: never mentions ${calculation.name}`)
        }
      }
    }
    expect(dangling).toEqual([])
  })

  it('has a list short enough to put in every system prompt', () => {
    const total = skills.reduce(
      (sum, skill) => sum + skill.description.length,
      0,
    )
    // About 1,500 tokens for the whole list. A description is what a model
    // chooses by, not where the guidance goes.
    expect(total).toBeLessThan(6500)
  })
})

describe('tables that follow from a formula', () => {
  it('metric coarse threads: tap drill and tensile stress area', async () => {
    const rows = tableUnder(
      await read('fastener-selection/references/metric-threads.md'),
      '## Coarse pitch',
    )
    expect(rows).toHaveLength(13)
    for (const [thread, pitchCell, tapDrill, stressArea] of rows) {
      const diameter = Number(thread?.replace('M', ''))
      const pitch = Number(pitchCell)
      // Tap drill is diameter less pitch, to the nearest stocked drill.
      expect(Math.abs(Number(tapDrill) - (diameter - pitch))).toBeLessThan(0.06)
      const area = (Math.PI / 4) * (diameter - 0.9382 * pitch) ** 2
      expect(Math.abs(Number(stressArea) - area) / area).toBeLessThan(0.006)
    }
  })

  it('ISO 286 tolerance grades: close to the tolerance unit, and never out of order', async () => {
    const rows = tableUnder(
      await read('limits-and-fits/references/iso-286-tables.md'),
      '## ',
    )
    const bounds = [1, 3, 6, 10, 18, 30, 50, 80, 120, 180]
    // IT5 … IT11 as multiples of the tolerance unit i.
    const multiples = [7, 10, 16, 25, 40, 64, 100]
    expect(rows).toHaveLength(bounds.length - 1)

    const grid = rows.map((row) => row.slice(1).map(Number))
    for (const [rowIndex, values] of grid.entries()) {
      const mean = Math.sqrt(bounds[rowIndex]! * bounds[rowIndex + 1]!)
      const unit = 0.45 * Math.cbrt(mean) + 0.001 * mean
      for (const [column, value] of values.entries()) {
        // The standard rounds its values; a mistyped one is far further off.
        expect(
          Math.abs(value - multiples[column]! * unit) / value,
        ).toBeLessThan(0.2)
        if (column > 0) expect(value).toBeGreaterThan(values[column - 1]!)
        if (rowIndex > 0) {
          expect(value).toBeGreaterThan(grid[rowIndex - 1]![column]!)
        }
      }
    }
  })
})
