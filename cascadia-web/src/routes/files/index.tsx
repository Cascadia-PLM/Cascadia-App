// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { fileCategoryLabel } from '@cascadia/commons/vault/file-categories'
import { filesIndex_i18n_namespace } from './index.i18n'
import type { ColumnFiltersState, SortingState } from '@tanstack/react-table'
import type { FileRecordWithItem } from '@cascadia/commons/vault/types'
import type { FileCategory } from '@cascadia/commons/vault/file-categories'
import { PageContainer } from '@/components/layout'
import { FileTable } from '@/components/files/FileTable'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { fileListQuery, useInvalidateResources } from '@/query'
import { apiErrorFromResponse, apiFetch } from '@/api/client'
import { downloadBlob } from '@/utils/download'
import { common_i18n_namespace } from '@/i18n/common.i18n'

// Search schema for URL validation
const filesSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  filter_category: z.coerce.string().optional(),
  filter_status: z.coerce.string().optional(),
})

export const Route = createFileRoute('/files/')({
  validateSearch: filesSearchSchema,
  component: FilesListPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(fileListQuery()),
})

function FilesListPage() {
  const { t } = useTranslation(filesIndex_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: files = [] } = useQuery(fileListQuery())
  const searchParams = Route.useSearch()

  // Parse URL params into initial grid state (read-only, no sync back)
  const defaultSorting: SortingState = searchParams.sortBy
    ? [{ id: searchParams.sortBy, desc: searchParams.sortOrder === 'desc' }]
    : [{ id: 'uploadedAt', desc: true }]

  const defaultColumnFilters: ColumnFiltersState = []
  if (searchParams.filter_category) {
    defaultColumnFilters.push({
      id: 'fileCategory',
      value: searchParams.filter_category,
    })
  }
  if (searchParams.filter_status) {
    defaultColumnFilters.push({
      id: 'isCheckedOut',
      value: searchParams.filter_status,
    })
  }

  const defaultGlobalFilter = searchParams.search || ''

  const handleDownload = async (file: FileRecordWithItem) => {
    try {
      const response = await fetch(`/api/v1/files/${file.id}/download`)

      if (!response.ok) {
        throw await apiErrorFromResponse(response, tc('downloadFailed'))
      }

      downloadBlob(await response.blob(), file.originalFileName)
    } catch (error) {
      handleError(error, { title: tc('failedToDownloadFile') })
    }
  }

  const handleSetCategory = async (
    file: FileRecordWithItem,
    category: FileCategory | null,
  ) => {
    try {
      await apiFetch(`/api/v1/files/${file.id}/category`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category }),
      })

      let description: string
      if (category === null) {
        description = t('categoryResetDescription', {
          fileName: file.originalFileName,
        })
      } else {
        description = t('categoryTaggedDescription', {
          fileName: file.originalFileName,
          category: fileCategoryLabel(category),
        })
      }
      showSuccess(t('categoryUpdatedTitle'), description)

      await invalidate('files')
    } catch (error) {
      handleError(error, { title: tc('updateCategoryFailed') })
    }
  }

  const handleDelete = (file: FileRecordWithItem) => {
    if (file.isCheckedOut) {
      handleError(new Error(t('cannotDeleteCheckedOut')), {
        title: tc('deleteFailed'),
      })
      return
    }

    confirm({
      title: tc('deleteFile'),
      description: t('deleteConfirmDescription', {
        name: file.originalFileName,
      }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/files/${file.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('fileDeletedTitle'),
            t('fileDeletedDescription', { name: file.originalFileName }),
          )

          await invalidate('files')
        } catch (error) {
          handleError(error, { title: tc('failedToDeleteFile') })
        }
      },
    })
  }

  // Calculate stats
  const totalFiles = files.length
  const cadModels = files.filter((f) => f.fileCategory === 'cad_model').length
  const drawings = files.filter((f) => f.fileCategory === 'drawing').length
  const documents = files.filter(
    (f) =>
      f.fileCategory === 'specification' ||
      f.fileCategory === 'analysis' ||
      f.fileCategory === 'reference' ||
      f.fileCategory === 'other' ||
      !f.fileCategory,
  ).length

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-fg">{tc('files')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('filesSubtitle')}</p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{tc('totalFiles')}</CardDescription>
            <CardTitle className="text-3xl">{totalFiles}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{tc('cadModels')}</CardDescription>
            <CardTitle className="text-3xl">{cadModels}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{tc('drawings')}</CardDescription>
            <CardTitle className="text-3xl">{drawings}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{tc('documents')}</CardDescription>
            <CardTitle className="text-3xl">{documents}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Files Table */}
      <Card>
        <CardHeader>
          <CardTitle>{tc('allFiles')}</CardTitle>
          <CardDescription>
            {t('vaultFileCount', { count: totalFiles })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FileTable
            files={files}
            onDownload={handleDownload}
            onDelete={handleDelete}
            onSetCategory={handleSetCategory}
            defaultSorting={defaultSorting}
            defaultColumnFilters={defaultColumnFilters}
            defaultGlobalFilter={defaultGlobalFilter}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
