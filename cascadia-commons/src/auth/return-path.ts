// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A path on this site to go to after signing in, or `/` for anything else.
 *
 * The value rides in the login page's address, so anyone can write one: a link
 * to the real login page that lands on somebody else's site afterwards is the
 * classic way to phish a person who checked the address bar. `//host` and
 * `/\host` are the spellings a browser reads as another site, and it drops
 * tabs and newlines before looking, so those are refused rather than trimmed.
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !/^\/(?![/\\])/.test(value)) return '/'
  // eslint-disable-next-line no-control-regex -- control characters are the point
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return '/'
  return value
}
