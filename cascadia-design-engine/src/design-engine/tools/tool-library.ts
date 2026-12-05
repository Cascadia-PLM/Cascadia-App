// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The shop's equipment, as the Toolset Establishment stage asks for it.
 *
 * Tools are items of the manufacturing module, and this package does not
 * import that one. It declares what it needs to ask — search the library,
 * fetch one tool — and the composition root
 * (`cascadia-app/src/modules.server.ts`) hands it the answer. With nothing
 * registered the stage still runs: the assistant asks the user what they
 * have and records it as ad-hoc tools.
 */

/** One tool of the library, as the stage's tools describe it to the model. */
export type LibraryTool = {
  id: string
  itemNumber: string
  name: string | null
  state?: string | null
  toolType: string | null
  toolSubtype: string | null
  manufacturer?: string | null
  model?: string | null
  capabilities?: unknown
  location?: string | null
  notes?: string | null
}

export interface ToolLibraryQuery {
  /** Any one word matching any searched column is a hit. */
  words: Array<string>
  toolType?: string
  toolSubtype?: string
  /** Rows to return; `total` still counts every match. */
  limit: number
}

export interface ToolLibraryResult {
  /** In-service tools that matched, up to the limit. */
  tools: Array<LibraryTool>
  /** Every in-service match, not just the rows returned. */
  total: number
  /**
   * Set only when nothing in service matched: tools that match but have not
   * left their initial state, so the assistant can ask about them rather
   * than deny they exist.
   */
  notInService?: Array<LibraryTool>
}

export interface ToolLibrary {
  search: (query: ToolLibraryQuery) => Promise<ToolLibraryResult>
  get: (toolItemId: string) => Promise<LibraryTool | null | undefined>
}

let library: ToolLibrary | undefined

/** Supply the tool library. Called from a composition root. */
export function registerToolLibrary(provider: ToolLibrary): void {
  library = provider
}

/** The registered library, when the deployment has one. */
export function toolLibrary(): ToolLibrary | undefined {
  return library
}
