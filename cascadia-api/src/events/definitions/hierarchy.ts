// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'
import { branchProtectionScopeSchema } from '@cascadia/commons/types/program'
import { defineDomainEvent } from '../publish'

export const designCreatedPayloadSchema = z
  .object({
    designId: z.string().uuid(),
    /**
     * Nullable because the column is: a design outside any program is
     * representable in this schema, and telling a consumer so is better than
     * an event that throws at runtime on a row the database accepts.
     */
    programId: z.string().uuid().nullable(),
    name: z.string(),
    code: z.string(),
    /** `Family`, `Product`, `Variant`, … */
    designType: z.string(),
    parentDesignId: z.string().uuid().nullable(),
    /** Set when this design was cloned from another. */
    cloneSourceDesignId: z.string().uuid().nullable(),
    /**
     * The main branch and initial commit a versioned design gets on creation.
     * Both null for a `Family` design, which is a container and has neither —
     * the one field the two arms legitimately differ on.
     */
    mainBranchId: z.string().uuid().nullable(),
    initialCommitId: z.string().uuid().nullable(),
  })
  .strict()

export type DesignCreatedPayload = z.infer<typeof designCreatedPayloadSchema>

/**
 * A design came into existence.
 *
 * **Why this exists at all:** `design.released` names a design a consumer has
 * never been told about, so anything mirroring the hierarchy had to back-fill a
 * design out of its first release — inferring a parent from a child, which is
 * exactly the shape of integration that breaks the first time a design is
 * created and not released.
 *
 * Design creation has two arms — a `Family` container and a versioned design
 * that gets a main branch and an initial commit — and both emit this same
 * shape, so a consumer cannot tell them apart except by the fields that
 * legitimately differ (`mainBranchId` and `initialCommitId`, null for a
 * family). That is deliberate: an integration keying on which arm ran would be
 * keying on an implementation detail.
 *
 * Emitted however a design comes into existence: `DesignService.create` —
 * which the design-clone job goes through, so a clone's target design is
 * announced like any other — and MBOM generation, for the Manufacturing design
 * it derives. What those two jobs deliberately do not announce is the
 * thousands of masters they copy into the new design; see `item.updated`'s
 * note on volume paths.
 */
export const DESIGN_CREATED = defineDomainEvent({
  type: 'design.created',
  schemaVersion: 1,
  description: 'A design was created',
  subjectType: 'design',
  payloadSchema: designCreatedPayloadSchema,
})

export const programCreatedPayloadSchema = z
  .object({
    programId: z.string().uuid(),
    name: z.string(),
    code: z.string(),
    status: z.string(),
    customer: z.string().nullable(),
    contractNumber: z.string().nullable(),
  })
  .strict()

export type ProgramCreatedPayload = z.infer<typeof programCreatedPayloadSchema>

/**
 * A program came into existence, with its creator already an administrator of
 * it.
 *
 * A program is the permission boundary, so this is the top of the hierarchy a
 * consumer mirroring Cascadia needs first. The event commits with both the
 * program row *and* the creator's membership row — which, before this, were two
 * separate pool writes: a failed membership insert left an ownerless program,
 * and an ownerless permission boundary is not recoverable through the product.
 */
export const PROGRAM_CREATED = defineDomainEvent({
  type: 'program.created',
  schemaVersion: 1,
  description: 'A program was created, with its creator as administrator',
  subjectType: 'program',
  payloadSchema: programCreatedPayloadSchema,
})

export const programBranchProtectionScopeChangedPayloadSchema = z
  .object({
    programId: z.string().uuid(),
    /**
     * The scope in force before the change. Null when the program was created
     * with a scope other than the default — it had none before it existed.
     */
    previousScope: branchProtectionScopeSchema.nullable(),
    scope: branchProtectionScopeSchema,
    /**
     * Whether main now protects less than it did (or than the default would
     * have, at creation): `design` → `released-items`. A flag, so an auditor
     * filtering for loosened change control need not know which value is the
     * looser one.
     */
    loosensProtection: z.boolean(),
  })
  .strict()

export type ProgramBranchProtectionScopeChangedPayload = z.infer<
  typeof programBranchProtectionScopeChangedPayloadSchema
>

/**
 * A program's branch-protection scope changed — what a protected main refuses
 * for every design in it (see `BranchProtectionScope` in commons).
 *
 * The record of who loosened or tightened change control, and when: the
 * setting is otherwise one key in a JSONB column, and an update leaves no
 * history. Emitted in the transaction that writes the setting, only when the
 * value actually changes, and also when a program is *created* with a
 * non-default scope (`previousScope: null`) — otherwise a program born with
 * loosened protection would never appear in the log.
 */
export const PROGRAM_BRANCH_PROTECTION_SCOPE_CHANGED = defineDomainEvent({
  type: 'program.branch_protection_scope_changed',
  schemaVersion: 1,
  description: "A program's branch-protection scope changed",
  subjectType: 'program',
  payloadSchema: programBranchProtectionScopeChangedPayloadSchema,
})

export const designProgramChangedPayloadSchema = z
  .object({
    designId: z.string().uuid(),
    code: z.string(),
    /** Null when the design was in no program. */
    previousProgramId: z.string().uuid().nullable(),
    /** Null when the design is in no program now, open to every user. */
    programId: z.string().uuid().nullable(),
  })
  .strict()

export type DesignProgramChangedPayload = z.infer<
  typeof designProgramChangedPayloadSchema
>

/**
 * A design moved to another program, into one, or out of all of them.
 *
 * The program is what decides who may open a design, so this is the record of
 * who opened it to whom, and when: the row keeps only where it is now. Emitted
 * in the transaction that writes the move, and only when the program actually
 * changes — an edit form re-sends the current one with every save.
 *
 * The context names the program the design is in now, as every fact about a
 * design does; the one it left is in the payload alone.
 */
export const DESIGN_PROGRAM_CHANGED = defineDomainEvent({
  type: 'design.program_changed',
  schemaVersion: 1,
  description: 'A design moved to another program',
  subjectType: 'design',
  payloadSchema: designProgramChangedPayloadSchema,
})
