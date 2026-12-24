// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Vault wire types — the file record the files API returns and the effective
 * storage configuration the admin page shows. Declared apart from
 * `FileService` and the storage factory so the web package can name them;
 * both re-export.
 */

import type { OptionApplicability } from '../types/variants'

/**
 * Information about the effective vault configuration
 */
export interface VaultConfigInfo {
  type: 'local' | 's3' | 'azure'
  // Local storage fields
  rootPath?: string
  // S3 storage fields
  bucket?: string
  region?: string
  forcePathStyle?: boolean
  // Azure Blob storage fields
  container?: string
  account?: string
  // Fields of either object store
  keyPrefix?: string
  endpoint?: string
  /**
   * Whether explicit credentials are configured (S3 keys, an Azure connection
   * string). False means the process's own cloud identity is used.
   */
  hasCredentials: boolean
  // Source tracking for each field
  sources: {
    type: 'env' | 'default'
    rootPath?: 'env' | 'db' | 'default'
    bucket?: 'env'
    region?: 'env' | 'default'
    container?: 'env'
    keyPrefix?: 'env'
    endpoint?: 'env'
  }
  // Raw environment variable presence flags
  envVars: {
    VAULT_TYPE: boolean
    VAULT_ROOT: boolean
    S3_BUCKET: boolean
    S3_REGION: boolean
    S3_KEY_PREFIX: boolean
    S3_ENDPOINT: boolean
    S3_ACCESS_KEY_ID: boolean
    S3_SECRET_ACCESS_KEY: boolean
    S3_FORCE_PATH_STYLE: boolean
    AZURE_STORAGE_CONTAINER: boolean
    AZURE_STORAGE_ACCOUNT: boolean
    AZURE_STORAGE_ENDPOINT: boolean
    AZURE_STORAGE_KEY_PREFIX: boolean
    AZURE_STORAGE_CONNECTION_STRING: boolean
  }
  // Database overrides
  dbSettings: {
    vaultRoot?: string
  }
}

export interface CadMetadata {
  software?: string // e.g., 'SolidWorks 2024', 'Fusion360'
  units?: string // e.g., 'mm', 'in', 'ft'
  polygonCount?: number // For mesh files (STL, OBJ)
  boundingBox?: { x: number; y: number; z: number } // Model dimensions
  hasColors?: boolean // Per-face colors preserved (GLB written by the CAD converter)
}

export interface FileRecord {
  id: string
  itemId: string
  branchId: string | null
  fileName: string
  originalFileName: string
  fileSize: number
  mimeType: string
  fileHash: string
  storageType: string
  storagePath: string
  fileVersion: number
  fileCategory: string | null
  categorySource: string
  isPrimaryModel: boolean
  isItemThumbnail: boolean
  isLatestVersion: boolean
  isCheckedOut: boolean
  checkedOutBy: string | null
  checkedOutAt: Date | null
  uploadedBy: string
  uploadedAt: Date
  metadata: any
  /** Null means common to every execution of the owning Part revision. */
  applicability: OptionApplicability | null
  cadMetadata: CadMetadata | null
  thumbnailFileId: string | null
  deletedAt: Date | null
  deletedBy: string | null

  /**
   * Provenance of a generated file (a converted `.dwg.glb`, an exported
   * STEP, …): the vault row it was made from and that row's version at the
   * time. A chain of exports points step by step back to the native file.
   *
   * Null on native uploads and on rows written before the columns existed —
   * unknown provenance is honest, never guessed. Additive fields: readers
   * that predate them ignore them.
   */
  derivativeSourceFileId?: string | null
  derivativeSourceFileVersion?: number | null
  /** Converter or exporter that wrote the bytes, when it reports one. */
  derivativeConverter?: string | null
  /** That converter's release, when it reports one. */
  derivativeConverterVersion?: string | null
}

export interface FileRecordWithItem extends FileRecord {
  item: {
    id: string
    itemNumber: string
    itemType: string
    name: string | null
    state: string
  }
  uploader: {
    id: string
    name: string | null
    email: string
  }
}
