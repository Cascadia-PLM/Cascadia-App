// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The arithmetic a skill's calculation is written in.
 *
 * A skill carries formulas — bolt preload, bearing life, a bend allowance —
 * and the model is far better at choosing the formula and its inputs than at
 * working the numbers. So a calculation is evaluated here, not by the model.
 *
 * It is deliberately a calculator and not a language: numbers, names, the
 * operators `+ - * / ^`, comparisons, and a fixed list of functions. There is
 * no string, no property access, no loop and no way to name anything outside
 * the scope handed in, so a calculation file a customer writes — or one an
 * unreviewed pull request adds — cannot do anything but arithmetic. That is
 * why it is parsed here rather than handed to `Function()` or `node:vm`,
 * neither of which is a boundary.
 *
 * Angles are radians, as in every engineering text; `rad()` and `deg()`
 * convert at the edges.
 */

export type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'name'; name: string }
  | { kind: 'unary'; operator: '-' | '+'; operand: Expression }
  | {
      kind: 'binary'
      operator: BinaryOperator
      left: Expression
      right: Expression
    }
  | { kind: 'call'; name: string; args: Array<Expression> }

type BinaryOperator =
  '+' | '-' | '*' | '/' | '^' | '<' | '<=' | '>' | '>=' | '==' | '!='

/** A formula that could not be read, or a value that could not be computed. */
export class ExpressionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExpressionError'
  }
}

interface FunctionSpec {
  /** Fewest and most arguments accepted. */
  arity: [min: number, max: number]
  apply: (args: Array<number>) => number
}

const fn = (
  min: number,
  max: number,
  apply: FunctionSpec['apply'],
): FunctionSpec => ({ arity: [min, max], apply })

/** Read an argument the arity check has already guaranteed is there. */
const arg = (args: Array<number>, index: number): number => args[index] ?? NaN

/**
 * Every function a calculation may call. `if` is not here: it is the one form
 * that must not evaluate all of its arguments, so the evaluator handles it.
 */
const FUNCTIONS: Record<string, FunctionSpec> = {
  sqrt: fn(1, 1, (a) => Math.sqrt(arg(a, 0))),
  cbrt: fn(1, 1, (a) => Math.cbrt(arg(a, 0))),
  abs: fn(1, 1, (a) => Math.abs(arg(a, 0))),
  sign: fn(1, 1, (a) => Math.sign(arg(a, 0))),
  exp: fn(1, 1, (a) => Math.exp(arg(a, 0))),
  ln: fn(1, 1, (a) => Math.log(arg(a, 0))),
  log10: fn(1, 1, (a) => Math.log10(arg(a, 0))),
  sin: fn(1, 1, (a) => Math.sin(arg(a, 0))),
  cos: fn(1, 1, (a) => Math.cos(arg(a, 0))),
  tan: fn(1, 1, (a) => Math.tan(arg(a, 0))),
  asin: fn(1, 1, (a) => Math.asin(arg(a, 0))),
  acos: fn(1, 1, (a) => Math.acos(arg(a, 0))),
  atan: fn(1, 1, (a) => Math.atan(arg(a, 0))),
  atan2: fn(2, 2, (a) => Math.atan2(arg(a, 0), arg(a, 1))),
  /** Degrees to radians, and back. */
  rad: fn(1, 1, (a) => (arg(a, 0) * Math.PI) / 180),
  deg: fn(1, 1, (a) => (arg(a, 0) * 180) / Math.PI),
  floor: fn(1, 1, (a) => Math.floor(arg(a, 0))),
  ceil: fn(1, 1, (a) => Math.ceil(arg(a, 0))),
  /** `round(x)` to an integer, `round(x, 2)` to two decimal places. */
  round: fn(1, 2, (a) => {
    const scale = 10 ** Math.trunc(a.length > 1 ? arg(a, 1) : 0)
    return Math.round(arg(a, 0) * scale) / scale
  }),
  pow: fn(2, 2, (a) => arg(a, 0) ** arg(a, 1)),
  hypot: fn(1, 8, (a) => Math.hypot(...a)),
  min: fn(1, 16, (a) => Math.min(...a)),
  max: fn(1, 16, (a) => Math.max(...a)),
}

/** Names a calculation can read without declaring them. */
export const CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI }

