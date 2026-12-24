// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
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
import { RequirementVerificationPanel } from './RequirementVerificationPanel'
import { RequirementTraceLinksPanel } from './RequirementTraceLinksPanel'
import { VerificationStatusControl } from './VerificationStatusControl'
import type { Requirement } from '@/items/types/requirement'
import type { Design } from '@cascadia/commons/types/design'
import type { ItemDeleteIntent } from '@/components/items/itemBranchActions'
import { PageContainer } from '@/components/layout'
import { DigitalThreadNavigator } from '@/components/thread'
import { RelationshipSection } from '@/components/items/RelationshipSection'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
import { CheckoutDialog } from '@/components/items/CheckoutDialog'
import { resolveItemBranchActions } from '@/components/items/itemBranchActions'
import { ImpactAnalysisDialog } from '@/components/impact'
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
  FieldList,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  ViewEditBadge,
  ViewEditSelect,
  ViewEditStatic,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { itemAtContextQuery } from '@/query/options/items'
import {
  branchDetailQuery,
  createRequiresBranch,
  designStatusQuery,
} from '@/query'
import { StateBadge } from '@/components/items/StateBadge'
import { useReleasedFamily } from '@/hooks/useReleasedFamily'
import { FreeTransitionControl } from '@/components/items/FreeTransitionControl'
import { ItemCreateDesignSection } from '@/components/items/ItemCreateDesignSection'

const TYPE_OPTIONS = [
  { value: 'Functional', label: 'Functional' },
  { value: 'Non-Functional', label: 'Non-Functional' },
  { value: 'Performance', label: 'Performance' },
  { value: 'Security', label: 'Security' },
  { value: 'Usability', label: 'Usability' },
  { value: 'Business', label: 'Business' },
]

const PRIORITY_OPTIONS = [
  { value: 'MustHave', label: 'Must Have' },
  { value: 'ShouldHave', label: 'Should Have' },
  { value: 'CouldHave', label: 'Could Have' },
  { value: 'WontHave', label: "Won't Have" },
]

const VERIFICATION_METHOD_OPTIONS = [
  { value: 'Analysis', label: 'Analysis' },
  { value: 'Inspection', label: 'Inspection' },
  { value: 'Demonstration', label: 'Demonstration' },
  { value: 'Test', label: 'Test' },
  { value: 'Documentation', label: 'Documentation' },
]

const priorityVariant = (priority: string) => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    MustHave: 'destructive',
    ShouldHave: 'warning',
    CouldHave: 'default',
    WontHave: 'secondary',
  }
  return variants[priority] || 'default'
}

const createEmptyRequirement = (): Requirement => ({
  id: undefined,
  masterId: undefined,
  itemType: 'Requirement',
  itemNumber: '',
  name: '',
  description: '',
  state: '',
  isCurrent: true,
  type: undefined,
  priority: undefined,
  source: undefined,
  category: undefined,
  acceptanceCriteria: undefined,
  designId: '',
  createdAt: undefined,
  modifiedAt: undefined,
  verificationMethod: undefined,
  verificationStatus: undefined,
  parentRequirementId: undefined,
})

/**
 * The tabs this detail view renders. The route's search schema derives its
 * `tab` enum from this list, so the URL contract and the rendered tabs
 * cannot drift apart; the `onValueChange` cast below is the one seam where
 * Radix's `string` meets it, and the triggers are rendered from the same
 * source of truth.
 */
export const REQUIREMENT_DETAIL_TABS = [
  'details',
  'relationships',
  'history',
] as const
export type RequirementDetailTab = (typeof REQUIREMENT_DETAIL_TABS)[number]

interface RequirementDetailProps {
  /** Called after a lifecycle transition succeeds (refresh the item) */
  onTransitioned?: () => void
  requirement?: Requirement
  designs?: Array<Design>
  defaultDesignId?: string
  onSave: (requirement: Requirement, branchId?: string) => Promise<void>
  onDelete?: (intent: ItemDeleteIntent) => Promise<void>
  onCancel: () => void
  isSubmitting?: boolean
  activeTab?: RequirementDetailTab
  onTabChange?: (tab: RequirementDetailTab) => void
}

