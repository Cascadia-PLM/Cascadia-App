// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Download, Package, Trash2, Upload } from 'lucide-react'
import { buildArtifactCard_i18n_namespace } from './BuildArtifactCard.i18n'
import type { Software } from '@cascadia/commons/items/types/software'
import type { FileMetadata } from '@/query'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiErrorFromResponse, apiFetch } from '@/api/client'
import { useReleasedFamily } from '@/hooks/useReleasedFamily'
import { fileMetadataQuery, useInvalidateResources } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'

/**
 * The primary build artifact slot (proposal §5.2): one vault file
 * (.bin/.hex/.elf/.exe/.zip) attached to this software version. Vault files are
 * branch-scoped, so an artifact uploaded on an ECO branch promotes to main
 * on release alongside the source it was built from.
 */
export function BuildArtifactCard({ software }: { software: Software }) {
  const { t } = useTranslation(buildArtifactCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const inputRef = useRef<HTMLInputElement>(null)
  const [artifactFileId, setArtifactFileId] = useState<string | null>(
    software.buildArtifactFileId ?? null,
  )
  const [artifactName, setArtifactName] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)

  // Keep local upload/detach state in sync when navigation or a query refresh
  // replaces the Software object without remounting this card.
  useEffect(() => {
    setArtifactFileId(software.buildArtifactFileId ?? null)
    setArtifactName(null)
  }, [software.buildArtifactFileId])

  // The loader primes this same query on page entry. Immediately after an
  // upload File.name remains the fastest display value; after refresh the
  // shared files cache supplies the persisted original name.
  const { data: artifactMetadata } = useQuery(
    fileMetadataQuery(artifactFileId ?? '', artifactFileId !== null),
  )
  const displayedArtifactName =
    artifactName ??
    artifactMetadata?.originalFileName ??
    artifactMetadata?.fileName ??
    null

  // Released lineage is immutable - no uploads or deletes; derived from the
  // Software lifecycle's mappings, never from a state's name (the server's
  // ItemEditPolicy is what actually refuses)
  const { isReleasedFamily: isReleased } = useReleasedFamily(
    'Software',
    software.state,
  )

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !software.id) return

    setIsUploading(true)
    try {
      const formData = new FormData()
      formData.append('file_0', file)
      // Raw fetch: multipart needs the browser-set boundary
      const response = await fetch(
        `/api/v1/items/${software.id}/files/upload`,
        { method: 'POST', body: formData },
      )
      if (!response.ok) {
        throw await apiErrorFromResponse(response, tc('uploadFailed'))
      }
      const result = (await response.json()) as {
        data: { files: Array<FileMetadata> }
      }
      const uploaded = result.data.files[0]
      if (!uploaded) throw new Error(t('uploadReturnedNoFile'))

      await apiFetch(`/api/v1/software/${software.id}`, {
        method: 'PUT',
        body: JSON.stringify({ buildArtifactFileId: uploaded.id }),
      })

      setArtifactFileId(uploaded.id)
      setArtifactName(file.name)
      showSuccess(t('attachedTitle'), file.name)
      await invalidate('files', 'software')
    } catch (error) {
      handleError(error, { title: t('uploadFailedTitle') })
    } finally {
      setIsUploading(false)
    }
  }

  const handleRemove = async () => {
    if (!software.id) return
    try {
      await apiFetch(`/api/v1/software/${software.id}`, {
        method: 'PUT',
        body: JSON.stringify({ buildArtifactFileId: null }),
      })
      setArtifactFileId(null)
      setArtifactName(null)
      showSuccess(t('detachedTitle'), t('detachedDescription'))
      await invalidate('software')
    } catch (error) {
      handleError(error, { title: t('detachFailedTitle') })
    }
  }

  let uploadLabel: string
  if (isUploading) uploadLabel = tc('uploading')
  else if (artifactFileId) uploadLabel = t('replaceArtifact')
  else uploadLabel = t('uploadArtifact')

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Package className="h-4 w-4" />
          {t('buildArtifact')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          onChange={handleUpload}
        />
        {artifactFileId ? (
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm text-fg-secondary">
              {displayedArtifactName ?? t('attachedArtifact')}
            </span>
            <div className="flex shrink-0 gap-1">
              <a href={`/api/v1/files/${artifactFileId}/download`} download>
                <Button variant="ghost" size="sm" title={tc('download')}>
                  <Download className="h-4 w-4" />
                </Button>
              </a>
              {!isReleased && (
                <Button
                  variant="ghost"
                  size="sm"
                  title={t('detach')}
                  onClick={handleRemove}
                >
                  <Trash2 className="h-4 w-4 text-danger-fg" />
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">{t('noArtifact')}</p>
        )}
        {!isReleased && (
          <Button
            variant="outline"
            size="sm"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
          >
            <Upload className="mr-2 h-4 w-4" />
            {uploadLabel}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
