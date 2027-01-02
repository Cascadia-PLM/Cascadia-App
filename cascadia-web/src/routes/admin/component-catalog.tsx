// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Database,
  FileJson,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { adminComponentCatalog_i18n_namespace } from './component-catalog.i18n'
import type { ChangeEvent, DragEvent } from 'react'
import type { CatalogCategory } from '@/query'
import type { CatalogEntryWithCategory } from '@cascadia/commons/services/types/catalog'
import { NativeSelect } from '@/components/ui/NativeSelect'
import { PageContainer } from '@/components/layout'
import { Badge, Button, Input, Label, Textarea } from '@/components/ui'
import {
  catalogCategoryListQuery,
  catalogEntryListQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

const PAGE_SIZE = 25

export const Route = createFileRoute('/admin/component-catalog')({
  component: ComponentCatalogPage,
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      queryClient.ensureQueryData(catalogCategoryListQuery()),
      queryClient.ensureQueryData(catalogEntryListQuery({ limit: PAGE_SIZE })),
    ])
  },
})

function ComponentCatalogPage() {
  const { t } = useTranslation(adminComponentCatalog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  )
  const [entryTypeFilter, setEntryTypeFilter] = useState<string>('all')
  const [page, setPage] = useState(0)

  // Dialog state
  const [showEntryDialog, setShowEntryDialog] = useState(false)
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showCategoryDialog, setShowCategoryDialog] = useState(false)
  const [editingEntry, setEditingEntry] =
    useState<CatalogEntryWithCategory | null>(null)

  const { data: categories = [] } = useQuery(catalogCategoryListQuery())
  const { data: entryPage, isPending: loading } = useQuery(
    catalogEntryListQuery({
      categoryId: selectedCategoryId,
      entryType: entryTypeFilter,
      q: searchQuery,
      offset: page * PAGE_SIZE,
      limit: PAGE_SIZE,
    }),
  )
  const entries = entryPage?.entries ?? []
  const totalEntries = entryPage?.total ?? 0

  const handleDeleteEntry = async (id: string) => {
    if (!confirm(t('deleteConfirm'))) return
    try {
      await apiFetch(`/api/v1/admin/component-catalog/${id}`, {
        method: 'DELETE',
      })
      await invalidate('admin')
    } catch (err) {
      console.error('Failed to delete entry:', err)
    }
  }

  // Build category tree for sidebar
  const rootCategories = categories.filter((c) => !c.parentId)
  const childrenOf = (parentId: string) =>
    categories.filter((c) => c.parentId === parentId)

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center gap-3">
        <Database className="w-5 h-5 text-fg-secondary" />
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
        </div>
      </div>

      <div className="flex gap-6 h-[calc(100vh-12rem)]">
        {/* Category Sidebar */}
        <div className="w-64 flex-shrink-0 overflow-y-auto border-r border-border pr-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-fg-secondary uppercase tracking-wider">
              {t('categories')}
            </h3>
            <Button
              aria-label={tc('add')}
              variant="ghost"
              size="sm"
              onClick={() => setShowCategoryDialog(true)}
            >
              <Plus className="w-3 h-3" />
            </Button>
          </div>

          <button
            className={`w-full text-left px-2 py-1.5 rounded text-sm ${
              !selectedCategoryId
                ? 'bg-accent-soft text-accent-fg'
                : 'text-fg-secondary hover:bg-surface-muted'
            }`}
            onClick={() => {
              setSelectedCategoryId(null)
              setPage(0)
            }}
          >
            {t('allCategories')}
          </button>

          {rootCategories.map((cat) => (
            <CategoryTreeItem
              key={cat.id}
              category={cat}
              children={childrenOf}
              selectedId={selectedCategoryId}
              onSelect={(id) => {
                setSelectedCategoryId(id)
                setPage(0)
              }}
            />
          ))}
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Toolbar */}
          <div className="flex items-center gap-3 mb-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle" />
              <Input
                placeholder={t('searchComponents')}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  setPage(0)
                }}
                className="pl-10"
              />
            </div>

            <NativeSelect
              aria-label={t('entryTypeAria')}
              value={entryTypeFilter}
              onChange={(e) => {
                setEntryTypeFilter(e.target.value)
                setPage(0)
              }}
            >
              <option value="all">{tc('allTypes')}</option>
              <option value="component">{t('components')}</option>
              <option value="raw_stock">{t('rawStock')}</option>
            </NativeSelect>

            <Button
              onClick={() => {
                setEditingEntry(null)
                setShowEntryDialog(true)
              }}
            >
              <Plus className="w-4 h-4 mr-1" />
              {t('addEntry')}
            </Button>

            <Button variant="outline" onClick={() => setShowImportDialog(true)}>
              <Upload className="w-4 h-4 mr-1" />
              {t('importButton')}
            </Button>
          </div>

          {/* Entries Table */}
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-fg-subtle" />
              </div>
            ) : entries.length === 0 ? (
              <div className="text-center py-12 text-fg-muted">
                {t('noEntriesFound')} {searchQuery && t('tryDifferentSearch')}
              </div>
            ) : (
              <Table scrollContainer={false}>
                <TableHeader className="sticky top-0">
                  <TableRow>
                    <TableHead>{tc('name')}</TableHead>
                    <TableHead>{tc('type')}</TableHead>
                    <TableHead>{tc('category')}</TableHead>
                    <TableHead>{t('suppliers')}</TableHead>
                    <TableHead>{t('verified')}</TableHead>
                    <TableHead className="text-right">
                      {tc('actions')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((entry) => (
                    <TableRow
                      key={entry.id}
                      className="cursor-pointer"
                      onClick={() => {
                        setEditingEntry(entry)
                        setShowEntryDialog(true)
                      }}
                    >
                      <TableCell>
                        <div className="font-medium text-fg">{entry.name}</div>
                        {entry.description && (
                          <div className="text-xs text-fg-muted truncate max-w-md">
                            {entry.description}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            entry.entryType === 'raw_stock'
                              ? 'secondary'
                              : 'default'
                          }
                        >
                          {entry.entryType === 'raw_stock'
                            ? t('rawStockSingular')
                            : t('component')}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-fg-secondary">
                        {entry.category.name}
                      </TableCell>
                      <TableCell>
                        {entry.suppliers[0] ? (
                          <span className="text-fg-secondary">
                            {entry.suppliers[0].name}
                            {` ~$${entry.suppliers[0].approximatePrice}`}
                            {entry.suppliers.length > 1 &&
                              ` +${entry.suppliers.length - 1}`}
                          </span>
                        ) : (
                          <span className="text-fg-subtle">-</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {entry.verified ? (
                          <Badge variant="default">{t('verified')}</Badge>
                        ) : (
                          <Badge variant="secondary">{t('unverified')}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          aria-label={tc('delete')}
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDeleteEntry(entry.id)
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-danger-fg" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          {/* Pagination */}
          {totalEntries > PAGE_SIZE && (
            <div className="flex items-center justify-between pt-3 border-t border-border">
              <span className="text-sm text-fg-muted">
                {t('paginationRange', {
                  from: page * PAGE_SIZE + 1,
                  to: Math.min((page + 1) * PAGE_SIZE, totalEntries),
                  total: totalEntries,
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {tc('previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={(page + 1) * PAGE_SIZE >= totalEntries}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {tc('next')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Entry Create/Edit Dialog */}
      {showEntryDialog && (
        <EntryDialog
          entry={editingEntry}
          categories={categories}
          onClose={() => {
            setShowEntryDialog(false)
            setEditingEntry(null)
          }}
          onSaved={() => {
            setShowEntryDialog(false)
            setEditingEntry(null)
          }}
        />
      )}

      {/* Import Dialog */}
      {showImportDialog && (
        <ImportDialog onClose={() => setShowImportDialog(false)} />
      )}

      {/* Category Dialog */}
      {showCategoryDialog && (
        <CategoryDialog
          categories={categories}
          onClose={() => setShowCategoryDialog(false)}
          onSaved={() => setShowCategoryDialog(false)}
        />
      )}
    </PageContainer>
  )
}

// ============================================================================
// Category Tree Item
// ============================================================================

function CategoryTreeItem({
  category,
  children,
  selectedId,
  onSelect,
  depth = 0,
}: {
  category: CatalogCategory
  children: (parentId: string) => Array<CatalogCategory>
  selectedId: string | null
  onSelect: (id: string) => void
  depth?: number
}) {
  const [expanded, setExpanded] = useState(true)
  const kids = children(category.id)

  return (
    <div>
      <button
        className={`w-full text-left px-2 py-1.5 rounded text-sm flex items-center gap-1 ${
          selectedId === category.id
            ? 'bg-accent-soft text-accent-fg'
            : 'text-fg-secondary hover:bg-surface-muted'
        }`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        onClick={() => onSelect(category.id)}
      >
        {kids.length > 0 && (
          <ChevronRight
            className={`w-3 h-3 transition-transform flex-shrink-0 ${expanded ? 'rotate-90' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              setExpanded(!expanded)
            }}
          />
        )}
        <span className="truncate">{category.name}</span>
      </button>
      {expanded &&
        kids.map((child) => (
          <CategoryTreeItem
            key={child.id}
            category={child}
            children={children}
            selectedId={selectedId}
            onSelect={onSelect}
            depth={depth + 1}
          />
        ))}
    </div>
  )
}

// ============================================================================
// Entry Create/Edit Dialog
// ============================================================================

function EntryDialog({
  entry,
  categories,
  onClose,
  onSaved,
}: {
  entry: CatalogEntryWithCategory | null
  categories: Array<CatalogCategory>
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation(adminComponentCatalog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const isEditing = !!entry
  const invalidate = useInvalidateResources()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [name, setName] = useState(entry?.name ?? '')
  const [description, setDescription] = useState(entry?.description ?? '')
  const [categoryId, setCategoryId] = useState(entry?.category.id ?? '')
  const [entryType, setEntryType] = useState<'component' | 'raw_stock'>(
    entry?.entryType ?? 'component',
  )
  const [designNotes, setDesignNotes] = useState(entry?.designNotes ?? '')
  const [tags, setTags] = useState(entry?.tags.join(', ') ?? '')
  const [verified, setVerified] = useState(entry?.verified ?? false)
  const [specsJson, setSpecsJson] = useState(
    JSON.stringify(entry?.specs ?? {}, null, 2),
  )
  const [suppliersJson, setSuppliersJson] = useState(
    JSON.stringify(entry?.suppliers ?? [], null, 2),
  )
  const [dimensionsJson, setDimensionsJson] = useState(
    JSON.stringify(entry?.dimensions ?? null, null, 2),
  )
  const [mountingFeaturesJson, setMountingFeaturesJson] = useState(
    JSON.stringify(entry?.mountingFeatures ?? [], null, 2),
  )
  const [electricalJson, setElectricalJson] = useState(
    JSON.stringify(entry?.electrical ?? null, null, 2),
  )
  const [stockSizesJson, setStockSizesJson] = useState(
    JSON.stringify(entry?.stockSizes ?? null, null, 2),
  )

  const handleSubmit = async () => {
    setSaving(true)
    setError('')

    try {
      const parsedTags = tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean)

      const body = {
        name,
        description: description || null,
        categoryId,
        entryType,
        designNotes: designNotes || null,
        tags: parsedTags,
        verified,
        specs: JSON.parse(specsJson),
        suppliers: JSON.parse(suppliersJson),
        dimensions: JSON.parse(dimensionsJson),
        mountingFeatures: JSON.parse(mountingFeaturesJson),
        electrical: JSON.parse(electricalJson),
        stockSizes: JSON.parse(stockSizesJson),
      }

      const url = isEditing
        ? `/api/v1/admin/component-catalog/${entry.id}`
        : '/api/v1/admin/component-catalog'
      const method = isEditing ? 'PUT' : 'POST'

      await apiFetch(url, { method, body: JSON.stringify(body) })

      await invalidate('admin')
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failedToSave'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/50">
      <div className="bg-surface rounded-lg shadow-xl w-full max-w-2xl max-h-[80vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-fg">
            {isEditing ? t('editEntry') : t('newCatalogEntry')}
          </h2>
          <Button
            aria-label={tc('close')}
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-danger-soft text-danger-fg rounded text-sm">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>{tc('name')} *</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="NEMA 17 Stepper Motor (17HS4401)"
              />
            </div>
            <div>
              <Label>{tc('category')} *</Label>
              <NativeSelect
                aria-label={tc('category')}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full"
              >
                <option value="">{t('selectCategory')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div>
            <Label>{tc('description')}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('descriptionPlaceholder')}
              rows={3}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>{t('entryTypeLabel')}</Label>
              <NativeSelect
                aria-label={t('entryTypeLabel')}
                value={entryType}
                onChange={(e) =>
                  setEntryType(e.target.value as 'component' | 'raw_stock')
                }
                className="w-full"
              >
                <option value="component">{t('component')}</option>
                <option value="raw_stock">{t('rawStockSingular')}</option>
              </NativeSelect>
            </div>
            <div className="flex items-end gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={verified}
                  onChange={(e) => setVerified(e.target.checked)}
                  className="rounded border-border-strong"
                />
                <span className="text-sm text-fg-secondary">
                  {t('verified')}
                </span>
              </label>
            </div>
          </div>

          <div>
            <Label>{tc('tagsCommaSeparated')}</Label>
            <Input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="metric, stainless, M3, fastener"
            />
          </div>

          <div>
            <Label>{t('designNotes')}</Label>
            <Textarea
              value={designNotes}
              onChange={(e) => setDesignNotes(e.target.value)}
              placeholder={t('designNotesPlaceholder')}
              rows={2}
            />
          </div>

          <div>
            <Label>{t('suppliersJson')}</Label>
            <Textarea
              value={suppliersJson}
              onChange={(e) => setSuppliersJson(e.target.value)}
              rows={4}
              className="font-mono text-xs"
            />
          </div>

          <div>
            <Label>{t('dimensionsJson')}</Label>
            <Textarea
              value={dimensionsJson}
              onChange={(e) => setDimensionsJson(e.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
          </div>

          <div>
            <Label>{t('mountingFeaturesJson')}</Label>
            <Textarea
              value={mountingFeaturesJson}
              onChange={(e) => setMountingFeaturesJson(e.target.value)}
              rows={4}
              className="font-mono text-xs"
            />
          </div>

          <div>
            <Label>{t('electricalJson')}</Label>
            <Textarea
              value={electricalJson}
              onChange={(e) => setElectricalJson(e.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
          </div>

          <div>
            <Label>{t('specsJson')}</Label>
            <Textarea
              value={specsJson}
              onChange={(e) => setSpecsJson(e.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
          </div>

          {entryType === 'raw_stock' && (
            <div>
              <Label>{t('stockSizesJson')}</Label>
              <Textarea
                value={stockSizesJson}
                onChange={(e) => setStockSizesJson(e.target.value)}
                rows={5}
                className="font-mono text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-border">
          <Button variant="outline" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={saving || !name || !categoryId}
          >
            {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
            {isEditing ? tc('saveChanges') : t('createEntry')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// Import Dialog
// ============================================================================

type FileRowStatus =
  | { state: 'pending' }
  | { state: 'uploading' }
  | {
      state: 'success'
      successCount: number
      errorCount: number
      errors: Array<{ row: number; message: string }>
    }
  | { state: 'failed'; message: string }

interface FileRow {
  id: string
  file: File
  status: FileRowStatus
}

interface BulkImportResult {
  successCount: number
  errorCount: number
  errors: Array<{ row: number; message: string }>
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(adminComponentCatalog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const [files, setFiles] = useState<Array<FileRow>>([])
  const [isDragging, setIsDragging] = useState(false)
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const addFiles = useCallback((incoming: Array<File>) => {
    if (incoming.length === 0) return
    setFiles((prev) => [
      ...prev,
      ...incoming.map((file) => ({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        status: { state: 'pending' as const },
      })),
    ])
  }, [])

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    addFiles(Array.from(e.dataTransfer.files))
  }
  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFiles(Array.from(e.target.files))
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id))
  }

  const updateStatus = (id: string, status: FileRowStatus) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)))
  }

  const handleImport = async () => {
    setImporting(true)
    let importedRows = 0
    const pending = files.filter((f) => f.status.state !== 'success')
    for (const row of pending) {
      updateStatus(row.id, { state: 'uploading' })
      try {
        const text = await row.file.text()
        const parsed = JSON.parse(text)
        if (!Array.isArray(parsed)) {
          throw new Error(t('jsonMustBeArray'))
        }
        const response = await apiFetch<{ data: Partial<BulkImportResult> }>(
          '/api/v1/admin/component-catalog/import',
          { method: 'POST', body: JSON.stringify({ rows: parsed }) },
        )
        const result = response.data
        importedRows += result.successCount ?? 0
        updateStatus(row.id, {
          state: 'success',
          successCount: result.successCount ?? 0,
          errorCount: result.errorCount ?? 0,
          errors: result.errors ?? [],
        })
      } catch (err) {
        updateStatus(row.id, {
          state: 'failed',
          message: err instanceof Error ? err.message : t('importFailed'),
        })
      }
    }
    if (importedRows > 0) await invalidate('admin')
    setImporting(false)
  }

  const totals = files.reduce(
    (acc, f) => {
      if (f.status.state === 'success') {
        acc.successFiles += 1
        acc.successRows += f.status.successCount
        acc.errorRows += f.status.errorCount
      } else if (f.status.state === 'failed') {
        acc.failedFiles += 1
      }
      return acc
    },
    { successFiles: 0, failedFiles: 0, successRows: 0, errorRows: 0 },
  )

  const anyDone = totals.successFiles > 0 || totals.failedFiles > 0
  const allProcessed =
    files.length > 0 &&
    files.every(
      (f) => f.status.state === 'success' || f.status.state === 'failed',
    )

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/50">
      <div className="bg-surface rounded-lg shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-fg">{t('bulkImport')}</h2>
          <Button
            aria-label={tc('close')}
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        <p className="text-sm text-fg-secondary mb-3">
          {t('importHelp1')} <code>.json</code> {t('importHelp2')}{' '}
          <code>test-data/</code>
          {t('importHelp3')} <code>name</code>
          {t('importHelpAfterName')} <code>entryType</code>
          {t('importHelpAfterEntryType')} <code>categorySlug</code>{' '}
          {t('importHelpAfterCategorySlug')} <code>categoryId</code>
          {t('importHelpEnd')}
        </p>

        <div
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`mb-4 border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
            isDragging
              ? 'border-accent bg-accent-soft'
              : 'border-border-strong hover:border-border-strong'
          }`}
        >
          <Upload className="w-8 h-8 mx-auto mb-2 text-fg-subtle" />
          <div className="text-sm text-fg-secondary">
            {t('dropFilesBefore')} <code>.json</code> {t('dropFilesAfter')}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            multiple
            className="hidden"
            onChange={handleFileInput}
          />
        </div>

        {files.length > 0 && (
          <div className="mb-4 space-y-2">
            {files.map((row) => (
              <div
                key={row.id}
                className="border rounded p-2 bg-surface-muted text-sm"
              >
                <div className="flex items-center gap-2">
                  <FileJson className="w-4 h-4 text-fg-muted shrink-0" />
                  <span className="font-mono text-xs truncate flex-1">
                    {row.file.name}
                  </span>
                  <StatusBadge status={row.status} />
                  {!importing && row.status.state !== 'uploading' && (
                    <Button
                      aria-label={tc('remove')}
                      variant="ghost"
                      size="sm"
                      onClick={() => removeFile(row.id)}
                      className="h-6 w-6 p-0"
                    >
                      <X className="w-3 h-3" />
                    </Button>
                  )}
                </div>
                {row.status.state === 'success' &&
                  row.status.errors.length > 0 && (
                    <div className="mt-2 pl-6 space-y-0.5 text-xs">
                      {row.status.errors.slice(0, 5).map((e, i) => (
                        <div key={i} className="text-danger-fg">
                          {t('rowError', { row: e.row, message: e.message })}
                        </div>
                      ))}
                      {row.status.errors.length > 5 && (
                        <div className="text-fg-muted">
                          {t('moreErrors', {
                            count: row.status.errors.length - 5,
                          })}
                        </div>
                      )}
                    </div>
                  )}
                {row.status.state === 'failed' && (
                  <div className="mt-1 pl-6 text-xs text-danger-fg">
                    {row.status.message}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {anyDone && (
          <div className="mb-4 p-3 bg-surface-muted rounded text-sm">
            {t('importSummary', {
              rows: totals.successRows,
              files: totals.successFiles,
              fileLabel: tc('fileCount', { count: totals.successFiles }),
            })}
            {totals.errorRows > 0 &&
              ` ${t('rowsFailed', { count: totals.errorRows })}`}
            {totals.failedFiles > 0 &&
              ` ${t('filesFailed', { count: totals.failedFiles })}`}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {tc('close')}
          </Button>
          <Button
            onClick={handleImport}
            disabled={
              importing ||
              files.length === 0 ||
              files.every((f) => f.status.state === 'success')
            }
          >
            {importing && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
            {allProcessed && !importing ? t('rerunFailed') : t('importButton')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: FileRowStatus }) {
  const { t } = useTranslation(adminComponentCatalog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  switch (status.state) {
    case 'pending':
      return (
        <span className="text-xs text-fg-secondary px-2 py-0.5 rounded bg-surface-strong">
          {tc('pending')}
        </span>
      )
    case 'uploading':
      return (
        <span className="text-xs text-accent-fg flex items-center gap-1">
          <Loader2 className="w-3 h-3 animate-spin" />
          {t('statusUploading')}
        </span>
      )
    case 'success':
      return (
        <span
          className={`text-xs flex items-center gap-1 ${
            status.errorCount > 0 ? 'text-warning-fg' : 'text-success-fg'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          {t('importedCount', { count: status.successCount })}
          {status.errorCount > 0 &&
            t('failedCount', { count: status.errorCount })}
        </span>
      )
    case 'failed':
      return (
        <span className="text-xs text-danger-fg flex items-center gap-1">
          <AlertCircle className="w-3 h-3" />
          {tc('failed')}
        </span>
      )
  }
}

// ============================================================================
// Category Create Dialog
// ============================================================================

function CategoryDialog({
  categories,
  onClose,
  onSaved,
}: {
  categories: Array<CatalogCategory>
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation(adminComponentCatalog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [parentId, setParentId] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async () => {
    setSaving(true)
    setError('')

    try {
      await apiFetch('/api/v1/admin/component-catalog/categories', {
        method: 'POST',
        body: JSON.stringify({
          name,
          slug,
          parentId: parentId || null,
        }),
      })

      await invalidate('admin')
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failedToCreate'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/50">
      <div className="bg-surface rounded-lg shadow-xl w-full max-w-md p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-fg">{t('newCategory')}</h2>
          <Button
            aria-label={tc('close')}
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-danger-soft text-danger-fg rounded text-sm">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <Label>{tc('name')} *</Label>
            <Input
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (!slug) {
                  setSlug(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, ''),
                  )
                }
              }}
              placeholder={t('categoryNamePlaceholder')}
            />
          </div>
          <div>
            <Label>{t('slugLabel')}</Label>
            <Input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="linear-motion"
            />
          </div>
          <div>
            <Label>{t('parentCategory')}</Label>
            <NativeSelect
              aria-label={t('parentCategory')}
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full"
            >
              <option value="">{t('noneTopLevel')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-border">
          <Button variant="outline" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !name || !slug}>
            {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
            {t('createCategory')}
          </Button>
        </div>
      </div>
    </div>
  )
}
