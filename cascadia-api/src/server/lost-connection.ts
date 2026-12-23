// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { isLostTypeQuery } from '../db/lost-connection'
import { logger } from '../logging/logger'

/**
 * Keep an app server running when the database closes a connection that is
 * just being opened, as it does to all of them when it restarts.
 *
 * Every other rejection nobody handled is a defect in an unknown place and
 * ends the process, as it does without this: Node takes what a listener throws
 * for an uncaught exception.
 *
 * To be called before the first query.
 */
export function surviveLostConnections(): void {
  process.on('unhandledRejection', (reason: unknown) => {
    if (!isLostTypeQuery(reason)) throw reason
    logger.warn(
      { module: 'db', err: reason },
      'A database connection was closed while it was being opened',
    )
  })
}
