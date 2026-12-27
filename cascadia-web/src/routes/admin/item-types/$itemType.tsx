// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  ExternalLink,
  Save,
} from 'lucide-react'
import { resolveLifecycleType } from '@cascadia/commons/lifecycles/normalize'
import type { LifecyclesByChangeType } from '@/query'
import { getItemTypeLabel } from '@/items/item-type-ui'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'
import { getNumberingInfo } from '@/items/numbering/format'
import {
  itemTypeConfigQuery,
  lifecycleListQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/admin/item-types/$itemType')({
  component: ItemTypeConfigEditPage,
  loader: async ({ context: { queryClient }, params }) => {
    await Promise.all([
      queryClient.ensureQueryData(itemTypeConfigQuery(params.itemType)),
      queryClient.ensureQueryData(lifecycleListQuery()),
    ])
  },
})

const CHANGE_ORDER_TYPES = ['ECO', 'ECN', 'Deviation', 'MCO', 'XCO'] as const

function ItemTypeConfigEditPage() {
  const { itemType } = Route.useParams()
  const invalidate = useInvalidateResources()

  // Read-only view of the code-defined numbering scheme for this item type.
  const numbering = getNumberingInfo(itemType)

  const {
    data: detail,
    isPending,
    error: loadError,
  } = useQuery(itemTypeConfigQuery(itemType))
  const { data: definitions = [] } = useQuery(lifecycleListQuery())

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Form state. The lifecycle assignment — and, for ChangeOrder, the
  // definition each change type runs — is the whole of what an administrator
  // can change here; everything else about an item type is code.
  const [lifecycleDefinitionId, setLifecycleDefinitionId] = useState<
    string | null
  >(null)
  const [lifecyclesByChangeType, setLifecyclesByChangeType] =
    useState<LifecyclesByChangeType>({})

  // Item lifecycles are the non-Driving kinds (Driven and Free);
  // Driving definitions are the change-order workflows
  const availableLifecycles = useMemo(
    () => definitions.filter((w) => resolveLifecycleType(w) !== 'Driving'),
    [definitions],
  )
  const availableWorkflows = useMemo(
    () => definitions.filter((w) => resolveLifecycleType(w) === 'Driving'),
    [definitions],
  )

  const runtimeConfigVersion = detail?.runtimeConfig?.version ?? 0
  const codeConfig = detail?.codeConfig ?? null

  // The stored values are seeded into the form once per saved revision, so an
  // ordinary background refetch never overwrites edits in progress while a
  // save or a reset-to-code still re-seeds.
  const [seededRevision, setSeededRevision] = useState<string | null>(null)
  const revision = detail ? `${itemType}:${runtimeConfigVersion}` : null

  useEffect(() => {
    if (!detail || revision === null || revision === seededRevision) return

    const overrides = detail.runtimeConfig?.config
    const base = overrides ?? detail.mergedConfig ?? detail.codeConfig

    setLifecycleDefinitionId(
      base.lifecycleDefinitionId ??
        detail.codeConfig.lifecycleDefinitionId ??
        null,
    )
    setLifecyclesByChangeType(overrides?.lifecyclesByChangeType ?? {})
    setSeededRevision(revision)
  }, [detail, revision, seededRevision])

  const selectedLifecycle =
    availableLifecycles.find((l) => l.id === lifecycleDefinitionId) ?? null

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    setSuccessMessage(null)

    try {
      const config: Record<string, unknown> = {
        lifecycleDefinitionId: lifecycleDefinitionId || null,
      }

      // Include lifecyclesByChangeType for ChangeOrder
      if (itemType === 'ChangeOrder') {
        config.lifecyclesByChangeType = lifecyclesByChangeType
      }

      await apiFetch('/api/v1/admin/item-type-configs', {
        method: 'POST',
        body: JSON.stringify({ itemType, config }),
      })

      setSuccessMessage('Configuration saved successfully!')
      await invalidate('admin')
      setTimeout(() => setSuccessMessage(null), 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setSaving(false)
    }
  }

  const getStateColorClass = (color?: string) => {
    const colorMap: Record<string, string> = {
      gray: 'bg-surface-muted text-fg-secondary',
      blue: 'bg-accent-soft text-accent-fg',
      green: 'bg-success-soft text-success-fg',
      yellow: 'bg-warning-soft text-warning-fg',
      red: 'bg-danger-soft text-danger-fg',
    }
    return colorMap[color || 'gray'] || colorMap.gray
  }

  if (isPending || seededRevision === null) {
    return (
      <PageContainer maxWidth="wide">
        <p className="text-fg-secondary">
          {loadError ? loadError.message : 'Loading configuration...'}
        </p>
      </PageContainer>
    )
  }

  const errorMessage = error ?? loadError?.message ?? null

  return (
    <PageContainer maxWidth="wide">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to="/admin/item-types">
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold text-fg">
              Configure {getItemTypeLabel(itemType)}
            </h1>
            <p className="text-sm text-fg-muted mt-0.5">
              Type: <code className="text-sm">{itemType}</code>
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button onClick={handleSave} disabled={saving}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </div>

      {/* Error message */}
      {errorMessage && (
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {errorMessage}
          </div>
        </div>
      )}

      {/* Success message */}
      {successMessage && (
        <div className="bg-success-soft border border-success-border text-success-fg px-4 py-3 rounded">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4" />
            {successMessage}
          </div>
        </div>
      )}

      {/* What is configurable here */}
      <Card className="bg-accent-soft border-accent">
        <CardContent className="pt-6">
          <div className="flex items-start gap-2">
            <Badge variant="secondary">v{runtimeConfigVersion}</Badge>
            <span className="text-sm text-accent-fg">
              The lifecycle assignment below is the runtime setting for an item
              type. Its name, icon, fields, relationships and numbering are
              defined in code — see the reference at the bottom of this page —
              and access is granted by role, under{' '}
              <Link to="/admin/roles" className="underline">
                Roles
              </Link>
              .
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Numbering Scheme (read-only) */}
      <Card>
        <CardHeader>
          <CardTitle>Item Numbering</CardTitle>
          <CardDescription>
            How item numbers are generated for this type. Defined in code (
            <code className="text-xs">
              cascadia-commons/src/items/numbering/schemes.ts
            </code>
            ).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {numbering ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-fg-secondary">Example</span>
                <code className="text-base font-mono bg-surface-muted px-3 py-1 rounded">
                  {numbering.example ?? '—'}
                </code>
                <Badge variant="secondary">
                  {numbering.allowManualEntry
                    ? 'Manual entry allowed'
                    : 'Always auto-generated'}
                </Badge>
                {numbering.familyVariants.enabled && (
                  <Badge variant="secondary">
                    Family variants (e.g. {numbering.familyVariants.example})
                  </Badge>
                )}
              </div>
              <div className="space-y-2">
                <Label>Pattern</Label>
                <ol className="space-y-1.5">
                  {numbering.segments.map((seg, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-sm text-fg-secondary"
                    >
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong text-xs">
                        {i + 1}
                      </span>
                      <span>{seg.description}</span>
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-fg-muted">
                  Segments are joined with{' '}
                  <code className="text-xs">"{numbering.separator}"</code>.
                </p>
              </div>
            </>
          ) : (
            <p className="text-sm text-fg-secondary">
              No numbering scheme is defined for this item type.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Lifecycle Assignment - not shown for ChangeOrder as they use workflows */}
      {itemType !== 'ChangeOrder' && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Lifecycle Assignment</CardTitle>
                <CardDescription>
                  Select the lifecycle that controls states and transitions for
                  this item type
                </CardDescription>
              </div>
              {selectedLifecycle && (
                <Link
                  to="/lifecycles/$id"
                  params={{ id: selectedLifecycle.id }}
                >
                  <Button variant="outline" size="sm">
                    <ExternalLink className="w-4 h-4 mr-2" />
                    Edit Lifecycle
                  </Button>
                </Link>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Lifecycle</Label>
              <Select
                value={lifecycleDefinitionId || '__none__'}
                onValueChange={(value) =>
                  setLifecycleDefinitionId(value === '__none__' ? null : value)
                }
              >
                <SelectTrigger aria-label="Lifecycle">
                  <SelectValue placeholder="Select a lifecycle..." />
                </SelectTrigger>
                <SelectContent>
                  {availableLifecycles.map((lifecycle) => (
                    <SelectItem key={lifecycle.id} value={lifecycle.id}>
                      {lifecycle.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {codeConfig?.lifecycleDefinitionId && (
                <p className="text-xs text-fg-muted">
                  Code default:{' '}
                  {availableLifecycles.find(
                    (l) => l.id === codeConfig.lifecycleDefinitionId,
                  )?.name || codeConfig.lifecycleDefinitionId}
                </p>
              )}
            </div>

            {/* Show selected lifecycle states (read-only) */}
            {selectedLifecycle && (
              <div className="space-y-2">
                <Label className="text-fg-secondary">
                  States in "{selectedLifecycle.name}"
                </Label>
                <div className="flex flex-wrap gap-2">
                  {selectedLifecycle.states.map((state) => (
                    <Badge
                      variant="plain"
                      key={state.id}
                      className={`${getStateColorClass(state.color)} text-xs`}
                    >
                      {state.name}
                      {state.isInitial && ' (Initial)'}
                      {state.isFinal && ' (Final)'}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {availableLifecycles.length === 0 && (
              <div className="p-3 bg-surface-muted border border-border-strong rounded text-fg-secondary text-sm">
                No lifecycles available.{' '}
                <Link
                  to="/lifecycles/new"
                  className="text-accent-fg hover:underline"
                >
                  Create a lifecycle
                </Link>{' '}
                to assign it to this item type.
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Workflow Assignment by Change Type - ChangeOrder only */}
      {itemType === 'ChangeOrder' && (
        <Card>
          <CardHeader>
            <CardTitle>Default Workflows by Change Type</CardTitle>
            <CardDescription>
              Assign default approval workflows for each type of change order.
              When a change order is created, the corresponding workflow will be
              automatically started. All change types must have a workflow
              assigned.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {availableWorkflows.length === 0 ? (
              <div className="p-3 bg-warning-soft border border-warning-border rounded text-warning-fg text-sm">
                <AlertCircle className="w-4 h-4 inline mr-2" />
                No workflows available.{' '}
                <Link to="/workflows/new" className="text-warning-fg underline">
                  Create a workflow
                </Link>{' '}
                to assign it to change order types.
              </div>
            ) : (
              <>
                {CHANGE_ORDER_TYPES.map((changeType) => (
                  <div key={changeType} className="flex items-center gap-4">
                    <Label className="w-24 font-medium">{changeType}</Label>
                    <Select
                      value={lifecyclesByChangeType[changeType] || undefined}
                      onValueChange={(value) =>
                        setLifecyclesByChangeType((prev) => ({
                          ...prev,
                          [changeType]: value || undefined,
                        }))
                      }
                    >
                      <SelectTrigger aria-label="Workflow" className="flex-1">
                        <SelectValue placeholder="Select a workflow..." />
                      </SelectTrigger>
                      <SelectContent>
                        {availableWorkflows.map((workflow) => (
                          <SelectItem key={workflow.id} value={workflow.id}>
                            {workflow.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {lifecyclesByChangeType[changeType] && (
                      <Link
                        to="/workflows/$id"
                        params={{ id: lifecyclesByChangeType[changeType] }}
                      >
                        <Button aria-label="Open" variant="outline" size="sm">
                          <ExternalLink className="w-4 h-4" />
                        </Button>
                      </Link>
                    )}
                  </div>
                ))}
                {/* Warning if not all types are assigned */}
                {CHANGE_ORDER_TYPES.some(
                  (type) => !lifecyclesByChangeType[type],
                ) && (
                  <div className="p-3 bg-danger-soft border border-danger-border rounded text-danger-fg text-sm">
                    <AlertCircle className="w-4 h-4 inline mr-2" />
                    All change types must have a workflow assigned. Change
                    orders cannot be created without a workflow.
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Code Defaults Reference */}
      {codeConfig && (
        <Card>
          <CardHeader>
            {/* Read-only is said in words, not by fading the card: at 70%
                opacity its description fell to 3.1:1 contrast. */}
            <div className="flex items-center gap-2">
              <CardTitle>Code Defaults</CardTitle>
              <Badge variant="secondary">Read-only</Badge>
            </div>
            <CardDescription>
              Original configuration defined in code. Cannot be modified at
              runtime.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {/* Focusable, so a keyboard user can scroll it. */}
            <pre
              tabIndex={0}
              role="region"
              aria-label="Code defaults (JSON)"
              className="text-xs bg-surface-muted p-4 rounded overflow-auto max-h-64 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {JSON.stringify(codeConfig, null, 2)}
            </pre>
          </CardContent>
        </Card>
      )}
    </PageContainer>
  )
}