export function RequirementDetail({
  onTransitioned,
  requirement: initialRequirement,
  designs = [],
  defaultDesignId,
  onSave,
  onDelete,
  onCancel,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: RequirementDetailProps) {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()

  const isCreateMode = !initialRequirement?.id

  const [requirement, setRequirement] = useState<Requirement>(
    () =>
      initialRequirement || {
        ...createEmptyRequirement(),
        designId: defaultDesignId ?? '',
      },
  )
  const [isEditing, setIsEditing] = useState(isCreateMode)
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false)
  const [isImpactDialogOpen, setIsImpactDialogOpen] = useState(false)
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>()

  const { data: createDesignStatus = null } = useQuery(
    designStatusQuery(
      requirement.designId,
      isCreateMode && Boolean(requirement.designId),
    ),
  )
  const createBranchRequired = createRequiresBranch(createDesignStatus)

  // Where the server says this item may be edited: the branch holding its
  // edit lock, and whether main is protected for this item's TYPE (a design
  // with released items protects main for everything in it, but a Free or
  // Driving lifecycle stays editable there). Asked once and fed to both the
  // version context — which decides whether main is editable at all — and the
  // edit lock below, because neither answer is derivable from the item.
  const editContext = useItemEditContext(
    isCreateMode ? undefined : requirement.id,
  )
  const { context, contextLabel, isEditable, setContext } = useVersionContext({
    designId: isCreateMode ? undefined : requirement.designId,
    isMainProtected: editContext?.isMainProtected ?? false,
  })

  // The requirement as it stood at the selected version context. Viewing `main`
  // asks nothing here: the page is on main's own row, which the hook sees to.
  const isLeavingCopy = useMainRowOfItem(requirement, context, {
    stay: isEditing || isSubmitting,
  })
  const { data: versionAtContext, isFetching: isLoadingVersion } = useQuery(
    itemAtContextQuery<Requirement>(
      requirement.id ?? '',
      context,
      !isCreateMode && Boolean(requirement.designId),
    ),
  )
  const displayedRequirement = isCreateMode
    ? requirement
    : (versionAtContext ?? requirement)

  useEffect(() => {
    if (initialRequirement) {
      setRequirement(initialRequirement)
    }
  }, [initialRequirement])

  // Whether the viewing context is a workspace branch, read through the
  // shared cache rather than a per-mount probe.
  const { data: contextBranch } = useQuery(
    branchDetailQuery(
      context.type === 'branch' ? (context.branchId ?? '') : '',
      !isCreateMode,
    ),
  )
  const isWorkspaceContext = contextBranch?.branchType === 'workspace'

  const currentRequirement = isCreateMode ? requirement : displayedRequirement

  const updateField = (field: keyof Requirement, value: any) => {
    setRequirement((prev) => ({ ...prev, [field]: value }))
  }

  const { isReleasedFamily: isReleasedLineage } = useReleasedFamily(
    'Requirement',
    currentRequirement.state,
  )
  const branchActions = resolveItemBranchActions({
    itemLabel: 'Requirement',
    itemNumber: currentRequirement.itemNumber,
    itemMasterId: currentRequirement.masterId,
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
    itemId: isCreateMode ? undefined : currentRequirement.id,
    context,
    editContext,
  })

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
        if (rowId !== initialRequirement.id) {
          await handleCheckoutComplete(editLock.lockBranchId, rowId)
          return
        }
      } catch (error) {
        handleError(error, { title: 'Cannot edit item' })
        return
      }
    }
    setRequirement(currentRequirement)
    setIsEditing(true)
  }

  // A revise-checkout mints the branch working copy up front, so editing
  // belongs on that row's page: the route-level save PUTs the id in the URL,
  // and from the released row's page it would target the released version and
  // be refused (BRANCH_PROTECTED). Navigate there first — the route
  // component survives the param change, and the working copy drops
  // into the form via the initialRequirement effect above — then edit: what is typed
  // before the row has arrived would be lost with the form it was typed into.
  const handleCheckoutComplete = async (
    branchId: string,
    currentItemId?: string,
  ) => {
    if (currentItemId && currentItemId !== initialRequirement?.id) {
      await navigate({
        to: '/requirements/$id',
        params: { id: currentItemId },
        search: { branch: branchId, tab: activeTab },
      } as any)
      setIsEditing(true)
      return
    }
    setRequirement(currentRequirement)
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
    await onSave(requirement, branchId)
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
    setRequirement(currentRequirement)
    setIsEditing(false)
    if (!editLock.heldByMe) return
    // Discard the checkout. A copy nobody changed goes with it, and the branch
    // shows main's row again: go on there.
    const rowId = await editLock.cancel().catch(() => undefined)
    if (rowId && rowId !== initialRequirement.id) {
      void navigate({
        to: '/requirements/$id',
        params: { id: rowId },
        search: { branch: editLock.lockBranchId, tab: activeTab },
        replace: true,
      } as any)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !currentRequirement.id) return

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
    // every path including Revise, so it is asked first. Then Revise: a
    // released item on a protected main is not blocked at all, since the
    // button opens the CheckoutDialog and revises onto a branch. What is left
    // is the context itself.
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
      case 'branch':
        return 'secondary'
      case 'tag':
      case 'commit':
        return 'outline'
      default:
        return 'default'
    }
  }

  return (
    <PageContainer>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to="/requirements">
            <Button aria-label="Back" variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold text-fg">
                {isCreateMode
                  ? 'Create New Requirement'
                  : currentRequirement.itemNumber}
              </h1>
              {!isCreateMode && isLoadingVersion && (
                <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
              )}
              {!isCreateMode && (
                <>
                  <StateBadge
                    itemType="Requirement"
                    state={currentRequirement.state}
                    className="text-base"
                  />
                  {currentRequirement.id && (
                    <FreeTransitionControl
                      itemId={currentRequirement.id}
                      state={currentRequirement.state}
                      onTransitioned={onTransitioned}
                    />
                  )}
                </>
              )}
              {!isCreateMode &&
                currentRequirement.designId &&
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
                    ? 'Checked out by you'
                    : `Checked out by ${editLock.lockHolderLabel}`}
                </Badge>
              )}
            </div>
            <p className="text-fg-secondary mt-1">
              {isCreateMode
                ? 'Enter the details for the new requirement'
                : `Revision ${currentRequirement.revision} • ${currentRequirement.name || 'Unnamed'}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex gap-2">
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
                    (isCreateMode && createBranchRequired && !selectedBranchId)
                  }
                  data-testid="requirement-submit"
                >
                  <Save className="h-4 w-4 mr-2" />
                  {isSubmitting
                    ? 'Saving...'
                    : isCreateMode
                      ? 'Create Requirement'
                      : 'Save Changes'}
                </Button>
              </>
            ) : (
              <>
                {!isCreateMode && currentRequirement.id && (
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
                      !isEditable ||
                      (context.type === 'branch' && !contextBranch)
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
      </div>

      {!isCreateMode &&
        isWorkspaceContext &&
        context.type === 'branch' &&
        context.branchId && (
          <WorkspaceContextBanner branchId={context.branchId} />
        )}

      <Tabs
        value={activeTab}
        onValueChange={(value) => onTabChange?.(value as RequirementDetailTab)}
        className="w-full"
      >
        <TabsList
          className={`grid w-full ${isCreateMode ? 'grid-cols-2' : 'grid-cols-3'}`}
        >
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="relationships">Relationships</TabsTrigger>
          {!isCreateMode && <TabsTrigger value="history">History</TabsTrigger>}
        </TabsList>

        <TabsContent
          value="details"
          className="mt-6"
          data-testid="requirement-form"
        >
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Content - Left 2 columns */}
            <div className="lg:col-span-2 space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Overview</CardTitle>
                  <CardDescription>
                    General information about this requirement
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditText
                      label="Item Number"
                      value={
                        isEditing
                          ? requirement.itemNumber
                          : currentRequirement.itemNumber
                      }
                      onChange={(v) => updateField('itemNumber', v)}
                      isEditing={isEditing && isCreateMode}
                      placeholder="REQ-001"
                      required
                      data-testid="requirement-item-number"
                    />
                    <ViewEditText
                      label="Revision"
                      value={currentRequirement.revision}
                      onChange={() => {}}
                      isEditing={false}
                    />
                    <ViewEditText
                      label="Name"
                      value={
                        isEditing ? requirement.name : currentRequirement.name
                      }
                      onChange={(v) => updateField('name', v)}
                      isEditing={isEditing}
                      placeholder="Requirement name"
                      required
                      data-testid="requirement-name"
                    />
                    <ViewEditTextarea
                      label="Description"
                      value={
                        isEditing
                          ? requirement.description
                          : currentRequirement.description
                      }
                      onChange={(v) => updateField('description', v)}
                      isEditing={isEditing}
                      className="md:col-span-2"
                    />
                    {(isCreateMode || !currentRequirement.designId) &&
                      designs.length > 0 && (
                        <ItemCreateDesignSection
                          designs={designs}
                          designId={requirement.designId}
                          displayedDesignId={currentRequirement.designId}
                          onDesignChange={(value) => {
                            updateField('designId', value)
                            setSelectedBranchId(undefined)
                          }}
                          isEditing={isEditing}
                          isCreateMode={isCreateMode}
                          selectedBranchId={selectedBranchId}
                          onBranchChange={setSelectedBranchId}
                          itemLabel="requirement"
                        />
                      )}
                  </FieldList>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Requirement Details</CardTitle>
                  <CardDescription>
                    Classification and priority information
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditSelect
                      label="Type"
                      value={
                        isEditing ? requirement.type : currentRequirement.type
                      }
                      onChange={(v) => updateField('type', v)}
                      isEditing={isEditing}
                      options={TYPE_OPTIONS}
                      placeholder="Select type..."
                    />
                    <ViewEditBadge
                      label="Priority"
                      value={
                        isEditing
                          ? requirement.priority
                          : currentRequirement.priority
                      }
                      onChange={(v) => updateField('priority', v)}
                      isEditing={isEditing}
                      options={PRIORITY_OPTIONS}
                      variant={priorityVariant}
                    />
                    <ViewEditText
                      label="Source"
                      value={
                        isEditing
                          ? requirement.source
                          : currentRequirement.source
                      }
                      onChange={(v) => updateField('source', v)}
                      isEditing={isEditing}
                      placeholder="Requirement source"
                    />
                    <ViewEditText
                      label="Category"
                      value={
                        isEditing
                          ? requirement.category
                          : currentRequirement.category
                      }
                      onChange={(v) => updateField('category', v)}
                      isEditing={isEditing}
                      placeholder="Category"
                      className="md:col-span-2"
                    />
                    <ViewEditTextarea
                      label="Acceptance Criteria"
                      value={
                        isEditing
                          ? requirement.acceptanceCriteria
                          : currentRequirement.acceptanceCriteria
                      }
                      onChange={(v) => updateField('acceptanceCriteria', v)}
                      isEditing={isEditing}
                      rows={4}
                      className="md:col-span-2"
                    />
                  </FieldList>
                </CardContent>
              </Card>

              {/* Verification Card */}
              <Card>
                <CardHeader>
                  <CardTitle>Verification</CardTitle>
                  <CardDescription>
                    How this requirement will be verified
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditSelect
                      label="Verification Method"
                      value={
                        isEditing
                          ? requirement.verificationMethod
                          : currentRequirement.verificationMethod
                      }
                      onChange={(v) => updateField('verificationMethod', v)}
                      isEditing={isEditing}
                      options={VERIFICATION_METHOD_OPTIONS}
                      placeholder="Select method..."
                    />
                    {/* Derived from the verifying tests, never edited here;
                        the waiver is its own action. */}
                    <VerificationStatusControl
                      requirement={currentRequirement}
                    />
                  </FieldList>
                </CardContent>
              </Card>

              {/* The trace panels: what satisfies this requirement, what it
                  is allocated to, and what verifies it */}
              {!isCreateMode && currentRequirement.id && (
                <>
                  <RequirementTraceLinksPanel
                    kind="satisfiedBy"
                    requirementId={currentRequirement.id}
                    designId={currentRequirement.designId}
                    isEditable={isEditable}
                  />
                  <RequirementTraceLinksPanel
                    kind="allocatedTo"
                    requirementId={currentRequirement.id}
                    designId={currentRequirement.designId}
                    isEditable={isEditable}
                  />
                  <RequirementVerificationPanel
                    requirementId={currentRequirement.id}
                    designId={currentRequirement.designId}
                    isEditable={isEditable}
                  />
                </>
              )}
            </div>

            {/* Sidebar - Right column */}
            <div className="space-y-6">
              <Collapsible defaultOpen={false}>
                <Card>
                  <CardHeader>
                    <CollapsibleTrigger className="hover:opacity-70">
                      <CardTitle>Metadata</CardTitle>
                    </CollapsibleTrigger>
                  </CardHeader>
                  <CollapsibleContent>
                    <CardContent>
                      <FieldList className="space-y-3">
                        <ViewEditStatic
                          label="Created"
                          value={
                            currentRequirement.createdAt
                              ? new Date(
                                  currentRequirement.createdAt,
                                ).toLocaleDateString()
                              : '-'
                          }
                        />
                        <ViewEditStatic
                          label="Last Modified"
                          value={
                            currentRequirement.modifiedAt
                              ? new Date(
                                  currentRequirement.modifiedAt,
                                ).toLocaleDateString()
                              : '-'
                          }
                        />
                        {!isCreateMode && (
                          <>
                            <ViewEditStatic
                              label="Master ID"
                              value={currentRequirement.masterId}
                              mono
                            />
                            <ViewEditStatic
                              label="Requirement ID"
                              value={currentRequirement.id}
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

        <TabsContent value="relationships" className="mt-6 space-y-6">
          {currentRequirement.id ? (
            <>
              <DigitalThreadNavigator
                itemId={currentRequirement.id}
                itemNumber={currentRequirement.itemNumber}
                itemName={currentRequirement.name}
                designId={currentRequirement.designId}
              />
              <RelationshipSection
                itemId={currentRequirement.id}
                itemType="Requirement"
                branchId={context.branchId}
                readOnly={!isEditing}
              />
            </>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-fg-muted">
                  Save the requirement first to manage relationships
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {!isCreateMode && (
          <TabsContent value="history" className="mt-6">
            <ItemHistoryTab
              itemId={currentRequirement.id!}
              designId={currentRequirement.designId}
              versionContext={context}
              onViewHistoricalState={setContext}
            />
          </TabsContent>
        )}
      </Tabs>

      {!isCreateMode &&
        currentRequirement.id &&
        currentRequirement.designId && (
          <CheckoutDialog
            open={isCheckoutDialogOpen}
            onOpenChange={setIsCheckoutDialogOpen}
            itemId={currentRequirement.id}
            itemNumber={currentRequirement.itemNumber ?? ''}
            designId={currentRequirement.designId}
            onCheckoutComplete={handleCheckoutComplete}
          />
        )}

      {/* Impact Analysis Dialog */}
      {!isCreateMode && currentRequirement.id && (
        <ImpactAnalysisDialog
          open={isImpactDialogOpen}
          onOpenChange={setIsImpactDialogOpen}
          itemId={currentRequirement.id}
          itemNumber={currentRequirement.itemNumber ?? ''}
          itemName={currentRequirement.name}
        />
      )}
    </PageContainer>
  )
}
