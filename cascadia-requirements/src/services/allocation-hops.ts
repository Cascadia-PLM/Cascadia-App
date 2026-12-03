// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Second hops of an allocation, declared by whoever owns the target type.
 *
 * A requirement is allocated to an item. Some targets are not where the
 * requirement is finally met but a step toward it — a system element, which
 * parts realize — and the traceability matrix then reads requirement →
 * element → part. Requirements cannot name such a type: it belongs to a
 * module that depends on requirements, not the other way round. So the
 * module declares the hop here as data — "an allocation to this type leads
 * on along that edge type" — and the matrix follows every declared hop by
 * its own rules.
 *
 * This is the pattern for one module offering something to another: the
 * side that is depended on owns a registry, the dependent side fills it, and
 * neither imports the other's code.
 */
export interface AllocationHop {
  /** The allocation target type the hop starts from. */
  itemType: string
  /** The edge type from that target to the items that implement it. */
  relationshipType: string
}

const hops = new Map<string, AllocationHop>()

/** Declare a hop. One per target type; declaring again replaces it. */
export function registerAllocationHop(hop: AllocationHop): void {
  hops.set(hop.itemType, hop)
}

/** The hop an allocation to `itemType` leads on by, if one is declared. */
export function allocationHopFrom(itemType: string): AllocationHop | undefined {
  return hops.get(itemType)
}

/** Drop every hop. Tests only. */
export function clearAllocationHops(): void {
  hops.clear()
}
