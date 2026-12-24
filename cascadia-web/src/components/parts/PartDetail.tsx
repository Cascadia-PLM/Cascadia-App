// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  Edit,
  GitBranch,
  Loader2,
  Lock,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Design } from '@cascadia/commons/types/design'
import type { EnrichmentResult } from '@/components/items/useDropEnrichment'
import type { EnrichmentSources } from '@/components/items/enrichment-sources'
import type { ItemDeleteIntent } from '@/components/items/itemBranchActions'
import {
  DetailHeader,
  MoreActionsMenu,
  PageContainer,
} from '@/components/layout'
import { PartRelationshipsTab } from '@/components/parts/PartRelationshipsTab'
import { PartVariantsTab } from '@/components/variants/PartVariantsTab'
import { ImpactAnalysisDialog } from '@/components/impact'
import { Slot } from '@/ui/slot-registry'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
import { PhaseBadge } from '@/components/items/PhaseBadge'
import {
  ImageGallery,
  ItemFilePreviewPanel,
  isDrawingFile,
  useItemImages,
  useItemPreviewableFiles,
} from '@/components/vault'
import { isModuleOn, useFeatureModules } from '@/hooks/useFeatureModules'
import { getPartTabs } from '@/ui/part-tabs'
import { CheckoutDialog } from '@/components/items/CheckoutDialog'
import { resolveItemBranchActions } from '@/components/items/itemBranchActions'
import {
  PartCADHiddenPrompt,
  PartCADSection,
} from '@/components/parts/PartCADSection'
import { ItemCreateDesignSection } from '@/components/items/ItemCreateDesignSection'
import { PartDetailSidebar } from '@/components/parts/PartDetailSidebar'
import { PartManufacturingCard } from '@/components/parts/PartManufacturingCard'
import { useCADViewerState } from '@/components/parts/useCADViewerState'
import { useCADCompareState } from '@/components/parts/useCADCompareState'
import { useCADSelectionState } from '@/components/parts/useCADSelectionState'
import { DropOverlay } from '@/components/items/DropOverlay'
import { useDropEnrichment } from '@/components/items/useDropEnrichment'
import { PendingImageStrip } from '@/components/items/PendingImageStrip'
import {
  describeEnrichment,
  fillEmptyFields,
  mergeEnrichmentAttributes,
} from '@/components/items/apply-enrichment'
import { useVersionContext } from '@/hooks/useVersionContext'
import { useEditLock, useItemEditContext } from '@/hooks/useEditLock'
import { WorkspaceContextBanner } from '@/components/workspaces/WorkspaceContextBanner'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DropdownMenuItem,
  FieldList,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { PartThumbnail } from '@/components/parts/PartThumbnail'
import { PartPropertiesPanel } from '@/components/parts/PartPropertiesPanel'
import { PartAmlSection } from '@/components/parts/PartAmlSection'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  branchDetailQuery,
  createRequiresBranch,
  designDetailQuery,
  designStatusQuery,
  useInvalidateResources,
} from '@/query'
import { itemResolvedAtContextQuery } from '@/query/options/items'
import { StateBadge } from '@/components/items/StateBadge'
import { useReleasedFamily } from '@/hooks/useReleasedFamily'

// Default empty part for create mode
const createEmptyPart = (): Part => ({
  id: undefined,
  masterId: undefined,
  itemType: 'Part',
  itemNumber: '',
  name: '',
  description: '',
  state: '',
  isCurrent: true,
  partType: undefined,
  material: undefined,
  weight: undefined,
  weightUnit: 'kg',
  cost: undefined,
  costCurrency: 'USD',
  leadTimeDays: undefined,
  designId: '',
  createdAt: undefined,
  modifiedAt: undefined,
})

/**
 * The tabs this detail view renders. The route's search schema derives its
 * `tab` enum from this list, so the URL contract and the rendered tabs
 * cannot drift apart; the `onValueChange` cast below is the one seam where
 * Radix's `string` meets it, and the triggers are rendered from the same
 * source of truth. A module package adds its own with `registerPartTab`
 * (`ui/part-tabs.ts`), which is why the tab type is a string.
 */
export const PART_DETAIL_TABS = [
  'details',
  'gallery',
  'drawings',
  'relationships',
  'variants',
  'sources',
  'history',
] as const
/** One of the above, or the value of a tab a module package registered. */
export type PartDetailTab = string

