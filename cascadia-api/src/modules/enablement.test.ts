// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { afterEach, describe, expect, it } from 'vitest'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  FEATURE_MODULES,
  FEATURE_MODULE_IDS,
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
    const owned = FEATURE_MODULE_IDS.flatMap(
      (id) => FEATURE_MODULES[id].itemTypes,
    )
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
    for (const id of FEATURE_MODULE_IDS) {
      for (const type of FEATURE_MODULES[id].itemTypes) {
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
    expect(moduleOfApiPath('/api/v1/designs/abc/rtm')).toBe('requirements')
    expect(moduleOfApiPath('/api/v1/designs/abc/architecture')).toBe(
      'system-architecture',
    )
    expect(moduleOfApiPath('/api/v1/parts/abc/work-instructions')).toBe('mes')
    expect(moduleOfApiPath('/api/mcp')).toBeNull()
  })
})

describe('module enablement', () => {
  it('runs every module when nothing is configured', () => {
    expect(enabledModules()).toEqual([...FEATURE_MODULE_IDS])
    expect(disabledModuleErrorForPath('/api/v1/work-orders')).toBeNull()
    expect(isItemTypeEnabled('Requirement')).toBe(true)
  })

  it('refuses a disabled module and nothing else', () => {
    process.env[DISABLED_MODULES_ENV] = ' MES '
    setDisabledModulesForTesting(null)

    expect(enabledModules()).toEqual(['requirements', 'system-architecture'])

    const error = disabledModuleErrorForPath('/api/v1/work-orders/abc')
    expect(error).toBeInstanceOf(AppError)
    expect(error?.code).toBe(ErrorCode.FEATURE_DISABLED)

    expect(disabledModuleErrorForPath('/api/v1/requirements')).toBeNull()
    expect(disabledModuleErrorForPath('/api/v1/parts')).toBeNull()
    // An endpoint where both modules meet is refused when either is off.
    expect(
      disabledModuleErrorForPath('/api/v1/physical-parts/abc/evidence')?.code,
    ).toBe(ErrorCode.FEATURE_DISABLED)

    expect(isItemTypeEnabled('WorkOrder')).toBe(false)
    expect(() => assertItemTypeEnabled('Tool')).toThrow(AppError)
    for (const type of CORE_TYPES) {
      expect(() => assertItemTypeEnabled(type)).not.toThrow()
    }
    expect(() => assertItemTypeEnabled('Requirement')).not.toThrow()

    setDisabledModulesForTesting(['requirements', 'system-architecture'])
    expect(disabledModuleErrorForPath('/api/v1/physical-parts/abc')).toBeNull()
    expect(
      disabledModuleErrorForPath('/api/v1/physical-parts/abc/evidence')?.code,
    ).toBe(ErrorCode.FEATURE_DISABLED)
  })

  it('runs requirements without system architecture, and not the reverse', () => {
    process.env[DISABLED_MODULES_ENV] = 'system-architecture'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(isItemTypeEnabled('Requirement')).toBe(true)
    expect(isItemTypeEnabled('TestCase')).toBe(true)
    expect(isItemTypeEnabled('SystemElement')).toBe(false)
    expect(disabledModuleErrorForPath('/api/v1/designs/abc/rtm')).toBeNull()
    expect(
      disabledModuleErrorForPath('/api/v1/designs/abc/architecture')?.code,
    ).toBe(ErrorCode.FEATURE_DISABLED)

    // System architecture allocates requirements; it cannot run without them.
    process.env[DISABLED_MODULES_ENV] = 'requirements'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).toThrow()

    process.env[DISABLED_MODULES_ENV] = 'requirements,system-architecture'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(enabledModules()).toEqual(['mes'])
  })

  it('stops on a module name it does not know', () => {
    process.env[DISABLED_MODULES_ENV] = 'mes,sysarch'
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).toThrow()
  })
})