/**
 * Own properties only. Both tables are plain objects, and a formula that
 * names `constructor` or `toString` must not find one on their prototype.
 */
function functionNamed(name: string): FunctionSpec | undefined {
  return Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined
}
function isConstant(name: string): boolean {
  return Object.hasOwn(CONSTANTS, name)
}

/** Every name a formula may call, for the reference check and the docs. */
export const FUNCTION_NAMES: ReadonlyArray<string> = [
  ...Object.keys(FUNCTIONS),
  'if',
]

// ----------------------------------------------------------------------------
// Tokens
// ----------------------------------------------------------------------------

type Token =
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'symbol'; value: string }

const SYMBOLS = [
  '<=',
  '>=',
  '==',
  '!=',
  '+',
  '-',
  '*',
  '/',
  '^',
  '<',
  '>',
  '(',
  ')',
  ',',
]

const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/

function tokenize(source: string): Array<Token> {
  const tokens: Array<Token> = []
  let rest = source
  for (;;) {
    rest = rest.trimStart()
    if (!rest) return tokens

    const number = NUMBER.exec(rest)
    if (number) {
      tokens.push({ type: 'number', value: Number(number[0]) })
      rest = rest.slice(number[0].length)
      continue
    }
    const name = NAME.exec(rest)
    if (name) {
      tokens.push({ type: 'name', value: name[0] })
      rest = rest.slice(name[0].length)
      continue
    }
    const symbol = SYMBOLS.find((candidate) => rest.startsWith(candidate))
    if (symbol) {
      tokens.push({ type: 'symbol', value: symbol })
      rest = rest.slice(symbol.length)
      continue
    }
    throw new ExpressionError(
      `Unexpected "${rest.slice(0, 1)}" in "${source.trim()}"`,
    )
  }
}

// ----------------------------------------------------------------------------
// Parser — recursive descent, loosest binding first
// ----------------------------------------------------------------------------

const COMPARISONS = new Set(['<', '<=', '>', '>=', '==', '!='])

/** Parse one formula's right-hand side. Throws `ExpressionError` on bad input. */
export function parseExpression(source: string): Expression {
  const tokens = tokenize(source)
  let position = 0

  const peek = (): Token | undefined => tokens[position]
  const isSymbol = (value: string): boolean => {
    const token = peek()
    return token?.type === 'symbol' && token.value === value
  }
  const fail = (expected: string): never => {
    const token = peek()
    const found = token ? `"${String(token.value)}"` : 'the end of the formula'
    throw new ExpressionError(
      `Expected ${expected} but found ${found} in "${source.trim()}"`,
    )
  }
  const expectSymbol = (value: string): void => {
    if (!isSymbol(value)) fail(`"${value}"`)
    position++
  }

  function comparison(): Expression {
    const left = sum()
    const token = peek()
    if (token?.type === 'symbol' && COMPARISONS.has(token.value)) {
      position++
      return {
        kind: 'binary',
        operator: token.value as BinaryOperator,
        left,
        right: sum(),
      }
    }
    return left
  }

  function sum(): Expression {
    let left = product()
    for (;;) {
      const operator = isSymbol('+') ? '+' : isSymbol('-') ? '-' : null
      if (!operator) return left
      position++
      left = { kind: 'binary', operator, left, right: product() }
    }
  }

  function product(): Expression {
    let left = unary()
    for (;;) {
      const operator = isSymbol('*') ? '*' : isSymbol('/') ? '/' : null
      if (!operator) return left
      position++
      left = { kind: 'binary', operator, left, right: unary() }
    }
  }

  // Unary minus binds looser than `^`, as on paper: -x^2 is -(x^2).
  function unary(): Expression {
    const operator = isSymbol('-') ? '-' : isSymbol('+') ? '+' : null
    if (!operator) return power()
    position++
    return { kind: 'unary', operator, operand: unary() }
  }

  // Right-associative, and the exponent may carry its own sign: 2^-3.
  function power(): Expression {
    const base = primary()
    if (!isSymbol('^')) return base
    position++
    return { kind: 'binary', operator: '^', left: base, right: unary() }
  }

  function primary(): Expression {
    const token = peek()
    if (!token) return fail('a value')
    if (token.type === 'number') {
      position++
      return { kind: 'number', value: token.value }
    }
    if (token.type === 'name') {
      position++
      if (!isSymbol('(')) return { kind: 'name', name: token.value }
      position++
      const args: Array<Expression> = []
      if (!isSymbol(')')) {
        for (;;) {
          args.push(comparison())
          if (!isSymbol(',')) break
          position++
        }
      }
      expectSymbol(')')
      return { kind: 'call', name: token.value, args }
    }
    if (token.value === '(') {
      position++
      const inner = comparison()
      expectSymbol(')')
      return inner
    }
    return fail('a value')
  }

  const expression = comparison()
  if (position < tokens.length) fail('an operator')
  return expression
}

