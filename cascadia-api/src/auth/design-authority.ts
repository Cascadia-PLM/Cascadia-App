// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { AccessControlService } from './AccessControlService'
import { requireDesignAccess } from './access'
import { permissionService } from './permission-service'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { PermissionDeniedError } from '@/errors'

/**
 * What a person needs to make a design, to change one, and to change whose it
 * is.
 *
 * These answer for the person. What the API key they came with covers is the
 * route's question (`requireKeyScope`): below it there is no request to ask.
 */

/** Whether the program made this member one who manages its designs. */
export async function managesDesignsIn(
  userId: string,
  programId: string | null,
): Promise<boolean> {
  if (!programId) return false
  const member = await ProgramService.getMember(programId, userId)
  return member?.canManageDesigns === true
}

/**
 * Whether the person may create a design in a program, or in none. In one, its
 * own members who manage designs do, and cross-program authority; in none,
 * where no membership can speak for the design, `designs:create` decides.
 */
export async function mayCreateDesignIn(
  userId: string,
  programId: string | null | undefined,
): Promise<boolean> {
  if (!programId) return permissionService.canUser(userId, 'create', 'designs')
  if (await AccessControlService.hasCrossProgramAccess(userId)) return true
  return managesDesignsIn(userId, programId)
}

/**
 * Assert the person may change this design: they can open it, and they manage
 * its program's designs or hold `designs:update`.
 */
export async function requireDesignUpdateAuthority(
  userId: string,
  designId: string,
): Promise<void> {
  await requireDesignAccess(userId, designId)
  const design = await DesignService.getById(designId)
  if (await managesDesignsIn(userId, design?.programId ?? null)) return
  if (await permissionService.canUser(userId, 'update', 'designs')) return
  throw new PermissionDeniedError('designs', 'update')
}

/**
 * Assert the person may move a design from the program it is in to another.
 *
 * The program is a design's whole read boundary, so a move is a decision about
 * both ends of it — taking the design away from one program's members and
 * giving it to another's — and `designs:update`, which says nothing about
 * either program, does not make it.
 *
 * - Between two programs: managing designs in both.
 * - Into a program, from none: a design is open to everyone until it is
 *   assigned, so what decides is who made it — its creator, where they manage
 *   designs. A library in no program is everyone's to use, its creator's no
 *   more than anyone's.
 * - Out of every program, which opens it to every user of the system:
 *   `system:manage`, and nothing else.
 *
 * Cross-program authority covers the first two.
 */
export async function requireDesignMoveAuthority(
  userId: string,
  design: {
    programId: string | null
    designType: string
    createdBy: string
  },
  toProgramId: string | null,
): Promise<void> {
  if (toProgramId === null) {
    if (await permissionService.canUser(userId, 'manage', 'system')) return
    throw new PermissionDeniedError(
      'system',
      'manage',
      undefined,
      'Only an administrator can take a design out of its program, because every user can open a design that is in none.',
    )
  }

  if (await AccessControlService.hasCrossProgramAccess(userId)) return

  const mayTakeItAway = design.programId
    ? await managesDesignsIn(userId, design.programId)
    : design.designType !== 'Library' && design.createdBy === userId
  if (mayTakeItAway && (await managesDesignsIn(userId, toProgramId))) return

  throw new PermissionDeniedError(
    'designs',
    'move',
    undefined,
    design.programId
      ? 'To move a design to another program you have to manage designs in both programs.'
      : design.designType === 'Library'
        ? 'Only an administrator can put a library that is in no program into one, because everybody uses it.'
        : 'Only the person who made this design can put it into a program, and only into one where they manage designs. An administrator can do it as well.',
  )
}
