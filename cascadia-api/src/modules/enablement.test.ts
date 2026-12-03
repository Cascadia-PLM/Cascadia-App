// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The module switch, as core has it: with no module package at all. Security
 * gate — a deployment that asked for a module to be off must not be served
 * it, and a typo in that request must not read as "nothing disabled".
 *
 * Core declares no feature module of its own, so this suite defines a fixture
 * one to drive the gate. What each real module owns, and what switching it
 * off means, is pinned by that module's own `enablement.test.ts`.
 *
 * Run: npx vitest run cascadia-api/src/modules/enablement.test.ts
 */

import { afterEach, describe, expect, it } from 'vitest'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  defineFeatureModule,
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
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'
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

// A module only this file knows. Its id is not a `FeatureModuleId` — those
// arrive by declaration merging from a module package — hence the cast.
const FIXTURE_MODULE = 'fixture-module' as FeatureModuleId
const FIXTURE_TYPE = 'EnablementFixtureType'
defineFeatureModule({
  id: FIXTURE_MODULE,
  label: 'Fixture',
  description: 'A feature module that exists only in this suite.',
  itemTypes: [FIXTURE_TYPE],
  apiPrefixes: ['/fixtures'],
  apiPatterns: [/^\/parts\/[^/]+\/fixtures$/],
  webPrefixes: ['/fixtures'],
  eventTypePrefixes: [],
  threadDomains: [],
  requires: [],
})

afterEach(() => {
  setDisabledModulesForTesting(null)
  delete process.env[DISABLED_MODULES_ENV]
})

describe('feature module declaration', () => {
  it('leaves every item type core registers to core', () => {
    // No module package is loaded here, so the only module is the fixture and
    // every registered type is core's. A type added to core later has to be
    // listed above deliberately.
    expect(featureModuleIds()).toEqual([FIXTURE_MODULE])
    const owned = featureModules().flatMap((mod) => mod.itemTypes)
    expect(new Set(owned).size).toBe(owned.length)
    for (const type of CORE_TYPES) {
      expect(moduleOfItemType(type)).toBeNull()
    }
    expect(
      Object.keys(ITEM_TYPE_DEFINITIONS)
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- core's type-check sees no module id, so the return type is `null` here; at run time the fixture module's id is a possible answer
        .filter((type) => moduleOfItemType(type) === null)
        .sort(),
    ).toEqual([...CORE_TYPES].sort())
  })

  it('matches on segment boundaries and leaves core paths alone', () => {
    expect(moduleOfApiPath('/api/v1/parts')).toBeNull()
    expect(moduleOfApiPath('/api/v1/parts/abc')).toBeNull()
    expect(moduleOfApiPath('/api/v1/designs/abc/structure')).toBeNull()
    expect(moduleOfApiPath('/api/v1/manufacturer-parts')).toBeNull()
    expect(moduleOfApiPath('/api/v1/fixtures')).toBe(FIXTURE_MODULE)
    expect(moduleOfApiPath('/api/v1/fixtures/abc/history')).toBe(FIXTURE_MODULE)
    expect(moduleOfWebPath('/fixtures/abc')).toBe(FIXTURE_MODULE)
    // A core resource that merely starts with a module's prefix.
    expect(moduleOfApiPath('/api/v1/fixtures-archive')).toBeNull()
    expect(moduleOfWebPath('/fixtures-archive')).toBeNull()
    // Module endpoints hosted under core resources.
    expect(moduleOfApiPath('/api/v1/parts/abc/fixtures')).toBe(FIXTURE_MODULE)
    expect(moduleOfApiPath('/api/mcp')).toBeNull()
  })
})

describe('module enablement', () => {
  it('runs every module when nothing is configured', () => {
    expect(enabledModules()).toEqual(featureModuleIds())
    expect(disabledModuleErrorForPath('/api/v1/fixtures')).toBeNull()
    expect(isItemTypeEnabled(FIXTURE_TYPE)).toBe(true)
  })

  it('refuses a disabled module and nothing else', () => {
    // Whitespace and case are forgiven; an unknown name is not (below).
    process.env[DISABLED_MODULES_ENV] = ' Fixture-Module '
    setDisabledModulesForTesting(null)

    expect(() => assertModuleConfiguration()).not.toThrow()
    expect(enabledModules()).toEqual([])

    const error = disabledModuleErrorForPath('/api/v1/fixtures/abc')
    expect(error).toBeInstanceOf(AppError)
    expect(error?.code).toBe(ErrorCode.FEATURE_DISABLED)

    expect(disabledModuleErrorForPath('/api/v1/parts')).toBeNull()
    // A sub-resource of a refused resource is refused with it, and so is the
    // module's endpoint under a core one.
    expect(
      disabledModuleErrorForPath('/api/v1/fixtures/abc/evidence')?.code,
    ).toBe(ErrorCode.FEATURE_DISABLED)
    expect(disabledModuleErrorForPath('/api/v1/parts/abc/fixtures')?.code).toBe(
      ErrorCode.FEATURE_DISABLED,
    )

    expect(isItemTypeEnabled(FIXTURE_TYPE)).toBe(false)
    expect(() => assertItemTypeEnabled(FIXTURE_TYPE)).toThrow(AppError)
    for (const type of CORE_TYPES) {
      expect(() => assertItemTypeEnabled(type)).not.toThrow()
    }

    setDisabledModulesForTesting([])
    expect(disabledModuleErrorForPath('/api/v1/fixtures/abc')).toBeNull()
  })

  it('stops on a module name it does not know', () => {
    process.env[DISABLED_MODULES_ENV] = `${FIXTURE_MODULE},no-such-module`
    setDisabledModulesForTesting(null)
    expect(() => assertModuleConfiguration()).toThrow()
  })
})
