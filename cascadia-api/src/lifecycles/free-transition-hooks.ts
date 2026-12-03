// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What an item type adds to its own Free-lifecycle transitions.
 *
 * `LifecycleInstanceService.transitionFreeItem` is the one sanctioned write
 * path for a Free item's state. A type whose states carry meaning the
 * lifecycle engine does not — a work order may not enter a completing state
 * with an unfinished traveler, and is stamped on the way in — says so here.
 *
 * **Registered with the type's data layer, never with its surface.** A hook
 * that was only present where the module's routes are mounted would vanish
 * for every other caller of the transition (the AI tools, a script, a job),
 * which is exactly the defect a gate exists to prevent. Every entry point
 * registers module data before it does anything else.
 */

/** The lifecycle state a transition is heading for. */
export interface FreeTransitionTarget {
  id: string
  name: string
  isFinal?: boolean
  finalKind?: string
}

export interface FreeTransitionContext {
  itemId: string
  /** The item as read at the start of the transition, type fields included. */
  item: Record<string, any>
  targetState: FreeTransitionTarget
  userId: string
}

export interface FreeTransitionHook {
  /**
   * Runs once the target state is resolved and the generic eligibility rules
   * have passed, before anything is written. Throw to refuse.
   */
  before?: (context: FreeTransitionContext) => Promise<void>
  /**
   * Runs on every success path, including the goal-idempotent one where the
   * item already sat in the target state (`alreadyThere`). For a write the
   * state implies but the lifecycle does not own.
   */
  settled?: (
    context: FreeTransitionContext & { alreadyThere: boolean },
  ) => Promise<void>
}

const hooks = new Map<string, Array<FreeTransitionHook>>()

/** Add a hook to an item type's Free-lifecycle transitions. */
export function registerFreeTransitionHook(
  itemType: string,
  hook: FreeTransitionHook,
): void {
  const registered = hooks.get(itemType) ?? []
  registered.push(hook)
  hooks.set(itemType, registered)
}

/** The hooks registered for an item type, in registration order. */
export function freeTransitionHooksFor(
  itemType: string,
): ReadonlyArray<FreeTransitionHook> {
  return hooks.get(itemType) ?? []
}
