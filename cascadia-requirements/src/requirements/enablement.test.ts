// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What switching this module off means. Security gate: a deployment that
 * asked for the module to be off must not serve its item types, and switching
 * off another module must not take this one with it.
 *
 * Run: npx vitest run cascadia-requirements/src/requirements/enablement.test.ts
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
  moduleOfItemType,
  moduleOfWebPath,
} from '@cascadia/commons/modules/feature-modules'
import { REQUIREMENTS_MODULE } from './definitions'
import {
  DISABLED_MODULES_ENV,
  assertItemTypeEnabled,
  assertModuleConfiguration,
  disabledModuleErrorForPath,
  enabledModules,
  isItemTypeEnabled,
  setDisabledModulesForTesting,
} from '@/modules/enablement'
import { AppError, ErrorCode } from '@/errors'
import { getTypeHandler } from '@/items/type-handlers'

const OWN_TYPES = ['Requirement', 'TestPlan', 'TestCase']

afterEach(() => {
  setDisabledModulesForTesting(null)
  delete process.env[DISABLED_MODULES_ENV]
})

describe('requirements as a module package', () => {
  it('owns its three item types and their pages', () => {
    for (const type of OWN_TYPES) {
      expect(moduleOfItemType(type)).toBe(REQUIREMENTS_MODULE)
      const detailPath = ITEM_TYPE_DEFINITIONS[type]?.detailPath
      expect(detailPath).toBeDefined()
      expect(moduleOfWebPath(`${detailPath}/abc`)).toBe(REQUIREMENTS_MODULE)
    }
    const viewOnly = Object.values(ROLE_DEFINITIONS).find(
      (role) => role.name === 'View Only',
    )
    expect(viewOnly).toBeDefined()
    const granted = roleToDbFormat(viewOnly!)
    for (const resource of [
      'requirements',
      'test_plans',
      'test_cases',
    ] as const) {
      expect(hasPermission(granted, resource, 'read')).toBe(true)
      expect(hasPermission(granted, resource, 'update')).toBe(false)
    }
  })

  it('declares no API paths for the server to refuse', () => {
    // Its routes are mounted only where the deployment runs it, so a
    // switched-off module answers 404 from the router, not FEATURE_DISABLED
    // from the gate — and the gate must not claim a core path on its behalf.
    for (const path of [
      '/api/v1/requirements',
      '/api/v1/test-plans/abc',
      '/api/v1/designs/abc/rtm',
      '/api/v1/physical-parts/abc/evidence',
    ]) {
      expect(moduleOfApiPath(path)).not.toBe(REQUIREMENTS_MODULE)
    }
    setDisabledModulesForTesting([REQUIREMENTS_MODULE])
    expect(disabledModuleErrorForPath('/api/v1/physical-parts/abc')).toBeNull()
    expect(disabledModuleErrorForPath('/api/v1/designs/abc')).toBeNull()
  })

  it('is refused when switched off, and survives MES being switched off', () => {
    process.env[DISABLED_MODULES_ENV] = ' MES '
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(enabledModules()).toEqual([REQUIREMENTS_MODULE])
    for (const type of OWN_TYPES) {
      expect(() => assertItemTypeEnabled(type)).not.toThrow()
    }
    // The evidence endpoint hangs off a manufacturing resource: without MES
    // there is no physical part to evidence.
    expect(
      disabledModuleErrorForPath('/api/v1/physical-parts/abc/evidence')?.code,
    ).toBe(ErrorCode.FEATURE_DISABLED)

    process.env[DISABLED_MODULES_ENV] = REQUIREMENTS_MODULE
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(enabledModules()).toEqual(['mes'])
    for (const type of OWN_TYPES) {
      expect(isItemTypeEnabled(type)).toBe(false)
      expect(() => assertItemTypeEnabled(type)).toThrow(AppError)
    }
    expect(isItemTypeEnabled('Part')).toBe(true)
  })

  it('keeps its data layer when switched off', () => {
    // Off hides the module; it does not forget how to hold its rows. A change
    // order carrying a requirement created earlier still has to release it.
    setDisabledModulesForTesting([REQUIREMENTS_MODULE])
    for (const type of OWN_TYPES) {
      expect(getTypeHandler(type)).toBeDefined()
    }
  })
})
