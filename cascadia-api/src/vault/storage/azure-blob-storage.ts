// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Readable } from 'node:stream'

import { NotFoundError } from '../../errors'
import { toObjectKey } from './object-key'
import type { BlockBlobClient, ContainerClient } from '@azure/storage-blob'

import type { AzureBlobStorageConfig, VaultStorage } from './types'

/**
 * Extended config that allows injecting a container client (for testing)
 */
export interface AzureBlobStorageConfigWithClient extends AzureBlobStorageConfig {
  client?: ContainerClient
}

/** Times a download that loses its connection resumes where it stopped. */
const DOWNLOAD_RESUMES = 3

/**
 * Azure Blob Storage implementation
 * Stores files as block blobs in one container of a storage account
 */
export class AzureBlobStorage implements VaultStorage {
  readonly type = 'azure' as const
  private readonly config: AzureBlobStorageConfig
  private readonly keyPrefix: string
  private client: Promise<ContainerClient> | null

  constructor(config: AzureBlobStorageConfigWithClient) {
    this.config = config
    this.keyPrefix = config.keyPrefix || ''
    this.client = config.client ? Promise.resolve(config.client) : null
  }

  async store(
    relativePath: string,
    data: Buffer | ReadableStream,
  ): Promise<void> {
    const blob = await this.getBlob(relativePath)

    if (data instanceof Buffer) {
      await blob.uploadData(data)
      return
    }

    // Convert Web ReadableStream to Node.js Readable
    await blob.uploadStream(
      // eslint-disable-next-line @typescript-eslint/consistent-type-imports
      Readable.fromWeb(data as import('stream/web').ReadableStream),
    )
  }

  async retrieve(relativePath: string): Promise<Buffer> {
    const blob = await this.getBlob(relativePath)
    return orNotFound(relativePath, 'retrieve', () => blob.downloadToBuffer())
  }

  async createReadStream(relativePath: string): Promise<ReadableStream> {
    const blob = await this.getBlob(relativePath)
    const response = await orNotFound(relativePath, 'createReadStream', () =>
      blob.download(0, undefined, { maxRetryRequests: DOWNLOAD_RESUMES }),
    )

    if (!response.readableStreamBody) {
      throw new Error(`Azure returned no body for: ${relativePath}`)
    }

    // `toWeb` pulls on demand, so a slow client holds the download back
    // instead of the whole file queueing in memory.
    return Readable.toWeb(
      response.readableStreamBody as Readable,
    ) as unknown as ReadableStream
  }

  async delete(relativePath: string): Promise<void> {
    const blob = await this.getBlob(relativePath)
    // Matches S3: deleting a blob that is not there is not an error.
    await blob.deleteIfExists()
  }

  async exists(relativePath: string): Promise<boolean> {
    const blob = await this.getBlob(relativePath)
    try {
      // Not `blob.exists()`: that answers false for a missing *container* too,
      // which would report a misconfigured vault as a vault without the file.
      await blob.getProperties()
      return true
    } catch (error: unknown) {
      if (isBlobNotFound(error)) return false
      throw error
    }
  }

  async getSize(relativePath: string): Promise<number> {
    const blob = await this.getBlob(relativePath)
    const { contentLength } = await orNotFound(relativePath, 'getSize', () =>
      blob.getProperties(),
    )

    if (contentLength === undefined) {
      throw new Error(`Unable to get size for: ${relativePath}`)
    }

    return contentLength
  }

  private async getBlob(relativePath: string): Promise<BlockBlobClient> {
    // The path is checked before anything connects.
    const key = toObjectKey(relativePath, this.keyPrefix)
    this.client ??= connect(this.config)
    return (await this.client).getBlockBlobClient(key)
  }
}

/**
 * The Azure SDKs are loaded here, on first use, and not at the top of the
 * file: together they add close to a second to the start of every server and
 * worker, and most deployments keep their vault somewhere else.
 */
async function connect(
  config: AzureBlobStorageConfig,
): Promise<ContainerClient> {
  const { BlobServiceClient } = await import('@azure/storage-blob')

  if (config.connectionString) {
    return BlobServiceClient.fromConnectionString(
      config.connectionString,
    ).getContainerClient(config.container)
  }

  const accountUrl =
    config.endpoint ||
    (config.account && `https://${config.account}.blob.core.windows.net`)
  if (!accountUrl) {
    throw new Error(
      'Azure Blob storage requires a connection string, an account name or an endpoint',
    )
  }

  // Managed identity, workload identity or a service principal, whichever the
  // environment offers — the SDK reads its own AZURE_* variables.
  const { DefaultAzureCredential } = await import('@azure/identity')
  return new BlobServiceClient(
    accountUrl,
    new DefaultAzureCredential(),
  ).getContainerClient(config.container)
}

async function orNotFound<T>(
  relativePath: string,
  operation: string,
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request()
  } catch (error: unknown) {
    if (isBlobNotFound(error)) {
      throw new NotFoundError('File', relativePath, { operation })
    }
    throw error
  }
}

/**
 * Whether Azure answered that this blob does not exist.
 *
 * A missing container is a 404 as well, and is deliberately not one of these:
 * it means the vault is misconfigured, and reporting it as a missing file
 * would hide that behind a "not found" on every download.
 */
function isBlobNotFound(error: unknown): boolean {
  // `details.errorCode` and not `code`: a HEAD response has no body, so the SDK
  // leaves `code` unset on the misses of `getProperties` and `downloadToBuffer`.
  if (!error || typeof error !== 'object' || !('details' in error)) return false
  const details = error.details as { errorCode?: string } | undefined
  return details?.errorCode === 'BlobNotFound'
}
