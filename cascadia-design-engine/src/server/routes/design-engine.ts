// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { z } from 'zod'
import type {
  DesignArtifacts,
  DesignSessionStage,
  StageEvent,
} from '@/design-engine/types'
import { tagged } from '@/server/adapter'
import { apiHandler, created } from '@/api/handler'
import { DesignSessionService } from '@/design-engine/session-service'
import { DesignSnapshotService } from '@/design-engine/snapshot-service'
import { MaterializationService } from '@/design-engine/materialize'
import { designEngine } from '@/design-engine/engine'
import { DesignSessionFileService } from '@/design-engine/session-files'
import { StorageFactory } from '@/vault/storage'
import { AccessControlService } from '@/auth/AccessControlService'
import { NotFoundError, PermissionDeniedError, ValidationError } from '@/errors'
import { requireAuth, requireKeyScope, requirePermission } from '@/auth/server'
import {
  requireSessionAccess,
  requireSessionDesign,
} from '@/auth/session-access'
import { acquireStreamSlot, releaseStreamSlot } from '@/ai/stream-limits'
import { applyArtifactsPatch } from '@/design-engine/artifacts-patch'
import {
  designArtifactsPatchSchema,
  designSessionStageSchema,
  stageIndex,
} from '@/design-engine/types'

const adapt = tagged('Design Engine')

const createSessionSchema = z.object({
  description: z.string().min(1, 'Description is required'),
  programId: z.string().uuid('Invalid program ID'),
  designId: z.string().uuid('Invalid design ID').optional(),
  aiChatSessionId: z.string().uuid('Invalid chat session ID').optional(),
})

const forkSessionSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  includeLlmHistory: z.boolean().optional(),
})

const variantSessionSchema = z.object({
  changeBrief: z
    .string()
    .trim()
    .min(1, 'Say what is different about the variant')
    .max(2000),
  title: z.string().min(1).max(255).optional(),
})

const streamActionSchema = z.object({
  action: z.enum([
    'start_toolset',
    'start_requirements',
    'start_bom',
    'start_cad_generation',
    'start_assembly_composition',
    'start_electronics',
    'start_firmware',
    'start_work_instructions',
    'plan_simulation',
    'run_simulation',
    'select_checks',
    'run_correction',
    'decide_changes',
    'revise_board',
    'revise_firmware',
    'revise_work_instruction',
    'regenerate_part',
    'resume',
    'confirm_toolset',
    'confirm_requirements',
    'confirm_bom',
    'confirm_cad',
    'confirm_assembly',
    'confirm_electronics',
    'confirm_firmware',
    'confirm_simulation',
    'confirm_work_instructions',
    'answer_clarification',
    'send_message',
    'revise',
    'reopen_stage',
  ]),
  questionId: z.string().optional(),
  answer: z.string().optional(),
  message: z.string().optional(),
  tempId: z.string().optional(),
  feedback: z.string().optional(),
  targetStage: z
    .enum(['toolset_review', 'requirements_review', 'bom_review'])
    .optional(),
  // select_checks: simulation check id -> whether it runs
  selection: z.record(z.string(), z.boolean()).optional(),
  // decide_changes: the user's verdict on each proposed correction
  decisions: z
    .array(
      z.object({
        changeId: z.string(),
        approved: z.boolean(),
        note: z.string().optional(),
      }),
    )
    .optional(),
  // Skip the per-item review gate on confirm_* ("Confirm anyway")
  force: z.boolean().optional(),
  // send_message only: enqueue into the mid-stream steering mailbox instead
  // of restarting the drafting stream (client sets this while it holds an
  // open stream; the running stage loop drains the mailbox mid-generation)
  queue: z.boolean().optional(),
})

