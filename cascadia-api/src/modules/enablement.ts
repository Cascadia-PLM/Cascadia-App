// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  enabledModulesFrom,
  featureModule,
  featureModuleIds,
  moduleDependencyViolations,
  moduleOfDesignType,
  moduleOfEventType,
  moduleOfItemType,
  modulesOfApiPath,
  parseDisabledModules,
} from '@cascadia/commons/modules/feature-modules'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'
import { AppError, ErrorCode } from '@/errors'

/**
 * Which feature modules this deployment runs, read from
 * `CASCADIA_DISABLED_MODULES`.
 *
 * **Per deployment, fixed at process start.** An environment variable rather
 * than a settings row, unlike extension enablement, because the two answer
 * different questions: an extension is switched off to stop a misbehaving
 * handler without a redeploy; a module is part of what the install *is*, and
 * every process of it — app replicas, the jobs worker — has to agree. A row
 * read on a TTL would let two replicas disagree about whether an endpoint
 * exists for the length of the window.
 *
 * Everything is on unless named, so an install that sets nothing is unchanged.
 *
 * What "off" takes away is decided by the callers of this file, and the list
 * is short enough to state: the module's API (`moduleGate` in the server
 * entry), creating its item types (`ItemService.create`), its place in
 * cross-type listings (`ItemTypeRegistry.getAllTypes`), and what the browser
 * is told to offer (`/auth/session`). Reading existing data through core
 * surfaces — a relationship from a part to a requirement created earlier —
 * still works; the types stay registered for exactly that reason.
 */
export const DISABLED_MODULES_ENV = 'CASCADIA_DISABLED_MODULES'

let disabled: ReadonlyArray<FeatureModuleId> | null = null

function load(): ReadonlyArray<FeatureModuleId> {
  const parsed = parseDisabledModules(process.env[DISABLED_MODULES_ENV])
  if (parsed.unknown.length > 0) {
    // Refuse rather than ignore: the operator asked for something to be off,
    // and booting with it on is the one outcome they did not ask for.
    throw new Error(
      `${DISABLED_MODULES_ENV} names unknown module(s): ${parsed.unknown.join(', ')}. ` +
        `Known modules: ${featureModuleIds().join(', ')}.`,
    )
  }
  // A module left on without one it needs cannot run: refuse, and say which
  // way out there is, rather than switch something off the operator did not
  // name.
  const broken = moduleDependencyViolations(parsed.disabled)
  if (broken.length > 0) {
    const detail = broken
      .map(
        (v) =>
          `"${v.module}" needs "${v.requires}" — add "${v.module}" to the list, or leave "${v.requires}" on`,
      )
      .join('; ')
    throw new Error(`${DISABLED_MODULES_ENV} cannot be honoured: ${detail}.`)
  }
  return parsed.disabled
}

function disabledModules(): ReadonlyArray<FeatureModuleId> {
  disabled ??= load()
  return disabled
}

/**
 * Read and validate the setting now. Entry points call this before serving so
 * a bad value stops the boot instead of surfacing on the first request.
 */
export function assertModuleConfiguration(): void {
  disabledModules()
}

export function isModuleEnabled(id: FeatureModuleId): boolean {
  return !disabledModules().includes(id)
}

/** The enabled modules, in declaration order. What the browser is told. */
export function enabledModules(): Array<FeatureModuleId> {
  return enabledModulesFrom(disabledModules())
}

/** False only for a type owned by a module that is switched off. */
export function isItemTypeEnabled(itemType: string): boolean {
  return ownerError(moduleOfItemType(itemType)) === null
}

/** False only for an event type a switched-off module emits. */
export function isEventTypeEnabled(eventType: string): boolean {
  return ownerError(moduleOfEventType(eventType)) === null
}

/**
 * Whether items of this type can be created here: the type is defined at all
 * (a module package may simply not be part of this app) and its module, if it
 * has one, is on. For a caller that writes a type it does not own.
 */
export function isItemTypeAvailable(itemType: string): boolean {
  return itemType in ITEM_TYPE_DEFINITIONS && isItemTypeEnabled(itemType)
}

/** Every design type a switched-off module owns. */
export function disabledDesignTypes(): Array<string> {
  return disabledModules().flatMap((id) => [
    ...(featureModule(id).designTypes ?? []),
  ])
}

/** Refuse, with `FEATURE_DISABLED`, a design type a switched-off module owns. */
export function assertDesignTypeEnabled(designType: string): void {
  const error = ownerError(moduleOfDesignType(designType))
  if (error) throw error
}

/**
 * Item types owned by modules that are switched off, for listings to leave
 * out. Empty on a deployment that runs everything.
 *
 * For *presentation* only — a route listing what a design holds. Nothing that
 * computes over a design's items (release, clone, branch protection, conflict
 * detection) may filter with this: rows of a switched-off type are still data,
 * and a release that skipped them would corrupt the design they belong to.
 */
export function disabledItemTypes(): Array<string> {
  return disabledModules().flatMap((id) => [...featureModule(id).itemTypes])
}

function disabledError(id: FeatureModuleId): AppError {
  return new AppError(
    ErrorCode.FEATURE_DISABLED,
    `The ${featureModule(id).label} module is not enabled on this deployment.`,
    { context: { module: id } },
  )
}

/**
 * The error for something `owner` owns, or null when it is on offer: core's
 * (no owner) always is, a module's when the module is enabled. The one place
 * this is decided, because in core's own program no module is declared and
 * `FeatureModuleId` is `never` there — each caller's own test of an owner
 * would read as dead code.
 */
function ownerError(
  owner: FeatureModuleId | null | undefined,
): AppError | null {
  return owner == null || isModuleEnabled(owner) ? null : disabledError(owner)
}

/** Throw `FEATURE_DISABLED` unless the module is on. */
export function assertModuleEnabled(id: FeatureModuleId): void {
  if (!isModuleEnabled(id)) throw disabledError(id)
}

/** Throw `FEATURE_DISABLED` when `itemType` belongs to a module that is off. */
export function assertItemTypeEnabled(itemType: string): void {
  const error = ownerError(moduleOfItemType(itemType))
  if (error) throw error
}

/**
 * The error to answer an API path with, or null when the path is core's or
 * its module is on.
 */
export function disabledModuleErrorForPath(pathname: string): AppError | null {
  return ownerError(
    modulesOfApiPath(pathname).find((owner) => !isModuleEnabled(owner)),
  )
}

/** Replace the disabled set, or pass null to re-read the environment. Tests only. */
export function setDisabledModulesForTesting(
  next: ReadonlyArray<FeatureModuleId> | null,
): void {
  disabled = next
}
