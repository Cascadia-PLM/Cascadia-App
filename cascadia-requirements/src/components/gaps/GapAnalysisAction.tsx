// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Search } from 'lucide-react'
import { GapAnalysisDialog } from './GapAnalysisDialog'
import type { SlotProps } from '@/ui/slot-registry'
import { Button } from '@/components/ui'
import { useModuleEnabled } from '@/hooks/useFeatureModules'
import { REQUIREMENTS_MODULE } from '@/requirements/definitions'

/**
 * The design header's Gap Analysis button and the dialog it opens.
 * Registered into core's `design-header-actions` slot. A family design holds
 * variants rather than items, so there is nothing to analyse on one.
 */
export function GapAnalysisAction({
  design,
}: SlotProps['design-header-actions']) {
  const [open, setOpen] = useState(false)
  const enabled = useModuleEnabled(REQUIREMENTS_MODULE)
  if (!enabled || design.designType === 'Family') return null

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Search className="h-4 w-4 mr-2" />
        Gap Analysis
      </Button>
      <GapAnalysisDialog
        open={open}
        onOpenChange={setOpen}
        designId={design.id}
        designCode={design.code}
        designName={design.name}
      />
    </>
  )
}
