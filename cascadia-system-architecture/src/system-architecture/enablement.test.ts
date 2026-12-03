// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What switching this module off means, and what it may not be left on
 * without. Security gate: a deployment that asked for the module to be off
 * must not serve its item types, and one whose setting cannot be honoured
 * must not boot.
 *
 * Run: npx vitest run cascadia-system-architecture/src/system-architecture/enablement.test.ts
 */

import { afterEach, describe, expect, it } from 'vitest'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  ROLE_DEFINITIONS,
  hasPermission,
  roleToDbFormat,
} from '@cascadia/commons/auth/permissions'
import {
  moduleOfItemType,
  moduleOfWebPath,
} from '@cascadia/commons/modules/feature-modules'
import { SYSTEM_ARCHITECTURE_MODULE } from './definitions'
import {
  DISABLED_MODULES_ENV,
  assertItemTypeEnabled,
  assertModuleConfiguration,
  enabledModules,
  isItemTypeEnabled,
  setDisabledModulesForTesting,
} from '@/modules/enablement'
import { AppError } from '@/errors'
import { getTypeHandler } from '@/items/type-handlers'

afterEach(() => {
  setDisabledModulesForTesting(null)
  delete process.env[DISABLED_MODULES_ENV]
})

describe('system architecture as a module package', () => {
  it('owns its two item types and their pages', () => {
    expect(moduleOfItemType('SystemElement')).toBe(SYSTEM_ARCHITECTURE_MODULE)
    expect(moduleOfItemType('Interface')).toBe(SYSTEM_ARCHITECTURE_MODULE)
    expect(moduleOfWebPath('/system-elements/abc')).toBe(
      SYSTEM_ARCHITECTURE_MODULE,
    )
    expect(ITEM_TYPE_DEFINITIONS.SystemElement).toBeDefined()
    const viewOnly = Object.values(ROLE_DEFINITIONS).find(
      (role) => role.name === 'View Only',
    )
    expect(viewOnly).toBeDefined()
    const granted = roleToDbFormat(viewOnly!)
    expect(hasPermission(granted, 'system_elements', 'read')).toBe(true)
    expect(hasPermission(granted, 'system_elements', 'update')).toBe(false)
  })

  it('runs requirements without it, and not the reverse', () => {
    process.env[DISABLED_MODULES_ENV] = SYSTEM_ARCHITECTURE_MODULE
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(isItemTypeEnabled('Requirement')).toBe(true)
    expect(isItemTypeEnabled('SystemElement')).toBe(false)
    expect(() => assertItemTypeEnabled('Interface')).toThrow(AppError)

    // It allocates requirements; it cannot be left on without them.
    process.env[DISABLED_MODULES_ENV] = 'requirements'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).toThrow()

    process.env[DISABLED_MODULES_ENV] =
      `requirements,${SYSTEM_ARCHITECTURE_MODULE}`
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(enabledModules()).toEqual(['mes'])
  })

  it('keeps its data layer when switched off', () => {
    // Off hides the module; it does not forget how to hold its rows. A change
    // order carrying an element created earlier still has to release it.
    setDisabledModulesForTesting([SYSTEM_ARCHITECTURE_MODULE])
    expect(getTypeHandler('SystemElement')).toBeDefined()
    expect(getTypeHandler('Interface')).toBeDefined()
  })
})
