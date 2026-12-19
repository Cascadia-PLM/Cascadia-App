// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * MaterializationPreview - States exactly what materialization will do
 * (driven by the MaterializationPlan) before the user confirms execution.
 */

import { useState } from 'react'
import {
  AlertTriangle,
  FileText,
  GitBranch,
  Link,
  ListChecks,
  Loader2,
  Package,
} from 'lucide-react'
import type { MaterializationPreview as PreviewType } from '@/design-engine/types'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card, CardContent } from '@/components/ui/Card'

interface MaterializationPreviewProps {
  preview: PreviewType | null
  isLoading: boolean
  onMaterialize: () => void
  isMaterializing: boolean
}

/** Plain-language description of what executing the plan will do */
function planSummary(preview: PreviewType): Array<string> {
  const { plan } = preview
  const programLabel = plan.programName
    ? `program "${plan.programName}"`
    : 'the session program'

  if (plan.mode === 'create_design') {
    return [
      `A new design "${plan.newDesignName ?? 'Collaborative Design'}" will be created in ${programLabel}.`,
      `${preview.newRequirementsCount} requirements and ${preview.newPartsCount} new parts will be created in the "${plan.initialState}" state on the design's ${plan.targetBranch} branch.`,
      `${preview.bomRelationshipsCount} BOM relationships will link the parts into the assembly structure.`,
      'No ECO is needed — the design has no released items yet. Revision letters are assigned later, when the design is first released through an ECO.',
    ]
  }

  if (plan.mode === 'eco_required') {
    return [
      `Design "${plan.targetDesignName ?? 'design'}" has released items, so a new change order (${plan.ecoName ?? 'ECO'}) will be created in ${programLabel}.`,
      `${preview.newRequirementsCount} requirements and ${preview.newPartsCount} new parts will be added to the ECO's branch in the "${plan.initialState}" state.`,
      `${preview.bomRelationshipsCount} BOM relationships will link the parts into the assembly structure.`,
      'The items are released with revision letters when the ECO is reviewed and approved.',
    ]
  }

  // add_to_design
  return [
    `Items will be added to the existing design "${plan.targetDesignName ?? 'design'}" in ${programLabel}.`,
    `${preview.newRequirementsCount} requirements and ${preview.newPartsCount} new parts will be created in the "${plan.initialState}" state on the design's ${plan.targetBranch} branch.`,
    `${preview.bomRelationshipsCount} BOM relationships will link the parts into the assembly structure.`,
    'No ECO is needed — this design has no released items yet. Revision letters are assigned later, when the design is first released through an ECO.',
  ]
}

export function MaterializationPreview({
  preview,
  isLoading,
  onMaterialize,
  isMaterializing,
}: MaterializationPreviewProps) {
  const [confirmed, setConfirmed] = useState(false)

  if (isLoading || !preview) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
        <span className="ml-2 text-sm text-fg-subtle">
          Generating preview...
        </span>
      </div>
    )
  }

  const blocked = !preview.plan.supported

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-fg-secondary">
        Materialization Preview
      </h3>

      {/* Blocked notice (e.g. target design requires an ECO) */}
      {blocked ? (
        <div className="flex items-start gap-2 bg-warning-soft border border-warning-border rounded-lg p-3">
          <GitBranch className="h-4 w-4 text-warning-fg mt-0.5" />
          <div>
            <p className="text-sm font-medium text-warning-fg">
              Materialization not available
            </p>
            <p className="text-xs text-warning-fg mt-0.5">
              {preview.plan.blockedReason ??
                'This target design cannot be materialized into.'}
            </p>
          </div>
        </div>
      ) : (
        /* What will happen */
        <div className="bg-accent-soft border border-accent rounded-lg p-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-accent-fg" />
            <p className="text-sm font-medium text-accent-fg">
              What will happen
            </p>
          </div>
          <ul className="text-xs text-accent-fg space-y-1 list-disc pl-5">
            {planSummary(preview).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <CardContent className="p-3 flex items-center gap-2">
            <Package className="h-4 w-4 text-purple-500" />
            <div>
              <p className="text-lg font-bold text-fg">
                {preview.newPartsCount}
              </p>
              <p className="text-xs text-fg-muted">New Parts</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex items-center gap-2">
            <Package className="h-4 w-4 text-accent-fg" />
            <div>
              <p className="text-lg font-bold text-fg">
                {preview.reusedPartsCount}
              </p>
              <p className="text-xs text-fg-muted">Reused Parts</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex items-center gap-2">
            <FileText className="h-4 w-4 text-success-fg" />
            <div>
              <p className="text-lg font-bold text-fg">
                {preview.newRequirementsCount}
              </p>
              <p className="text-xs text-fg-muted">Requirements</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex items-center gap-2">
            <Link className="h-4 w-4 text-warning-fg" />
            <div>
              <p className="text-lg font-bold text-fg">
                {preview.bomRelationshipsCount}
              </p>
              <p className="text-xs text-fg-muted">BOM Relationships</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Items to create */}
      <div className="space-y-1">
        <h4 className="text-xs font-semibold text-fg-secondary">Items</h4>
        <div className="border border-border rounded-lg divide-y divide-border">
          {preview.items.map((item) => (
            <div
              key={item.tempId}
              className="px-3 py-2 flex items-center gap-2 text-sm"
            >
              <span className="flex-1 truncate text-fg-secondary">
                {item.name}
              </span>
              <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                {item.itemType}
              </Badge>
              {item.isNew ? (
                <Badge
                  variant="plain"
                  className="text-[10px] px-1.5 py-0 bg-purple-500 text-white"
                >
                  NEW
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  {item.existingItemNumber}
                </Badge>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Materialize button */}
      {!blocked && (
        <div className="space-y-2">
          {!confirmed ? (
            <Button
              variant="default"
              onClick={() => setConfirmed(true)}
              className="w-full"
            >
              Review & Materialize
            </Button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-start gap-2 bg-surface-muted rounded-lg p-3">
                <AlertTriangle className="h-4 w-4 text-warning-fg mt-0.5" />
                <p className="text-xs text-fg-secondary">
                  {preview.plan.mode === 'create_design'
                    ? `This will create the design "${preview.plan.newDesignName ?? 'Collaborative Design'}" plus `
                    : preview.plan.mode === 'eco_required'
                      ? `This will create a change order (${preview.plan.ecoName ?? 'ECO'}) and add `
                      : `This will add to design "${preview.plan.targetDesignName ?? 'design'}": `}
                  {preview.newPartsCount} new parts,{' '}
                  {preview.newRequirementsCount} requirements, and{' '}
                  {preview.bomRelationshipsCount} BOM relationships
                  {preview.plan.mode === 'eco_required'
                    ? ` to the ECO's branch — released with revision letters once the ECO is approved.`
                    : ` — all in the "${preview.plan.initialState}" state on the ${preview.plan.targetBranch} branch.`}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="default"
                  onClick={onMaterialize}
                  disabled={isMaterializing}
                  className="flex-1"
                >
                  {isMaterializing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    'Confirm & Create'
                  )}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setConfirmed(false)}
                  disabled={isMaterializing}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
