// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { SettingKeys, SettingsService } from '../../config/SettingsService'
import { AzureBlobStorage } from './azure-blob-storage'
import { LocalFileStorage } from './local-storage'
import { S3Storage } from './s3-storage'
import type { StorageConfig, VaultStorage } from './types'

import type { VaultConfigInfo } from '@cascadia/commons/vault/types'
// Wire types live in commons so the web can name them; re-exported so
// server callers keep importing them from here.
export type { VaultConfigInfo } from '@cascadia/commons/vault/types'

/**
 * The Azure settings as the environment states them. An empty variable reads as
 * unset: the compose templates pass every one through, filled in or not.
 */
function azureConfigFromEnv() {
  return {
    container: process.env.AZURE_STORAGE_CONTAINER || undefined,
    account: process.env.AZURE_STORAGE_ACCOUNT || undefined,
    endpoint: process.env.AZURE_STORAGE_ENDPOINT || undefined,
    keyPrefix: process.env.AZURE_STORAGE_KEY_PREFIX || undefined,
    connectionString: process.env.AZURE_STORAGE_CONNECTION_STRING || undefined,
  }
}

/** The account a connection string names — the one part of it safe to show. */
function accountInConnectionString(
  connectionString: string | undefined,
): string | undefined {
  return connectionString?.match(/(?:^|;)\s*AccountName=([^;]+)/i)?.[1]
}

/**
 * Factory for creating storage instances based on configuration
 */
export class StorageFactory {
  private static cachedStorage: VaultStorage | null = null
  private static cachedRootPath: string | null = null

  /**
   * Create a storage instance from configuration
   */
  static create(config: StorageConfig): VaultStorage {
    switch (config.type) {
      case 'local':
        if (!config.rootPath) {
          throw new Error('Local storage requires rootPath in configuration')
        }
        return new LocalFileStorage(config.rootPath)

      case 's3':
        if (!config.bucket) {
          throw new Error('S3 storage requires bucket in configuration')
        }
        return new S3Storage({
          bucket: config.bucket,
          region: config.region,
          keyPrefix: config.keyPrefix,
          credentials: config.credentials
            ? {
                accessKeyId: config.credentials.accessKeyId!,
                secretAccessKey: config.credentials.secretAccessKey!,
              }
            : undefined,
        })

      case 'azure':
        if (!config.container) {
          throw new Error(
            'Azure Blob storage requires a container (AZURE_STORAGE_CONTAINER)',
          )
        }
        if (!config.connectionString && !config.account && !config.endpoint) {
          throw new Error(
            'Azure Blob storage requires AZURE_STORAGE_CONNECTION_STRING, or AZURE_STORAGE_ACCOUNT (or AZURE_STORAGE_ENDPOINT) to sign in with the identity the process runs as',
          )
        }
        return new AzureBlobStorage({
          container: config.container,
          keyPrefix: config.keyPrefix,
          connectionString: config.connectionString,
          account: config.account,
          endpoint: config.endpoint,
        })

      default:
        throw new Error(`Unknown storage type: ${config.type}`)
    }
  }

