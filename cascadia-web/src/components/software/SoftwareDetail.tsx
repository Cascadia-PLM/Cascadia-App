// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Edit,
  ExternalLink,
  GitBranch,
  Loader2,
  Lock,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { assert } from '@cascadia/commons/types/assert'
import { BuildArtifactCard } from './BuildArtifactCard'
import { SourceViewer } from './SourceViewer'
import { softwareDetail_i18n_namespace } from './SoftwareDetail.i18n'
import type { Software } from '@cascadia/commons/items/types/software'
import type { Design } from '@cascadia/commons/types/design'
import type { ItemDeleteIntent } from '@/components/items/itemBranchActions'
import { PageContainer } from '@/components/layout'
import {
  AttributesEditor,
  formatAttributeValue,
} from '@/components/items/AttributesEditor'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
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
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldList,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  ViewEditSelect,
  ViewEditStatic,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { StateBadge } from '@/components/items/StateBadge'
import { useReleasedFamily } from '@/hooks/useReleasedFamily'
import { ItemCreateDesignSection } from '@/components/items/ItemCreateDesignSection'
import { itemAtContextQuery } from '@/query/options/items'
import {
  branchDetailQuery,
  createRequiresBranch,
  designStatusQuery,
} from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'

const SOFTWARE_TYPE_OPTIONS = [
  { value: 'firmware', labelKey: 'firmware' },
  { value: 'application', labelKey: 'application' },
  { value: 'library', labelKey: 'library' },
  { value: 'configuration', labelKey: 'configuration' },
  { value: 'fpga', labelKey: 'fpga' },
] as const satisfies ReadonlyArray<{
  value: string
  labelKey: 'firmware' | 'application' | 'library' | 'configuration' | 'fpga'
}>

const SOURCE_MODE_OPTIONS = [
  { value: 'internal', labelKey: 'internalOption' },
  { value: 'external', labelKey: 'externalOption' },
] as const satisfies ReadonlyArray<{
  value: string
  labelKey: 'internalOption' | 'externalOption'
}>

const createEmptySoftware = (defaultDesignId?: string): Software => ({
  id: undefined,
  masterId: undefined,
  itemType: 'Software',
  designId: defaultDesignId ?? '',
  itemNumber: '',
  name: '',
  state: '',
  isCurrent: true,
  description: '',
  softwareType: 'firmware',
  sourceMode: 'internal',
  externalRepositoryUrl: '',
  externalRef: '',
  externalCommitSha: '',
  version: '',
  targetHardware: '',
  toolchain: '',
})

/**
 * The tabs this detail view renders. The route's search schema derives its
 * `tab` enum from this list, so the URL contract and the rendered tabs
 * cannot drift apart; the `onValueChange` cast below is the one seam where
 * Radix's `string` meets it, and the triggers are rendered from the same
 * source of truth.
 */
export const SOFTWARE_DETAIL_TABS = ['details', 'source', 'history'] as const
export type SoftwareDetailTab = (typeof SOFTWARE_DETAIL_TABS)[number]

function ExternalRepositoryField({
  url,
  className,
}: {
  url?: string | null
  className?: string
}) {
  const { t } = useTranslation(softwareDetail_i18n_namespace)
  const isLink = !!url && /^https?:\/\//i.test(url)

  return (
    <div className={className}>
      <dt className="text-sm font-medium text-fg-muted">{t('repository')}</dt>
      <dd className="mt-1 break-all text-sm">
        {isLink ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-accent-fg hover:underline"
          >
            {url}
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        ) : (
          <span className="text-fg-muted">{t('noRepositoryUrl')}</span>
        )}
      </dd>
    </div>
  )
}

function ExternalSourcePanel({ software }: { software: Software }) {
  const { t } = useTranslation(softwareDetail_i18n_namespace)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('externalSourceTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm text-fg-secondary">
          {t('externalSourceDescription')}
        </p>
        <FieldList className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <ExternalRepositoryField
            url={software.externalRepositoryUrl}
            className="md:col-span-2"
          />
          <ViewEditStatic
            label={t('pinnedReference')}
            value={software.externalRef}
          />
          <ViewEditStatic
            label={t('commitSha')}
            value={software.externalCommitSha}
          />
        </FieldList>
      </CardContent>
    </Card>
  )
}