function encodeSSE(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

/**
 * Map a stage that supports a streaming (re)start to the generator that runs it.
 *
 * Covers the stages that can pause for a clarification / user guidance and
 * later resume: toolset establishment, requirements, BOM, CAD generation and
 * assembly composition. Returns null for stages with no streaming resume path
 * (the review gates, and materialization, which is a plain request).
 *
 * Each generator re-fetches the session, so any answer/message persisted just
 * before the call is picked up as context when the stage continues.
 */
function draftingStageSource(
  stage: string,
  sessionId: string,
  signal: AbortSignal,
): AsyncIterable<StageEvent> | null {
  switch (stage) {
    case 'toolset_establishment':
      return designEngine.runToolsetEstablishmentStage(sessionId, signal)
    case 'requirements_drafting':
      return designEngine.runRequirementsStage(sessionId, signal)
    case 'bom_drafting':
      return designEngine.runBomStage(sessionId, signal)
    // Generation stages are resume-idempotent (completed parts/assemblies
    // are skipped), so clarification answers and resume re-enter them safely.
    case 'cad_generation':
      return designEngine.runCadGenerationStage(sessionId, signal)
    case 'assembly_composition':
      return designEngine.runAssemblyCompositionStage(sessionId, signal)
    // Boards and firmware units that are already done are skipped, and a
    // simulation run repeats only the checks without a passing result.
    case 'electronics_drafting':
      return designEngine.runElectronicsStage(sessionId, signal)
    case 'firmware_drafting':
      return designEngine.runFirmwareStage(sessionId, signal)
    case 'simulation':
      return designEngine.runSimulation(sessionId, signal)
    // Instructions already written are kept; only the missing ones are.
    case 'work_instructions_drafting':
      return designEngine.runWorkInstructionsStage(sessionId, signal)
    default:
      return null
  }
}

/**
 * Which drafting stage a review gate re-enters when the user leaves feedback.
 * Only the LLM-driven gates map — CAD/assembly review regenerate through the
 * FreeCAD agent and the render worker,
 * which don't consume comments/guidance and are expensive to re-run blindly.
 */
const REVIEW_TO_DRAFTING: Record<string, string> = {
  toolset_review: 'toolset_establishment',
  requirements_review: 'requirements_drafting',
  bom_review: 'bom_drafting',
}

/**
 * Start (or re-enter) the drafting stage for a given session stage so a run
 * consumes freshly-persisted review feedback. From a review gate this first
 * drops the session back to the matching drafting stage, which makes the stage
 * resume in place (revise the existing artifact) rather than start fresh. From
 * a drafting stage it just returns that stage's generator. Returns null when the
 * stage has no drafting re-run (e.g. cad/assembly review, materialization).
 */
async function reRunFromReview(
  stage: string,
  sessionId: string,
  signal: AbortSignal,
): Promise<AsyncIterable<StageEvent> | null> {
  const draftingStage = REVIEW_TO_DRAFTING[stage]
  if (draftingStage) {
    await DesignSessionService.updateStage(
      sessionId,
      draftingStage as DesignSessionStage,
    )
    return draftingStageSource(draftingStage, sessionId, signal)
  }
  return draftingStageSource(stage, sessionId, signal)
}

function findPendingQuestion(
  artifacts: DesignArtifacts,
  questionId: string,
): string {
  if (artifacts.pendingClarification?.id === questionId) {
    return artifacts.pendingClarification.question
  }
  return questionId
}

/**
 * Create an SSE streaming Response from a StageEvent async iterable.
 *
 * Claims the session's one streaming slot before the generator produces its
 * first event — a second tab's stream gets a 409 from the claim, as an HTTP
 * status rather than an SSE error, before any LLM work starts. The claim is
 * heartbeated on a timer for as long as this stream is open, and released
 * when the stream ends, however it ends.
 *
 * The beat is deliberately not tied to event traffic: a CAD or assembly stage
 * can run for minutes between events, and a claim that only refreshes when an
 * event arrives goes stale mid-generation and gets taken over. See
 * DesignSessionService.startStreamHeartbeat.
 *
 * Artifacts are NOT persisted here. Every stage generator persists its own
 * state as it goes; this route re-reading and re-writing the same artifacts
 * on every artifact_update event was a second, unsynchronized writer racing
 * the generator over one JSONB blob.
 *
 * The session claim bounds one SESSION to one stream; it says nothing about a
 * user, who can open as many sessions as they like. So a per-user slot in the
 * design pool is taken first (429 at the cap, before any database work), and
 * released exactly once however this ends — the claim failing, the generator
 * throwing, or the client disconnecting.
 */
async function streamResponse(
  eventSource: AsyncIterable<StageEvent>,
  sessionId: string,
  request: Request,
  userId: string,
): Promise<Response> {
  acquireStreamSlot(userId, 'design')
  let streamSlotReleased = false
  const releaseSlotOnce = () => {
    if (!streamSlotReleased) {
      streamSlotReleased = true
      releaseStreamSlot(userId, 'design')
    }
  }

  let claimId: string
  try {
    claimId = await DesignSessionService.claimStream(sessionId)
    // A new run supersedes the failure of the last one. Without this a
    // session that once hit a provider stall reads "failed", with that
    // stall's message, however much it has completed since.
    await DesignSessionService.clearFailure(sessionId)
  } catch (error) {
    releaseSlotOnce()
    throw error
  }

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      // Started and stopped in the same function body, so no exit path —
      // normal end, throw, or client abort — can leave the timer running.
      const stopHeartbeat = DesignSessionService.startStreamHeartbeat(
        sessionId,
        claimId,
      )
      try {
        for await (const event of eventSource) {
          if (request.signal.aborted) break

          const sseData = encodeSSE('stage_event', event)
          controller.enqueue(encoder.encode(sseData))

          // Update stage on stage_change events
          if (event.type === 'stage_change') {
            await DesignSessionService.updateStage(sessionId, event.stage)
          }

          // Handle errors
          if (event.type === 'error') {
            await DesignSessionService.updateStatus(
              sessionId,
              'failed',
              event.message,
            )
          }
        }

        // Send done event
        controller.enqueue(
          encoder.encode(encodeSSE('done', { finished: true })),
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        controller.enqueue(
          encoder.encode(
            encodeSSE('stage_event', {
              type: 'error',
              message,
            }),
          ),
        )
        await DesignSessionService.updateStatus(sessionId, 'failed', message)
      } finally {
        stopHeartbeat()
        await DesignSessionService.releaseStream(sessionId, claimId)
        releaseSlotOnce()
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Session-Id': sessionId,
    },
  })
}

