// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { useMemo, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import {
  ArrowUpFromLine,
  FolderTree,
  GitBranch,
  Loader2,
  Plus,
  Table as TableIcon,
} from 'lucide-react'
import { partRelationshipsPanel_i18n_namespace } from './PartRelationshipsPanel.i18n'
import { AddRelationshipDialog } from './AddRelationshipDialog'
import { EditRelationshipDialog } from './EditRelationshipDialog'
import { NewRelationshipTypeDialog } from './NewRelationshipTypeDialog'
import { BomView } from './part-relationships/BomView'
import { pickStructureCandidates } from './part-relationships/structure-files'
import { GraphView } from './part-relationships/GraphView'
import { TableView } from './part-relationships/TableView'
import { WhereUsedView } from './part-relationships/WhereUsedView'
import { useRelationshipGraph } from './part-relationships/useRelationshipGraph'
import type { StructureFileRow } from './part-relationships/structure-files'
import type { BomStructureView } from './part-relationships/BomView'
import type {
  ItemUsageInfo,
  Relationship,
  ViewMode,
  WhereUsedNode,
} from './part-relationships/types'
import type { Part } from '@cascadia/commons/items/types/part'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useTheme } from '@/theme'
import { apiFetch } from '@/api/client'
import { entityQuery, useInvalidateResources } from '@/query'
import {
  itemBomTreeQuery,
  itemRelationshipsQuery,
  itemWhereUsedQuery,
} from '@/query/options/relationships'
import { itemFilesQuery } from '@/query/options/item-files'
import { fileStructureQuery } from '@/query/options/file-structure'

interface PartRelationshipsPanelProps {
  itemId: string
  itemType: string
  branchId?: string
  /**
   * Hide add/remove affordances. Relationship changes are content edits of
   * the item, so they follow the click-Edit (checkout) policy — the parent
   * passes readOnly until the user holds the edit lock. The server enforces
   * the same rule regardless.
   */
  readOnly?: boolean
}

/**
 * An item's relationships, in four views.
 *
 * The container owns what outlives a tab switch: which view is showing, the
 * shared relationship list, each view's expansion state, and the three
 * dialogs. Radix unmounts an inactive `TabsContent`, so anything a view is
 * expected to remember has to be held here — that is why `useRelationshipGraph`
 * is a hook called at this level rather than state inside `GraphView`, and why
 * the BOM tree's open rows and the table's collapsed types live here too.
 *
 * Each view's own machinery — column definitions, filter options, layout —
 * belongs to the view. See `part-relationships/`.
 */
