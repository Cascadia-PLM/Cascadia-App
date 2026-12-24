// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Edit,
  GitBranch,
  Loader2,
  Lock,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import type { TestPlan } from '@/items/types/testplan'
import type { Design } from '@cascadia/commons/types/design'
import { PageContainer } from '@/components/layout'
import { DigitalThreadNavigator } from '@/components/thread'
import { RelationshipSection } from '@/components/items/RelationshipSection'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
import { CheckoutDialog } from '@/components/items/CheckoutDialog'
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
  ViewEditStatic,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  branchDetailQuery,
  createRequiresBranch,
  designStatusQuery,
} from '@/query'
import { testPlanTestCasesQuery } from '@/query/options/tests'
import { itemAtContextQuery } from '@/query/options/items'
import { StateBadge } from '@/components/items/StateBadge'
import { FreeTransitionControl } from '@/components/items/FreeTransitionControl'
import { useReleasedFamily } from '@/hooks/useReleasedFamily'
import { ItemCreateDesignSection } from '@/components/items/ItemCreateDesignSection'

const createEmptyTestPlan = (): TestPlan => ({
  id: undefined,
  masterId: undefined,
  itemType: 'TestPlan',
  itemNumber: '',
  name: '',
  state: '',
  isCurrent: true,
  designId: '',
  scope: undefined,
  environment: undefined,
  entryCriteria: undefined,
  exitCriteria: undefined,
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
export const TEST_PLAN_DETAIL_TABS = [
  'details',
  'test-cases',
  'relationships',
  'history',
] as const
export type TestPlanDetailTab = (typeof TEST_PLAN_DETAIL_TABS)[number]

interface TestPlanDetailProps {
  /** Called after a lifecycle transition succeeds (refresh the item) */
  onTransitioned?: () => void
  testPlan?: TestPlan
  designs?: Array<Design>
  defaultDesignId?: string
  onSave: (testPlan: TestPlan, branchId?: string) => Promise<void>
  onDelete?: () => Promise<void>
  onCancel: () => void
  isSubmitting?: boolean
  activeTab?: TestPlanDetailTab
  onTabChange?: (tab: TestPlanDetailTab) => void
}

export function TestPlanDetail({
  onTransitioned,
  testPlan: initialTestPlan,
  designs = [],
  defaultDesignId,
  onSave,
  onDelete,
  onCancel,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: TestPlanDetailProps) {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()

  const isCreateMode = !initialTestPlan?.id

  const [testPlan, setTestPlan] = useState<TestPlan>(
    () =>
      initialTestPlan || {
        ...createEmptyTestPlan(),
        designId: defaultDesignId ?? '',
      },
  )
  const [isEditing, setIsEditing] = useState(isCreateMode)
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false)
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>()

  const { data: createDesignStatus = null } = useQuery(
    designStatusQuery(
      testPlan.designId,
      isCreateMode && Boolean(testPlan.designId),
    ),
  )
  const createBranchRequired = createRequiresBranch(createDesignStatus)

  // Where the server says this item may be edited: the branch holding its
  // edit lock, and whether main is protected for this item's TYPE (a design
  // with released items protects main for everything in it, but a Free or
  // Driving lifecycle stays editable there). Asked once and fed to both the
  // version context — which decides whether main is editable at all — and the
  // edit lock below, because neither answer is derivable from the item.
  const editContext = useItemEditContext(isCreateMode ? undefined : testPlan.id)
  const { context, contextLabel, isEditable, setContext } = useVersionContext({
    designId: isCreateMode ? undefined : testPlan.designId,
    isMainProtected: editContext?.isMainProtected ?? false,
  })

  // The testPlan as it stood at the selected version context. Viewing `main`
  // asks nothing here: the page is on main's own row, which the hook sees to.
  const isLeavingCopy = useMainRowOfItem(testPlan, context, {
    stay: isEditing || isSubmitting,
  })
  const { data: versionAtContext, isFetching: isLoadingVersion } = useQuery(
    itemAtContextQuery<TestPlan>(
      testPlan.id ?? '',
      context,
      !isCreateMode && Boolean(testPlan.designId),
    ),
  )
  const displayedTestPlan = isCreateMode
    ? testPlan
    : (versionAtContext ?? testPlan)

  // The plan's test cases. Recording a run invalidates `test-cases`, which
  // fans out to `test-plans` so this rollup restages itself.
  const { data: testCases = [], isLoading: loadingTestCases } = useQuery(
    testPlanTestCasesQuery(
      testPlan.id ?? '',
      context.branchId,
      !isCreateMode && !!testPlan.id,
    ),
  )

  useEffect(() => {
    if (initialTestPlan) {
      setTestPlan(initialTestPlan)
    }
  }, [initialTestPlan])

  // Whether the viewing context is a workspace branch, read through the
  // shared cache rather than a per-mount probe.
  const { data: contextBranch } = useQuery(
    branchDetailQuery(
      context.type === 'branch' ? (context.branchId ?? '') : '',
      !isCreateMode,
    ),
  )
  const isWorkspaceContext = contextBranch?.branchType === 'workspace'

  const currentTestPlan = isCreateMode ? testPlan : displayedTestPlan

  const updateField = (field: keyof TestPlan, value: any) => {
    setTestPlan((prev) => ({ ...prev, [field]: value }))
  }

  // Only released lineage is revised through a change order; a Free
  // lifecycle defines no release mappings, so this stays false for it
  const { isReleasedFamily: isReleasedLineage } = useReleasedFamily(
    'TestPlan',
    currentTestPlan.state,
  )
  const needsCheckout =
    !isCreateMode && isReleasedLineage && context.type === 'main'

  // The server-side edit lock behind the Edit button. The hook reads where the
  // lock lives off `editContext`, so released-on-main resolves to no lock
  // branch at all and the Edit button becomes Revise (the CheckoutDialog).
  const editLock = useEditLock({
    itemId: isCreateMode ? undefined : currentTestPlan.id,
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
        if (rowId !== initialTestPlan.id) {
          await handleCheckoutComplete(editLock.lockBranchId, rowId)
          return
        }
      } catch (error) {
        handleError(error, { title: 'Cannot edit item' })
        return
      }
    }
    setTestPlan(currentTestPlan)
    setIsEditing(true)
  }

  // A revise-checkout mints the branch working copy up front, so editing
  // belongs on that row's page: the route-level save PUTs the id in the URL,
  // and from the released row's page it would target the released version and
  // be refused (BRANCH_PROTECTED). Navigate there first — the route
  // component survives the param change, and the working copy drops
  // into the form via the initialTestPlan effect above — then edit: what is typed
  // before the row has arrived would be lost with the form it was typed into.
  const handleCheckoutComplete = async (
    branchId: string,
    currentItemId?: string,
  ) => {
    if (currentItemId && currentItemId !== initialTestPlan?.id) {
      await navigate({
        to: '/test-plans/$id',
        params: { id: currentItemId },
        search: { branch: branchId, tab: activeTab },
      } as any)
      setIsEditing(true)
      return
    }
    setTestPlan(currentTestPlan)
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
    await onSave(testPlan, branchId)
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
    setTestPlan(currentTestPlan)
    setIsEditing(false)
    if (!editLock.heldByMe) return
    // Discard the checkout. A copy nobody changed goes with it, and the branch
    // shows main's row again: go on there.
    const rowId = await editLock.cancel().catch(() => undefined)
    if (rowId && rowId !== initialTestPlan.id) {
      void navigate({
        to: '/test-plans/$id',
        params: { id: rowId },
        search: { branch: editLock.lockBranchId, tab: activeTab },
        replace: true,
      } as any)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !currentTestPlan.id) return
    confirm({
      title: 'Delete Test Plan',
      description: `Are you sure you want to delete ${currentTestPlan.itemNumber}? This action cannot be undone.`,
      actionLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: onDelete,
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

  const getExecutionSummary = () => {
    if (testCases.length === 0) return null
    const passed = testCases.filter(
      (tc) => tc.executionStatus === 'Passed',
    ).length
    const failed = testCases.filter(
      (tc) => tc.executionStatus === 'Failed',
    ).length
    const blocked = testCases.filter(
      (tc) => tc.executionStatus === 'Blocked',
    ).length
    const notRun = testCases.filter(
      (tc) => tc.executionStatus === 'NotRun' || !tc.executionStatus,
    ).length
    return { passed, failed, blocked, notRun, total: testCases.length }
  }

  const summary = getExecutionSummary()

  return (
    <PageContainer>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to="/test-plans">
            <Button aria-label="Back" variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold text-fg">
                {isCreateMode
                  ? 'Create New Test Plan'
                  : currentTestPlan.itemNumber}
              </h1>
              {!isCreateMode && isLoadingVersion && (
                <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
              )}
              {!isCreateMode && (
                <>
                  <StateBadge
                    itemType="TestPlan"
                    state={currentTestPlan.state}
                    className="text-base"
                  />
                  {currentTestPlan.id && (
                    <FreeTransitionControl
                      itemId={currentTestPlan.id}
                      state={currentTestPlan.state}
                      onTransitioned={onTransitioned}
                    />
                  )}
                </>
              )}
              {!isCreateMode &&
                currentTestPlan.designId &&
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
                ? 'Enter the details for the new test plan'
                : `Revision ${currentTestPlan.revision} • ${currentTestPlan.name || 'Unnamed'}`}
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
                >
                  <Save className="h-4 w-4 mr-2" />
                  {isSubmitting
                    ? 'Saving...'
                    : isCreateMode
                      ? 'Create Test Plan'
                      : 'Save Changes'}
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
                            <>
                              <GitBranch className="h-4 w-4 mr-2" />
                              Revise
                            </>
                          ) : (
                            <>
                              <Edit className="h-4 w-4 mr-2" />
                              Edit
                            </>
                          )}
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
                      <>
                        <GitBranch className="h-4 w-4 mr-2" />
                        Revise
                      </>
                    ) : (
                      <>
                        <Edit className="h-4 w-4 mr-2" />
                        Edit
                      </>
                    )}
                  </Button>
                )}
                {onDelete && (
                  <Button
                    variant="destructive"
                    onClick={handleDelete}
                    disabled={!isEditable}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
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
        onValueChange={(value) => onTabChange?.(value as TestPlanDetailTab)}
        className="w-full"
      >
        <TabsList
          className={`grid w-full ${isCreateMode ? 'grid-cols-2' : 'grid-cols-4'}`}
        >
          <TabsTrigger value="details">Details</TabsTrigger>
          {!isCreateMode && (
            <TabsTrigger value="test-cases">Test Cases</TabsTrigger>
          )}
          <TabsTrigger value="relationships">Relationships</TabsTrigger>
          {!isCreateMode && <TabsTrigger value="history">History</TabsTrigger>}
        </TabsList>

        <TabsContent
          value="details"
          className="mt-6 space-y-6"
          data-testid="test-plan-form"
        >
          <Card>
            <CardHeader>
              <CardTitle>Overview</CardTitle>
              <CardDescription>
                General information about this test plan
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <ViewEditText
                  label="Item Number"
                  value={
                    isEditing ? testPlan.itemNumber : currentTestPlan.itemNumber
                  }
                  onChange={(v) => updateField('itemNumber', v)}
                  isEditing={isEditing && isCreateMode}
                  placeholder="TP-001"
                  required
                  data-testid="test-plan-item-number"
                />
                <ViewEditText
                  label="Revision"
                  value={currentTestPlan.revision}
                  onChange={() => {}}
                  isEditing={false}
                />
                <ViewEditText
                  label="Name"
                  value={isEditing ? testPlan.name : currentTestPlan.name}
                  onChange={(v) => updateField('name', v)}
                  isEditing={isEditing}
                  placeholder="Test plan name"
                  required
                  data-testid="test-plan-name"
                />
                {(isCreateMode || !currentTestPlan.designId) &&
                  designs.length > 0 && (
                    <ItemCreateDesignSection
                      designs={designs}
                      designId={testPlan.designId}
                      displayedDesignId={currentTestPlan.designId}
                      onDesignChange={(value) => {
                        updateField('designId', value)
                        setSelectedBranchId(undefined)
                      }}
                      isEditing={isEditing}
                      isCreateMode={isCreateMode}
                      selectedBranchId={selectedBranchId}
                      onBranchChange={setSelectedBranchId}
                      itemLabel="test plan"
                    />
                  )}
              </FieldList>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Test Plan Details</CardTitle>
              <CardDescription>
                Scope, environment, and criteria
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <ViewEditTextarea
                  label="Scope"
                  value={isEditing ? testPlan.scope : currentTestPlan.scope}
                  onChange={(v) => updateField('scope', v)}
                  isEditing={isEditing}
                  rows={3}
                  className="md:col-span-2"
                />
                <ViewEditText
                  label="Environment"
                  value={
                    isEditing
                      ? testPlan.environment
                      : currentTestPlan.environment
                  }
                  onChange={(v) => updateField('environment', v)}
                  isEditing={isEditing}
                  placeholder="Lab, Staging, Production, etc."
                />
                <ViewEditTextarea
                  label="Entry Criteria"
                  value={
                    isEditing
                      ? testPlan.entryCriteria
                      : currentTestPlan.entryCriteria
                  }
                  onChange={(v) => updateField('entryCriteria', v)}
                  isEditing={isEditing}
                  rows={3}
                  className="md:col-span-2"
                />
                <ViewEditTextarea
                  label="Exit Criteria"
                  value={
                    isEditing
                      ? testPlan.exitCriteria
                      : currentTestPlan.exitCriteria
                  }
                  onChange={(v) => updateField('exitCriteria', v)}
                  isEditing={isEditing}
                  rows={3}
                  className="md:col-span-2"
                />
              </FieldList>
            </CardContent>
          </Card>

          {/* Execution Summary */}
          {!isCreateMode && summary && (
            <Card>
              <CardHeader>
                <CardTitle>Execution Summary</CardTitle>
                <CardDescription>Overall test execution status</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  <div className="text-center">
                    <div className="text-2xl font-bold text-fg">
                      {summary.total}
                    </div>
                    <div className="text-sm text-fg-muted">Total</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-success-fg">
                      {summary.passed}
                    </div>
                    <div className="text-sm text-fg-muted">Passed</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-danger-fg">
                      {summary.failed}
                    </div>
                    <div className="text-sm text-fg-muted">Failed</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-warning-fg">
                      {summary.blocked}
                    </div>
                    <div className="text-sm text-fg-muted">Blocked</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-fg-subtle">
                      {summary.notRun}
                    </div>
                    <div className="text-sm text-fg-muted">Not Run</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <Collapsible defaultOpen={false}>
            <Card>
              <CardHeader>
                <CollapsibleTrigger className="hover:opacity-70">
                  <CardTitle>Metadata</CardTitle>
                </CollapsibleTrigger>
                <CardDescription>System information</CardDescription>
              </CardHeader>
              <CollapsibleContent>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditStatic
                      label="Created"
                      value={
                        currentTestPlan.createdAt
                          ? new Date(
                              currentTestPlan.createdAt,
                            ).toLocaleDateString()
                          : '-'
                      }
                    />
                    <ViewEditStatic
                      label="Last Modified"
                      value={
                        currentTestPlan.modifiedAt
                          ? new Date(
                              currentTestPlan.modifiedAt,
                            ).toLocaleDateString()
                          : '-'
                      }
                    />
                    {!isCreateMode && (
                      <>
                        <ViewEditStatic
                          label="Master ID"
                          value={currentTestPlan.masterId}
                          mono
                        />
                        <ViewEditStatic
                          label="Test Plan ID"
                          value={currentTestPlan.id}
                          mono
                        />
                      </>
                    )}
                  </FieldList>
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        </TabsContent>

        {!isCreateMode && (
          <TabsContent value="test-cases" className="mt-6">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Test Cases</CardTitle>
                    <CardDescription>
                      Test cases in this test plan
                    </CardDescription>
                  </div>
                  <Link
                    to="/test-cases/new"
                    search={{ testPlanId: currentTestPlan.id }}
                  >
                    <Button size="sm">
                      <Plus className="h-4 w-4 mr-2" />
                      Add Test Case
                    </Button>
                  </Link>
                </div>
              </CardHeader>
              <CardContent>
                {loadingTestCases ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
                  </div>
                ) : testCases.length === 0 ? (
                  <div className="text-center py-8 text-fg-muted">
                    No test cases in this plan yet
                  </div>
                ) : (
                  <div className="space-y-2">
                    {testCases.map((tc) => (
                      <Link
                        key={tc.id}
                        to="/test-cases/$id"
                        params={{ id: tc.id }}
                        search={{ branch: context.branchId }}
                        className="block"
                      >
                        <div className="flex items-center justify-between p-3 rounded-lg border hover:bg-surface-muted transition-colors">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-sm">
                              {tc.itemNumber}
                            </span>
                            <span className="text-fg-secondary">{tc.name}</span>
                          </div>
                          <Badge
                            variant={
                              tc.executionStatus === 'Passed'
                                ? 'success'
                                : tc.executionStatus === 'Failed'
                                  ? 'destructive'
                                  : tc.executionStatus === 'Blocked'
                                    ? 'warning'
                                    : 'secondary'
                            }
                          >
                            {tc.executionStatus || 'Not Run'}
                          </Badge>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="relationships" className="mt-6 space-y-6">
          {currentTestPlan.id ? (
            <>
              <DigitalThreadNavigator
                itemId={currentTestPlan.id}
                itemNumber={currentTestPlan.itemNumber}
                itemName={currentTestPlan.name}
                designId={currentTestPlan.designId}
              />
              <RelationshipSection
                itemId={currentTestPlan.id}
                itemType="TestPlan"
                branchId={context.branchId}
                readOnly={!isEditing}
              />
            </>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-fg-muted">
                  Save the test plan first to manage relationships
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {!isCreateMode && (
          <TabsContent value="history" className="mt-6">
            <ItemHistoryTab
              itemId={currentTestPlan.id!}
              designId={currentTestPlan.designId}
              versionContext={context}
              onViewHistoricalState={setContext}
            />
          </TabsContent>
        )}
      </Tabs>

      {!isCreateMode && currentTestPlan.id && currentTestPlan.designId && (
        <CheckoutDialog
          open={isCheckoutDialogOpen}
          onOpenChange={setIsCheckoutDialogOpen}
          itemId={currentTestPlan.id}
          itemNumber={currentTestPlan.itemNumber ?? ''}
          designId={currentTestPlan.designId}
          onCheckoutComplete={handleCheckoutComplete}
        />
      )}
    </PageContainer>
  )
}