  /**
   * Create storage from environment variables
   * Defaults to local storage with VAULT_ROOT or ./vault
   *
   * For S3:
   * - S3_BUCKET: bucket name (required)
   * - S3_REGION: AWS region (optional, defaults to us-east-1)
   * - S3_KEY_PREFIX: optional key prefix
   * - S3_ENDPOINT: optional endpoint for S3-compatible services
   * - S3_ACCESS_KEY_ID: optional explicit credentials
   * - S3_SECRET_ACCESS_KEY: optional explicit credentials
   *
   * For Azure Blob Storage:
   * - AZURE_STORAGE_CONTAINER: container name (required)
   * - AZURE_STORAGE_CONNECTION_STRING: account and key in one; wins when set
   * - AZURE_STORAGE_ACCOUNT: account to reach with the process's own identity
   * - AZURE_STORAGE_ENDPOINT: blob endpoint, for sovereign clouds and custom
   *   domains (optional, derived from the account name)
   * - AZURE_STORAGE_KEY_PREFIX: optional prefix for all blob names
   */
  static createFromEnv(): VaultStorage {
    const storageType = (process.env.VAULT_TYPE ||
      'local') as StorageConfig['type']

    if (storageType === 's3') {
      const bucket = process.env.S3_BUCKET
      if (!bucket) {
        throw new Error(
          'S3_BUCKET environment variable is required when VAULT_TYPE=s3',
        )
      }

      // Build credentials only if explicitly provided
      const accessKeyId = process.env.S3_ACCESS_KEY_ID
      const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
      const credentials =
        accessKeyId && secretAccessKey
          ? { accessKeyId, secretAccessKey }
          : undefined

      return new S3Storage({
        bucket,
        region: process.env.S3_REGION,
        keyPrefix: process.env.S3_KEY_PREFIX,
        endpoint: process.env.S3_ENDPOINT,
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
        credentials,
      })
    }

    if (storageType === 'azure') {
      return StorageFactory.create({ type: 'azure', ...azureConfigFromEnv() })
    }

    const rootPath = process.env.VAULT_ROOT || './vault'
    const config: StorageConfig = {
      type: storageType,
      rootPath: rootPath,
    }

    return StorageFactory.create(config)
  }

  /**
   * Create storage from database settings, falling back to environment variables.
   * This is the preferred method for production use.
   */
  static async createFromSettings(): Promise<VaultStorage> {
    const storageType = (process.env.VAULT_TYPE ||
      'local') as StorageConfig['type']

    // Object stores use createFromEnv (no database settings support yet)
    if (storageType === 's3' || storageType === 'azure') {
      const cacheKey =
        storageType === 's3'
          ? `s3:${process.env.S3_BUCKET}:${process.env.S3_KEY_PREFIX || ''}`
          : `azure:${process.env.AZURE_STORAGE_CONTAINER}:${process.env.AZURE_STORAGE_KEY_PREFIX || ''}`
      if (this.cachedStorage && this.cachedRootPath === cacheKey) {
        return this.cachedStorage
      }

      this.cachedStorage = StorageFactory.createFromEnv()
      this.cachedRootPath = cacheKey
      return this.cachedStorage
    }

    // Try to get vault root from database settings
    const dbVaultRoot = await SettingsService.getValue(SettingKeys.VAULT_ROOT)

    // Use database setting if available, otherwise fall back to env
    const rootPath = dbVaultRoot || process.env.VAULT_ROOT || './vault'

    // Check if we can reuse cached storage
    if (this.cachedStorage && this.cachedRootPath === rootPath) {
      return this.cachedStorage
    }

    const config: StorageConfig = {
      type: storageType,
      rootPath: rootPath,
    }

    // Cache the storage instance
    this.cachedStorage = StorageFactory.create(config)
    this.cachedRootPath = rootPath

    return this.cachedStorage
  }

  /**
   * Clear the cached storage instance.
   * Call this when settings change to force recreation.
   */
  static clearCache(): void {
    this.cachedStorage = null
    this.cachedRootPath = null
  }

  /**
   * Get the current vault root path from settings or environment
   */
  static async getVaultRoot(): Promise<string> {
    const dbVaultRoot = await SettingsService.getValue(SettingKeys.VAULT_ROOT)
    return dbVaultRoot || process.env.VAULT_ROOT || './vault'
  }

