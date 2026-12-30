// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { documentsList_i18n_namespace } from './index.i18n'
import type { Document } from '@cascadia/commons/items/types/document'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { DocumentTable } from '@/components/documents/DocumentTable'
import { ImportButton } from '@/components/import/ImportButton'
import { useVersionContext } from '@/hooks/useVersionContext'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import { Badge, Button } from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  designListQuery,
  gridParamsFromSearch,
  itemCountsQuery,
  itemGridQuery,
  itemListQuery,
  lifecycleByItemTypeQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  LifecycleStateChips,
  selectedStateIds,
  withSelectedStateIds,
} from '@/components/items/LifecycleStateChips'

// The states behind the stat cards, counted in one request rather than one
// probe request each.
// Search schema for URL validation
const documentsSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_fileName: z.coerce.string().optional(),
  filter_fileSize: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  // Version context params
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})

type DocumentsSearch = z.infer<typeof documentsSearchSchema>

// Shared by the loader and the component so both key on identical filters.
function documentFilters(search: DocumentsSearch): ItemFilters {
  return {
    itemType: 'Document',
    programId: search.programId,
    designId: search.designId,
    branch: search.branch,
    tag: search.tag,
    commit: search.commit,
  }
}

export const Route = createFileRoute('/documents/')({
  validateSearch: documentsSearchSchema,
  component: DocumentsListPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = documentFilters(deps)
    await Promise.all([
      queryClient.ensureQueryData(
        itemListQuery<Document>(filters, gridParamsFromSearch(deps)),
      ),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('Document'),
        )
        await queryClient.ensureQueryData(
          itemCountsQuery(
            filters,
            lifecycle.states.map((state) => state.id),
          ),
        )
      })(),
      queryClient.ensureQueryData(designListQuery()),
    ])
  },
})

function DocumentsListPage() {
  const { t } = useTranslation(documentsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()

  const filters = documentFilters(searchParams)

  const { items: documents, dataGridProps } = useServerDataGrid<Document>({
    query: itemGridQuery<Document>(filters),
  })

  // Get selected design from URL
  const selectedDesignId = searchParams.designId

  // Version context management
  const { context, contextLabel, isEditable } =
    useVersionContext(selectedDesignId)

  // Navigate to detail page for editing
  const handleEditDocument = (document: Document) => {
    if (document.id) {
      navigate({ to: '/documents/$id', params: { id: document.id } })
    }
  }

  const handleDeleteDocument = (document: Document) => {
    if (!document.id) return

    confirm({
      title: t('deleteTitle'),
      description: t('deleteDescription', { itemNumber: document.itemNumber }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/documents/${document.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { itemNumber: document.itemNumber }),
          )
          await invalidate('documents')
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  // Get context badge variant
  const getContextBadgeVariant = () => {
    switch (context.type) {
      case 'main':
        return 'default'
      case 'branch':
        return 'secondary'
      case 'tag':
        return 'outline'
      case 'commit':
        return 'outline'
      default:
        return 'default'
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={tc('documents')}
        badge={
          selectedDesignId && (
            <Badge variant={getContextBadgeVariant()} className="text-sm">
              {contextLabel}
            </Badge>
          )
        }
      >
        <ImportButton
          itemType="Document"
          designId={selectedDesignId}
          onImportComplete={() => {
            void invalidate('documents')
          }}
        />
        <Link
          to="/documents/new"
          search={selectedDesignId ? { designId: selectedDesignId } : undefined}
          data-testid="create-document-link"
        >
          <Button
            disabled={!isEditable && context.type !== 'main'}
            data-testid="create-document-button"
          >
            <Plus className="h-4 w-4 mr-2" />
            {t('createDocument')}
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="Document"
        filters={filters}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      <DocumentTable
        documents={documents}
        onEdit={handleEditDocument}
        onDelete={handleDeleteDocument}
        grid={dataGridProps}
      />
    </PageContainer>
  )
}
