// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Edit,
  GitBranch,
  Loader2,
  Lock,
  MoreHorizontal,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { formatFileSize } from '@cascadia/commons/vault/format-file-size'
import { assert } from '@cascadia/commons/types/assert'
import { documentDetail_i18n_namespace } from './DocumentDetail.i18n'
import type { Document } from '@cascadia/commons/items/types/document'
import type { Design } from '@cascadia/commons/types/design'
import type { ItemDeleteIntent } from '@/components/items/itemBranchActions'
import { DetailHeader, PageContainer } from '@/components/layout'
import { DocumentPropertiesPanel } from '@/components/documents/DocumentPropertiesPanel'
import { DigitalThreadNavigator } from '@/components/thread'
import { RelationshipSection } from '@/components/items/RelationshipSection'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
import { PhaseBadge } from '@/components/items/PhaseBadge'
import {
  FileList,
  FileUploadZone,
  ImageGallery,
  ItemFilePreviewPanel,
  useItemImages,
  useItemPreviewableFiles,
} from '@/components/vault'
import { CheckoutDialog } from '@/components/items/CheckoutDialog'
import { resolveItemBranchActions } from '@/components/items/itemBranchActions'
import { useMainRowOfItem } from '@/hooks/useRowAtContext'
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FieldList,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  ViewEditStatic,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  branchDetailQuery,
  createRequiresBranch,
  designDetailQuery,
  designStatusQuery,
  useInvalidateResources,
} from '@/query'
import { itemAtContextQuery } from '@/query/options/items'
import { StateBadge } from '@/components/items/StateBadge'
import { useReleasedFamily } from '@/hooks/useReleasedFamily'
import { ItemCreateDesignSection } from '@/components/items/ItemCreateDesignSection'
import { common_i18n_namespace } from '@/i18n/common.i18n'

// Default empty document for create mode
const createEmptyDocument = (): Document => ({
  id: undefined,
  masterId: undefined,
  itemType: 'Document',
  itemNumber: '',
  name: '',
  description: '',
  state: '',
  isCurrent: true,
  fileName: undefined,
  fileSize: undefined,
  mimeType: undefined,
  fileId: undefined,
  storagePath: undefined,
  designId: '',
  createdAt: undefined,
  modifiedAt: undefined,
})

/**
 * The tabs this detail view renders. The route's search schema derives its
 * `tab` enum from this list, so the URL contract and the rendered tabs
 * cannot drift apart; the `onValueChange` cast below is the one seam where
 * Radix's `string` meets it, and the triggers are rendered from the same
 * source of truth.
 */
export const DOCUMENT_DETAIL_TABS = [
  'details',
  'preview',
  'gallery',
  'relationships',
  'history',
] as const
export type DocumentDetailTab = (typeof DOCUMENT_DETAIL_TABS)[number]

interface DocumentDetailProps {
  document?: Document
  designs?: Array<Design>
  defaultDesignId?: string
  onSave: (document: Document, branchId?: string) => Promise<void>
  onDelete?: (intent: ItemDeleteIntent) => Promise<void>
  onCancel: () => void
  isSubmitting?: boolean
  activeTab?: DocumentDetailTab
  onTabChange?: (tab: DocumentDetailTab) => void
}

