// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ComponentType } from 'react'
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'
import type { VersionContext } from '@/hooks/useVersionContext'

/**
 * Tabs a module package adds to the design page.
 *
 * A registry of its own rather than a slot: a tab is two things rendered in
 * two places — the trigger in the tab bar and the panel beneath it — plus a
 * value the URL names, and the page has to know all three to decide whether
 * a link to `?tab=architecture` lands anywhere. Core's own tabs stay written
 * out in the route; these render after them, before Graph.
 *
 * Only the standard design layout shows them. A family or a library design
 * has its own, shorter tab bar.
 */
export interface DesignTabProps {
  designId: string
  designCode: string
  programId: string | null
  versionContext: VersionContext
  isHistoricalView: boolean
}

export interface DesignTabDef {
  /** What the URL calls the tab (`?tab=architecture`). Unique. */
  value: string
  label: string
  /** Tabs render in ascending order; ties keep registration order. */
  order: number
  /** The feature module the tab belongs to: left out when that is off. */
  module?: FeatureModuleId
  component: ComponentType<DesignTabProps>
}

const tabs = new Map<string, DesignTabDef>()

/** Add a tab. Throws on a value already taken: a link could only reach one. */
export function registerDesignTab(tab: DesignTabDef): void {
  if (tabs.has(tab.value)) {
    throw new Error(`Design tab "${tab.value}" is already registered`)
  }
  tabs.set(tab.value, tab)
}

/** Every registered tab, ordered. The caller filters by enabled module. */
export function getDesignTabs(): Array<DesignTabDef> {
  return [...tabs.values()].sort((a, b) => a.order - b.order)
}

/** Drop everything. Tests only. */
export function clearDesignTabs(): void {
  tabs.clear()
}
