// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What switching this module off means. Security gate: a deployment that
 * asked for the module to be off must not serve its item types, and its old
 * name must not be read as a way to ask.
 *
 * Run: npx vitest run cascadia-manufacturing/src/manufacturing/enablement.test.ts
 */

import { afterEach, describe, expect, it } from 'vitest'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  ROLE_DEFINITIONS,
  hasPermission,
  roleToDbFormat,
} from '@cascadia/commons/auth/permissions'
import {
  moduleOfApiPath,
  moduleOfDesignType,
  moduleOfItemType,
  moduleOfWebPath,
} from '@cascadia/commons/modules/feature-modules'
import { MANUFACTURING_MODULE } from './definitions'
import {
  DISABLED_MODULES_ENV,
  assertItemTypeEnabled,
  assertModuleConfiguration,
  disabledModuleErrorForPath,
  enabledModules,
  isItemTypeEnabled,
  setDisabledModulesForTesting,
} from '@/modules/enablement'
import { AppError } from '@/errors'
import { getTypeHandler } from '@/items/type-handlers'

const OWN_TYPES = ['WorkInstruction', 'WorkOrder', 'PhysicalPart', 'Tool']

afterEach(() => {
  setDisabledModulesForTesting(null)
  delete process.env[DISABLED_MODULES_ENV]
})

describe('manufacturing as a module package', () => {
  it('owns its four item types, their pages and the Manufacturing design type', () => {
    expect(MANUFACTURING_MODULE).toBe('manufacturing')
    for (const type of OWN_TYPES) {
      expect(moduleOfItemType(type)).toBe(MANUFACTURING_MODULE)
      const detailPath = ITEM_TYPE_DEFINITIONS[type]?.detailPath
      expect(detailPath).toBeDefined()
      expect(moduleOfWebPath(`${detailPath}/abc`)).toBe(MANUFACTURING_MODULE)
    }
    expect(moduleOfDesignType('Manufacturing')).toBe(MANUFACTURING_MODULE)
    expect(moduleOfDesignType('Engineering')).toBeNull()
    // A core page that merely starts with one of its prefixes.
    expect(moduleOfWebPath('/toolsets')).toBeNull()

    const viewOnly = Object.values(ROLE_DEFINITIONS).find(
      (role) => role.name === 'View Only',
    )
    expect(viewOnly).toBeDefined()
    const granted = roleToDbFormat(viewOnly!)
    for (const resource of [
      'tools',
      'work_instructions',
      'work_orders',
      'physical_parts',
    ] as const) {
      expect(hasPermission(granted, resource, 'read')).toBe(true)
      expect(hasPermission(granted, resource, 'delete')).toBe(false)
    }
  })

  it('declares no API paths for the server to refuse', () => {
    // Its routes are mounted only where the deployment runs it, so a
    // switched-off module answers 404 from the router, not FEATURE_DISABLED
    // from the gate — and the gate must not claim a core path on its behalf.
    for (const path of [
      '/api/v1/work-orders',
      '/api/v1/physical-parts/abc',
      '/api/v1/tools',
      '/api/v1/parts/abc/work-instructions',
      '/api/v1/toolsets',
      '/api/v1/manufacturer-parts',
    ]) {
      expect(moduleOfApiPath(path)).toBeNull()
    }
    setDisabledModulesForTesting([MANUFACTURING_MODULE])
    expect(disabledModuleErrorForPath('/api/v1/work-orders/abc')).toBeNull()
    expect(disabledModuleErrorForPath('/api/v1/parts/abc')).toBeNull()
  })

  it('is refused when switched off, and leaves core alone', () => {
    process.env[DISABLED_MODULES_ENV] = ' Manufacturing '
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(enabledModules()).toEqual([])
    for (const type of OWN_TYPES) {
      expect(isItemTypeEnabled(type)).toBe(false)
      expect(() => assertItemTypeEnabled(type)).toThrow(AppError)
    }
    for (const type of ['Part', 'Document', 'ChangeOrder', 'Task']) {
      expect(() => assertItemTypeEnabled(type)).not.toThrow()
    }

    setDisabledModulesForTesting([])
    expect(enabledModules()).toEqual([MANUFACTURING_MODULE])
    expect(isItemTypeEnabled('WorkOrder')).toBe(true)
  })

  it('does not answer to its old name', () => {
    // The module was a flag called `mes` while it lived in core. A deployment
    // still naming it is asking for something that no longer exists, and has
    // to be told so rather than started with Manufacturing on.
    process.env[DISABLED_MODULES_ENV] = 'mes'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).toThrow()
  })

  it('keeps its data layer when switched off', () => {
    // Off hides the module; it does not forget how to hold its rows. A change
    // order carrying a work instruction created earlier still has to release
    // it.
    setDisabledModulesForTesting([MANUFACTURING_MODULE])
    for (const type of OWN_TYPES) {
      expect(getTypeHandler(type)).toBeDefined()
    }
  })
})