export function DocumentDetail({
  document: initialDocument,
  designs = [],
  defaultDesignId,
  onSave,
  onDelete,
  onCancel,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: DocumentDetailProps) {
  const { t } = useTranslation(documentDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()

  const isCreateMode = !initialDocument?.id

  const [document, setDocument] = useState<Document>(
    () =>
      initialDocument || {
        ...createEmptyDocument(),
        designId: defaultDesignId ?? '',
      },
  )
  const [isEditing, setIsEditing] = useState(isCreateMode)
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false)
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>()

  const { data: createDesignStatus = null } = useQuery(
    designStatusQuery(
      document.designId,
      isCreateMode && Boolean(document.designId),
    ),
  )
  const createBranchRequired = createRequiresBranch(createDesignStatus)

  // Where the server says this item may be edited: the branch holding its
  // edit lock, and whether main is protected for this item's TYPE (a design
  // with released items protects main for everything in it, but a Free or
  // Driving lifecycle stays editable there). Asked once and fed to both the
  // version context — which decides whether main is editable at all — and the
  // edit lock below, because neither answer is derivable from the item.
  const editContext = useItemEditContext(isCreateMode ? undefined : document.id)
  const { context, contextLabel, isEditable, setContext } = useVersionContext({
    designId: isCreateMode ? undefined : document.designId,
    isMainProtected: editContext?.isMainProtected ?? false,
  })

  // The document as it stood at the selected version context. Viewing `main`
  // asks nothing here: the page is on main's own row, which the hook sees to.
  const isLeavingCopy = useMainRowOfItem(document, context, {
    stay: isEditing || isSubmitting,
  })
  const { data: versionAtContext, isFetching: isLoadingVersion } = useQuery(
    itemAtContextQuery<Document>(
      document.id ?? '',
      context,
      !isCreateMode && Boolean(document.designId),
    ),
  )
  const displayedDocument = isCreateMode
    ? document
    : (versionAtContext ?? document)

  // The design's main branch, for the checkout targets below.
  const { data: parentDesign } = useQuery(
    designDetailQuery(
      document.designId,
      !isCreateMode && Boolean(document.designId),
    ),
  )
  // `defaultBranchId` is nullable on the row; the props below take undefined.
  const mainBranchId = parentDesign?.defaultBranchId ?? undefined

  // Whether the viewing context is a workspace branch, read through the
  // shared cache rather than a per-mount probe.
  const { data: contextBranch } = useQuery(
    branchDetailQuery(
      context.type === 'branch' ? (context.branchId ?? '') : '',
      !isCreateMode,
    ),
  )
  const isWorkspaceContext = contextBranch?.branchType === 'workspace'

  useEffect(() => {
    if (initialDocument) {
      setDocument(initialDocument)
    }
  }, [initialDocument])

  const currentDocument = isCreateMode ? document : displayedDocument

  // Attached images drive the Gallery tab. Shares FileList's query — same
  // item, same version context — so this costs no extra request.
  const { images: galleryImages } = useItemImages(
    isCreateMode ? undefined : currentDocument.id,
    {
      branchId: context.type === 'branch' ? context.branchId : undefined,
      mainBranchId,
    },
  )
  const hasGallery = !isCreateMode && galleryImages.length > 0

  // Preview covers what the gallery cannot: PDFs and text. An images-only
  // document gets the Gallery tab alone rather than two tabs showing the same
  // photos — the panel still renders images when something else opens it.
  const { documents: previewableDocuments } = useItemPreviewableFiles(
    isCreateMode ? undefined : currentDocument.id,
    {
      branchId: context.type === 'branch' ? context.branchId : undefined,
      mainBranchId,
    },
  )
  const hasPreview = !isCreateMode && previewableDocuments.length > 0

  const updateField = (field: keyof Document, value: any) => {
    setDocument((prev) => ({ ...prev, [field]: value }))
  }

  const { isReleasedFamily: isReleasedLineage } = useReleasedFamily(
    'Document',
    currentDocument.state,
  )
  const branchActions = resolveItemBranchActions({
    itemLabel: 'Document',
    itemNumber: currentDocument.itemNumber,
    itemMasterId: currentDocument.masterId,
    isCreateMode,
    isReleasedFamily: isReleasedLineage,
    isMainProtected: editContext?.isMainProtected ?? false,
    existsOnMain: editContext?.existsOnMain,
    context,
    branch: contextBranch,
  })
  const { needsCheckout } = branchActions

  // The server-side edit lock behind the Edit button. The hook reads where the
  // lock lives off `editContext`, so released-on-main resolves to no lock
  // branch at all and the Edit button becomes Revise (the CheckoutDialog).
  const editLock = useEditLock({
    itemId: isCreateMode ? undefined : currentDocument.id,
    context,
    editContext,
  })

  // Attachments are revision content, so their controls follow the same
  // context and checkout as the document fields. Released/historical views,
  // locked ECOs, and another user's checkout are read-only.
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
        if (rowId !== initialDocument.id) {
          await handleCheckoutComplete(editLock.lockBranchId, rowId)
          return
        }
      } catch (error) {
        handleError(error, { title: tc('cannotEditItem') })
        return
      }
    }
    setDocument(currentDocument)
    setIsEditing(true)
  }

  // A revise-checkout mints the branch working copy up front, so editing
  // belongs on that row's page: the route-level save PUTs the id in the URL,
  // and from the released row's page it would target the released version and
  // be refused (BRANCH_PROTECTED). Navigate there first — the route
  // component survives the param change, and the working copy drops
  // into the form via the initialDocument effect above — then edit: what is typed
  // before the row has arrived would be lost with the form it was typed into.
  const handleCheckoutComplete = async (
    branchId: string,
    currentItemId?: string,
  ) => {
    if (currentItemId && currentItemId !== initialDocument?.id) {
      await navigate({
        to: '/documents/$id',
        params: { id: currentItemId },
        search: { branch: branchId, tab: activeTab },
      } as any)
      setIsEditing(true)
      return
    }
    setDocument(currentDocument)
    setIsEditing(true)
    // The branch still tracks the row this page is showing — edit in place.
    setContext({ type: 'branch', branchId })
  }

  const handleSave = async () => {
    const branchId = isCreateMode
      ? selectedBranchId
      : context.type === 'branch'
        ? context.branchId
        : undefined
    await onSave(document, branchId)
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
    setDocument(currentDocument)
    setIsEditing(false)
    if (!editLock.heldByMe) return
    // Discard the checkout. A copy nobody changed goes with it, and the branch
    // shows main's row again: go on there.
    const rowId = await editLock.cancel().catch(() => undefined)
    if (rowId && rowId !== initialDocument.id) {
      void navigate({
        to: '/documents/$id',
        params: { id: rowId },
        search: { branch: editLock.lockBranchId, tab: activeTab },
        replace: true,
      } as any)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !currentDocument.id) return

    confirm({
      title: branchActions.deleteTitle,
      description: branchActions.deleteDescription,
      actionLabel: branchActions.deleteButtonLabel,
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        await onDelete(branchActions.deleteIntent)
        if (branchActions.deleteIntent.kind === 'change-order') {
          setContext({ type: 'main' })
        }
      },
    })
  }

  const checkedOutByOtherLabel = (): string => {
    const holder = editLock.lockHolderLabel
    assert(
      holder !== undefined,
      'A lock held by another user always carries a holder label; useEditLock falls back to "another user".',
    )
    return tc('checkedOutBy', { name: holder })
  }

  // Get reason for disabled Edit button
  const getEditDisabledReason = (): string | undefined => {
    // Ordered by what actually stops the click. Someone else's lock stops
    // every path including Revise, so it is asked first. Then Revise: a
    // released item on a protected main is not blocked at all, since the
    // button opens the CheckoutDialog and revises onto a branch. What is left
    // is the context itself.
    if (editLock.lockedByOther) {
      return checkedOutByOtherLabel()
    }
    if (needsCheckout) {
      return undefined
    }
    if (!isEditable) {
      if (context.type === 'tag' || context.type === 'commit') {
        return tc('cannotEditHistorical')
      }
      if (context.type === 'main' && editLock.isMainProtected) {
        return t('mainProtected')
      }
      return tc('editingUnavailable')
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

  // The form cards show for editing and creating, and for a document that
  // still needs its design chosen; otherwise the page reads from the panel.
  const showForm = isEditing || !currentDocument.designId

  const deleteDisabled =
    !isEditable || (context.type === 'branch' && !contextBranch)

  const editButton = (
    <Button
      onClick={handleEdit}
      disabled={
        isLeavingCopy ||
        (!isEditable && !needsCheckout) ||
        editLock.lockedByOther
      }
    >
      {needsCheckout ? (
        <GitBranch className="h-4 w-4 mr-2" />
      ) : (
        <Edit className="h-4 w-4 mr-2" />
      )}
      {branchActions.editButtonLabel}
    </Button>
  )

  let saveButtonLabel: string = tc('saveChanges')
  if (isSubmitting) saveButtonLabel = tc('saving')
  else if (isCreateMode) saveButtonLabel = t('createDocument')

  let documentSummary: string
  if (isCreateMode) {
    documentSummary = t('createSummary')
  } else {
    const revision = currentDocument.revision
    assert(
      revision !== undefined,
      'A persisted document carries its server-assigned revision.',
    )
    documentSummary = t('revisionWithName', {
      revision,
      name: currentDocument.name || tc('unnamed'),
    })
  }

  return (
    <PageContainer>
      <DetailHeader
        back={
          <Link to="/documents">
            <Button
              variant="outline"
              size="icon"
              aria-label={t('backToDocuments')}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
        }
        title={
          isCreateMode
            ? t('createNewDocument')
            : currentDocument.itemNumber || t('newDocument')
        }
        badges={
          <>
            {!isCreateMode && isLoadingVersion && (
              <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
            )}
            {!isCreateMode && (
              <StateBadge itemType="Document" state={currentDocument.state} />
            )}
            {!isCreateMode && currentDocument.state && (
              <PhaseBadge itemType="Document" state={currentDocument.state} />
            )}
            {!isCreateMode &&
              currentDocument.designId &&
              context.type !== 'main' && (
                <Badge variant={getContextBadgeVariant()} className="text-sm">
                  <GitBranch className="h-3 w-3 mr-1" />
                  {contextLabel}
                </Badge>
              )}
            {!isCreateMode && editLock.status?.isCheckedOut && (
              <Badge
                variant="outline"
                className="text-sm text-warning-fg border-warning-border"
              >
                <Lock className="h-3 w-3 mr-1" />
                {editLock.heldByMe
                  ? tc('checkedOutByYou')
                  : checkedOutByOtherLabel()}
              </Badge>
            )}
          </>
        }
        summary={documentSummary}
      >
        {isEditing ? (
          <>
            <Button
              variant="outline"
              onClick={handleCancelEdit}
              disabled={isSubmitting}
            >
              <X className="h-4 w-4 mr-2" />
              {tc('cancel')}
            </Button>
            <Button
              onClick={handleSave}
              disabled={
                isSubmitting ||
                (isCreateMode && createBranchRequired && !selectedBranchId)
              }
              data-testid="document-submit"
            >
              <Save className="h-4 w-4 mr-2" />
              {saveButtonLabel}
            </Button>
          </>
        ) : (
          <>
            {/* Edit button with tooltip when disabled */}
            {getEditDisabledReason() ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>{editButton}</span>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{getEditDisabledReason()}</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              editButton
            )}
            {onDelete && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={tc('moreActions')}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={handleDelete}
                    disabled={deleteDisabled}
                    className="text-danger-fg focus:text-danger-fg"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    {branchActions.deleteButtonLabel}
                  </DropdownMenuItem>
                  {deleteDisabled && (
                    <p className="max-w-56 px-2 pb-1.5 text-xs text-fg-muted">
                      {needsCheckout
                        ? t('protectedDeleteHint')
                        : (getEditDisabledReason() ??
                          t('unavailableInContext'))}
                    </p>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        )}
      </DetailHeader>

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
        onValueChange={(value) => onTabChange?.(value as DocumentDetailTab)}
        className="w-full"
      >
        <TabsList>
          <TabsTrigger value="details">{tc('details')}</TabsTrigger>
          {hasPreview && (
            <TabsTrigger value="preview">{tc('preview')}</TabsTrigger>
          )}
          {hasGallery && (
            <TabsTrigger value="gallery">{tc('gallery')}</TabsTrigger>
          )}
          <TabsTrigger value="relationships">{tc('relationships')}</TabsTrigger>
          {!isCreateMode && (
            <TabsTrigger value="history">{tc('history')}</TabsTrigger>
          )}
        </TabsList>

        {/* Details Tab */}
        <TabsContent value="details" data-testid="document-form">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            {/* Main content. While reading, the properties panel carries the
                fields; the form cards appear for editing, and for a document
                that still needs its design chosen. */}
            <div className="min-w-0 space-y-4">
              {showForm ? (
                <>
                  {/* Overview Card */}
                  <Card>
                    <CardHeader>
                      <CardTitle>{tc('overview')}</CardTitle>
                      <CardDescription>
                        {t('overviewDescription')}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <ViewEditText
                          label={tc('itemNumber')}
                          value={
                            isEditing
                              ? document.itemNumber
                              : currentDocument.itemNumber
                          }
                          onChange={(v) => updateField('itemNumber', v)}
                          isEditing={isEditing && isCreateMode}
                          placeholder="DOC-001"
                          required
                          data-testid="document-item-number"
                        />
                        <ViewEditText
                          label={tc('revision')}
                          value={
                            isEditing
                              ? document.revision
                              : currentDocument.revision
                          }
                          onChange={(v) => updateField('revision', v)}
                          isEditing={false}
                        />
                        <ViewEditText
                          label={tc('name')}
                          value={
                            isEditing ? document.name : currentDocument.name
                          }
                          onChange={(v) => updateField('name', v)}
                          isEditing={isEditing}
                          placeholder={t('documentNamePlaceholder')}
                          required
                          data-testid="document-name"
                        />
                        <ViewEditTextarea
                          label={tc('description')}
                          value={
                            isEditing
                              ? document.description
                              : currentDocument.description
                          }
                          onChange={(v) => updateField('description', v)}
                          isEditing={isEditing}
                          placeholder={t('descriptionPlaceholder')}
                          className="md:col-span-2"
                        />
                        {(isCreateMode || !currentDocument.designId) &&
                          designs.length > 0 && (
                            <ItemCreateDesignSection
                              designs={designs}
                              designId={document.designId}
                              displayedDesignId={currentDocument.designId}
                              onDesignChange={(value) => {
                                updateField('designId', value)
                                setSelectedBranchId(undefined)
                              }}
                              isEditing={isEditing}
                              isCreateMode={isCreateMode}
                              selectedBranchId={selectedBranchId}
                              onBranchChange={setSelectedBranchId}
                              itemLabel={t('itemLabelDocument')}
                            />
                          )}
                      </FieldList>
                    </CardContent>
                  </Card>

                  {/* File Information Card */}
                  <Card>
                    <CardHeader>
                      <CardTitle>{t('fileInformation')}</CardTitle>
                      <CardDescription>
                        {t('fileInformationDescription')}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <ViewEditText
                          label={tc('fileName')}
                          value={
                            isEditing
                              ? document.fileName
                              : currentDocument.fileName
                          }
                          onChange={(v) => updateField('fileName', v)}
                          isEditing={isEditing}
                          placeholder="document.pdf"
                        />
                        <ViewEditStatic
                          label={tc('fileSize')}
                          value={
                            currentDocument.fileSize
                              ? formatFileSize(currentDocument.fileSize)
                              : '-'
                          }
                        />
                        <ViewEditText
                          label={tc('mimeType')}
                          value={
                            isEditing
                              ? document.mimeType
                              : currentDocument.mimeType
                          }
                          onChange={(v) => updateField('mimeType', v)}
                          isEditing={isEditing}
                          placeholder="application/pdf"
                        />
                        <ViewEditStatic
                          label={t('fileId')}
                          value={currentDocument.fileId}
                          mono
                        />
                        <ViewEditStatic
                          label={tc('storagePath')}
                          value={currentDocument.storagePath}
                          mono
                          className="md:col-span-2"
                        />
                      </FieldList>
                    </CardContent>
                  </Card>
                </>
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle>{tc('description')}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {currentDocument.description ? (
                      <p className="whitespace-pre-wrap text-sm text-fg">
                        {currentDocument.description}
                      </p>
                    ) : (
                      <p className="text-sm text-fg-muted">
                        {t('noDescription')}
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Right column: properties while reading, then files. Below lg
                it dissolves into the page's one column, so the properties
                lead and the files follow the main content. */}
            <div className="contents lg:block lg:space-y-4">
              {!showForm && (
                <div className="order-first lg:order-none">
                  <DocumentPropertiesPanel document={currentDocument} />
                </div>
              )}
              {/* Vault Files (only for existing documents) */}
              {!isCreateMode && currentDocument.id && (
                <Card>
                  <CardHeader>
                    <CardTitle>{tc('files')}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <FileUploadZone
                      itemId={currentDocument.id}
                      readOnly={!canMutateFiles}
                      branchId={
                        context.type === 'branch' ? context.branchId : undefined
                      }
                      onUploadComplete={() => {
                        showSuccess(
                          t('uploadedTitle'),
                          t('uploadedDescription'),
                        )
                        void invalidate('files')
                      }}
                      onUploadError={(error) =>
                        handleError(error, { title: tc('uploadFailed') })
                      }
                    />
                    <FileList
                      itemId={currentDocument.id}
                      readOnly={!canMutateFiles}
                      branchId={
                        context.type === 'branch' ? context.branchId : undefined
                      }
                      mainBranchId={mainBranchId}
                    />
                  </CardContent>
                </Card>
              )}

              {/* Identifiers and, while the form is showing, the dates the
                  properties panel would otherwise carry */}
              <Collapsible defaultOpen={false}>
                <Card>
                  <CardHeader>
                    <CollapsibleTrigger className="hover:opacity-70">
                      <CardTitle>
                        {showForm ? tc('metadata') : t('identifiers')}
                      </CardTitle>
                    </CollapsibleTrigger>
                  </CardHeader>
                  <CollapsibleContent>
                    <CardContent>
                      <FieldList className="space-y-3">
                        {showForm && (
                          <>
                            <ViewEditStatic
                              label={tc('created')}
                              value={
                                currentDocument.createdAt
                                  ? new Date(
                                      currentDocument.createdAt,
                                    ).toLocaleDateString()
                                  : '-'
                              }
                            />
                            <ViewEditStatic
                              label={tc('lastModified')}
                              value={
                                currentDocument.modifiedAt
                                  ? new Date(
                                      currentDocument.modifiedAt,
                                    ).toLocaleDateString()
                                  : '-'
                              }
                            />
                          </>
                        )}
                        {!showForm && (
                          <>
                            <ViewEditStatic
                              label={t('fileId')}
                              value={currentDocument.fileId}
                              mono
                            />
                            <ViewEditStatic
                              label={tc('storagePath')}
                              value={currentDocument.storagePath}
                              mono
                            />
                          </>
                        )}
                        {!isCreateMode && (
                          <>
                            <ViewEditStatic
                              label={tc('masterId')}
                              value={currentDocument.masterId}
                              mono
                            />
                            <ViewEditStatic
                              label={t('documentId')}
                              value={currentDocument.id}
                              mono
                            />
                          </>
                        )}
                      </FieldList>
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            </div>
          </div>
        </TabsContent>

        {/* Preview Tab (only when something attached can be rendered) */}
        {!isCreateMode && currentDocument.id && (
          <TabsContent value="preview">
            <ItemFilePreviewPanel
              itemId={currentDocument.id}
              branchId={
                context.type === 'branch' ? context.branchId : undefined
              }
              mainBranchId={mainBranchId}
              canAnnotate={editLock.heldByMe}
            />
          </TabsContent>
        )}

        {/* Gallery Tab (only for existing documents with images attached) */}
        {!isCreateMode && currentDocument.id && (
          <TabsContent value="gallery">
            <Card>
              <CardHeader>
                <CardTitle>{tc('gallery')}</CardTitle>
                <CardDescription>{t('galleryDescription')}</CardDescription>
              </CardHeader>
              <CardContent>
                <ImageGallery
                  itemId={currentDocument.id}
                  branchId={
                    context.type === 'branch' ? context.branchId : undefined
                  }
                  mainBranchId={mainBranchId}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Relationships Tab */}
        <TabsContent value="relationships" className="space-y-4">
          {currentDocument.id ? (
            <>
              <DigitalThreadNavigator
                itemId={currentDocument.id}
                itemNumber={currentDocument.itemNumber}
                itemName={currentDocument.name}
                designId={currentDocument.designId}
              />
              <RelationshipSection
                itemId={currentDocument.id}
                itemType="Document"
                readOnly={!isEditing}
              />
            </>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-sm text-fg-muted">
                  {t('saveFirstForRelationships')}
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* History Tab */}
        {!isCreateMode && (
          <TabsContent value="history">
            <ItemHistoryTab
              itemId={currentDocument.id!}
              designId={currentDocument.designId}
              versionContext={context}
              onViewHistoricalState={setContext}
              itemType="Document"
            />
          </TabsContent>
        )}
      </Tabs>

      {/* Checkout Dialog */}
      {!isCreateMode && currentDocument.id && currentDocument.designId && (
        <CheckoutDialog
          open={isCheckoutDialogOpen}
          onOpenChange={setIsCheckoutDialogOpen}
          itemId={currentDocument.id}
          itemNumber={currentDocument.itemNumber ?? ''}
          designId={currentDocument.designId}
          onCheckoutComplete={handleCheckoutComplete}
        />
      )}
    </PageContainer>
  )
}
