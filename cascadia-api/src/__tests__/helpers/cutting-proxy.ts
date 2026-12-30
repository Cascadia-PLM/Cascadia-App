// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The test database, behind a line that is cut at a chosen moment.
 *
 * What a process makes of a lost connection depends on what the connection was
 * doing, and ending connections at random hits the few milliseconds of opening
 * one only now and then. This hits the step it is told to, every time. The
 * driver opens a connection by question and answer, so hanging up in place of
 * answering its n-th question finds it waiting for exactly that one.
 */

import net from 'node:net'

export interface Cut {
  /**
   * The question that is not answered, from 1: to be let in, to sign in in two
   * steps, for the array types, and then what the application asks.
   */
  atQuestion: number
  /**
   * As a server does that is told to stop, which says so first, or as one that
   * is gone.
   */
  as: 'shutdown' | 'crash'
}

export interface CuttingProxy {
  /** The database's URL, through the proxy. */
  url: string
  close: () => Promise<void>
}

/** The server's last message to a session it ends for a shutdown. */
function shutdownNotice(): Buffer {
  const fields = Buffer.from(
    'SFATAL\0VFATAL\0C57P01\0Mthe server is shutting down\0\0',
  )
  const head = Buffer.from('E____')
  head.writeInt32BE(fields.length + 4, 1)
  return Buffer.concat([head, fields])
}

/** Cut the first connections as `cuts` says, one each, and no others. */
export async function cuttingProxy(
  databaseUrl: string,
  cuts: ReadonlyArray<Cut>,
): Promise<CuttingProxy> {
  const target = new URL(databaseUrl)
  const waiting = [...cuts]
  const open = new Set<net.Socket>()

  const proxy = net.createServer((client) => {
    const cut = waiting.shift()
    const server = net.connect(Number(target.port || 5432), target.hostname)
    for (const socket of [client, server]) {
      open.add(socket)
      socket.on('error', () => {})
      socket.on('close', () => {
        open.delete(socket)
        client.destroy()
        server.destroy()
      })
    }
    let questions = 0
    client.on('data', (question) => {
      questions += 1
      if (questions !== cut?.atQuestion) server.write(question)
      else if (cut.as === 'shutdown') client.end(shutdownNotice())
      else client.resetAndDestroy()
    })
    server.on('data', (answer) => client.write(answer))
  })

  await new Promise<void>((resolve) => {
    proxy.listen(0, '127.0.0.1', resolve)
  })
  const url = new URL(databaseUrl)
  url.hostname = '127.0.0.1'
  url.port = String((proxy.address() as net.AddressInfo).port)

  return {
    url: url.toString(),
    close: () =>
      new Promise((resolve) => {
        proxy.close(() => resolve())
        for (const socket of open) socket.destroy()
      }),
  }
}
