// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { users } from './users'
import type { ConnectedAppAccess } from '@cascadia/commons/auth/connected-app-types'

/**
 * One person's approval of one app: written when they press Connect, live once
 * the app has traded the one-time code for tokens.
 *
 * Disconnecting deletes the row and its tokens; the fact that it happened is
 * kept in `auth_events`.
 *
 * There is no table of registered apps. An app is identified by the address of
 * a document it publishes about itself, which is read when somebody connects
 * it, so there is nothing to register and nothing an anonymous caller can fill.
 */
export const connectedApps = pgTable(
  'connected_apps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The app's client id: the https address of its published document. */
    clientId: text('client_id').notNull(),
    /** The name that document carried when the person approved it. */
    clientName: varchar('client_name', { length: 255 }).notNull(),
    access: varchar('access', { length: 16 })
      .$type<ConnectedAppAccess>()
      .notNull(),

    // The one-time code, and what the exchange has to match. Kept after use, so
    // a code presented twice is recognised as stolen rather than unknown.
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    codeExpiresAt: timestamp('code_expires_at', {
      withTimezone: true,
    }).notNull(),
    codeChallenge: varchar('code_challenge', { length: 64 }).notNull(),
    redirectUri: text('redirect_uri').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    /** When the code was exchanged. NULL means approved but never completed. */
    connectedAt: timestamp('connected_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    /** When the person must sign in again. NULL when policy sets no ceiling. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('uq_connected_apps_code_hash').on(table.codeHash),
    index('idx_connected_apps_user_id').on(table.userId),
  ],
)

/**
 * The tokens a connection holds. Only hashes are stored, as with API keys.
 */
export const connectedAppTokens = pgTable(
  'connected_app_tokens',
  {
    tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
    connectedAppId: uuid('connected_app_id')
      .notNull()
      .references(() => connectedApps.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 16 })
      .$type<'access' | 'refresh'>()
      .notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** Refresh tokens only: when this one was first traded for the next. */
    replacedAt: timestamp('replaced_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_connected_app_tokens_connected_app_id').on(table.connectedAppId),
  ],
)