// ----------------------------------------------------------------------------
// Checking and evaluating
// ----------------------------------------------------------------------------

/**
 * What is wrong with an expression before any number goes in: a function that
 * does not exist or is called with the wrong number of arguments, or a name
 * nothing defines. Empty when it is sound. Run when a skill is loaded, so a
 * typo in a formula is reported to its author rather than to a model halfway
 * through a design.
 */
export function checkExpression(
  expression: Expression,
  known: ReadonlySet<string>,
): Array<string> {
  const problems: Array<string> = []
  const visit = (node: Expression): void => {
    switch (node.kind) {
      case 'number':
        return
      case 'name':
        if (!known.has(node.name) && !isConstant(node.name)) {
          problems.push(`"${node.name}" is not defined`)
        }
        return
      case 'unary':
        visit(node.operand)
        return
      case 'binary':
        visit(node.left)
        visit(node.right)
        return
      case 'call': {
        if (node.name === 'if') {
          if (node.args.length !== 3) {
            problems.push('if() takes three arguments: if(condition, a, b)')
          }
        } else {
          const spec = functionNamed(node.name)
          if (!spec) {
            problems.push(`"${node.name}()" is not a function`)
          } else if (
            node.args.length < spec.arity[0] ||
            node.args.length > spec.arity[1]
          ) {
            problems.push(
              `${node.name}() takes ${spec.arity[0] === spec.arity[1] ? spec.arity[0] : `${spec.arity[0]} to ${spec.arity[1]}`} argument(s), not ${node.args.length}`,
            )
          }
        }
        node.args.forEach(visit)
        return
      }
    }
  }
  visit(expression)
  return problems
}

function applyBinary(
  operator: BinaryOperator,
  left: number,
  right: number,
): number {
  switch (operator) {
    case '+':
      return left + right
    case '-':
      return left - right
    case '*':
      return left * right
    case '/':
      return left / right
    case '^':
      return left ** right
    case '<':
      return left < right ? 1 : 0
    case '<=':
      return left <= right ? 1 : 0
    case '>':
      return left > right ? 1 : 0
    case '>=':
      return left >= right ? 1 : 0
    case '==':
      return left === right ? 1 : 0
    case '!=':
      return left !== right ? 1 : 0
  }
}

/** Evaluate against a scope of numbers. Throws on an undefined name. */
export function evaluateExpression(
  expression: Expression,
  scope: Readonly<Record<string, number>>,
): number {
  switch (expression.kind) {
    case 'number':
      return expression.value
    case 'name': {
      if (Object.hasOwn(scope, expression.name)) {
        return scope[expression.name] ?? NaN
      }
      if (isConstant(expression.name)) return CONSTANTS[expression.name] ?? NaN
      throw new ExpressionError(`"${expression.name}" is not defined`)
    }
    case 'unary': {
      const operand = evaluateExpression(expression.operand, scope)
      return expression.operator === '-' ? -operand : operand
    }
    case 'binary':
      return applyBinary(
        expression.operator,
        evaluateExpression(expression.left, scope),
        evaluateExpression(expression.right, scope),
      )
    case 'call': {
      if (expression.name === 'if') {
        const [condition, whenTrue, whenFalse] = expression.args
        if (!condition || !whenTrue || !whenFalse) {
          throw new ExpressionError('if() takes three arguments')
        }
        // Only the chosen branch runs, so if(x > 0, 1 / x, 0) is safe.
        return evaluateExpression(
          evaluateExpression(condition, scope) !== 0 ? whenTrue : whenFalse,
          scope,
        )
      }
      const spec = functionNamed(expression.name)
      if (!spec) {
        throw new ExpressionError(`"${expression.name}()" is not a function`)
      }
      return spec.apply(
        expression.args.map((argument) => evaluateExpression(argument, scope)),
      )
    }
  }
}
