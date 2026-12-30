// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { SessionService } from './SessionService'
import type { ToolContext } from './tools/permission-wrapper'
import { AccessControlService } from '@/auth/AccessControlService'
import { requireDesignAccess } from '@/auth/access'
import { PermissionDeniedError } from '@/errors'

/**
 * Which program an AI chat request spends against, and whether the caller may.
 *
 * The chat route used to take `programId` from the request body and hand it
 * straight to `isAIEnabled`, `loadProviderConfig` — the API key and monthly
 * token budget live there — and `createSession`, which stored it. Nothing
 * checked membership, so a non-member could name any program and spend its
 * key, exhaust its budget, and read its name back out of the system prompt.
 * The usage row was attributed to that program too, so the spend looked like
 * the victim's own.
 *
 * Two rules settle it:
 *
 *   - **An existing session's own `programId` wins.** Ownership of the session
 *     is already verified, and the program it was created under is the scope it
 *     was created under; a body value that disagrees is ignored rather than
 *     honoured. The in-app panel relies on this: it sends the page it is on
 *     with every turn (`./page-context`), and a conversation continued from
 *     another program's page must not move to that program's key.
 *   - **A new session's `programId` must be one the caller can reach**, the
 *     same `canAccessProgram` check the design-engine session route makes.
 *     `designId` is gated with `requireDesignAccess` for the same reason.
 *
 * A session with **no** program is deliberately still allowed: it resolves to
 * the GLOBAL provider configuration and budget, which is the instance admin's
 * own, not any program's. That is a decision, not an oversight — a user with
 * no program should still be able to ask the assistant a question.
 */
export interface ChatScope {
  /** The session to continue, or null when one must be created. */
  sessionId: string | null
  /**
   * The program every downstream decision uses — provider config, budget,
   * usage attribution, system-prompt context. Null means the global config.
   */
  programId: string | null
  /** The design context, under the same rule. */
  designId: string | null
}

export interface ChatScopeRequest {
  sessionId?: string | null
  programId?: string | null
  designId?: string | null
}

/**
 * The subset of `SessionService` this needs, so the rule can be unit-tested
 * without standing up a chat request.
 */
export type ChatScopeSessions = Pick<
  SessionService,
  'verifySessionOwnership' | 'getSession'
>

export async function resolveChatScope(
  userId: string,
  input: ChatScopeRequest,
  sessions: ChatScopeSessions,
): Promise<ChatScope> {
  if (input.sessionId) {
    const isOwner = await sessions.verifySessionOwnership(
      input.sessionId,
      userId,
    )
    if (!isOwner) {
      throw new PermissionDeniedError('session', 'access')
    }

    const session = await sessions.getSession(input.sessionId)
    if (session) {
      // The session's own scope, not the body's. A caller cannot re-point an
      // existing conversation at another program's key by sending a different
      // programId alongside its id.
      return {
        sessionId: session.id,
        programId: session.programId,
        designId: session.designId,
      }
    }
    // The id named a session that has since gone. Fall through and create a
    // fresh one under the body's scope, which is checked below.
  }

  const programId = input.programId ?? null
  const designId = input.designId ?? null

  if (programId) {
    const canAccess = await AccessControlService.canAccessProgram(
      userId,
      programId,
    )
    if (!canAccess) {
      throw new PermissionDeniedError('program', 'access')
    }
  }

  if (designId) {
    await requireDesignAccess(userId, designId)
  }

  return { sessionId: null, programId, designId }
}

/**
 * The context a chat turn's tools run in.
 *
 * `keyScope` is the part that is easy to leave out, and was: the chat route
 * accepts an API key like any other, and built this without the key's scope,
 * so every tool ran with all its owner's role permissions — a key drawn to
 * read documents could search parts, and preview and confirm a write. The
 * tools already narrow themselves to a scope they are given, as they do over
 * MCP; a session carries none, and is unaffected.
 */
export function chatToolContext(turn: {
  userId: string
  /** The scope of the API key that made the request; null for a session. */
  keyScope: Record<string, Array<string>> | null
  session: { id: string; programId: string | null; designId: string | null }
  mode: 'chat' | 'search'
}): ToolContext {
  return {
    userId: turn.userId,
    keyScope: turn.keyScope,
    sessionId: turn.session.id,
    programId: turn.session.programId || undefined,
    designId: turn.session.designId || undefined,
    // A panel is rendering this session's results: tools may store
    // dialogs for it (see `@/ai/dialogs`).
    surface: turn.mode,
  }
}