interface SoftwareDetailProps {
  software?: Software
  designs?: Array<Design>
  defaultDesignId?: string
  onSave: (software: Software, branchId?: string) => Promise<void>
  onDelete?: (intent: ItemDeleteIntent) => Promise<void>
  onCancel: () => void
  isSubmitting?: boolean
  activeTab?: SoftwareDetailTab
  onTabChange?: (tab: SoftwareDetailTab) => void
}

export function SoftwareDetail({
  software: initialSoftware,
  designs = [],
  defaultDesignId,
  onSave,
  onDelete,
  onCancel,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: SoftwareDetailProps) {
  const { t } = useTranslation(softwareDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const softwareTypeOptions = SOFTWARE_TYPE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))
  const sourceModeOptions = SOURCE_MODE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))
  const { handleError } = useErrorHandler()

  const isCreateMode = !initialSoftware?.id

  const [software, setSoftware] = useState<Software>(
    () => initialSoftware || createEmptySoftware(defaultDesignId),
  )
  const [isEditing, setIsEditing] = useState(isCreateMode)
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false)
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>()
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    initialSoftware?.attributes ?? {},
  )

  useEffect(() => {
    if (initialSoftware) {
      setSoftware(initialSoftware)
      setAttributes(initialSoftware.attributes ?? {})
    }
  }, [initialSoftware])

  // Where the server says this item may be edited: the branch holding its
  // edit lock, and whether main is protected for this item's TYPE (a design
  // with released items protects main for everything in it, but a Free or
  // Driving lifecycle stays editable there). Software shares the Part
  // lifecycle — it is Driven, so a protected main refuses its writes.
  // Asked once and fed to both the version context — which decides whether
  // main is editable at all — and the edit lock below, because neither
  // answer is derivable from the item.
  const editContext = useItemEditContext(isCreateMode ? undefined : software.id)
  const { context, contextLabel, isEditable, setContext } = useVersionContext({
    designId: isCreateMode ? undefined : software.designId,
    isMainProtected: editContext?.isMainProtected ?? false,
  })

  // The software item as it stood at the selected version context. Viewing
  // `main` asks nothing here: the page is on main's own row, which the hook
  // sees to. Source typed but not saved belongs to the row it was typed at:
  // the viewer would save it to whichever row the page is on by then.
  const [hasUnsavedSource, setHasUnsavedSource] = useState(false)
  const isLeavingCopy = useMainRowOfItem(software, context, {
    stay: isEditing || isSubmitting || hasUnsavedSource,
  })
  const { data: versionAtContext, isFetching: isLoadingVersion } = useQuery(
    itemAtContextQuery<Software>(
      software.id ?? '',
      context,
      !isCreateMode && Boolean(software.designId),
    ),
  )

  const current = isCreateMode ? software : (versionAtContext ?? software)

  // Whether the viewing context is a workspace branch, read through the
  // shared cache rather than a per-mount probe.
  const { data: contextBranch } = useQuery(
    branchDetailQuery(
      context.type === 'branch' ? (context.branchId ?? '') : '',
      !isCreateMode,
    ),
  )
  const isWorkspaceContext = contextBranch?.branchType === 'workspace'

  const { isReleasedFamily } = useReleasedFamily('Software', current.state)
  const { data: designStatus = null } = useQuery(
    designStatusQuery(
      software.designId,
      isCreateMode && Boolean(software.designId),
    ),
  )
  const branchRequired = createRequiresBranch(designStatus)

  const branchActions = resolveItemBranchActions({
    itemLabel: 'Software',
    itemNumber: current.itemNumber,
    itemMasterId: current.masterId,
    isCreateMode,
    isReleasedFamily,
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
    itemId: isCreateMode ? undefined : current.id,
    context,
    editContext,
  })

  const updateField = (field: keyof Software, value: unknown) => {
    setSoftware((prev) => ({ ...prev, [field]: value }))
  }

  const updateSourceMode = (value: string) => {
    setSoftware((prev) => ({
      ...prev,
      sourceMode: value as Software['sourceMode'],
      ...(value === 'internal'
        ? {
            externalRepositoryUrl: '',
            externalRef: '',
            externalCommitSha: '',
          }
        : {}),
    }))
  }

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
        if (rowId !== initialSoftware.id) {
          await handleCheckoutComplete(editLock.lockBranchId, rowId)
          return
        }
      } catch (error) {
        handleError(error, { title: tc('cannotEditItem') })
        return
      }
    }
    setSoftware(current)
    setAttributes(current.attributes ?? {})
    setIsEditing(true)
  }

  // A revise-checkout mints the branch working copy up front, so editing
  // belongs on that row's page: the route-level save PUTs the id in the URL,
  // and from the released row's page it would target the released version and
  // be refused (BRANCH_PROTECTED). Navigate there first — the route
  // component survives the param change, and the working copy drops
  // into the form via the initialSoftware effect above — then edit: what is typed
  // before the row has arrived would be lost with the form it was typed into.
  const handleCheckoutComplete = async (
    branchId: string,
    currentItemId?: string,
  ) => {
    if (currentItemId && currentItemId !== initialSoftware?.id) {
      await navigate({
        to: '/software/$id',
        params: { id: currentItemId },
        search: { branch: branchId, tab: activeTab },
      } as any)
      setIsEditing(true)
      return
    }
    setSoftware(current)
    setAttributes(current.attributes ?? {})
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
    await onSave({ ...software, attributes }, branchId)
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
    // Revert to the saved copy for the context being viewed. Not `current`:
    // on main that resolves to the in-progress form state itself, so
    // reverting to it would keep the very edits this discards.
    const saved = versionAtContext ?? initialSoftware
    setSoftware(saved)
    setAttributes(saved.attributes ?? {})
    setIsEditing(false)
    if (!editLock.heldByMe) return
    // Discard the checkout. A copy nobody changed goes with it, and the branch
    // shows main's row again: go on there.
    const rowId = await editLock.cancel().catch(() => undefined)
    if (rowId && rowId !== initialSoftware.id) {
      void navigate({
        to: '/software/$id',
        params: { id: rowId },
        search: { branch: editLock.lockBranchId, tab: activeTab },
        replace: true,
      } as any)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !current.id) return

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

  // Get reason for disabled Edit button
  const getEditDisabledReason = (): string | undefined => {
    // Ordered by what actually stops the click. Someone else's lock stops
    // every path including Revise, so it is asked first. Then Revise: a
    // released item on a protected main is not blocked at all, since the
    // button opens the CheckoutDialog and revises onto a branch. What is left
    // is the context itself.
    if (editLock.lockedByOther) {
      return tc('checkedOutBy', {
        name: editLock.lockHolderLabel ?? '',
      })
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

  /**
   * Why the source tree is read-only right now, or undefined if it is not.
   *
   * Source writes land on the same edit policy as the fields above:
   * `SoftwareSourceService` routes every import, file write, rename and
   * delete through `ItemService.update`, so a protected main, a historical
   * context, a locked ECO branch and another user's checkout each refuse
   * them. None of that was visible — the editor opened, the 30-second
   * autosave fired, and every write failed in a toast. Ask the same
   * questions the Edit button asks, and say the answer out loud.
   */
  const getSourceReadOnlyReason = (): string | undefined => {
    if (editLock.lockedByOther) {
      return tc('checkedOutBy', {
        name: editLock.lockHolderLabel ?? '',
      })
    }
    if (context.type === 'tag' || context.type === 'commit') {
      return t('sourceReadOnlyHistorical')
    }
    // Released on main only — the Revise button beside this tab is the way
    // out, and it is the same `needsCheckout` the Edit button branches on.
    // On a branch a released-family row is still writable: the update
    // reroutes through `saveChanges` and mints the working copy, so gating
    // on the state alone (as this did) refused an edit the server accepts.
    if (needsCheckout) {
      return t('sourceReadOnlyReleased')
    }
    if (context.type === 'main' && editLock.isMainProtected) {
      return t('mainProtected')
    }
    if (editContext?.isBranchLocked) {
      return t('sourceReadOnlyBranchLocked')
    }
    return undefined
  }

  const sourceReadOnlyReason = getSourceReadOnlyReason()

  const getContextBadgeVariant = () => {
    switch (context.type) {
      case 'branch':
        return 'secondary'
      case 'tag':
      case 'commit':
        return 'outline'
      default:
        return 'default'
    }
  }

  const formatDate = (date?: string | Date) => {
    if (!date) return '-'
    try {
      return new Date(date).toLocaleDateString()
    } catch {
      return '-'
    }
  }

  const sourceModeDisplay =
    (current.sourceMode ?? 'internal') === 'external'
      ? t('external')
      : t('internal')

  let revisionLabel = ''
  if (!isCreateMode) {
    assert(current.revision !== undefined, 'Saved software has a revision')
    revisionLabel = tc('revisionWithValue', { revision: current.revision })
  }

  return (
    <PageContainer>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to="/software">
            <Button aria-label={tc('back')} variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold text-fg">
                {isCreateMode
                  ? t('createSoftwareItemTitle')
                  : current.itemNumber}
              </h1>
              {!isCreateMode && isLoadingVersion && (
                <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
              )}
            </div>
            <p className="text-fg-secondary mt-1">
              {isCreateMode
                ? t('createSoftwareDescription')
                : current.name || tc('unnamed')}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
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
                  (isCreateMode && branchRequired && !selectedBranchId)
                }
              >
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting
                  ? tc('saving')
                  : isCreateMode
                    ? t('createSoftware')
                    : tc('saveChanges')}
              </Button>
            </>
          ) : (
            <>
              {/* Edit button with tooltip when disabled */}
              {getEditDisabledReason() ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span>
                      <Button
                        variant="outline"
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
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{getEditDisabledReason()}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Button
                  variant="outline"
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
              )}
              {onDelete && (
                <Button
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={
                    !isEditable || (context.type === 'branch' && !contextBranch)
                  }
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {branchActions.deleteButtonLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {!isCreateMode && (
        <div className="flex flex-wrap gap-2">
          <StateBadge
            itemType="Software"
            state={current.state}
            className="text-sm"
          />
          <Badge variant="secondary" className="text-sm font-mono">
            {revisionLabel}
          </Badge>
          {current.version && (
            <Badge variant="default" className="text-sm font-mono">
              v{current.version}
            </Badge>
          )}
          {current.designId && context.type !== 'main' && (
            <Badge variant={getContextBadgeVariant()} className="text-sm">
              <GitBranch className="h-3 w-3 mr-1" />
              {contextLabel}
            </Badge>
          )}
          {editLock.status?.isCheckedOut && (
            <Badge
              variant="outline"
              className="text-sm text-warning-fg border-warning-border"
            >
              <Lock className="h-3 w-3 mr-1" />
              {editLock.heldByMe
                ? tc('checkedOutByYou')
                : tc('checkedOutBy', {
                    name: editLock.lockHolderLabel ?? '',
                  })}
            </Badge>
          )}
        </div>
      )}

      {!isCreateMode &&
        isWorkspaceContext &&
        context.type === 'branch' &&
        context.branchId && (
          <WorkspaceContextBanner branchId={context.branchId} />
        )}

      <Tabs
        value={activeTab}
        onValueChange={(value) => onTabChange?.(value as SoftwareDetailTab)}
        className="w-full"
      >
        <TabsList
          className={
            isCreateMode ? 'grid w-full grid-cols-1' : 'grid w-full grid-cols-3'
          }
        >
          <TabsTrigger value="details">{tc('details')}</TabsTrigger>
          {!isCreateMode && (
            <TabsTrigger value="source">{tc('source')}</TabsTrigger>
          )}
          {!isCreateMode && (
            <TabsTrigger value="history">{tc('history')}</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="details" className="mt-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>{tc('overview')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditText
                      label={tc('itemNumber')}
                      value={
                        isEditing ? software.itemNumber : current.itemNumber
                      }
                      onChange={(v) => updateField('itemNumber', v)}
                      isEditing={isEditing && isCreateMode}
                      placeholder={t('itemNumberPlaceholder')}
                    />
                    <ViewEditText
                      label={tc('name')}
                      value={isEditing ? software.name : current.name}
                      onChange={(v) => updateField('name', v)}
                      isEditing={isEditing}
                      placeholder={t('namePlaceholder')}
                      required
                    />
                    {isCreateMode ? (
                      <ItemCreateDesignSection
                        designs={designs}
                        designId={software.designId}
                        displayedDesignId={current.designId}
                        onDesignChange={(value) => {
                          updateField('designId', value)
                          setSelectedBranchId(undefined)
                        }}
                        isEditing={isEditing}
                        isCreateMode={isCreateMode}
                        selectedBranchId={selectedBranchId}
                        onBranchChange={setSelectedBranchId}
                        itemLabel={t('itemLabelSoftware')}
                      />
                    ) : (
                      <ViewEditStatic
                        label={tc('design')}
                        value={
                          designs.find((d) => d.id === current.designId)
                            ?.name ?? current.designId
                        }
                      />
                    )}
                  </FieldList>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('softwareInformation')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditSelect
                      label={t('softwareType')}
                      value={
                        isEditing ? software.softwareType : current.softwareType
                      }
                      onChange={(v) => updateField('softwareType', v)}
                      isEditing={isEditing}
                      options={softwareTypeOptions}
                    />
                    <ViewEditSelect
                      label={t('sourceMode')}
                      value={
                        isEditing ? software.sourceMode : current.sourceMode
                      }
                      onChange={updateSourceMode}
                      isEditing={isEditing && isCreateMode}
                      options={sourceModeOptions}
                    />
                    {isEditing && software.sourceMode === 'external' && (
                      <>
                        <ViewEditText
                          label={t('repositoryUrl')}
                          value={software.externalRepositoryUrl}
                          onChange={(v) =>
                            updateField('externalRepositoryUrl', v)
                          }
                          isEditing
                          inputType="url"
                          placeholder="https://github.com/organization/repository"
                          className="md:col-span-2"
                        />
                        <ViewEditText
                          label={t('pinnedReferenceLabel')}
                          value={software.externalRef}
                          onChange={(v) => updateField('externalRef', v)}
                          isEditing
                          placeholder={t('pinnedReferencePlaceholder')}
                        />
                        <ViewEditText
                          label={t('commitSha')}
                          value={software.externalCommitSha}
                          onChange={(v) => updateField('externalCommitSha', v)}
                          isEditing
                          placeholder={t('commitShaPlaceholder')}
                        />
                        <div className="md:col-span-2 text-sm text-fg-muted">
                          {t('manualRefNotice')}
                        </div>
                      </>
                    )}
                    <ViewEditText
                      label={tc('version')}
                      value={isEditing ? software.version : current.version}
                      onChange={(v) => updateField('version', v)}
                      isEditing={isEditing}
                      placeholder={t('versionPlaceholder')}
                    />
                    <ViewEditText
                      label={t('targetHardware')}
                      value={
                        isEditing
                          ? software.targetHardware
                          : current.targetHardware
                      }
                      onChange={(v) => updateField('targetHardware', v)}
                      isEditing={isEditing}
                      placeholder={t('targetHardwarePlaceholder')}
                    />
                    <ViewEditText
                      label={t('toolchain')}
                      value={isEditing ? software.toolchain : current.toolchain}
                      onChange={(v) => updateField('toolchain', v)}
                      isEditing={isEditing}
                      placeholder={t('toolchainPlaceholder')}
                    />
                  </FieldList>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{tc('description')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList>
                    <ViewEditTextarea
                      label={tc('description')}
                      hideLabel
                      value={
                        isEditing ? software.description : current.description
                      }
                      onChange={(v) => updateField('description', v)}
                      isEditing={isEditing}
                      placeholder={t('descriptionPlaceholder')}
                    />
                  </FieldList>
                </CardContent>
              </Card>
            </div>

            {/* Right sidebar */}
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>{tc('source')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="space-y-3">
                    <ViewEditStatic
                      label={tc('mode')}
                      value={sourceModeDisplay}
                    />
                    {(current.sourceMode ?? 'internal') === 'external' ? (
                      <>
                        <ExternalRepositoryField
                          url={current.externalRepositoryUrl}
                        />
                        <ViewEditStatic
                          label={t('pinnedReference')}
                          value={current.externalRef}
                        />
                        {current.externalCommitSha && (
                          <ViewEditStatic
                            label={t('commitSha')}
                            value={current.externalCommitSha}
                          />
                        )}
                      </>
                    ) : (
                      <>
                        <ViewEditStatic
                          label={t('sourceSnapshot')}
                          value={
                            current.manifestId
                              ? t('importedSeeSource')
                              : t('noSourceImported')
                          }
                        />
                        {current.draftManifestId && (
                          <ViewEditStatic
                            label={t('draftLabel')}
                            value={t('uncommittedChanges')}
                          />
                        )}
                      </>
                    )}
                  </FieldList>
                </CardContent>
              </Card>

              {!isCreateMode && current.id && (
                <BuildArtifactCard software={current} />
              )}

              {isEditing ? (
                <Card>
                  <AttributesEditor
                    value={attributes}
                    onChange={setAttributes}
                    disabled={isSubmitting}
                    className="border-0 rounded-none"
                  />
                </Card>
              ) : (
                <Card>
                  <Collapsible
                    defaultOpen={
                      Object.keys(current.attributes ?? {}).length > 0
                    }
                  >
                    <CardHeader className="pb-3">
                      <CollapsibleTrigger className="hover:opacity-70">
                        <CardTitle>{tc('customAttributes')}</CardTitle>
                      </CollapsibleTrigger>
                    </CardHeader>
                    <CollapsibleContent>
                      <CardContent className="pt-0">
                        {Object.keys(current.attributes ?? {}).length > 0 ? (
                          <FieldList className="space-y-3">
                            {Object.entries(current.attributes ?? {}).map(
                              ([key, value]) => (
                                <div key={key} className="space-y-1">
                                  <dt className="text-sm font-medium text-fg-muted">
                                    {key}
                                  </dt>
                                  <dd className="text-sm text-fg bg-surface-muted px-3 py-1.5 rounded-md">
                                    {formatAttributeValue(value) || '-'}
                                  </dd>
                                </div>
                              ),
                            )}
                          </FieldList>
                        ) : (
                          <p className="text-sm text-fg-muted">
                            {tc('noCustomAttributes')}
                          </p>
                        )}
                      </CardContent>
                    </CollapsibleContent>
                  </Collapsible>
                </Card>
              )}

              {!isCreateMode && (
                <Collapsible defaultOpen={false}>
                  <Card>
                    <CardHeader>
                      <CollapsibleTrigger className="hover:opacity-70">
                        <CardTitle>{tc('metadata')}</CardTitle>
                      </CollapsibleTrigger>
                    </CardHeader>
                    <CollapsibleContent>
                      <CardContent>
                        <FieldList className="space-y-3">
                          <ViewEditStatic
                            label={tc('revision')}
                            value={current.revision}
                          />
                          <ViewEditStatic
                            label={tc('created')}
                            value={formatDate(current.createdAt)}
                          />
                          <ViewEditStatic
                            label={t('modifiedLabel')}
                            value={formatDate(current.modifiedAt)}
                          />
                        </FieldList>
                      </CardContent>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>
              )}
            </div>
          </div>
        </TabsContent>

        {!isCreateMode && current.id && (
          <TabsContent value="source" className="mt-6">
            {(current.sourceMode ?? 'internal') === 'external' ? (
              <ExternalSourcePanel software={current} />
            ) : (
              <SourceViewer
                itemId={current.id}
                canImport={!sourceReadOnlyReason}
                canEdit={!sourceReadOnlyReason}
                readOnlyReason={sourceReadOnlyReason}
                onUnsavedChange={setHasUnsavedSource}
              />
            )}
          </TabsContent>
        )}

        {!isCreateMode && current.id && (
          <TabsContent value="history" className="mt-6">
            <ItemHistoryTab
              itemId={current.id}
              designId={current.designId || null}
              versionContext={context}
              onViewHistoricalState={setContext}
              itemType="Software"
            />
          </TabsContent>
        )}
      </Tabs>

      {!isCreateMode && current.id && current.designId && (
        <CheckoutDialog
          open={isCheckoutDialogOpen}
          onOpenChange={setIsCheckoutDialogOpen}
          itemId={current.id}
          itemNumber={current.itemNumber ?? ''}
          designId={current.designId}
          onCheckoutComplete={handleCheckoutComplete}
        />
      )}
    </PageContainer>
  )
}
