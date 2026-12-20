// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useId } from 'react'
import { Info } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { Design } from '@cascadia/commons/types/design'
import { DesignPhaseIndicator } from '@/components/versioning/DesignPhaseIndicator'
import { BranchSelector } from '@/components/versioning/BranchSelector'
import { ViewEditSelect } from '@/components/ui'
import { createRequiresBranch, designStatusQuery } from '@/query'

interface ItemCreateDesignSectionProps {
  designs: Array<Design>
  designId: string | undefined
  displayedDesignId: string | undefined
  onDesignChange: (designId: string) => void
  isEditing: boolean
  isCreateMode: boolean
  selectedBranchId: string | undefined
  onBranchChange: (branchId: string | undefined) => void
  itemLabel: string
}

/**
 * Shared destination selector for versioned item creation. A released design
 * is protected from writes to main, so new items must target an ECO or
 * workspace branch.
 */
export function ItemCreateDesignSection({
  designs,
  designId,
  displayedDesignId,
  onDesignChange,
  isEditing,
  isCreateMode,
  selectedBranchId,
  onBranchChange,
  itemLabel,
}: ItemCreateDesignSectionProps) {
  const { data: designStatus = null, isFetching: loadingStatus } = useQuery(
    designStatusQuery(designId ?? '', isCreateMode && Boolean(designId)),
  )

  const branchLabelId = useId()
  const branchRequired = createRequiresBranch(designStatus)
  const showBranchSelector = isCreateMode && Boolean(designId)
  const designOptions = [...designs]
    .sort((a, b) => {
      const libraryOrder =
        Number(a.designType === 'Library') - Number(b.designType === 'Library')
      return libraryOrder || (a.code || '').localeCompare(b.code || '')
    })
    .map((design) => ({
      value: design.id,
      label: `${design.code} - ${design.name}`,
    }))

  // Two label/value pairs, rendered straight into the caller's FieldList: a
  // wrapper element around them would break the list.
  return (
    <>
      <ViewEditSelect
        label="Design"
        value={isEditing ? designId : displayedDesignId}
        onChange={onDesignChange}
        isEditing={isEditing && isCreateMode}
        options={designOptions}
        placeholder="Select a design..."
        required
        className="md:col-span-2"
        compact
        data-testid="design-selector"
        adornment={
          designId && !loadingStatus && designStatus ? (
            <DesignPhaseIndicator designId={designId} status={designStatus} />
          ) : undefined
        }
      />

      {/* Pulled up so it reads as part of the Design choice above. */}
      {showBranchSelector && (
        <div className="md:col-span-2 -mt-2 space-y-2">
          <dt
            id={branchLabelId}
            className="text-sm font-medium text-fg-secondary"
          >
            Target Branch
            {branchRequired && (
              <span className="text-danger-fg ml-1" aria-hidden="true">
                *
              </span>
            )}
          </dt>
          <dd className="space-y-2">
            <BranchSelector
              designId={designId ?? ''}
              value={selectedBranchId}
              onChange={onBranchChange}
              showMainOption={!branchRequired}
              aria-labelledby={branchLabelId}
              placeholder={
                branchRequired ? 'Select branch...' : 'Main branch (default)'
              }
            />
            {branchRequired && (
              <div className="flex items-start gap-2 mt-2 p-3 bg-accent-soft text-accent-fg text-sm rounded-md">
                <Info className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>
                  This design is under change control. New {itemLabel} must be
                  created on an ECO or workspace branch.
                </span>
              </div>
            )}
            {!branchRequired && !selectedBranchId && (
              <div className="flex items-start gap-2 mt-2 p-3 bg-surface-muted text-fg-secondary text-sm rounded-md">
                <Info className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>
                  No branch selected - {itemLabel} will be created on the main
                  branch. Select a workspace branch for private development
                  work.
                </span>
              </div>
            )}
            {branchRequired && !selectedBranchId && (
              <p className="text-sm text-danger-fg">
                Please select a branch to create this {itemLabel} on
              </p>
            )}
          </dd>
        </div>
      )}
    </>
  )
}
