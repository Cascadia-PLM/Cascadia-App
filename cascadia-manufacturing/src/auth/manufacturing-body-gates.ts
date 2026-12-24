// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the module's items name in their bodies, and what decides about each
 * (`registerItemBodyGate`): the part a work order builds and the program it is
 * filed in, the lineage a physical part is an instance of, the part a work
 * instruction produces.
 */

import type { ItemBody } from '@/auth/item-body-gates'
import { requireItemsAccess, requirePartMasterAccess } from '@/auth/access'
import {
  newlyNamed,
  registerItemBodyGate,
  requireProgramsAccess,
} from '@/auth/item-body-gates'
import { ValidationError } from '@/errors'
import { WorkOrderService } from '@/services/WorkOrderService'

/**
 * Refuse a work order whose part and whose program name different programs.
 *
 * Either can be reached on its own, and a caller who legitimately reaches
 * both programs satisfies both at once — the row that results is a standing
 * bridge between them. Every member of the program named then reads the other
 * program's part number, name and revision back through
 * `GET /work-orders/:id`, and `POST /:id/instructions/populate` walks that
 * part's BOM and copies its work-instruction snapshots into a traveler they
 * read through `GET /:id/instructions`. Creation already establishes this
 * agreement whenever the body omits the program, by deriving it from the part
 * (`WorkOrderService.deriveProgramId`); this is the same invariant on the path
 * that supplies one.
 *
 * Either half of the pair can be moved on its own, so the agreement is
 * checked against the row as it will be, not as it was sent. Only a change of
 * one of them is measured: a row that already disagrees predates this rule,
 * and making its quantity uneditable would take the repair away from the
 * administrator who has to do it.
 *
 * A part whose design has no program — Standard Library, unassigned — derives
 * `null` and is deliberately exempt. Building a library part from any program
 * is the one legitimate mixed case, and it is the asymmetry the derivation
 * already encodes.
 *
 * The derived program is not named in the error. It is the one value here the
 * caller did not supply, and on an update it can come from a part they cannot
 * reach; the field names are enough to act on.
 */
async function requirePartAndProgramAgree(body: ItemBody): Promise<void> {
  const moved = [
    ...newlyNamed(body, 'partId'),
    ...newlyNamed(body, 'programId'),
  ]
  if (moved.length === 0) return

  const { partId, programId } = { ...body.stored, ...body.changes }
  if (typeof partId !== 'string' || typeof programId !== 'string') return

  const derived = await WorkOrderService.deriveProgramId(partId)
  if (derived !== null && derived !== programId.toLowerCase()) {
    throw new ValidationError(
      'The part belongs to a different program than the one given',
      [
        {
          field: 'programId',
          message:
            'A work order must be filed in the program that owns the part it builds',
        },
      ],
    )
  }
}

/** Every version of a part shares its design, so its lineage answers for it. */
async function requirePartMastersAccess(
  userId: string,
  partMasterIds: Array<string>,
): Promise<void> {
  for (const partMasterId of partMasterIds) {
    await requirePartMasterAccess(userId, partMasterId)
  }
}

export function registerManufacturingBodyGates(): void {
  registerItemBodyGate('WorkOrder', {
    names: { partId: requireItemsAccess, programId: requireProgramsAccess },
    check: requirePartAndProgramAgree,
  })
  registerItemBodyGate('PhysicalPart', {
    names: {
      partMasterId: requirePartMastersAccess,
      asBuiltItemId: requireItemsAccess,
      producingWorkOrderId: requireItemsAccess,
    },
  })
  registerItemBodyGate('WorkInstruction', {
    names: { outputPartId: requireItemsAccess },
  })
}