  /**
   * Get configuration info without creating a storage instance.
   * Returns the effective configuration with source tracking.
   */
  static async getConfigInfo(): Promise<VaultConfigInfo> {
    // Check environment variables
    const envVars = {
      VAULT_TYPE: !!process.env.VAULT_TYPE,
      VAULT_ROOT: !!process.env.VAULT_ROOT,
      S3_BUCKET: !!process.env.S3_BUCKET,
      S3_REGION: !!process.env.S3_REGION,
      S3_KEY_PREFIX: !!process.env.S3_KEY_PREFIX,
      S3_ENDPOINT: !!process.env.S3_ENDPOINT,
      S3_ACCESS_KEY_ID: !!process.env.S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: !!process.env.S3_SECRET_ACCESS_KEY,
      S3_FORCE_PATH_STYLE: !!process.env.S3_FORCE_PATH_STYLE,
      AZURE_STORAGE_CONTAINER: !!process.env.AZURE_STORAGE_CONTAINER,
      AZURE_STORAGE_ACCOUNT: !!process.env.AZURE_STORAGE_ACCOUNT,
      AZURE_STORAGE_ENDPOINT: !!process.env.AZURE_STORAGE_ENDPOINT,
      AZURE_STORAGE_KEY_PREFIX: !!process.env.AZURE_STORAGE_KEY_PREFIX,
      AZURE_STORAGE_CONNECTION_STRING:
        !!process.env.AZURE_STORAGE_CONNECTION_STRING,
    }

    // Get database settings
    const dbVaultRoot = await SettingsService.getValue(SettingKeys.VAULT_ROOT)
    const dbSettings = {
      vaultRoot: dbVaultRoot || undefined,
    }

    // Determine storage type
    const storageType = (process.env.VAULT_TYPE ||
      'local') as StorageConfig['type']

    if (storageType === 's3') {
      // S3 configuration
      const hasCredentials =
        !!process.env.S3_ACCESS_KEY_ID && !!process.env.S3_SECRET_ACCESS_KEY

      return {
        type: 's3',
        bucket: process.env.S3_BUCKET,
        region: process.env.S3_REGION || 'us-east-1',
        keyPrefix: process.env.S3_KEY_PREFIX,
        endpoint: process.env.S3_ENDPOINT,
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
        hasCredentials,
        sources: {
          type: envVars.VAULT_TYPE ? 'env' : 'default',
          bucket: envVars.S3_BUCKET ? 'env' : undefined,
          region: envVars.S3_REGION ? 'env' : 'default',
          keyPrefix: envVars.S3_KEY_PREFIX ? 'env' : undefined,
          endpoint: envVars.S3_ENDPOINT ? 'env' : undefined,
        },
        envVars,
        dbSettings,
      }
    }

    if (storageType === 'azure') {
      const azure = azureConfigFromEnv()
      // A connection string carries its own account and endpoint, and wins:
      // showing the variables it overrides would describe a vault not in use.
      const usesConnectionString = !!azure.connectionString

      return {
        type: 'azure',
        container: azure.container,
        account: usesConnectionString
          ? accountInConnectionString(azure.connectionString)
          : azure.account,
        endpoint: usesConnectionString ? undefined : azure.endpoint,
        keyPrefix: azure.keyPrefix,
        hasCredentials: usesConnectionString,
        sources: {
          type: 'env',
          container: envVars.AZURE_STORAGE_CONTAINER ? 'env' : undefined,
          keyPrefix: envVars.AZURE_STORAGE_KEY_PREFIX ? 'env' : undefined,
          endpoint:
            envVars.AZURE_STORAGE_ENDPOINT && !usesConnectionString
              ? 'env'
              : undefined,
        },
        envVars,
        dbSettings,
      }
    }

    // Local storage configuration
    // Priority: database > environment > default
    let rootPath: string
    let rootPathSource: 'env' | 'db' | 'default'

    if (dbVaultRoot) {
      rootPath = dbVaultRoot
      rootPathSource = 'db'
    } else if (process.env.VAULT_ROOT) {
      rootPath = process.env.VAULT_ROOT
      rootPathSource = 'env'
    } else {
      rootPath = './vault'
      rootPathSource = 'default'
    }

    return {
      type: 'local',
      rootPath,
      hasCredentials: false,
      sources: {
        type: envVars.VAULT_TYPE ? 'env' : 'default',
        rootPath: rootPathSource,
      },
      envVars,
      dbSettings,
    }
  }
}