/**
 * The three things a session PATCH may set. `artifacts` stays loose here and
 * is parsed against `designArtifactsPatchSchema` in the handler — it is a
 * partial over the whole artifact tree, and running it twice would be the only
 * effect of naming it here.
 */
/**
 * What a session's artifacts are before any stage has run. Used when a PATCH
 * arrives on a session whose artifacts column is still null.
 */
const EMPTY_ARTIFACTS: DesignArtifacts = {
  description: '',
  requirements: [],
  bom: null,
  clarifications: [],
  userMessages: [],
}

const sessionPatchSchema = z.object({
  description: z.string().max(20000).optional(),
  artifacts: z.record(z.string(), z.unknown()).optional(),
  stage: designSessionStageSchema.optional(),
})

const app = new Hono()

// GET /api/design-engine/sessions
//
// Summary rows only (DesignSessionSummary) — the sessions table renders
// title/stage/status/dates and nothing else, so neither list carries the
// artifacts document or the LLM transcript. The full session is served by
// GET /sessions/:id below, which the workspace loads for exactly one session.
app.get(
  '/sessions',
  adapt(
    apiHandler({}, async ({ request, user }) => {
      const url = new URL(request.url, 'http://localhost')
      const programId = url.searchParams.get('programId')

      if (programId) {
        // Team view: return all active sessions for the program
        const canAccess = await AccessControlService.canAccessProgram(
          user.id,
          programId,
        )
        if (!canAccess) {
          throw new PermissionDeniedError('program', 'access')
        }
        const sessions =
          await DesignSessionService.getProgramSessions(programId)
        return { sessions }
      }

      // Default: return user's own sessions
      const sessions = await DesignSessionService.getUserSessions(user.id)
      return { sessions }
    }),
  ),
)

/**
 * What an API key needs to start or steer a session.
 *
 * A session belongs to its user and writes nothing into PLM before it is
 * materialized, so these routes ask a person only whether they are in the
 * program, and whether the session is theirs. Neither is anything a key's
 * scope says, so a key drawn to read only could start sessions and run the
 * engine: the program's AI budget, and jobs on the workers. A key is asked
 * what the assistant's own tool for starting a session asks,
 * `parts:create`. A session, and a key with no scope, carry everything.
 */
function requireKeyScopeToDesign(request: Request): Promise<void> {
  return requireKeyScope(request, 'parts', 'create')
}

// POST /api/design-engine/sessions
app.post(
  '/sessions',
  adapt(
    apiHandler(
      { body: createSessionSchema },
      async ({ body, request, user }) => {
        await requireKeyScopeToDesign(request)
        // Validate program membership before creating session
        const canAccess = await AccessControlService.canAccessProgram(
          user.id,
          body.programId,
        )
        if (!canAccess) {
          throw new PermissionDeniedError('program', 'access')
        }

        const session = await DesignSessionService.create(user.id, body)

        return created({
          session: {
            id: session.id,
            title: session.title,
            stage: session.stage,
            status: session.status,
            workspaceUrl: `/designs/collaborative/${session.id}`,
          },
        })
      },
    ),
  ),
)

