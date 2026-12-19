// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * UI code colours itself with the design tokens, not the stock palette.
 *
 * `bg-slate-100 dark:bg-slate-800` is two decisions made in one file that the
 * next file makes differently; `bg-surface-muted` is one decision made in
 * `cascadia-web/src/styles.css`, and it already knows what dark mode does.
 * Before the tokens existed the app carried some 8,500 palette classes in 333
 * files, and no two pages agreed on what "muted text" was.
 *
 * The rule reads string and template literals, which is where class names
 * live, and reports a utility that names a palette family the tokens replace:
 * the neutrals (slate, gray, zinc, neutral, stone) and the families behind
 * accent, danger, success and warning. Purple, violet and teal are left alone:
 * they are used as categorical colours and have no token yet.
 *
 * See "Design tokens" in docs/development/ui-components.md for the mapping.
 */

const FAMILIES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|green|emerald|cyan|sky|blue|indigo'
const UTILITIES =
  'bg|text|border(?:-[trblxyse])?|ring|ring-offset|divide|outline|placeholder|decoration|caret|accent|fill|stroke|shadow|from|via|to'

// A utility, a family, a shade — as a whole class, so prose such as
// "blue-500 is the old accent" in a message string is not a finding.
const PALETTE_CLASS = new RegExp(
  `(?:^|[\\s:!'"\`])(?:${UTILITIES})-(?:${FAMILIES})-\\d{2,3}(?![\\w-])`,
)

export default {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Colour UI with the design tokens (bg-surface, text-fg-muted, border-border, …), not stock palette classes',
    },
    schema: [],
    messages: {
      rawPalette:
        'Use a design token instead of the palette class in "{{found}}" — see "Design tokens" in docs/development/ui-components.md.',
    },
  },
  create(context) {
    const check = (node, text) => {
      if (typeof text !== 'string') return
      const match = PALETTE_CLASS.exec(text)
      if (!match) return
      context.report({
        node,
        messageId: 'rawPalette',
        data: { found: match[0].trim().replace(/^[:!'"`]/, '') },
      })
    }
    return {
      Literal: (node) => check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked),
    }
  },
}
