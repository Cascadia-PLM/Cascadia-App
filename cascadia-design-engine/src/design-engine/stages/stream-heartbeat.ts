// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A model stream that says when it has gone quiet.
 *
 * A provider stream can be silent for minutes for two very different reasons:
 * the model is thinking (current Claude models think before every turn and
 * send nothing while they do), or the connection has died without an error.
 * From the consumer's side they look the same — no chunk — and the stage used
 * to treat both the same way: wait, with a "Processing…" line, forever.
 *
 * This wraps the stream so the consumer is told at intervals that nothing has
 * arrived (which it can show the user as elapsed time), and once the silence
 * outlasts any plausible think it is told the stream has stalled, so the
 * request can be torn down and retried instead of holding a session open
 * until someone notices.
 */

export type HeartbeatItem<T> =
  | { kind: 'chunk'; chunk: T }
  /** Nothing has arrived for `idleMs`; the stream is still being awaited. */
  | { kind: 'idle'; idleMs: number }
  /** Nothing arrived for the stall limit. The iteration ends after this. */
  | { kind: 'stalled'; idleMs: number }

export interface HeartbeatOptions {
  /** How often to report silence. */
  intervalMs: number
  /** Silence after which the stream is declared stalled. */
  stallMs: number
}

export async function* withHeartbeat<T>(
  stream: AsyncIterable<T>,
  options: HeartbeatOptions,
): AsyncGenerator<HeartbeatItem<T>> {
  const iterator = stream[Symbol.asyncIterator]()
  let lastChunkAt = Date.now()
  let pending: Promise<IteratorResult<T>> | null = null

  try {
    for (;;) {
      pending ??= iterator.next()

      let timer: ReturnType<typeof setTimeout> | undefined
      const tick = new Promise<'tick'>((resolve) => {
        timer = setTimeout(() => resolve('tick'), options.intervalMs)
      })
      let settled: IteratorResult<T> | 'tick'
      try {
        settled = await Promise.race([pending, tick])
      } finally {
        clearTimeout(timer)
      }

      if (settled === 'tick') {
        const idleMs = Date.now() - lastChunkAt
        if (idleMs >= options.stallMs) {
          yield { kind: 'stalled', idleMs }
          return
        }
        yield { kind: 'idle', idleMs }
        continue
      }

      pending = null
      if (settled.done) return
      lastChunkAt = Date.now()
      yield { kind: 'chunk', chunk: settled.value }
    }
  } finally {
    // The consumer left early (a break, an abort, a stall): let the source
    // release its connection. A still-pending next() must not become an
    // unhandled rejection when the request is torn down underneath it.
    pending?.catch(() => undefined)
    await iterator.return?.().catch(() => undefined)
  }
}
