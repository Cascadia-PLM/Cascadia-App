// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * VaultStorage contract tests
 *
 * Every backend must classify the same refusals the same way — a crafted path is a `ValidationError`, a path the backend does
 * not hold is a `NotFoundError` from `retrieve`/`createReadStream`/`getSize`
 * — because `handleApiError` maps those classes to specific HTTP statuses
 * and anything else falls through to an opaque 500. This suite runs the
 * same assertions against every backend (the object stores backed by in-memory
 * stand-ins for their SDK clients) so that contract can't drift again, and so
 * the next backend has something to satisfy.
 *
 * A stand-in only throws the errors we believe the service throws. To run the
 * Azure rows against a real one, set TEST_AZURE_STORAGE_CONNECTION_STRING —
 * Azurite (`npx azurite-blob --inMemoryPersistence`) is enough. The suite makes
 * a container for itself and deletes it afterwards.
 *
 * `createReadStream` carries a second obligation, invisible from its result:
 * it must not read ahead of its reader, and cancelling must release the file
 * handle or socket.
 *
 * Run: npm run test -- src/vault/storage/vault-storage-contract.test.ts
 */

import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { BlobServiceClient } from '@azure/storage-blob'
import { AzureBlobStorage } from './azure-blob-storage'
import { LocalFileStorage } from './local-storage'
import { S3Storage } from './s3-storage'
import type { S3Client } from '@aws-sdk/client-s3'
import type { ContainerClient } from '@azure/storage-blob'
import type { VaultStorage } from './types'
import { NotFoundError, ValidationError } from '@/errors'

/**
 * Minimal in-memory stand-in for `S3Client` — implements only the commands
 * `S3Storage` issues, backed by a `Map` instead of a bucket, and shaped to
 * throw the same `name`d errors the real SDK throws on a miss so
 * `S3Storage`'s `isNotFoundError` branch exercises for real.
 */
class InMemoryS3Client {
  private objects = new Map<string, Buffer>()
  lastBody?: ObjectBody

  async send(
    command: unknown,
  ): Promise<{ Body?: Readable; ContentLength?: number }> {
    if (command instanceof PutObjectCommand) {
      const key = command.input.Key as string
      this.objects.set(key, await toBuffer(command.input.Body))
      return {}
    }
    if (command instanceof GetObjectCommand) {
      const key = command.input.Key as string
      const data = this.objects.get(key)
      if (data === undefined) throw sdkNotFoundError('NoSuchKey')
      this.lastBody = new ObjectBody(data)
      return { Body: this.lastBody }
    }
    if (command instanceof HeadObjectCommand) {
      const key = command.input.Key as string
      const data = this.objects.get(key)
      if (data === undefined) throw sdkNotFoundError('NotFound')
      return { ContentLength: data.length }
    }
    if (command instanceof DeleteObjectCommand) {
      const key = command.input.Key as string
      this.objects.delete(key)
      return {}
    }
    throw new Error(
      `Unsupported command in InMemoryS3Client: ${(command as { constructor: { name: string } }).constructor.name}`,
    )
  }
}

/**
 * A response body that arrives in pieces, as one read off a socket does, and
 * counts what was taken from it the way `fs.ReadStream` does.
 */
class ObjectBody extends Readable {
  bytesRead = 0

  constructor(private data: Buffer) {
    super()
  }

  override _read(size: number): void {
    const chunk = this.data.subarray(this.bytesRead, this.bytesRead + size)
    this.bytesRead += chunk.length
    this.push(chunk.length > 0 ? chunk : null)
  }
}

function sdkNotFoundError(name: 'NoSuchKey' | 'NotFound'): Error {
  const error = new Error(name)
  error.name = name
  return error
}

/**
 * The same for Azure's `ContainerClient`: the blob operations
 * `AzureBlobStorage` issues, with a miss shaped like the SDK's `RestError`.
 */
class InMemoryContainerClient {
  private blobs = new Map<string, Buffer>()
  lastBody?: ObjectBody

  getBlockBlobClient(name: string) {
    const read = () => {
      const data = this.blobs.get(name)
      return data === undefined
        ? Promise.reject(restError('BlobNotFound'))
        : Promise.resolve(data)
    }
    return {
      uploadData: (data: Buffer) => {
        this.blobs.set(name, data)
        return Promise.resolve()
      },
      uploadStream: async (stream: Readable) => {
        this.blobs.set(name, await toBuffer(stream))
      },
      downloadToBuffer: read,
      download: async () => {
        this.lastBody = new ObjectBody(await read())
        return { readableStreamBody: this.lastBody }
      },
      getProperties: async () => ({ contentLength: (await read()).length }),
      deleteIfExists: () =>
        Promise.resolve({ succeeded: this.blobs.delete(name) }),
    }
  }
}

