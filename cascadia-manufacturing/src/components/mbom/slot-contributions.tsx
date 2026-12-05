// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Factory } from 'lucide-react'
import { CreateMbomDialog } from './CreateMbomDialog'
import { UpstreamChangesBanner } from './UpstreamChangesBanner'
import type { SlotProps } from '@/ui/slot-registry'
import { Button } from '@/components/ui'
import { useModuleEnabled } from '@/hooks/useFeatureModules'
import {
  MANUFACTURING_DESIGN_TYPE,
  MANUFACTURING_MODULE,
} from '@/manufacturing/definitions'

/**
 * What this module renders into core's slots on the design and part pages:
 * the three places an MBOM is created from or reviewed.
 *
 * A slot is not tagged with a feature module the way a nav group or a tab
 * is, so each contribution asks for itself whether the deployment runs
 * Manufacturing — the client registers everything before the session says
 * which modules are on.
 */

/**
 * The design header's Release to Manufacturing button and the dialog it
 * opens. An MBOM is derived from an Engineering design and from nothing else.
 */
export function ReleaseToManufacturingAction({
  design,
  isHistoricalView,
}: SlotProps['design-header-actions']) {
  const [open, setOpen] = useState(false)
  const enabled = useModuleEnabled(MANUFACTURING_MODULE)
  if (!enabled || design.designType !== 'Engineering') return null

  return (
    <>
      <Button
        variant="default"
        onClick={() => setOpen(true)}
        disabled={isHistoricalView}
      >
        <Factory className="h-4 w-4 mr-2" />
        Release to Manufacturing
      </Button>
      <CreateMbomDialog
        open={open}
        onOpenChange={setOpen}
        sourceDesignId={design.id}
        sourceDesignCode={design.code}
        sourceDesignName={design.name}
      />
    </>
  )
}

/**
 * On a Manufacturing design: the changes released upstream, on the design
 * its MBOM was derived from, that are waiting for review.
 */
export function UpstreamChangesSection({
  design,
  isHistoricalView,
}: SlotProps['design-page-banners']) {
  const enabled = useModuleEnabled(MANUFACTURING_MODULE)
  if (
    !enabled ||
    isHistoricalView ||
    design.designType !== MANUFACTURING_DESIGN_TYPE
  ) {
    return null
  }
  return <UpstreamChangesBanner designId={design.id} />
}

/**
 * Under the part configurator: derive a Manufacturing design from the
 * configuration picked. A make whose selections are exactly these lends the
 * MBOM its code.
 */
export function CreateMbomFromConfigurationAction({
  part,
  design,
  selections,
  makes,
  valid,
}: SlotProps['part-configuration-actions']) {
  const [open, setOpen] = useState(false)
  const enabled = useModuleEnabled(MANUFACTURING_MODULE)
  if (!enabled || !design) return null

  const matching = makes.find(
    (make) =>
      make.active &&
      Object.keys(make.selections).length === Object.keys(selections).length &&
      Object.entries(make.selections).every(
        ([family, value]) => selections[family] === value,
      ),
  )

  return (
    <>
      <Button
        type="button"
        size="sm"
        disabled={!valid}
        onClick={() => setOpen(true)}
      >
        <Factory className="h-4 w-4 mr-1" />
        Create MBOM
      </Button>
      {open && (
        <CreateMbomDialog
          open
          onOpenChange={setOpen}
          sourceDesignId={design.id}
          sourceDesignCode={design.code}
          sourceDesignName={design.name}
          configuration={{
            rootItemId: part.id,
            rootItemNumber: part.itemNumber,
            makeCode: matching?.code,
            selections,
          }}
        />
      )}
    </>
  )
}
