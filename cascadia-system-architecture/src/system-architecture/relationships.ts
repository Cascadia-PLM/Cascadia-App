// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The architecture edge types, named so the services import a constant rather
 * than spell a string. Their catalog entries are registered in
 * `definitions.ts`.
 *
 * `DECOMPOSES` is the tree — a structural edge, guarded on its source like
 * `BOM`, and one the relationship service refuses a cycle of. `REALIZED_BY`
 * is the hop from the logical element to the item that implements it.
 * `CONNECTS` attaches an interface item to an element, at the port its
 * metadata names — one end of a line in the block diagram.
 */
export const DECOMPOSES_RELATIONSHIP = 'DECOMPOSES' // SystemElement → SystemElement
export const REALIZED_BY_RELATIONSHIP = 'REALIZED_BY' // SystemElement → Part/Software
export const CONNECTS_RELATIONSHIP = 'CONNECTS' // Interface → SystemElement
