// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The three-way merge of an item's relationship lines, as rules and not as
 * calls: whatever is asked is asked once, whatever is answered leaves exactly
 * the lines of one side, and what only one side touched is never asked about.
 *
 * Run: npx vitest run cascadia-api/src/services/line-merge.test.ts
 */

import { describe, expect, it } from 'vitest'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { lineMergeActions, linesLost, planLineMerge } from './line-merge'
import type { ItemLine, LineMergeSide, RelationshipRow } from './line-merge'

/** A line of `child`, written as the tests read it: `BOLT x4 at R1`. */
function line(
  text: string,
  over: Partial<RelationshipRow> & { master?: string } = {},
): ItemLine {
  const [, child, quantity, at] = /^(\S+) x(\S+)(?: at (.+))?$/.exec(text)!
  const { master = `master-of-${child}`, ...columns } = over
  const row: RelationshipRow = {
    // Every version has rows of its own, naming its own version of the child
    id: crypto.randomUUID(),
    sourceId: crypto.randomUUID(),
    targetId: crypto.randomUUID(),
    relationshipType: 'BOM',
    quantity: quantity!,
    findNumber: null,
    referenceDesignator: at ?? null,
    option: null,
    targetMakeCode: null,
    metadata: null,
    isComposite: false,
    isDirected: true,
    multiplicityLower: 1,
    multiplicityUpper: null,
    usageAttributes: null,
    sourceDesignId: null,
    targetDesignId: null,
    sourceDomain: null,
    targetDomain: null,
    derivationMethod: null,
    derivationNotes: null,
    createdAt: new Date(),
    createdBy: crypto.randomUUID(),
    modifiedAt: new Date(),
    modifiedBy: null,
    ...columns,
  }
  return {
    row,
    key: ItemRelationshipService.edgeKey({
      ...row,
      sourceId: '',
      targetId: master,
    }),
    targetMasterId: master,
    targetNumber: child!,
  }
}

const written = ({ row, targetNumber }: ItemLine) =>
  `${targetNumber} x${Number(row.quantity)}` +
  (row.referenceDesignator ? ` at ${row.referenceDesignator}` : '')

type Lines = Array<string | ItemLine>
const lines = (of: Lines) =>
  of.map((entry) => (typeof entry === 'string' ? line(entry) : entry))

/** What is asked, and what the branch holds once every question is answered. */
function merge(base: Lines, ours: Lines, theirs: Lines) {
  const branch = lines(ours)
  const changes = planLineMerge({
    base: lines(base),
    ours: branch,
    theirs: lines(theirs),
  })
  const keeping = (side: LineMergeSide) => {
    const { take, drop } = lineMergeActions(changes, () => side)
    return [...branch.filter((held) => !drop.includes(held)), ...take]
      .map(written)
      .sort()
  }
  const asked = changes.filter((change) => change.conflict)
  return {
    asked: asked.map((change) => change.display),
    keepOurs: keeping('ours'),
    keepTheirs: keeping('theirs'),
  }
}

describe('a change only one side made', () => {
  it.each([
    ['main added a line', ['A x1'], ['A x1'], ['A x1', 'B x1']],
    ['main removed a line', ['A x1', 'B x1'], ['A x1', 'B x1'], ['A x1']],
    ['main changed a line', ['A x1'], ['A x1'], ['A x2']],
    ['main moved a line', ['A x1 at R1'], ['A x1 at R1'], ['A x1 at R2']],
  ] as const)('is taken: %s', (_what, base, ours, theirs) => {
    const { asked, keepOurs, keepTheirs } = merge(
      [...base],
      [...ours],
      [...theirs],
    )
    expect(asked).toEqual([])
    expect(keepOurs).toEqual([...theirs])
    expect(keepTheirs).toEqual([...theirs])
  })

  it.each([
    ['the branch added a line', ['A x1'], ['A x1', 'B x1']],
    ['the branch removed a line', ['A x1', 'B x1'], ['A x1']],
    ['the branch changed a line', ['A x1'], ['A x2']],
    ['the branch moved a line', ['A x1 at R1'], ['A x1 at R2']],
  ] as const)('stays: %s', (_what, base, ours) => {
    const { asked, keepOurs, keepTheirs } = merge(
      [...base],
      [...ours],
      [...base],
    )
    expect(asked).toEqual([])
    expect(keepOurs).toEqual([...ours])
    expect(keepTheirs).toEqual([...ours])
  })

  it('goes with the other side’s, when they are about different lines', () => {
    const { asked, keepOurs } = merge(
      ['A x1', 'B x1', 'C x1 at R1', 'C x1 at R2'],
      ['A x2', 'B x1', 'C x1 at R1', 'C x1 at R2', 'D x1'],
      ['A x1', 'C x1 at R1', 'C x5 at R2', 'E x1'],
    )
    expect(asked).toEqual([])
    expect(keepOurs).toEqual([
      'A x2',
      'C x1 at R1',
      'C x5 at R2',
      'D x1',
      'E x1',
    ])
  })
})