/** What a create-mode save carries besides the part itself. */
export interface PartSaveOptions {
  /** Images dropped onto the form, to attach once the part exists. */
  attachments?: Array<File>
}

interface PartDetailProps {
  /** Existing part data, or undefined for create mode */
  part?: Part
  /** Available designs for the design selector */
  designs?: Array<Design>
  /** Default design ID (for create mode from a design context) */
  defaultDesignId?: string
  /**
   * Callback when part is saved (create or update). `options` is only sent
   * from create mode, and only when there is something in it.
   */
  onSave: (
    part: Part,
    branchId?: string,
    options?: PartSaveOptions,
  ) => Promise<void>
  /**
   * Delete the Part itself, delete it on a workspace branch, or remove it
   * from the ECO represented by the selected version context.
   */
  onDelete?: (intent: ItemDeleteIntent) => Promise<void>
  /** Callback when user cancels (navigates back) */
  onCancel: () => void
  /** Whether a save operation is in progress */
  isSubmitting?: boolean
  /** Active tab (for URL-based tab state) */
  activeTab?: PartDetailTab
  /** Callback when tab changes */
  onTabChange?: (tab: PartDetailTab) => void
}

export function PartDetail({
  part: initialPart,
  designs = [],
  defaultDesignId,
  onSave,
  onDelete,
  onCancel,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: PartDetailProps) {
  const invalidate = useInvalidateResources()
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess, showInfo } = useErrorHandler()

  // Determine if this is create mode
  const isCreateMode = !initialPart?.id

  // Part state
  const [part, setPart] = useState<Part>(
    () =>
      initialPart || { ...createEmptyPart(), designId: defaultDesignId ?? '' },
  )
  const [isEditing, setIsEditing] = useState(isCreateMode)
  const enabledModules = useFeatureModules()
  // Tabs module packages add, minus those of a module this deployment has
  // switched off.
  const moduleTabs = getPartTabs().filter((tab) =>
    isModuleOn(enabledModules, tab.module),
  )
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false)
  const [isImpactDialogOpen, setIsImpactDialogOpen] = useState(false)
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    initialPart?.attributes ?? {},
  )

  // Images dropped onto the create form, attached once the part exists.
  const [pendingImages, setPendingImages] = useState<Array<File>>([])

  // Drag-and-drop (or paste) a web link or images onto the create form to
  // auto-fill it. The merge rules live in apply-enrichment.ts, shared with
  // the Tool form: suggestions fill empty or still-default fields only.
  const applyEnrichment = useCallback(
    (result: EnrichmentResult, sources: EnrichmentSources) => {
      setAttributes((prev) => mergeEnrichmentAttributes(prev, result))
      setPart((prev) => fillEmptyFields(prev, createEmptyPart(), result.fields))
      if (sources.images.length > 0) {
        setPendingImages((prev) => [...prev, ...sources.images])
      }

      const notice = describeEnrichment(result, sources)
      const attached =
        sources.images.length === 0
          ? ''
          : sources.images.length === 1
            ? ' The image will be attached when you save.'
            : ' The images will be attached when you save.'
      const show = notice.variant === 'success' ? showSuccess : showInfo
      show(notice.title, `${notice.description}${attached}`)
    },
    [showSuccess, showInfo],
  )

  const { isDragging, enriching, dropHandlers } = useDropEnrichment({
    itemType: 'Part',
    enabled: isCreateMode,
    onEnriched: applyEnrichment,
  })

  // Design and branch selection state (for create mode)
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>()

  // Version context (only applicable for existing parts with a design)
  // Where the server says this item may be edited: the branch holding its
  // edit lock, and whether main is protected for this item's TYPE (a design
  // with released items protects main for everything in it, but a Free or
  // Driving lifecycle stays editable there). Asked once and fed to both the
  // version context — which decides whether main is editable at all — and the
  // edit lock below, because neither answer is derivable from the item.
  const editContext = useItemEditContext(isCreateMode ? undefined : part.id)
  const { context, contextLabel, isEditable, setContext } = useVersionContext({
    designId: isCreateMode ? undefined : part.designId,
    isMainProtected: editContext?.isMainProtected ?? false,
  })

  // The part as it stood at the selected version context. Unlike the other
  // detail pages, `main` is a real request here (released=true): the route
  // may have loaded a branch working copy whose main counterpart is a
  // different row. `resolvedItemId` drives the navigation effect below.
  const versionAtContext = useQuery(
    itemResolvedAtContextQuery<Part>(
      part.id ?? '',
      context,
      !isCreateMode && Boolean(part.designId),
    ),
  )
  const displayedPart = isCreateMode
    ? part
    : (versionAtContext.data?.item ?? part)
  const isLoadingVersion = versionAtContext.isFetching

  // Update part state when initialPart changes. displayedPart is derived
  // from the version query (falling back to `part`), so it follows.
  useEffect(() => {
    if (initialPart) {
      setPart(initialPart)
      setAttributes(initialPart.attributes ?? {})
    }
  }, [initialPart])

  // The design's main branch, for the checkout targets below.
  const { data: parentDesign } = useQuery(
    designDetailQuery(part.designId, !isCreateMode && Boolean(part.designId)),
  )
  // `defaultBranchId` is nullable on the row; the props below take undefined.
  const mainBranchId = parentDesign?.defaultBranchId ?? undefined

  // Whether a new part must name a branch — the same question
  // ItemCreateDesignSection asks to render its selector. Shared query key, so
  // this costs no extra request; it is read here because the submit button is
  // gated on it.
  const { data: designStatus = null } = useQuery(
    designStatusQuery(part.designId, isCreateMode && Boolean(part.designId)),
  )
  const branchRequired = createRequiresBranch(designStatus)

  // A different design means a different set of branches.
  useEffect(() => {
    setSelectedBranchId(undefined)
  }, [part.designId])

  // For branch/main contexts a different resolved id means the route is
  // showing the wrong row — navigate so the route loader fetches the correct
  // version directly (BOM, relationships load against the right item). Tag
  // and commit contexts are read-only snapshots, displayed in place.
  useEffect(() => {
    // An answer being asked again may name a row that is gone by now: the
    // branch's copy, after its checkout was cancelled.
    if (versionAtContext.isFetching) return
    const resolvedItemId = versionAtContext.data?.resolvedItemId
    if (
      (context.type === 'branch' || context.type === 'main') &&
      resolvedItemId &&
      resolvedItemId !== part.id
    ) {
      const search: Record<string, string | undefined> = { tab: activeTab }
      if (context.type === 'branch' && context.branchId) {
        search.branch = context.branchId
      }
      // `replace`, because this is a correction of the id the user arrived
      // with, not a place they chose to be. Pushing it left Back pointing at
      // the URL that redirects here, so Back could not escape the page — and
      // made each correction a new history entry while the breadcrumb's own
      // auto-select was still settling the branch half of the same URL.
      navigate({
        to: '/parts/$id',
        params: { id: resolvedItemId },
        search,
        replace: true,
      } as any)
    }
  }, [
    versionAtContext.data,
    versionAtContext.isFetching,
    context,
    part.id,
    activeTab,
    navigate,
  ])

  // Check if current context is a workspace branch
  // Whether the viewing context is a workspace branch, read through the
  // shared cache rather than a per-mount probe.
  const { data: contextBranch } = useQuery(
    branchDetailQuery(
      context.type === 'branch' ? (context.branchId ?? '') : '',
      !isCreateMode,
    ),
  )
  const isWorkspaceContext = contextBranch?.branchType === 'workspace'

  // The part to display (version-aware for existing parts)
  const currentPart = isCreateMode ? part : displayedPart

  const contextBranchId =
    context.type === 'branch' ? (context.branchId ?? null) : null

  // The 3D viewer's own state — files, selection, presentation, refs — and
  // the two-version comparison behind it. Both live in hooks because the
  // page reads a little of each (the thumbnail's cache-buster, the uploader's
  // refresh) while the section component does the rendering.
  const cadViewer = useCADViewerState({
    itemId: displayedPart.id,
    branchId: contextBranchId ?? undefined,
    mainBranchId,
    enabled: !isCreateMode,
  })
  const cadCompare = useCADCompareState({
    itemId: displayedPart.id,
    branchId: contextBranchId,
    enabled: !isCreateMode,
    selectedFileId: cadViewer.selectedFile?.id ?? null,
  })
  // Which part of the model is selected, for an assembly whose model has
  // parts to select. Resolved against *this* part's BOM, in this version
  // context, which is why it is created here and not inside the viewer.
  const cadSelection = useCADSelectionState({
    fileId: cadViewer.selectedFile?.id,
    branchId: contextBranchId ?? undefined,
    enabled: !isCreateMode,
  })

  // Attached images drive the Gallery tab. Shares FileList's query — same
  // item, same version context — so this costs no extra request.
  const { images: galleryImages } = useItemImages(
    isCreateMode ? undefined : currentPart.id,
    {
      branchId: context.type === 'branch' ? context.branchId : undefined,
      mainBranchId,
    },
  )
  const hasGallery = !isCreateMode && galleryImages.length > 0
  const { drawings: drawingFiles } = useItemPreviewableFiles(
    isCreateMode ? undefined : currentPart.id,
    {
      branchId: context.type === 'branch' ? context.branchId : undefined,
      mainBranchId,
    },
  )
  const hasDrawings = !isCreateMode && drawingFiles.length > 0
  // Every existing Part can start its family/variant configuration here.
  const hasVariants = !isCreateMode

  // Field update helper
  const updateField = (field: keyof Part, value: any) => {
    setPart((prev) => ({ ...prev, [field]: value }))
  }

  // Action handlers
  // Once a design's main is protected, every Driven item enters a branch
  // before editing. Released lineage is revised; an unreleased Draft is added
  // to the selected ECO as a first release (or checked out to a workspace).
  const { isReleasedFamily: isReleasedLineage } = useReleasedFamily(
    'Part',
    currentPart.state,
  )
  const branchActions = resolveItemBranchActions({
    itemLabel: 'Part',
    itemNumber: currentPart.itemNumber,
    itemMasterId: currentPart.masterId,
    isCreateMode,
    isReleasedFamily: isReleasedLineage,
    isMainProtected: editContext?.isMainProtected ?? false,
    existsOnMain: editContext?.existsOnMain,
    context,
    branch: contextBranch,
  })
  const { needsCheckout, editButtonLabel } = branchActions
  // The server-side edit lock behind the Edit button. The hook reads where the
  // lock lives off `editContext`, so protected main resolves to no lock
  // branch at all and the Edit button opens the CheckoutDialog.
  const editLock = useEditLock({
    itemId: isCreateMode ? undefined : currentPart.id,
    context,
    editContext,
  })

  // File content is part of the item revision. It may only change while this
  // exact version is editable and checked out by the current user. In
  // particular, released/main and historical contexts stay read-only, and a
  // locked ECO cannot be changed even if its branch URL is still open.
  const canMutateFiles =
    !isCreateMode &&
    isEditing &&
    !isSubmitting &&
    editContext !== null &&
    isEditable &&
    !editContext.isBranchLocked &&
    editLock.heldByMe

  const handleEdit = async () => {
    if (needsCheckout) {
      setIsCheckoutDialogOpen(true)
      return
    }
    // Acquire the edit lock (checkout) before entering edit mode — the
    // server rejects saves without it, and other users see the lock.
    // Asked while the lock is ours already, too: the answer names the row to
    // edit, which on a branch is the branch's own.
    if (!isCreateMode && editLock.lockBranchId) {
      try {
        const rowId = await editLock.acquire()
        if (rowId !== initialPart.id) {
          await handleCheckoutComplete(editLock.lockBranchId, rowId)
          return
        }
      } catch (error) {
        handleError(error, { title: 'Cannot edit item' })
        return
      }
    }
    setPart(currentPart)
    setIsEditing(true)
  }

  // A revise-checkout mints the branch working copy up front, so editing
  // belongs on that row's page: the route-level save PUTs the id in the URL,
  // and from the released row's page it would target the released version and
  // be refused (BRANCH_PROTECTED). Navigate there first — the route
  // component survives the param change, and the working copy drops
  // into the form via the initialPart effect above — then edit: what is typed
  // before the row has arrived would be lost with the form it was typed into.
  const handleCheckoutComplete = async (
    branchId: string,
    currentItemId?: string,
  ) => {
    if (currentItemId && currentItemId !== initialPart?.id) {
      await navigate({
        to: '/parts/$id',
        params: { id: currentItemId },
        search: { branch: branchId, tab: activeTab },
      } as any)
      setIsEditing(true)
      return
    }
    setPart(currentPart)
    setIsEditing(true)
    // The branch still tracks the row this page is showing — edit in place.
    setContext({ type: 'branch', branchId })
  }

  const handleSave = async () => {
    // In create mode, use selectedBranchId; otherwise use context branch
    const branchId = isCreateMode
      ? selectedBranchId
      : context.type === 'branch'
        ? context.branchId
        : undefined
    await onSave(
      { ...part, attributes },
      branchId,
      isCreateMode && pendingImages.length > 0
        ? { attachments: pendingImages }
        : undefined,
    )
    if (!isCreateMode) {
      // Leaving edit mode releases the lock (changes are kept)
      if (editLock.heldByMe) {
        try {
          await editLock.checkin()
        } catch {
          // Lock release is best-effort; the user can re-enter edit mode
        }
      }
      setIsEditing(false)
    }
  }

  const handleCancelEdit = async () => {
    if (isCreateMode) {
      onCancel()
      return
    }
    setPart(currentPart)
    setIsEditing(false)
    if (!editLock.heldByMe) return
    // Discard the checkout. A copy nobody changed goes with it, and the branch
    // shows main's row again: go on there.
    const rowId = await editLock.cancel().catch(() => undefined)
    if (rowId && rowId !== initialPart.id) {
      void navigate({
        to: '/parts/$id',
        params: { id: rowId },
        search: { branch: editLock.lockBranchId, tab: activeTab },
        replace: true,
      } as any)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !currentPart.id) return

    confirm({
      title: branchActions.deleteTitle,
      description: branchActions.deleteDescription,
      actionLabel: branchActions.deleteButtonLabel,
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: async () => {
        await onDelete(branchActions.deleteIntent)
        if (branchActions.deleteIntent.kind === 'change-order') {
          setContext({ type: 'main' })
        }
      },
    })
  }
  // Get reason for disabled Edit button
  const getEditDisabledReason = (): string | undefined => {
    // Ordered by what actually stops the click. Someone else's lock stops
    // every path including branch checkout, so it is asked first. A Driven
    // item on protected main is not blocked by the context itself: the button
    // opens CheckoutDialog, which either revises released lineage or adds an
    // unreleased item to a branch for its first release.
    if (editLock.lockedByOther) {
      return `Checked out by ${editLock.lockHolderLabel}`
    }
    if (needsCheckout) {
      return undefined
    }
    if (!isEditable) {
      if (context.type === 'tag' || context.type === 'commit') {
        return 'Cannot edit historical versions'
      }
      if (context.type === 'main' && editLock.isMainProtected) {
        return 'This design has released items, so main is protected. Switch to an ECO or workspace branch to edit this item.'
      }
      return 'Editing not available in this context'
    }
    return undefined
  }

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
    <div className="relative" {...dropHandlers}>
      <PageContainer data-testid="part-form">
        <DetailHeader
          back={
            <Link to="/parts">
              <Button variant="outline" size="icon" aria-label="Back to parts">
                <ArrowLeft className="h-4 w-4" />
              </Button>
            </Link>
          }
          media={
            !isCreateMode &&
            part.id && (
              <PartThumbnail
                itemId={part.id}
                size="md"
                version={cadViewer.thumbnailVersion}
              />
            )
          }
          title={
            isCreateMode
              ? 'Create New Part'
              : currentPart.itemNumber || 'New Part'
          }
          badges={
            <>
              {!isCreateMode && isLoadingVersion && (
                <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
              )}
              {!isCreateMode && (
                <StateBadge itemType="Part" state={currentPart.state} />
              )}
              {!isCreateMode && currentPart.state && (
                <PhaseBadge itemType="Part" state={currentPart.state} />
              )}
              {!isCreateMode &&
                currentPart.designId &&
                context.type !== 'main' && (
                  <Badge variant={getContextBadgeVariant()} className="text-sm">
                    <GitBranch className="h-3 w-3 mr-1" />
                    {contextLabel}
                  </Badge>
                )}
              {hasVariants && Boolean(currentPart.optionModel) && (
                <Badge
                  variant="outline"
                  className="text-sm text-accent-fg border-accent"
                  title="This part has option families; its BOM lines can carry option conditions"
                >
                  Configurable
                </Badge>
              )}
              {!isCreateMode && currentPart.productFamilyCode && (
                <Badge
                  variant="outline"
                  className="text-sm font-mono"
                  title="Product family and independently revisioned variant"
                >
                  {currentPart.productFamilyCode} / {currentPart.variantCode}
                </Badge>
              )}
              {!isCreateMode && editLock.status?.isCheckedOut && (
                <Badge
                  variant="outline"
                  className="text-sm text-warning-fg border-warning-border"
                >
                  <Lock className="h-3 w-3 mr-1" />
                  {editLock.heldByMe
                    ? 'Checked out by you'
                    : `Checked out by ${editLock.lockHolderLabel}`}
                </Badge>
              )}
            </>
          }
          summary={
            isCreateMode
              ? 'Enter the details for the new part'
              : `Revision ${currentPart.revision} · ${currentPart.name || 'Unnamed'}`
          }
        >
          {isEditing ? (
            <>
              <Button
                variant="outline"
                onClick={handleCancelEdit}
                disabled={isSubmitting}
              >
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
              <Button
                onClick={handleSave}
                disabled={
                  isSubmitting ||
                  (isCreateMode && branchRequired && !selectedBranchId)
                }
                data-testid="part-submit"
              >
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting
                  ? 'Saving...'
                  : isCreateMode
                    ? 'Create Part'
                    : 'Save Changes'}
              </Button>
            </>
          ) : (
            <>
              {!isCreateMode && currentPart.id && (
                <Button
                  variant="outline"
                  onClick={() => setIsImpactDialogOpen(true)}
                >
                  <Search className="h-4 w-4 mr-2" />
                  Impact Analysis
                </Button>
              )}
              {/* Edit button with tooltip when disabled */}
              {getEditDisabledReason() ? (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span>
                        <Button
                          onClick={handleEdit}
                          disabled={
                            (!isEditable && !needsCheckout) ||
                            editLock.lockedByOther
                          }
                        >
                          {needsCheckout ? (
                            <GitBranch className="h-4 w-4 mr-2" />
                          ) : (
                            <Edit className="h-4 w-4 mr-2" />
                          )}
                          {editButtonLabel}
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{getEditDisabledReason()}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <Button
                  onClick={handleEdit}
                  disabled={
                    (!isEditable && !needsCheckout) || editLock.lockedByOther
                  }
                >
                  {needsCheckout ? (
                    <GitBranch className="h-4 w-4 mr-2" />
                  ) : (
                    <Edit className="h-4 w-4 mr-2" />
                  )}
                  {editButtonLabel}
                </Button>
              )}
              {onDelete && (
                <MoreActionsMenu
                  contributions={
                    !isCreateMode && (
                      <Slot
                        name="part-detail-actions"
                        props={{ part: currentPart }}
                      />
                    )
                  }
                >
                  <>
                    <DropdownMenuItem
                      onClick={handleDelete}
                      disabled={
                        !isEditable ||
                        (context.type === 'branch' && !contextBranch)
                      }
                      className="text-danger-fg focus:text-danger-fg"
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      {branchActions.deleteButtonLabel}
                    </DropdownMenuItem>
                    {(!isEditable ||
                      (context.type === 'branch' && !contextBranch)) && (
                      <p className="max-w-56 px-2 pb-1.5 text-xs text-fg-muted">
                        {needsCheckout
                          ? 'This part is protected on main. Use a change order to remove it.'
                          : (getEditDisabledReason() ??
                            'Not available in this context')}
                      </p>
                    )}
                  </>
                </MoreActionsMenu>
              )}
            </>
          )}
        </DetailHeader>

        {/* Images dropped onto the form, waiting for the part to exist */}
        {isCreateMode && (
          <PendingImageStrip
            files={pendingImages}
            onRemove={(index) =>
              setPendingImages((prev) => prev.filter((_, i) => i !== index))
            }
          />
        )}

        {/* Workspace Context Banner */}
        {!isCreateMode &&
          isWorkspaceContext &&
          context.type === 'branch' &&
          context.branchId && (
            <WorkspaceContextBanner branchId={context.branchId} />
          )}

        {/* Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={(value) => onTabChange?.(value)}
          className="w-full"
        >
          <TabsList>
            <TabsTrigger value="details">Details</TabsTrigger>
            {hasGallery && <TabsTrigger value="gallery">Gallery</TabsTrigger>}
            {hasDrawings && (
              <TabsTrigger value="drawings">Drawings</TabsTrigger>
            )}
            <TabsTrigger value="relationships">Relationships</TabsTrigger>
            {hasVariants && (
              <TabsTrigger value="variants">Variants</TabsTrigger>
            )}
            {!isCreateMode && (
              <TabsTrigger value="sources">Sources</TabsTrigger>
            )}
            {!isCreateMode &&
              moduleTabs.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value}>
                  {tab.label}
                </TabsTrigger>
              ))}
            {!isCreateMode && (
              <TabsTrigger value="history">History</TabsTrigger>
            )}
          </TabsList>

          {/* Details Tab */}
          <TabsContent value="details" className="mt-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              {/* Main content */}
              <div className="min-w-0 space-y-4">
                {/* While reading, the properties panel carries the fields; the
                    form cards appear for editing, and for a part that still
                    needs its design chosen. */}
                {isEditing || !currentPart.designId ? (
                  <>
                    {/* Overview Card */}
                    <Card>
                      <CardHeader>
                        <CardTitle>Overview</CardTitle>
                        <CardDescription>
                          General information about this part
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <ViewEditText
                            label="Item Number"
                            value={
                              isEditing
                                ? part.itemNumber
                                : currentPart.itemNumber
                            }
                            onChange={(v) => updateField('itemNumber', v)}
                            isEditing={isEditing && isCreateMode} // Only editable when creating
                            placeholder="PART-001"
                            required
                            data-testid="part-item-number"
                          />
                          <ViewEditText
                            label="Revision"
                            value={
                              isEditing ? part.revision : currentPart.revision
                            }
                            onChange={(v) => updateField('revision', v)}
                            isEditing={false} // Revision is system-managed
                          />
                          <ViewEditText
                            label="Name"
                            value={isEditing ? part.name : currentPart.name}
                            onChange={(v) => updateField('name', v)}
                            isEditing={isEditing}
                            placeholder="Part name"
                            required
                            data-testid="part-name"
                          />
                          <ViewEditTextarea
                            label="Description"
                            value={
                              isEditing
                                ? part.description
                                : currentPart.description
                            }
                            onChange={(v) => updateField('description', v)}
                            isEditing={isEditing}
                            placeholder="Enter a description..."
                            className="md:col-span-2"
                          />
                          {/* Where a new part is going: design, then branch */}
                          {(isCreateMode || !currentPart.designId) &&
                            designs.length > 0 && (
                              <ItemCreateDesignSection
                                designs={designs}
                                designId={part.designId}
                                displayedDesignId={currentPart.designId}
                                onDesignChange={(v) =>
                                  updateField('designId', v)
                                }
                                isEditing={isEditing}
                                isCreateMode={isCreateMode}
                                selectedBranchId={selectedBranchId}
                                onBranchChange={setSelectedBranchId}
                                itemLabel="part"
                              />
                            )}
                        </FieldList>
                      </CardContent>
                    </Card>

                    <PartManufacturingCard
                      edited={part}
                      displayed={currentPart}
                      isEditing={isEditing}
                      onFieldChange={updateField}
                    />
                  </>
                ) : (
                  currentPart.description && (
                    <Card>
                      <CardHeader>
                        <CardTitle>Description</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <p className="whitespace-pre-wrap text-sm text-fg">
                          {currentPart.description}
                        </p>
                      </CardContent>
                    </Card>
                  )
                )}

                {/* 3D model, or the prompt that replaces it when hidden */}
                {!isCreateMode && (
                  <>
                    <PartCADSection
                      viewer={cadViewer}
                      compare={cadCompare}
                      selection={cadSelection}
                      onError={handleError}
                    />
                    <PartCADHiddenPrompt viewer={cadViewer} />
                  </>
                )}
              </div>

              {/* Right column: properties while reading, then the sidebar.
                  Below lg it dissolves into the page's one column, so the
                  properties lead and the rest follows the main content. */}
              <div className="contents lg:block lg:space-y-4">
                {!isEditing && !isCreateMode && (
                  <div className="order-first lg:order-none">
                    <PartPropertiesPanel part={currentPart} />
                  </div>
                )}
                <PartDetailSidebar
                  part={currentPart}
                  isCreateMode={isCreateMode}
                  isEditing={isEditing}
                  isSubmitting={isSubmitting}
                  canMutateFiles={canMutateFiles}
                  attributes={attributes}
                  onAttributesChange={setAttributes}
                  context={context}
                  mainBranchId={mainBranchId}
                  cadViewer={cadViewer}
                  onUploaded={() => {
                    showSuccess(
                      'File uploaded',
                      'File has been uploaded successfully',
                    )
                    cadViewer.refreshFiles()
                    cadViewer.bumpThumbnail()
                    void invalidate('files')
                  }}
                  onUploadError={(error) =>
                    handleError(error, { title: 'Upload failed' })
                  }
                />
              </div>
            </div>
          </TabsContent>

          {/* Gallery Tab (only for existing parts with images attached) */}
          {!isCreateMode && currentPart.id && (
            <TabsContent value="gallery" className="mt-6">
              <Card>
                <CardHeader>
                  <CardTitle>Gallery</CardTitle>
                  <CardDescription>
                    Images attached to this part — click one to view it full
                    size
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ImageGallery
                    itemId={currentPart.id}
                    branchId={
                      context.type === 'branch' ? context.branchId : undefined
                    }
                    mainBranchId={mainBranchId}
                  />
                </CardContent>
              </Card>
            </TabsContent>
          )}

          {/* Drawings Tab — drawing-category PDFs, for the workshop */}
          {hasDrawings && currentPart.id && (
            <TabsContent value="drawings" className="mt-6">
              <Card>
                <CardHeader>
                  <CardTitle>Drawings</CardTitle>
                  <CardDescription>
                    PDF drawings attached to this part — click one to preview
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ItemFilePreviewPanel
                    itemId={currentPart.id}
                    branchId={
                      context.type === 'branch' ? context.branchId : undefined
                    }
                    mainBranchId={mainBranchId}
                    fileFilter={isDrawingFile}
                    emptyTitle="No drawing PDFs yet"
                    emptyDescription="Attach a PDF and set its category to Drawing to show it here."
                  />
                </CardContent>
              </Card>
            </TabsContent>
          )}

          {/* Relationships Tab — see PartRelationshipsTab */}
          <TabsContent value="relationships" className="mt-6 space-y-6">
            <PartRelationshipsTab
              part={currentPart}
              branchId={
                context.type === 'branch' ? context.branchId : undefined
              }
              isEditing={isEditing}
            />
          </TabsContent>

          {/* Variants tab also creates the first option model/family assignment. */}
          {hasVariants && currentPart.id && (
            <TabsContent value="variants" className="mt-6">
              <PartVariantsTab
                part={currentPart}
                branchId={
                  context.type === 'branch' ? context.branchId : undefined
                }
                isEditing={isEditing}
              />
            </TabsContent>
          )}

          {/* Sources Tab — Approved Manufacturer List (only for existing parts) */}
          {!isCreateMode && (currentPart.masterId ?? currentPart.id) && (
            <TabsContent value="sources" className="mt-6">
              <PartAmlSection
                partMasterId={(currentPart.masterId ?? currentPart.id)!}
                requireSupplier={currentPart.partType === 'Purchase'}
              />
            </TabsContent>
          )}

          {/* Tabs module packages registered (only for existing parts) */}
          {!isCreateMode &&
            currentPart.id &&
            moduleTabs.map((tab) => (
              <TabsContent key={tab.value} value={tab.value} className="mt-6">
                <tab.component
                  partId={currentPart.id!}
                  onError={(error) =>
                    handleError(error, {
                      title: `Failed to load ${tab.label.toLowerCase()}`,
                    })
                  }
                />
              </TabsContent>
            ))}

          {/* History Tab (only for existing parts) */}
          {!isCreateMode && (
            <TabsContent value="history" className="mt-6">
              <ItemHistoryTab
                itemId={currentPart.id!}
                designId={currentPart.designId}
                versionContext={context}
                onViewHistoricalState={setContext}
                itemType="Part"
              />
            </TabsContent>
          )}
        </Tabs>

        {/* Checkout Dialog for released items */}
        {!isCreateMode && currentPart.id && currentPart.designId && (
          <CheckoutDialog
            open={isCheckoutDialogOpen}
            onOpenChange={setIsCheckoutDialogOpen}
            itemId={currentPart.id}
            itemNumber={currentPart.itemNumber ?? ''}
            designId={currentPart.designId}
            onCheckoutComplete={handleCheckoutComplete}
          />
        )}

        {/* Impact Analysis Dialog */}
        {!isCreateMode && currentPart.id && (
          <ImpactAnalysisDialog
            open={isImpactDialogOpen}
            onOpenChange={setIsImpactDialogOpen}
            itemId={currentPart.id}
            itemNumber={currentPart.itemNumber ?? ''}
            itemName={currentPart.name}
          />
        )}
      </PageContainer>
      <DropOverlay isDragging={isDragging} enriching={enriching} />
    </div>
  )
}