export function PartRelationshipsPanel({
  itemId,
  itemType,
  branchId,
  readOnly = false,
}: PartRelationshipsPanelProps) {
  const { t } = useTranslation(partRelationshipsPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { theme } = useTheme()
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [activeView, setActiveView] = useState<ViewMode>('bom')

  // Shared relationship data
  const { data: relationships = [], isPending: loading } = useQuery(
    itemRelationshipsQuery<Relationship>(itemId, { branchId }),
  )
  const { data: itemUsage } = useQuery(
    entityQuery<ItemUsageInfo>('items', itemId, 'item'),
  )
  // Product variants: a Part's option model is the vocabulary for the
  // conditions on its BOM lines. Read only for Parts.
  const { data: parentPart } = useQuery(
    entityQuery<Part>('parts', itemId, 'part', itemType === 'Part'),
  )

  // Dialog state
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [newTypeDialogOpen, setNewTypeDialogOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<string | null>(null)
  const [editingRelationship, setEditingRelationship] =
    useState<Relationship | null>(null)

  // Table view: every type is expanded by default, so this holds the ones the
  // user closed by hand.
  const [collapsedTypes, setCollapsedTypes] = useState<Set<string>>(new Set())

  // BOM view: the root is open from the start, everything below it closed.
  const [expandedBomNodes, setExpandedBomNodes] = useState<Set<string>>(
    () => new Set([itemId]),
  )

  const whereUsedQuery = useQuery(
    itemWhereUsedQuery<WhereUsedNode>(itemId, activeView === 'where-used'),
  )
  const bomQuery = useQuery(
    itemBomTreeQuery(itemId, branchId, activeView === 'bom'),
  )

  // CAD structure section on the BOM tab: the item's current native CAD files,
  // one snapshot query per candidate, and the drawing selector's choice. The
  // snapshot belongs to the file version, so it is fetched per candidate file
  // id in the same branch context as the tree. Nothing is read until the BOM
  // tab is active.
  const { data: itemFiles = [] } = useQuery(
    itemFilesQuery<StructureFileRow>(itemId, { branchId }),
  )
  const structureCandidates = useMemo(
    () => pickStructureCandidates(itemFiles),
    [itemFiles],
  )
  const structureQueries = useQueries({
    queries: structureCandidates.map((candidate) =>
      fileStructureQuery(candidate.id, activeView === 'bom'),
    ),
  })
  const [selectedStructureFileId, setSelectedStructureFileId] = useState<
    string | null
  >(null)

  const graph = useRelationshipGraph({
    itemId,
    branchId,
    enabled: activeView === 'graph',
    relationships,
    itemUsage,
  })

  // Default to the first candidate that actually has a snapshot, so a legacy
  // drawing alongside a captured one opens on the captured structure; fall
  // back to the primary candidate when none has one (the section stays off).
  const structureSnapshots = structureQueries.map(
    (query) => query.data?.snapshot ?? null,
  )
  const preferredStructureFileId =
    structureCandidates.find((_, index) => structureSnapshots[index])?.id ??
    structureCandidates[0]?.id ??
    null
  const activeStructureFileId =
    selectedStructureFileId &&
    structureCandidates.some(
      (candidate) => candidate.id === selectedStructureFileId,
    )
      ? selectedStructureFileId
      : preferredStructureFileId
  const activeStructureIndex = activeStructureFileId
    ? structureCandidates.findIndex(
        (candidate) => candidate.id === activeStructureFileId,
      )
    : -1
  const activeStructureFile =
    activeStructureIndex >= 0 ? structureCandidates[activeStructureIndex] : null
  const activeStructureQuery =
    activeStructureIndex >= 0
      ? structureQueries[activeStructureIndex]
      : undefined
  const structureView: BomStructureView | null =
    activeStructureFile && activeStructureQuery
      ? {
          snapshot: structureSnapshots[activeStructureIndex] ?? null,
          anySnapshot: structureSnapshots.some((snapshot) => snapshot !== null),
          fileName: activeStructureFile.originalFileName,
          fileVersion: activeStructureFile.fileVersion,
          candidates: structureCandidates.map((candidate) => ({
            id: candidate.id,
            originalFileName: candidate.originalFileName,
            fileVersion: candidate.fileVersion,
          })),
          selectedFileId: activeStructureFile.id,
          onSelectFile: setSelectedStructureFileId,
          loading:
            activeStructureQuery.isPending || activeStructureQuery.isFetching,
          error: activeStructureQuery.isError,
        }
      : null

  const refreshBom = () => {
    void bomQuery.refetch()
    for (const query of structureQueries) void query.refetch()
  }

  const groupedRelationships = relationships.reduce(
    (acc, rel) => {
      ;(acc[rel.relationshipType] ??= []).push(rel)
      return acc
    },
    {} as Record<string, Array<Relationship>>,
  )

  const toggleType = (type: string) => {
    setCollapsedTypes((prev) => {
      const next = new Set(prev)
      if (next.has(type)) {
        next.delete(type)
      } else {
        next.add(type)
      }
      return next
    })
  }

  const handleAddToExistingType = (type: string) => {
    setSelectedType(type)
    setAddDialogOpen(true)
  }

  const handleAddNewType = () => {
    setSelectedType(null)
    setNewTypeDialogOpen(true)
  }

  const handleRemoveRelationship = (relationshipId: string) => {
    confirm({
      title: t('removeTitle'),
      description: t('removeDescription'),
      actionLabel: tc('remove'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/relationships/${relationshipId}`, {
            method: 'DELETE',
          })
          await invalidate('relationships')
        } catch (error) {
          handleError(error, { title: t('removeFailed') })
        }
      },
    })
  }

  const handleRelationshipAdded = () => {
    setAddDialogOpen(false)
    setNewTypeDialogOpen(false)
  }

  const handleBomToggle = (nodeItemId: string) => {
    setExpandedBomNodes((prev) => {
      const newSet = new Set(prev)
      if (newSet.has(nodeItemId)) {
        newSet.delete(nodeItemId)
      } else {
        newSet.add(nodeItemId)
      }
      return newSet
    })
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <div className="space-y-4">
        {/* Header with count badges */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h2 className="text-lg font-semibold text-fg">
              {tc('relationships')}
            </h2>
            <Badge variant="outline">
              {t('relationshipCount', { count: relationships.length })}
            </Badge>
            <Badge variant="outline">
              {t('typeCount', {
                count: Object.keys(groupedRelationships).length,
              })}
            </Badge>
          </div>
          {!readOnly && (
            <Button variant="outline" size="sm" onClick={handleAddNewType}>
              <Plus className="h-4 w-4 mr-1" />
              {t('addRelationship')}
            </Button>
          )}
        </div>

        <Tabs
          value={activeView}
          onValueChange={(v) => setActiveView(v as ViewMode)}
        >
          <TabsList>
            <TabsTrigger value="bom" className="gap-2">
              <FolderTree className="h-4 w-4" />
              {t('bomStructure')}
            </TabsTrigger>
            <TabsTrigger value="graph" className="gap-2">
              <GitBranch className="h-4 w-4" />
              {t('graphView')}
            </TabsTrigger>
            <TabsTrigger value="table" className="gap-2">
              <TableIcon className="h-4 w-4" />
              {t('tableView')}
            </TabsTrigger>
            <TabsTrigger value="where-used" className="gap-2">
              <ArrowUpFromLine className="h-4 w-4" />
              {t('whereUsed')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="bom" className="mt-4">
            <BomView
              optionModel={parentPart?.optionModel ?? null}
              nodes={bomQuery.data ?? []}
              loading={bomQuery.isPending || bomQuery.isFetching}
              expandedNodes={expandedBomNodes}
              onToggle={handleBomToggle}
              onRefresh={refreshBom}
              structure={structureView}
            />
          </TabsContent>

          <TabsContent value="graph" className="mt-4">
            <GraphView graph={graph} theme={theme} />
          </TabsContent>

          <TabsContent value="table" className="mt-4">
            <TableView
              grouped={groupedRelationships}
              relationships={relationships}
              readOnly={readOnly}
              collapsedTypes={collapsedTypes}
              onToggleType={toggleType}
              onAddToType={handleAddToExistingType}
              onAddNewType={handleAddNewType}
              onEdit={setEditingRelationship}
              onRemove={handleRemoveRelationship}
              parentPart={
                parentPart?.id
                  ? {
                      id: parentPart.id,
                      optionModel: parentPart.optionModel,
                      makes: parentPart.makes,
                    }
                  : undefined
              }
            />
          </TabsContent>

          <TabsContent value="where-used" className="mt-4">
            <WhereUsedView
              nodes={whereUsedQuery.data?.whereUsed ?? []}
              hasRestricted={whereUsedQuery.data?.hasRestricted ?? false}
              loading={whereUsedQuery.isPending || whereUsedQuery.isFetching}
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* Dialogs */}
      {addDialogOpen && selectedType && (
        <AddRelationshipDialog
          open={addDialogOpen}
          onOpenChange={setAddDialogOpen}
          itemId={itemId}
          relationshipType={selectedType}
          branchId={branchId}
          onSuccess={handleRelationshipAdded}
        />
      )}

      {newTypeDialogOpen && (
        <NewRelationshipTypeDialog
          open={newTypeDialogOpen}
          onOpenChange={setNewTypeDialogOpen}
          itemId={itemId}
          branchId={branchId}
          onSuccess={handleRelationshipAdded}
        />
      )}

      {editingRelationship && (
        <EditRelationshipDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditingRelationship(null)
          }}
          relationship={editingRelationship}
          optionModel={parentPart?.optionModel ?? null}
        />
      )}
    </>
  )
}