// GET /api/design-engine/sessions/:id
app.get(
  '/sessions/:id',
  adapt(
    apiHandler({}, async ({ params, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      const session = await DesignSessionService.getById(params.id)

      if (!session) {
        throw new NotFoundError('DesignSession', params.id)
      }

      await requireSessionAccess(user.id, session, 'read')

      return { session }
    }),
  ),
)

// PATCH /api/design-engine/sessions/:id
app.patch(
  '/sessions/:id',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof sessionPatchSchema>>(
      { body: sessionPatchSchema },
      async ({ params, body, request, user }) => {
        await requireKeyScopeToDesign(request)
        if (!params.id) throw new ValidationError('Session id is required')
        const session = await DesignSessionService.getById(params.id)

        if (!session) {
          throw new NotFoundError('DesignSession', params.id)
        }

        await requireSessionAccess(user.id, session, 'write')

        // Update description
        if (typeof body.description === 'string') {
          const artifacts = session.artifacts ?? { ...EMPTY_ARTIFACTS }
          artifacts.description = body.description
          await DesignSessionService.updateArtifacts(
            params.id,
            artifacts,
            session.artifactsVersion,
          )
        }

        // Update artifacts directly (with validation)
        if (body.artifacts) {
          const parsed = designArtifactsPatchSchema.parse(body.artifacts)
          // The client edited what it read; a stream or another tab writing in
          // between makes this a 409 instead of a silent overwrite. The session
          // was fetched at the top of this handler; a description update above
          // bumps the version, so re-read before a combined write.
          const fresh =
            typeof body.description === 'string'
              ? await DesignSessionService.getById(params.id)
              : session
          // Overlay, not replace. The schema is a partial over every field, so
          // writing the parse result wholesale made the natural partial body
          // wipe whatever it did not mention — and it let a client supply
          // server-owned artifacts, `materializationResult` above all.
          await DesignSessionService.updateArtifacts(
            params.id,
            applyArtifactsPatch(fresh?.artifacts ?? EMPTY_ARTIFACTS, parsed),
            fresh?.artifactsVersion,
          )
        }

        // Update stage (with validation). Backward moves must go through the
        // reopen_stage action, which restores the matching artifacts snapshot —
        // a raw backward PATCH would leave artifacts from the abandoned pass.
        if (body.stage) {
          const result = designSessionStageSchema.safeParse(body.stage)
          if (!result.success) {
            throw new ValidationError('Invalid stage value')
          }
          if (
            stageIndex(result.data) <
            stageIndex(session.stage as DesignSessionStage)
          ) {
            throw new ValidationError(
              'Cannot move a session backward via PATCH — use the reopen_stage stream action',
            )
          }
          await DesignSessionService.updateStage(params.id, result.data)
        }

        const updated = await DesignSessionService.getById(params.id)
        return { session: updated }
      },
    ),
  ),
)

// POST /api/design-engine/sessions/:id/fork — copy the session to explore a variant
app.post(
  '/sessions/:id/fork',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof forkSessionSchema> | undefined>(
      { body: forkSessionSchema.optional() },
      async ({ params, body, request, user }) => {
        await requireKeyScopeToDesign(request)
        if (!params.id) throw new ValidationError('Session id is required')
        const session = await DesignSessionService.getById(params.id)

        if (!session) {
          throw new NotFoundError('DesignSession', params.id)
        }

        // Forking is non-destructive to the source, so read access suffices;
        // the fork itself is owned (and writable) by the forking user.
        await requireSessionAccess(user.id, session, 'read')

        const forked = await DesignSessionService.fork(params.id, user.id, {
          title: body?.title,
          includeLlmHistory: body?.includeLlmHistory,
        })

        return created({
          session: {
            id: forked.id,
            title: forked.title,
            stage: forked.stage,
            status: forked.status,
            forkedFromSessionId: forked.forkedFromSessionId,
            workspaceUrl: `/designs/collaborative/${forked.id}`,
          },
        })
      },
    ),
  ),
)

