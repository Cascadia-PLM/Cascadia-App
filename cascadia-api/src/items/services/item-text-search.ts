// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ilike, or, sql } from 'drizzle-orm'
import { items } from '../../db/schema'
import type { SQL } from 'drizzle-orm'
import { likeContains } from '@/db/like-pattern'

/** Shorter terms than this are matched as a substring instead. */
const MIN_FULL_TEXT_CHARS = 3

/**
 * The free-text condition over an item's number and name. Every item search
 * uses this one, so a term finds the same items wherever it is typed.
 *
 * Each word typed must start a word of the item number or the name, in any
 * order. A term of one or two characters matches anywhere in either instead.
 * Returns `undefined` for a blank term (no condition), and a condition nothing
 * meets for a term with no letter or digit in it: `&&&` matches nothing, not
 * everything.
 */
export function itemTextCondition(
  query: string | undefined,
): SQL<unknown> | undefined {
  if (!query?.trim()) return undefined

  // PostgreSQL text cannot hold a NUL, and answers one with an error.
  const term = query.replaceAll('\0', ' ').trim()
  if (!term) return sql`false`

  if (term.length < MIN_FULL_TEXT_CHARS) {
    const pattern = likeContains(term)
    return or(ilike(items.itemNumber, pattern), ilike(items.name, pattern))
  }

  const words = term
    // `M5 x 16`, `M5×16` and `M5*16` are one size, so one word: `M5x16`.
    .replace(/(?<=\d)\s*[x×*]\s*(?=\d)/gi, 'x')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
  if (words.length === 0) return sql`false`

  // The left side is the expression `idx_items_fts` indexes. PostgreSQL uses
  // the index only while the two are the same.
  return sql`to_tsvector('simple', coalesce(${items.itemNumber}, '') || ' ' || coalesce(${items.name}, ''))
    @@ to_tsquery('simple', ${words.map(wordQuery).join(' & ')})`
}

/**
 * One typed word as a tsquery, in every spelling PostgreSQL may have indexed
 * it under.
 *
 * The word goes in quoted, so PostgreSQL splits it exactly as it split the
 * stored text: `AB.100/2` stays whole on both sides. Its splitting then hides
 * three things from a plain prefix match, and each gets a spelling of its own:
 *
 * - A hyphen before a number is read as a minus sign, so `PUC-1510` holds
 *   `-1510` and not `1510`.
 * - Unless letters follow the number: `AN960-10L` holds `10L`, while the
 *   `AN960-10` typed on the way there asks for `-10`.
 * - `M5×16` is indexed as two words and `M5x16` as one.
 */
function wordQuery(word: string): string {
  const spellings = [startsWith(word)]

  if (/^\d/.test(word)) spellings.push(startsWith(`-${word}`))
  if (word.includes('-')) spellings.push(startsWith(word.replaceAll('-', ' ')))

  const sides = word.split(/(?<=\d)x(?=\d)/i)
  const last = sides.pop()
  if (last !== undefined && sides.length > 0) {
    // Only the last side is a prefix: `M5x16` is not `M50×160`.
    const size = [...sides.map(quote), startsWith(last)]
    spellings.push(size.join(' <-> '), size.join(` <-> 'x' <-> `))
  }

  return `(${spellings.join(' | ')})`
}

function startsWith(text: string): string {
  return `${quote(text)}:*`
}

/** Text as a quoted tsquery operand, where no character is an operator. */
function quote(text: string): string {
  return `'${text.replace(/['\\]/g, (char) => char + char)}'`
}