describe('what is not a change', () => {
  it('is the same edit made on both sides', () => {
    expect(
      planLineMerge({
        base: lines(['A x1', 'B x1']),
        ours: lines(['A x2', 'C x1 at R1']),
        theirs: lines(['C x1 at R1', 'A x2.000']),
      }),
    ).toEqual([])
  })

  it('is another version of the child, or who wrote the row and when', () => {
    // Every `line()` names a version, an author and a time of its own
    expect(
      planLineMerge({
        base: lines(['A x1']),
        ours: lines(['A x1']),
        theirs: lines(['A x1']),
      }),
    ).toEqual([])
  })
})

describe('a line both sides changed', () => {
  it.each([
    ['both changed it', ['A x1'], ['A x2'], ['A x3']],
    ['main removed it', ['A x1'], ['A x2'], []],
    ['the branch removed it', ['A x1'], [], ['A x3']],
    ['both added it, unlike', [], ['A x2'], ['A x3']],
  ] as const)(
    'is asked once, and answered whole: %s',
    (_what, base, ours, theirs) => {
      const { asked, keepOurs, keepTheirs } = merge(
        [...base],
        [...ours],
        [...theirs],
      )
      expect(asked).toHaveLength(1)
      expect(asked[0]!.ourValue).not.toEqual(asked[0]!.theirValue)
      expect(keepOurs).toEqual([...ours])
      expect(keepTheirs).toEqual([...theirs])
    },
  )

  it('is not settled in silence', () => {
    const changes = planLineMerge({
      base: lines(['A x1']),
      ours: lines(['A x2']),
      theirs: lines(['A x3']),
    })
    expect(() => lineMergeActions(changes, () => null)).toThrow()
  })

  it('is told apart from every other one by its name', () => {
    const option = (size: string) => ({
      all: [{ family: 'size', values: [size] }],
    })
    const all = (quantity: number) => [
      line(`A x${quantity}`),
      line(`A x${quantity} at R1`),
      line(`A x${quantity} at R1`, { option: option('s') }),
      line(`A x${quantity} at R1`, { option: option('l') }),
      line(`A x${quantity} at R1`, { targetMakeCode: 'K1' }),
      line(`A x${quantity}`, { relationshipType: 'Reference' }),
      // A part of another design can go by the same number
      line(`A x${quantity}`, { master: 'aaaaaaaa-of-another-design' }),
    ]
    const { asked } = merge(all(1), all(2), all(3))
    expect(asked).toHaveLength(7)
    expect(new Set(asked.map((conflict) => conflict.fieldName)).size).toBe(7)
  })
})

/**
 * The designator, the option and the execution are part of what a line is, so
 * editing one leaves a line gone and another there. Read line by line, two such
 * edits would both be additions, and the assembly would get the child twice.
 */