// POST /api/design-engine/sessions/:id/variant — derive a new design from a finished one
app.post(
  '/sessions/:id/variant',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof variantSessionSchema>>(
      {
        body: variantSessionSchema,
        openapi: {
          summary: 'Start a variant of a finished design session',
          description:
            'Creates a new session that begins with the requirements, BOM and geometry of a materialized session and one sentence saying what is different. It re-enters at requirements; parts the change leaves alone are shared with the source design.',
        },
      },
      async ({ params, body, request, user }) => {
        await requireKeyScopeToDesign(request)
        if (!params.id) throw new ValidationError('Session id is required')
        const session = await DesignSessionService.getById(params.id)
        if (!session) {
          throw new NotFoundError('DesignSession', params.id)
        }

        // Like a fork, a variant leaves its source untouched, so reading the
        // source suffices; the variant is owned by whoever derives it.
        await requireSessionAccess(user.id, session, 'read')

        const variant = await DesignSessionService.deriveVariant(
          params.id,
          user.id,
          { changeBrief: body.changeBrief, title: body.title },
        )

        return created({
          session: {
            id: variant.id,
            title: variant.title,
            stage: variant.stage,
            status: variant.status,
            forkedFromSessionId: variant.forkedFromSessionId,
            workspaceUrl: `/designs/collaborative/${variant.id}`,
          },
        })
      },
    ),
  ),
)