/**
 * As the SDK raises it: both 404s carry the same status and differ in
 * `details.errorCode`. The top-level `code` is left out because the SDK leaves
 * it unset whenever the refused request was a HEAD.
 */
function restError(errorCode: 'BlobNotFound' | 'ContainerNotFound'): Error {
  return Object.assign(new Error(errorCode), {
    name: 'RestError',
    statusCode: 404,
    details: { errorCode },
  })
}

async function toBuffer(body: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(body)) return body
  const chunks: Array<Buffer> = []
  for await (const chunk of body as AsyncIterable<Buffer | Uint8Array>) {
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

interface BackendUnderTest {
  name: string
  create: () => VaultStorage | Promise<VaultStorage>
  /** Watch for the Node stream behind the next `createReadStream`. */
  watchSource: () => () => { bytesRead: number; closed: boolean }
  cleanup: () => Promise<void>
}

const liveAzure = process.env.TEST_AZURE_STORAGE_CONNECTION_STRING

function liveAzureBackend(connectionString: string): BackendUnderTest {
  const container = `vault-contract-${Date.now()}`
  const client =
    BlobServiceClient.fromConnectionString(connectionString).getContainerClient(
      container,
    )
  return {
    name: 'AzureBlobStorage (live)',
    create: async () => {
      await client.create()
      return new AzureBlobStorage({
        container,
        connectionString,
        keyPrefix: 'prefix',
      })
    },
    watchSource: () => {
      const toWeb = vi.spyOn(Readable, 'toWeb')
      return () => {
        // The SDK's stream has no `bytesRead`. `offset` is where it would
        // resume from after a dropped connection, so it counts the same thing.
        const body = toWeb.mock.lastCall![0] as Readable & { offset: number }
        return {
          get bytesRead() {
            return body.offset
          },
          get closed() {
            return body.closed
          },
        }
      }
    },
    cleanup: async () => {
      await client.delete()
    },
  }
}

describe.each<BackendUnderTest>(
  (() => {
    let localRoot: string
    const s3Client = new InMemoryS3Client()
    const containerClient = new InMemoryContainerClient()
    return [
      {
        name: 'LocalFileStorage',
        create: () => {
          localRoot = path.join(
            os.tmpdir(),
            `vault-contract-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          )
          return new LocalFileStorage(localRoot)
        },
        watchSource: () => {
          const open = vi.spyOn(fs, 'createReadStream')
          return () => open.mock.results.at(-1)!.value as fs.ReadStream
        },
        cleanup: async () => {
          await fs.promises.rm(localRoot, { recursive: true, force: true })
        },
      },
      {
        name: 'S3Storage',
        create: () =>
          new S3Storage({
            bucket: 'contract-test-bucket',
            client: s3Client as unknown as S3Client,
          }),
        watchSource: () => () => s3Client.lastBody!,
        cleanup: async () => {},
      },
      {
        name: 'AzureBlobStorage',
        create: () =>
          new AzureBlobStorage({
            container: 'contract-test-container',
            client: containerClient as unknown as ContainerClient,
          }),
        watchSource: () => () => containerClient.lastBody!,
        cleanup: async () => {},
      },
      ...(liveAzure ? [liveAzureBackend(liveAzure)] : []),
    ]
  })(),
)('VaultStorage contract: $name', (backend) => {
  let storage: VaultStorage

  beforeAll(async () => {
    storage = await backend.create()
  })

  afterAll(async () => {
    await backend.cleanup()
  })

  describe('path traversal guards', () => {
    it('rejects a relative path containing ".." with ValidationError', async () => {
      await expect(
        storage.store('../outside.txt', Buffer.from('data')),
      ).rejects.toThrow(ValidationError)
    })

    it('rejects an absolute path with ValidationError', async () => {
      await expect(
        storage.store('/etc/passwd', Buffer.from('data')),
      ).rejects.toThrow(ValidationError)
    })
  })

  describe('missing files', () => {
    it('throws NotFoundError from retrieve', async () => {
      await expect(
        storage.retrieve('contract-missing-retrieve.txt'),
      ).rejects.toThrow(NotFoundError)
    })

    it('throws NotFoundError from createReadStream', async () => {
      await expect(
        storage.createReadStream('contract-missing-stream.txt'),
      ).rejects.toThrow(NotFoundError)
    })

    it('throws NotFoundError from getSize', async () => {
      await expect(
        storage.getSize('contract-missing-size.txt'),
      ).rejects.toThrow(NotFoundError)
    })
  })

  describe('round trip', () => {
    it('stores, retrieves, sizes, and deletes a valid path', async () => {
      const testPath = 'contract/round-trip.txt'
      const content = Buffer.from('contract test content')

      await storage.store(testPath, content)
      expect(await storage.exists(testPath)).toBe(true)
      expect(await storage.getSize(testPath)).toBe(content.length)

      const retrieved = await storage.retrieve(testPath)
      expect(retrieved.toString()).toBe(content.toString())

      await storage.delete(testPath)
      expect(await storage.exists(testPath)).toBe(false)
    })

    // Names the vault really stores: spaces survive sanitization, and a
    // Windows host hands over backslashes.
    it('streams back what it stored, under a name a URL would mangle', async () => {
      const content = Buffer.alloc(300_000, 'cascadia')
      await storage.store('contract/bracket #2 50%.step', content)

      const stream = await storage.createReadStream(
        'contract/bracket #2 50%.step',
      )
      expect((await toBuffer(stream)).equals(content)).toBe(true)

      await storage.delete('contract/bracket #2 50%.step')
    })

    it('holds an empty file', async () => {
      await storage.store('contract/empty.txt', Buffer.alloc(0))
      expect(await storage.getSize('contract/empty.txt')).toBe(0)
      expect(await storage.retrieve('contract/empty.txt')).toHaveLength(0)
      await storage.delete('contract/empty.txt')
    })

    it('deletes a file that is not there without an error', async () => {
      await expect(
        storage.delete('contract/never-stored.txt'),
      ).resolves.toBeUndefined()
    })
  })

  describe('streaming a large file', () => {
    const testPath = 'contract/large.bin'
    const content = randomBytes(8 * 1024 * 1024)

    beforeAll(() => storage.store(testPath, content))

    it('does not read ahead of a stalled reader, and cancel closes the source', async () => {
      const openedSource = backend.watchSource()
      const stream = await storage.createReadStream(testPath)
      const reader = stream.getReader()
      await reader.read()
      // Ample time to read all 8 MB, if nothing is holding the source back.
      await sleep(200)

      const source = openedSource()
      expect(source.bytesRead).toBeLessThan(1024 * 1024)
      expect(source.closed).toBe(false)

      await reader.cancel()
      await vi.waitFor(() => expect(source.closed).toBe(true))
    })

    it('delivers every byte in order, then closes the source', async () => {
      const openedSource = backend.watchSource()
      const stream = await storage.createReadStream(testPath)

      const received = await new Response(stream).arrayBuffer()

      expect(content.equals(Buffer.from(received))).toBe(true)
      await vi.waitFor(() => expect(openedSource().closed).toBe(true))
    })
  })
})

/**
 * A container that is missing or misspelled is a 404 from Azure, like a missing
 * blob. Read as one, a misconfigured vault answers "no such file" to every
 * download and "false" to every existence check, and nobody looks at the
 * configuration.
 */
describe('AzureBlobStorage against a container that does not exist', () => {
  const refusing = () => Promise.reject(restError('ContainerNotFound'))
  const storage = liveAzure
    ? new AzureBlobStorage({
        container: 'vault-contract-no-such-container',
        connectionString: liveAzure,
      })
    : new AzureBlobStorage({
        container: 'missing',
        client: {
          getBlockBlobClient: () => ({
            downloadToBuffer: refusing,
            download: refusing,
            getProperties: refusing,
          }),
        } as unknown as ContainerClient,
      })

  it.each([
    ['retrieve', () => storage.retrieve('a.txt')],
    ['createReadStream', () => storage.createReadStream('a.txt')],
    ['getSize', () => storage.getSize('a.txt')],
    ['exists', () => storage.exists('a.txt')],
  ])('%s reports the fault, not a missing file', async (_name, call) => {
    const error: unknown = await call().then(
      () => null,
      (thrown: unknown) => thrown,
    )
    expect(error).toMatchObject({
      details: { errorCode: 'ContainerNotFound' },
    })
    expect(error).not.toBeInstanceOf(NotFoundError)
  })
})

describe('S3Storage getSize with a HeadObject response missing ContentLength', () => {
  it('throws an untyped Error, not NotFoundError or ValidationError', async () => {
    const client = {
      send: (command: unknown) => {
        if (command instanceof HeadObjectCommand) return Promise.resolve({})
        return Promise.reject(new Error('unexpected command'))
      },
    }
    const storage = new S3Storage({
      bucket: 'contract-test-bucket',
      client: client as unknown as S3Client,
    })

    try {
      await storage.getSize('some-file.txt')
      expect.fail('expected getSize to throw')
    } catch (error) {
      expect(error).not.toBeInstanceOf(NotFoundError)
      expect(error).not.toBeInstanceOf(ValidationError)
      expect((error as Error).message).toBe(
        'Unable to get size for: some-file.txt',
      )
    }
  })
})
