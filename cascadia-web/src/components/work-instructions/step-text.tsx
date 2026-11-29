// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Fragment, createElement } from 'react'
import type { ReactNode } from 'react'

/**
 * Rendering a text block's `content`.
 *
 * The step editor is a plain textarea, so what people author is plain text
 * with line breaks. But the field has always been documented as HTML, and
 * content written by anything other than that textarea — an import, the API,
 * a generator — may well be simple markup. Both have to read correctly, and
 * neither may be trusted: this is user-authored text shown to other users.
 *
 * So markup is never handed to the browser. Content that looks like HTML is
 * parsed into an inert document and rebuilt as React elements from a short
 * allowlist of formatting tags, with **no attributes at all** — there is no
 * `href`, `src`, `style` or event handler to get wrong. Anything else keeps
 * its text and loses its tag, except the elements whose text is not prose
 * (`script`, `style`, …), which are dropped whole. Content that does not look
 * like HTML is rendered as the text it is.
 */

/** Formatting that survives, mapped to the element it is rendered as. */
const ALLOWED_TAGS: Record<string, string> = {
  p: 'p',
  div: 'div',
  br: 'br',
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  u: 'u',
  s: 's',
  sub: 'sub',
  sup: 'sup',
  code: 'code',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  h1: 'h3',
  h2: 'h3',
  h3: 'h3',
  h4: 'h4',
  h5: 'h4',
  h6: 'h4',
  blockquote: 'blockquote',
}

/** Elements whose contents are not text to show; dropped with their subtree. */
const DROPPED_TAGS = new Set([
  'script',
  'style',
  'template',
  'iframe',
  'object',
  'embed',
  'noscript',
  'svg',
  'math',
  'head',
  'title',
  'textarea',
  'select',
])

const CLASS_NAMES: Partial<Record<string, string>> = {
  p: 'my-2 first:mt-0 last:mb-0',
  ul: 'my-2 list-disc pl-6',
  ol: 'my-2 list-decimal pl-6',
  h3: 'mt-3 mb-1 font-semibold',
  h4: 'mt-3 mb-1 font-medium',
  code: 'rounded bg-slate-100 px-1 font-mono text-[0.9em] dark:bg-slate-800',
  blockquote: 'my-2 border-l-4 border-slate-300 pl-3 dark:border-slate-600',
}

/**
 * Whether `content` is markup rather than prose that happens to contain an
 * angle bracket ("torque < 25 Nm" must stay text).
 */
export function looksLikeHtml(content: string): boolean {
  return /<\/?(?:p|div|br|strong|b|em|i|u|s|sub|sup|code|ul|ol|li|h[1-6]|blockquote|span)\b[^>]*>/i.test(
    content,
  )
}

function convert(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (node.nodeType !== Node.ELEMENT_NODE) return null

  const tag = (node as Element).tagName.toLowerCase()
  if (DROPPED_TAGS.has(tag)) return null

  const children = Array.from(node.childNodes).map(convert)
  const element = ALLOWED_TAGS[tag]
  if (!element) return <Fragment key={key}>{children}</Fragment>
  if (element === 'br') return <br key={key} />
  return createElement(
    element,
    { key, className: CLASS_NAMES[element] },
    ...children,
  )
}

/** `content` as React nodes: sanitised formatting, or plain text. */
export function renderStepText(content: string): ReactNode {
  if (!looksLikeHtml(content) || typeof DOMParser === 'undefined') {
    return content
  }
  // `text/html` parsing builds a document that never runs script and never
  // loads a resource; it is only read back, node by node, above.
  const parsed = new DOMParser().parseFromString(content, 'text/html')
  return Array.from(parsed.body.childNodes).map(convert)
}

/** A text block's content, wherever a step is shown read-only. */
export function StepText({
  content,
  className,
}: {
  content: string | undefined
  className?: string
}) {
  if (!content) return null
  // `pre-wrap` is what makes the textarea's line breaks show. Markup brings
  // its own blocks, and the whitespace between its tags must not.
  const whitespace = looksLikeHtml(content)
    ? 'whitespace-normal'
    : 'whitespace-pre-wrap'
  return (
    <div className={`${whitespace} break-words ${className ?? ''}`}>
      {renderStepText(content)}
    </div>
  )
}
