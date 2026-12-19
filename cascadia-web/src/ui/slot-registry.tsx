// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Fragment } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Make } from '@cascadia/commons/types/variants'

/**
 * Named places in core's UI where a module may render something.
 *
 * **Whoever renders the slot owns its contract.** An extension point is a deliberate design
 * decision about where the UI can be extended and what data is available
 * there — not something a module invents by widening a type. So the names and
 * their props are declared here, and modules supply components that satisfy
 * them. That direction also keeps the props honest: core can only offer what it
 * actually has in scope at the render site.
 *
 * A module package whose own pages have such a place declares it the same
 * way, by declaration merging on `SlotProps` from the file that renders it:
 *
 *   declare module '@/ui/slot-registry' {
 *     interface SlotProps { 'my-page-sections': { id: string } }
 *   }
 *
 * A slot with nothing registered renders nothing, which is what lets core's
 * components run unchanged with every optional package absent.
 *
 * This is for **presentational** extension. When a module also needs to feed
 * state back — gate a submit button, add fields to a request — use a purpose-
 * built registry instead; `approval-form-registry.tsx` is the worked example.
 */
export interface SlotProps {
  /**
   * Extra sections at the foot of the admin AI settings page. Takes no props:
   * a module contributing here brings its own heading and copy, because core
   * has no basis for describing a feature it does not ship.
   */
  'admin-ai-settings-sections': Record<string, never>
  /**
   * Extra sections on the admin console's landing page, below the built-in
   * cards and above the version block. Takes no props, for the same reason as
   * the AI settings slot: a module contributing here brings its own heading
   * and copy, because core has no basis for describing a feature it does not
   * ship — or for naming the permission that feature happens to gate on.
   */
  'admin-settings-sections': Record<string, never>
  /**
   * Extra entries in the sidebar's Designs section, below My Workspaces.
   *
   * A module that contributes whole routes has to contribute the way in as
   * well: core cannot link to a route it does not have, and a `NavSubItem`
   * whose `to` matches nothing falls through to `/designs/$id` and asks the
   * API for a design named after the path segment. Contributions render
   * `NavSubItem` themselves — the sidebar's own children are the shape to
   * follow — and are passed the click handler that closes the sidebar on
   * mobile.
   */
  'designs-nav-items': { onNavClick: () => void }
  /**
   * Extra actions in the part page's "More actions" menu, above Delete.
   * Rendered only when viewing an existing part, never while creating one.
   * A contribution renders each action as a `MoreActionsItem` (from
   * `@/components/layout`) and owns its state and any dialog it opens: the
   * contribution itself is mounted beside the menu and stays mounted while
   * the menu is closed, so a dialog rendered next to the item survives the
   * click that opened it. It does not render a trigger of its own.
   */
  'part-detail-actions': { part: Part }
  /**
   * Per-row actions in a file list, left of the built-in preview and download
   * buttons. Declared structurally rather than as the `FileRecord` the list
   * uses, so this module does not have to import a component to describe its
   * own contract — and so the offer stays limited to what a contribution
   * plausibly needs.
   */
  'file-row-actions': {
    file: {
      id: string
      originalFileName: string
      isLatestVersion: boolean
    }
  }
  /**
   * Extra actions in the design page header, left of Edit. Shown while the
   * page is not being edited. Declared structurally, as the file slot is. A
   * contribution owns its trigger and whatever it opens, and decides for
   * itself which kinds of design it applies to. `isHistoricalView` is true
   * while the page shows a tag or a commit rather than a branch head; core's
   * own actions are disabled then, and one that writes should follow.
   */
  'design-header-actions': {
    design: { id: string; code: string; name: string; designType: string }
    isHistoricalView: boolean
  }
  /**
   * Banners between the design page's header and its details section, for a
   * module that has something to say about the design as a whole.
   */
  'design-page-banners': {
    design: { id: string; designType: string }
    isHistoricalView: boolean
  }
  /**
   * Extra actions under the part configurator, right of Save as execution:
   * something to do with the configuration currently picked. `valid` is the
   * server's verdict on the selections, and false until it has answered.
   * `design` is absent until the part's design has loaded.
   */
  'part-configuration-actions': {
    part: { id: string; itemNumber: string }
    design?: { id: string; code: string; name: string }
    selections: Record<string, string>
    makes: Array<Make>
    valid: boolean
  }
  /**
   * Extra panels at the foot of the part page's Relationships tab, below the
   * relationships panel. `isEditing` is the page's edit mode — the one that
   * holds the checkout lock — so a contribution that writes structure follows
   * the same click-Edit policy the built-in panel does.
   */
  'part-relationship-panels': {
    part: Part
    branchId?: string
    isEditing: boolean
  }
  /**
   * Extra cards on the program page's overview, between the details card and
   * the 3D viewer.
   */
  'program-overview-sections': { programId: string }
}

export type SlotName = keyof SlotProps

/**
 * Heterogeneous by nature: one map holds components for every slot, each with
 * different props. The `any` is contained to this line and re-narrowed by the
 * generic signatures of `registerSlot` and `Slot`, which are what callers
 * actually touch — neither can be called with mismatched props.
 */
type AnySlotComponent = ComponentType<any>

const registry = new Map<SlotName, Array<AnySlotComponent>>()

/**
 * Contribute a component to a slot. Called from a composition root.
 *
 * Deliberately additive, unlike the name-keyed registries (`JobTypeRegistry`,
 * `ApprovalRegistry`, `ReleaseHookRegistry`) which throw on
 * a duplicate. A slot is a *list* of contributions rendered in registration
 * order — several modules decorating one extension point is the contract, not
 * a collision, so there is nothing here that could conflict.
 */
export function registerSlot<TName extends SlotName>(
  name: TName,
  component: ComponentType<SlotProps[TName]>,
): void {
  const existing = registry.get(name)
  if (existing) {
    existing.push(component)
  } else {
    registry.set(name, [component])
  }
}

/** Names with at least one contribution, for debugging and tests. */
export function registeredSlots(): Array<SlotName> {
  return [...registry.keys()]
}

/** Drop every contribution. Tests only. */
export function clearSlots(): void {
  registry.clear()
}

/**
 * Render whatever is registered for `name`, or nothing.
 *
 * Contributions render as real components, not called as functions, so each one
 * gets its own hook scope and may use `useQuery` and friends freely.
 */
export function Slot<TName extends SlotName>({
  name,
  props,
}: {
  name: TName
  props: SlotProps[TName]
}): ReactNode {
  const components = registry.get(name)
  if (!components || components.length === 0) return null

  return components.map((Component, index) => (
    <Fragment key={index}>
      <Component {...props} />
    </Fragment>
  ))
}
