// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { DesignSession } from '@/design-engine/session-service'
import { AccessControlService } from '@/auth/AccessControlService'
import { requireDesignAccess } from '@/auth/access'
import { PermissionDeniedError, ValidationError } from '@/errors'
import { DesignService } from '@/services/DesignService'

/**
 * Verify user can access a design engine session.
 *
 * - Read access: cross-program authority or any member of the session's program
 * - Write access: cross-program authority or the session owner only
 *
 * Throws PermissionDeniedError if access is denied.
 */
export async function requireSessionAccess(
  userId: string,
  session: DesignSession,
  mode: 'read' | 'write',
): Promise<void> {
  // Cross-program authority bypasses all checks
  if (await AccessControlService.hasCrossProgramAccess(userId)) {
    return
  }

  // Must be a member of the session's program
  const canAccessProgram = await AccessControlService.canAccessProgram(
    userId,
    session.programId,
  )
  if (!canAccessProgram) {
    throw new PermissionDeniedError('design_session', mode)
  }

  // Write access requires ownership
  if (mode === 'write' && session.userId !== userId) {
    throw new PermissionDeniedError('design_session', mode)
  }
}

/**
 * The design a session is for, if it names one: the user can open it, and it
 * is the session's program's.
 *
 * The session's own access is decided on its program alone, so a design of
 * another program would be reached through it by people who cannot open that
 * design. Asked wherever a session is given its design, and again before
 * anything is read from or written to it, since memberships and a design's
 * program can both change in between.
 */
export async function requireSessionDesign(
  userId: string,
  session: { programId: string; designId?: string | null },
): Promise<void> {
  if (!session.designId) return
  await requireDesignAccess(userId, session.designId)
  const design = await DesignService.getById(session.designId)
  if (design?.programId !== session.programId) {
    // Said to sessions that are there already as well as to new ones, and a
    // session keeps the design it was started for: the way out is a new one
    throw new ValidationError(
      "The design does not belong to the session's program. Start a session for a design of that program, or for none to create a new one.",
    )
  }
}