describe('a line given another place', () => {
  it('on both sides is one question, and either answer leaves one line', () => {
    const { asked, keepOurs, keepTheirs } = merge(
      ['A x1 at R1'],
      ['A x1 at R2'],
      ['A x1 at R3'],
    )
    expect(asked).toHaveLength(1)
    expect(asked[0]!.fieldName).toContain('R1')
    expect(keepOurs).toEqual(['A x1 at R2'])
    expect(keepTheirs).toEqual(['A x1 at R3'])
  })

  it('on one side and changed on the other is one question', () => {
    expect(merge(['A x1 at R1'], ['A x1 at R2'], ['A x9 at R1'])).toMatchObject(
      {
        asked: [{ fieldName: expect.stringContaining('R1') as string }],
        keepOurs: ['A x1 at R2'],
        keepTheirs: ['A x9 at R1'],
      },
    )
    expect(merge(['A x1 at R1'], ['A x9 at R1'], ['A x1 at R2'])).toMatchObject(
      {
        asked: [{ fieldName: expect.stringContaining('R1') as string }],
        keepOurs: ['A x9 at R1'],
        keepTheirs: ['A x1 at R2'],
      },
    )
  })

  it('split in two on one side and moved on the other is one question', () => {
    const { asked, keepOurs, keepTheirs } = merge(
      ['A x2 at R1'],
      ['A x1 at R2', 'A x1 at R3'],
      ['A x2 at R4'],
    )
    expect(asked).toHaveLength(1)
    expect(keepOurs).toEqual(['A x1 at R2', 'A x1 at R3'])
    expect(keepTheirs).toEqual(['A x2 at R4'])
  })

  it('to the same place on both sides, saying other things there, is one question', () => {
    const { asked, keepOurs, keepTheirs } = merge(
      ['A x1 at R1'],
      ['A x2 at R2'],
      ['A x3 at R2'],
    )
    expect(asked).toHaveLength(1)
    expect(keepOurs).toEqual(['A x2 at R2'])
    expect(keepTheirs).toEqual(['A x3 at R2'])
  })

  it('leaves the other lines of the child to the ordinary rule', () => {
    const { asked, keepOurs, keepTheirs } = merge(
      ['A x1 at R1', 'A x1 at R5', 'A x1 at R6', 'A x1 at R7'],
      ['A x1 at R2', 'A x1 at R5', 'A x4 at R6', 'A x1 at R7'],
      ['A x1 at R3', 'A x8 at R5', 'A x1 at R6', 'A x1 at R7'],
    )
    expect(asked).toHaveLength(1)
    const rest = ['A x8 at R5', 'A x4 at R6', 'A x1 at R7']
    expect(keepOurs).toEqual(['A x1 at R2', ...rest].sort())
    expect(keepTheirs).toEqual(['A x1 at R3', ...rest].sort())
  })

  it('is not a question when each side moved a different line', () => {
    const { asked, keepOurs } = merge(
      ['A x1 at R1', 'A x1 at R2'],
      ['A x1 at R3', 'A x1 at R2'],
      ['A x1 at R1', 'A x1 at R4'],
    )
    expect(asked).toEqual([])
    expect(keepOurs).toEqual(['A x1 at R3', 'A x1 at R4'])
  })

  it('never leaves one line twice, whichever side adds to it', () => {
    // Main adds the place the branch moved to
    const { asked, keepOurs, keepTheirs } = merge(
      ['A x1 at R1'],
      ['A x1 at R2'],
      ['A x1 at R1', 'A x3 at R2'],
    )
    expect(asked).toHaveLength(1)
    expect(keepOurs).toEqual(['A x1 at R2'])
    expect(keepTheirs).toEqual(['A x1 at R1', 'A x3 at R2'])
  })
})

describe('what a release takes from main', () => {
  it('names the lines it removes and those it changes, and no others', () => {
    const lost = linesLost(
      lines(['A x1', 'B x1 at R1', 'C x1', 'D x1 at R2']),
      lines(['A x1', 'B x7 at R1', 'D x1 at R3', 'E x1']),
    )
    expect(lost.map(({ line: which }) => which)).toEqual([
      expect.stringContaining('B at R1'),
      expect.stringContaining('C'),
      expect.stringContaining('D at R2'),
    ])
    expect(lost.map(({ after }) => after === null)).toEqual([
      false,
      true,
      false,
    ])
  })
})