// GET /api/design-engine/sessions/:id/snapshots — metadata only, newest first
app.get(
  '/sessions/:id/snapshots',
  adapt(
    apiHandler({}, async ({ params, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      const session = await DesignSessionService.getById(params.id)

      if (!session) {
        throw new NotFoundError('DesignSession', params.id)
      }

      await requireSessionAccess(user.id, session, 'read')

      const snapshots = await DesignSnapshotService.listBySession(params.id)
      return { snapshots }
    }),
  ),
)

// GET /api/design-engine/sessions/:id/snapshots/:snapshotId — full artifacts payload
app.get(
  '/sessions/:id/snapshots/:snapshotId',
  adapt(
    apiHandler({}, async ({ params, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      const session = await DesignSessionService.getById(params.id)

      if (!session) {
        throw new NotFoundError('DesignSession', params.id)
      }

      await requireSessionAccess(user.id, session, 'read')

      if (!params.snapshotId)
        throw new ValidationError('Snapshot id is required')
      const snapshot = await DesignSnapshotService.getById(params.snapshotId)
      if (!snapshot || snapshot.sessionId !== params.id) {
        throw new NotFoundError('DesignSessionSnapshot', params.snapshotId)
      }

      return { snapshot }
    }),
  ),
)

// GET /api/design-engine/sessions/:id/files — what the session has staged
app.get(
  '/sessions/:id/files',
  adapt(
    apiHandler({}, async ({ params, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      const session = await DesignSessionService.getById(params.id)
      if (!session) throw new NotFoundError('DesignSession', params.id)
      await requireSessionAccess(user.id, session, 'read')

      const files = await DesignSessionFileService.listForSession(params.id)
      return {
        files: files.map((file) => ({
          id: file.id,
          nodeTempId: file.nodeTempId,
          kind: file.kind,
          fileName: file.fileName,
          mimeType: file.mimeType,
          fileSize: file.fileSize,
          createdAt: file.createdAt,
        })),
      }
    }),
  ),
)

// GET /api/design-engine/sessions/:id/files/:fileId — one staged file's bytes
// (a schematic plot, a board render, a simulation report, a STEP).
app.get(
  '/sessions/:id/files/:fileId',
  adapt(
    apiHandler({}, async ({ params, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      if (!params.fileId) throw new ValidationError('File id is required')
      const session = await DesignSessionService.getById(params.id)
      if (!session) throw new NotFoundError('DesignSession', params.id)
      await requireSessionAccess(user.id, session, 'read')

      const file = await DesignSessionFileService.getForSession(
        params.id,
        params.fileId,
      )
      if (!file) throw new NotFoundError('DesignSessionFile', params.fileId)

      const storage = await StorageFactory.createFromSettings()
      const bytes = await storage.retrieve(file.storagePath)
      // Shown in the browser only for types that cannot run script there.
      // An SVG can, so it is shown inside a sandbox that runs none and has
      // no origin of ours (the schematic is an SVG, and a schematic that
      // only downloads is not a review). Everything else is a download.
      const svg = file.mimeType === 'image/svg+xml'
      const inline =
        svg ||
        file.mimeType === 'application/pdf' ||
        file.mimeType === 'image/png' ||
        file.mimeType === 'image/jpeg' ||
        file.mimeType === 'text/plain'
      const safeName = file.fileName.replace(/[^A-Za-z0-9._-]/g, '_')
      return new Response(new Uint8Array(bytes), {
        headers: {
          'Content-Type': inline ? file.mimeType : 'application/octet-stream',
          'Content-Disposition':
            (inline ? 'inline' : 'attachment') +
            '; filename="' +
            safeName +
            '"',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=300',
          ...(svg
            ? {
                'Content-Security-Policy':
                  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
              }
            : {}),
        },
      })
    }),
  ),
)

// GET /api/design-engine/sessions/:id/materialize
app.get(
  '/sessions/:id/materialize',
  adapt(
    apiHandler({}, async ({ params, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      const session = await DesignSessionService.getById(params.id)

      if (!session) {
        throw new NotFoundError('DesignSession', params.id)
      }

      await requireSessionAccess(user.id, session, 'read')

      if (!session.artifacts?.bom) {
        throw new ValidationError('No BOM to materialize')
      }

      // The preview names the target design
      await requireSessionDesign(user.id, session)
      const preview = await MaterializationService.preview(session)
      return { preview }
    }),
  ),
)

// POST /api/design-engine/sessions/:id/materialize
app.post(
  '/sessions/:id/materialize',
  adapt(
    apiHandler({}, async ({ params, request, user }) => {
      if (!params.id) throw new ValidationError('Session id is required')
      const session = await DesignSessionService.getById(params.id)

      if (!session) {
        throw new NotFoundError('DesignSession', params.id)
      }

      await requireSessionAccess(user.id, session, 'write')

      if (!session.artifacts?.bom) {
        throw new ValidationError('No BOM to materialize')
      }

      if (
        session.status === 'completed' ||
        session.artifacts.materializationResult
      ) {
        throw new ValidationError('This session has already been materialized')
      }

      // Materialization is the last stage: it commits what the session has
      // by then, and attaches the geometry generated so far. Run early it
      // would create the items with whatever CAD happened to be finished and
      // end the session there.
      if (session.stage !== 'materialization') {
        throw new ValidationError(
          `This session is not ready to materialize: it is at "${session.stage}". Finish and confirm the stages before it first.`,
        )
      }

      const { scope } = await requireAuth(request)
      const result = await MaterializationService.execute(session, {
        userId: user.id,
        keyScope: scope,
      })
      return { result }
    }),
  ),
)

// POST /api/design-engine/sessions/:id/stream
app.post(
  '/sessions/:id/stream',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof streamActionSchema>>(
      { body: streamActionSchema },
      async ({ params, request, body, user }) => {
        await requireKeyScopeToDesign(request)
        if (!params.id) throw new ValidationError('Session id is required')
        const session = await DesignSessionService.getById(params.id)

        if (!session) {
          throw new NotFoundError('DesignSession', params.id)
        }

        await requireSessionAccess(user.id, session, 'write')
        // Once materialized, what a session generates goes onto its items.
        await requireSessionDesign(user.id, {
          programId: session.programId,
          designId: session.materializedDesignId,
        })
        // …so it is an edit of those parts, and takes what editing them by
        // hand takes — of the person's role, and of a key's scope. Generating
        // CAD for a part from its own page asks the same (`parts-cad.ts`).
        if (session.artifacts?.materializationResult) {
          await requirePermission(request, 'parts', 'update')
        }

        const parsed = { data: body }
        const { action } = body

        // Create abort controller for cancelling LLM calls on client disconnect
        const abortController = new AbortController()
        request.signal.addEventListener('abort', () => {
          abortController.abort()
        })

        // Handle stage confirmations (non-streaming)
        if (action === 'confirm_toolset') {
          await designEngine.confirmStage(params.id, 'toolset')
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, confirmed: 'toolset' }
        }

        if (action === 'confirm_requirements') {
          await designEngine.confirmStage(params.id, 'requirements', {
            force: parsed.data.force,
          })
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, confirmed: 'requirements' }
        }

        if (action === 'confirm_bom') {
          await designEngine.confirmStage(params.id, 'bom', {
            force: parsed.data.force,
          })
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, confirmed: 'bom' }
        }

        if (action === 'confirm_cad') {
          await designEngine.confirmStage(params.id, 'cad')
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, confirmed: 'cad' }
        }

        if (action === 'confirm_assembly') {
          await designEngine.confirmStage(params.id, 'assembly')
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, confirmed: 'assembly' }
        }

        if (
          action === 'confirm_electronics' ||
          action === 'confirm_firmware' ||
          action === 'confirm_simulation' ||
          action === 'confirm_work_instructions'
        ) {
          const gate = action.slice('confirm_'.length) as
            'electronics' | 'firmware' | 'simulation' | 'work_instructions'
          await designEngine.confirmStage(params.id, gate)
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, confirmed: gate }
        }

        // Tick or untick simulation checks before a run (non-streaming)
        if (action === 'select_checks') {
          if (!parsed.data.selection) {
            throw new ValidationError('selection is required for select_checks')
          }
          await designEngine.setSimulationSelection(
            params.id,
            parsed.data.selection,
          )
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated }
        }

        // Reopen a previously confirmed review gate (non-streaming)
        if (action === 'reopen_stage') {
          const { targetStage } = parsed.data
          if (!targetStage) {
            throw new ValidationError(
              'targetStage is required for reopen_stage',
            )
          }
          await designEngine.reopenStage(params.id, targetStage)
          const updated = await DesignSessionService.getById(params.id)
          return { session: updated, reopened: targetStage }
        }

        // Handle clarification answers — store structured entry and restart stage as streaming
        if (action === 'answer_clarification') {
          const { questionId, answer } = parsed.data
          if (!questionId || !answer) {
            throw new ValidationError(
              'questionId and answer are required for answer_clarification',
            )
          }

          const current = await DesignSessionService.getById(params.id)
          if (current?.artifacts) {
            const pending =
              current.artifacts.pendingClarification?.id === questionId
                ? current.artifacts.pendingClarification
                : undefined
            const artifacts: DesignArtifacts = {
              ...current.artifacts,
              clarifications: [
                ...current.artifacts.clarifications,
                {
                  questionId,
                  question:
                    pending?.question ??
                    findPendingQuestion(current.artifacts, questionId),
                  options: pending?.options,
                  multiSelect: pending?.multiSelect,
                  answer,
                  answeredAt: new Date().toISOString(),
                  stage: current.stage as DesignSessionStage,
                },
              ],
              userMessages: current.artifacts.userMessages,
              pendingClarificationId: undefined,
              pendingClarification: undefined,
            }
            await DesignSessionService.updateArtifacts(
              params.id,
              artifacts,
              current.artifactsVersion,
            )
          }

          // Restart the paused stage as a stream so the LLM continues with the
          // answer in context. `idle` predates toolset establishment and is kept
          // mapping to requirements for backwards compatibility.
          const pausedStage = current?.stage ?? session.stage
          const resumeStage =
            pausedStage === 'idle' ? 'requirements_drafting' : pausedStage
          const eventSource = draftingStageSource(
            resumeStage,
            params.id,
            abortController.signal,
          )
          if (!eventSource) {
            return { acknowledged: true, questionId }
          }

          return streamResponse(eventSource, params.id, request, user.id)
        }

        // Handle send_message — store and optionally restart stage
        if (action === 'send_message') {
          const { message, queue } = parsed.data
          if (!message) {
            throw new ValidationError('message is required for send_message')
          }

          // Mid-stream steering: the client holds an open drafting stream, so
          // don't restart it — enqueue into the mailbox the running stage loop
          // drains at its next check. If the stream died without draining, the
          // message is still picked up by drain-on-start of the next run.
          if (queue) {
            await DesignSessionService.enqueueGuidance(params.id, {
              id: crypto.randomUUID(),
              text: message,
              createdAt: new Date().toISOString(),
              stage: session.stage as DesignSessionStage,
            })
            return { queued: true }
          }

          const current = await DesignSessionService.getById(params.id)
          if (current?.artifacts) {
            const artifacts: DesignArtifacts = {
              ...current.artifacts,
              clarifications: current.artifacts.clarifications,
              userMessages: [
                ...current.artifacts.userMessages,
                {
                  id: crypto.randomUUID(),
                  text: message,
                  createdAt: new Date().toISOString(),
                  stage: current.stage as DesignSessionStage,
                },
              ],
            }
            await DesignSessionService.updateArtifacts(
              params.id,
              artifacts,
              current.artifactsVersion,
            )
          }

          // A review gate re-enters its drafting stage so the guidance (and any
          // open per-item comments) are folded into an in-place revision run; a
          // drafting stage just restarts. Non-re-runnable stages fall through.
          const currentStage = current?.stage ?? session.stage
          const eventSource = await reRunFromReview(
            currentStage,
            params.id,
            abortController.signal,
          )
          if (eventSource) {
            return streamResponse(eventSource, params.id, request, user.id)
          }

          // No drafting re-run for this stage — just acknowledge
          return { acknowledged: true }
        }

        // Handle revise — re-run the current gate's drafting stage to fold in
        // per-item comments (and any guidance) with no new message of its own.
        // A comment PATCH doesn't change the stage, so the session fetched at the
        // top of the handler still reflects the current gate.
        if (action === 'revise') {
          const eventSource = await reRunFromReview(
            session.stage,
            session.id,
            abortController.signal,
          )
          if (eventSource) {
            return streamResponse(eventSource, session.id, request, user.id)
          }
          return { acknowledged: true }
        }

        // Handle part regeneration
        if (action === 'regenerate_part') {
          const { tempId, feedback } = parsed.data
          if (!tempId) {
            throw new ValidationError('tempId is required for regenerate_part')
          }

          const eventSource = designEngine.regeneratePart(
            params.id,
            tempId,
            feedback ?? undefined,
            abortController.signal,
          )
          return streamResponse(eventSource, params.id, request, user.id)
        }

        if (action === 'revise_board' || action === 'revise_firmware') {
          const { tempId, feedback } = parsed.data
          if (!tempId || !feedback) {
            throw new ValidationError(
              `tempId and feedback are required for ${action}`,
            )
          }
          const eventSource =
            action === 'revise_board'
              ? designEngine.runElectronicsStage(
                  params.id,
                  abortController.signal,
                  { boardTempId: tempId, feedback },
                )
              : designEngine.runFirmwareStage(
                  params.id,
                  abortController.signal,
                  { softwareTempId: tempId, feedback },
                )
          return streamResponse(eventSource, params.id, request, user.id)
        }

        if (action === 'revise_work_instruction') {
          const { tempId, feedback } = parsed.data
          if (!tempId || !feedback) {
            throw new ValidationError(
              'tempId (the instruction id) and feedback are required for revise_work_instruction',
            )
          }
          const eventSource = designEngine.runWorkInstructionsStage(
            params.id,
            abortController.signal,
            { instructionId: tempId, feedback },
          )
          return streamResponse(eventSource, params.id, request, user.id)
        }

        // The correction loop: `decide_changes` records the user's verdicts
        // on the changes awaiting approval and continues; `run_correction`
        // starts or resumes it.
        if (action === 'run_correction' || action === 'decide_changes') {
          if (action === 'decide_changes' && !parsed.data.decisions?.length) {
            throw new ValidationError(
              'decisions are required for decide_changes',
            )
          }
          const eventSource = designEngine.runCorrection(
            params.id,
            abortController.signal,
            action === 'decide_changes' ? parsed.data.decisions : undefined,
          )
          return streamResponse(eventSource, params.id, request, user.id)
        }

        // Handle streaming stages
        let eventSource: AsyncIterable<StageEvent>

        if (action === 'start_toolset') {
          eventSource = designEngine.runToolsetEstablishmentStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_requirements') {
          eventSource = designEngine.runRequirementsStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_bom') {
          eventSource = designEngine.runBomStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_cad_generation') {
          eventSource = designEngine.runCadGenerationStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_assembly_composition') {
          eventSource = designEngine.runAssemblyCompositionStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_electronics') {
          eventSource = designEngine.runElectronicsStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_firmware') {
          eventSource = designEngine.runFirmwareStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'start_work_instructions') {
          eventSource = designEngine.runWorkInstructionsStage(
            params.id,
            abortController.signal,
          )
        } else if (action === 'plan_simulation') {
          eventSource = designEngine.planSimulation(
            params.id,
            abortController.signal,
          )
        } else if (action === 'run_simulation') {
          eventSource = designEngine.runSimulation(
            params.id,
            abortController.signal,
          )
        } else {
          // 'resume' — continue whatever stage was in progress
          const source = draftingStageSource(
            session.stage,
            params.id,
            abortController.signal,
          )
          if (!source) {
            throw new ValidationError(
              `Cannot resume from stage: ${session.stage}`,
            )
          }
          eventSource = source
        }

        return streamResponse(eventSource, params.id, request, user.id)
      },
    ),
  ),
)

export default app
