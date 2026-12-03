// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { afterEach, describe, expect, it } from 'vitest'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  featureModuleIds,
  featureModules,
  moduleOfApiPath,
  moduleOfItemType,
  moduleOfWebPath,
} from '@cascadia/commons/modules/feature-modules'
import {
  DISABLED_MODULES_ENV,
  assertItemTypeEnabled,
  assertModuleConfiguration,
  disabledModuleErrorForPath,
  enabledModules,
  isItemTypeEnabled,
  setDisabledModulesForTesting,
} from './enablement'
import { AppError, ErrorCode } from '@/errors'

/** The item types that must stay available whatever is switched off. */
const CORE_TYPES = [
  'Part',
  'Document',
  'ChangeOrder',
  'Software',
  'Issue',
  'Task',
]

afterEach(() => {
  setDisabledModulesForTesting(null)
  delete process.env[DISABLED_MODULES_ENV]
})

describe('feature module declaration', () => {
  it('assigns every registered item type to core or to exactly one module', () => {
    const owned = featureModules().flatMap((mod) => mod.itemTypes)
    expect(new Set(owned).size).toBe(owned.length)
    for (const type of owned) {
      expect(ITEM_TYPE_DEFINITIONS[type]).toBeDefined()
    }
    for (const type of CORE_TYPES) {
      expect(moduleOfItemType(type)).toBeNull()
    }
    // Nothing is left unclassified: a type added later has to be put on one
    // side of the line deliberately.
    expect(
      Object.keys(ITEM_TYPE_DEFINITIONS)
        .filter((type) => moduleOfItemType(type) === null)
        .sort(),
    ).toEqual([...CORE_TYPES].sort())
  })

  it("gates each module type's own pages and API resource", () => {
    for (const { id, itemTypes } of featureModules()) {
      for (const type of itemTypes) {
        const detailPath = ITEM_TYPE_DEFINITIONS[type]?.detailPath
        expect(detailPath).toBeDefined()
        expect(moduleOfWebPath(`${detailPath}/abc`)).toBe(id)
        expect(moduleOfApiPath(`/api/v1${detailPath}`)).toBe(id)
        expect(moduleOfApiPath(`/api/v1${detailPath}/abc/history`)).toBe(id)
      }
    }
  })

  it('matches on segment boundaries and leaves core paths alone', () => {
    expect(moduleOfApiPath('/api/v1/parts')).toBeNull()
    expect(moduleOfApiPath('/api/v1/parts/abc')).toBeNull()
    expect(moduleOfApiPath('/api/v1/designs/abc/structure')).toBeNull()
    expect(moduleOfApiPath('/api/v1/manufacturer-parts')).toBeNull()
    // A core resource that merely starts with a module's prefix.
    expect(moduleOfApiPath('/api/v1/toolsets')).toBeNull()
    expect(moduleOfWebPath('/toolsets')).toBeNull()
    // Module endpoints hosted under core resources.
    expect(moduleOfApiPath('/api/v1/parts/abc/work-instructions')).toBe('mes')
    expect(moduleOfApiPath('/api/mcp')).toBeNull()
  })
})

describe('module enablement', () => {
  it('runs every module when nothing is configured', () => {
    expect(enabledModules()).toEqual(featureModuleIds())
    expect(disabledModuleErrorForPath('/api/v1/work-orders')).toBeNull()
    expect(isItemTypeEnabled('WorkOrder')).toBe(true)
  })

  it('refuses a disabled module and nothing else', () => {
    process.env[DISABLED_MODULES_ENV] = ' MES '
    setDisabledModulesForTesting(null)

    // Core's own suite runs with no module package, so MES is the only
    // feature module there is to switch.
    expect(enabledModules()).toEqual([])

    const error = disabledModuleErrorForPath('/api/v1/work-orders/abc')
    expect(error).toBeInstanceOf(AppError)
    expect(error?.code).toBe(ErrorCode.FEATURE_DISABLED)

    expect(disabledModuleErrorForPath('/api/v1/parts')).toBeNull()
    // A sub-resource of a refused resource is refused with it.
    expect(
      disabledModuleErrorForPath('/api/v1/physical-parts/abc/evidence')?.code,
    ).toBe(ErrorCode.FEATURE_DISABLED)

    expect(isItemTypeEnabled('WorkOrder')).toBe(false)
    expect(() => assertItemTypeEnabled('Tool')).toThrow(AppError)
    for (const type of CORE_TYPES) {
      expect(() => assertItemTypeEnabled(type)).not.toThrow()
    }

    setDisabledModulesForTesting([])
    expect(disabledModuleErrorForPath('/api/v1/physical-parts/abc')).toBeNull()
  })

  it('stops on a module name it does not know', () => {
    process.env[DISABLED_MODULES_ENV] = 'mes,sysarch'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).toThrow()
  })
})
