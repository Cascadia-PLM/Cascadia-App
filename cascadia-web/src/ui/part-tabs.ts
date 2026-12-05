// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ComponentType } from 'react'
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'

/**
 * Tabs a module package adds to the part page.
 *
 * The part page's counterpart of `design-tabs.ts`, and a registry rather than
 * a slot for the same reason: a tab is a trigger, a panel and a value the URL
 * names. Core's own tabs stay written out in `PartDetail`; these render after
 * Sources, before History, and only for a part that exists — a part being
 * created has nothing to hang them on.
 */
export interface PartTabProps {
  /** The part version on screen. */
  partId: string
  onError: (error: Error) => void
}

export interface PartTabDef {
  /** What the URL calls the tab (`?tab=work-instructions`). Unique. */
  value: string
  label: string
  /** Tabs render in ascending order; ties keep registration order. */
  order: number
  /** The feature module the tab belongs to: left out when that is off. */
  module?: FeatureModuleId
  component: ComponentType<PartTabProps>
}

const tabs = new Map<string, PartTabDef>()

/** Add a tab. Throws on a value already taken: a link could only reach one. */
export function registerPartTab(tab: PartTabDef): void {
  if (tabs.has(tab.value)) {
    throw new Error(`Part tab "${tab.value}" is already registered`)
  }
  tabs.set(tab.value, tab)
}

/** Every registered tab, ordered. The caller filters by enabled module. */
export function getPartTabs(): Array<PartTabDef> {
  return [...tabs.values()].sort((a, b) => a.order - b.order)
}

/** Drop everything. Tests only. */
export function clearPartTabs(): void {
  tabs.clear()
}
