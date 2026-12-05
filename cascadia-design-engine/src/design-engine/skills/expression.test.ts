// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The calculator that runs a skill's formulas. It evaluates text an
 * organisation wrote, with numbers a model supplied, inside the server — so
 * what matters is that the arithmetic follows the usual rules, and that
 * nothing but arithmetic is reachable from it.
 */

import { describe, expect, it } from 'vitest'
import {
  ExpressionError,
  checkExpression,
  evaluateExpression,
  parseExpression,
} from './expression'

const value = (source: string, scope: Record<string, number> = {}): number =>
  evaluateExpression(parseExpression(source), scope)

describe('arithmetic', () => {
  it('follows the usual order of operations', () => {
    expect(value('2 + 3 * 4')).toBe(14)
    expect(value('(2 + 3) * 4')).toBe(20)
    expect(value('10 - 4 - 3')).toBe(3)
    expect(value('24 / 4 / 2')).toBe(3)
  })

  it('raises to a power right to left, and before a leading minus', () => {
    expect(value('2 ^ 3 ^ 2')).toBe(512)
    expect(value('-2 ^ 2')).toBe(-4)
    expect(value('(-2) ^ 2')).toBe(4)
    expect(value('8 ^ (1 / 3)')).toBeCloseTo(2, 12)
    expect(value('2 ^ (-1)')).toBe(0.5)
  })

  it('reads decimals and exponent notation', () => {
    expect(value('1.5e3 + .5')).toBe(1500.5)
    expect(value('2E-3')).toBe(0.002)
  })

  it('reads variables from the scope and knows pi', () => {
    expect(value('pi / 4 * d ^ 2', { d: 2 })).toBeCloseTo(Math.PI, 12)
  })

  it('gives 1 or 0 for a comparison', () => {
    expect(value('3 > 2')).toBe(1)
    expect(value('3 <= 2')).toBe(0)
    expect(value('2 == 2')).toBe(1)
    expect(value('2 != 2')).toBe(0)
  })

  it('provides the functions a formula sheet uses', () => {
    expect(value('sqrt(16) + abs(-2) + min(4, 1, 3) + max(4, 1, 3)')).toBe(11)
    expect(value('hypot(3, 4)')).toBe(5)
    expect(value('deg(atan(1))')).toBeCloseTo(45, 12)
    expect(value('sin(rad(30))')).toBeCloseTo(0.5, 12)
    expect(value('round(2.345, 2)')).toBeCloseTo(2.35, 12)
    expect(value('ln(exp(2))')).toBeCloseTo(2, 12)
  })

  it('evaluates only the chosen branch of if()', () => {
    expect(value('if(x > 0, 1 / x, 0)', { x: 0 })).toBe(0)
    expect(value('if(x > 0, 1 / x, 0)', { x: 4 })).toBe(0.25)
  })
})

describe('what is not arithmetic is refused', () => {
  it.each([
    ['an unfinished expression', '2 +'],
    ['an unbalanced bracket', '(2 + 3'],
    ['two values in a row', '2 3'],
    ['a string', '"x"'],
    ['member access', 'a.b'],
    ['indexing', 'a[0]'],
    ['an assignment', 'a = 2'],
    ['a statement separator', '1; 2'],
    ['a template or code character', '`1`'],
    ['an empty formula', '   '],
  ])('%s does not parse', (_label, source) => {
    expect(() => parseExpression(source)).toThrow(ExpressionError)
  })

  it('reports a name the formula does not define', () => {
    const problems = checkExpression(
      parseExpression('a + missing'),
      new Set(['a']),
    )
    expect(problems).toHaveLength(1)
    expect(checkExpression(parseExpression('a + pi'), new Set(['a']))).toEqual(
      [],
    )
  })

  it('reports a function it does not have, and a wrong number of arguments', () => {
    expect(
      checkExpression(parseExpression('eval(1)'), new Set()),
    ).not.toHaveLength(0)
    expect(
      checkExpression(parseExpression('sqrt(1, 2)'), new Set()),
    ).not.toHaveLength(0)
    expect(
      checkExpression(parseExpression('if(1, 2)'), new Set()),
    ).not.toHaveLength(0)
  })

  // Names every JavaScript object carries. A lookup that consulted the
  // prototype chain would find them and hand a formula a function object.
  it.each([
    'constructor',
    'toString',
    '__proto__',
    'hasOwnProperty',
    'valueOf',
  ])('%s is neither a variable nor a function', (name) => {
    expect(checkExpression(parseExpression(name), new Set())).not.toHaveLength(
      0,
    )
    expect(
      checkExpression(parseExpression(`${name}(1)`), new Set()),
    ).not.toHaveLength(0)
    expect(() => value(name)).toThrow(ExpressionError)
    expect(() => value(`${name}(1)`)).toThrow(ExpressionError)
  })

  it('does not read a scope value that is only inherited', () => {
    const scope = Object.create({ inherited: 5 }) as Record<string, number>
    expect(() => value('inherited', scope)).toThrow(ExpressionError)
  })
})
