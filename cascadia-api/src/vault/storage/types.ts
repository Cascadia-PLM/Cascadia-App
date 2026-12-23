// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Vault storage interface - abstracts the underlying storage mechanism
 * Implementations: LocalFileStorage, S3Storage, AzureBlobStorage
 *
 * Throw contract, binding on every implementation: a `path` that traverses
 * outside the vault root (contains `..`, or is absolute) throws
 * `ValidationError` from `@/errors`; a `path` the backend does not hold
 * throws `NotFoundError` from `retrieve`, `createReadStream`, and `getSize`.
 * These propagate through `handleApiError`, which classifies by error class
 * (`ValidationError` -> 400, `NotFoundError` -> 404) — an implementation that
 * throws a bare `Error` for either case degrades that refusal to a 500 with
 * its message replaced by "An unexpected error occurred", and logs an
 * operational client error as a non-operational server fault. A backend
 * fault genuinely outside the client's control (e.g. a malformed response
 * from the storage service) may still throw untyped.
 */
export interface VaultStorage {
  /** The backend this adapter implements, as persisted on vault_files rows. */
  readonly type: StorageConfig['type']

  /**
   * Store a file in the vault
   * @param path Relative path from vault root
   * @param data File data as Buffer or ReadableStream
   * @returns Promise that resolves when file is stored
   */
  store: (path: string, data: Buffer | ReadableStream) => Promise<void>

  /**
   * Retrieve a file from the vault
   * @param path Relative path from vault root
   * @returns Promise that resolves to file data as Buffer
   */
  retrieve: (path: string) => Promise<Buffer>

  /**
   * Stream a file from the vault (for large files)
   *
   * The backend is read only as fast as the reader consumes, so memory stays
   * bounded however slow the client is. The other side of that: the file handle
   * or socket stays open until the stream ends, so whoever receives it must read
   * it to the end or `cancel()` it.
   * @param path Relative path from vault root
   * @returns Promise that resolves to ReadableStream
   */
  createReadStream: (path: string) => Promise<ReadableStream>

  /**
   * Delete a file from the vault
   * @param path Relative path from vault root
   * @returns Promise that resolves when file is deleted
   */
  delete: (path: string) => Promise<void>

  /**
   * Check if a file exists in the vault
   * @param path Relative path from vault root
   * @returns Promise that resolves to true if file exists
   */
  exists: (path: string) => Promise<boolean>

  /**
   * Get file size in bytes
   * @param path Relative path from vault root
   * @returns Promise that resolves to file size in bytes
   */
  getSize: (path: string) => Promise<number>
}

/**
 * File metadata for uploads
 */
export interface FileUploadMetadata {
  originalFileName: string
  mimeType: string
  size: number
  description?: string
  [key: string]: any // Allow additional metadata
}

/**
 * Storage configuration
 */
export interface StorageConfig {
  type: 'local' | 's3' | 'azure'
  rootPath?: string // For local storage
  bucket?: string // For S3
  region?: string // For S3
  keyPrefix?: string // For S3 and Azure - optional prefix for all keys
  credentials?: {
    accessKeyId?: string
    secretAccessKey?: string
  }
  container?: string // For Azure
  account?: string // For Azure
  endpoint?: string // For Azure
  connectionString?: string // For Azure
}

/**
 * S3-specific storage configuration
 */
export interface S3StorageConfig {
  bucket: string
  region?: string
  keyPrefix?: string
  credentials?: {
    accessKeyId: string
    secretAccessKey: string
  }
  endpoint?: string // For S3-compatible services like MinIO
  forcePathStyle?: boolean // For S3-compatible services
}

/**
 * Azure Blob Storage configuration.
 *
 * `connectionString` carries its own account, endpoint and key. Without one,
 * the account is reached with the identity the process runs as, so either
 * `account` or `endpoint` has to name it.
 */
export interface AzureBlobStorageConfig {
  container: string
  keyPrefix?: string
  connectionString?: string
  account?: string
  endpoint?: string // For sovereign clouds and custom domains
}
