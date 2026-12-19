// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Box } from 'lucide-react'
import { GenerateCadDialog } from './GenerateCadDialog'
import type { SlotProps } from '@/ui/slot-registry'
import { MoreActionsItem } from '@/components/layout'

/**
 * Generative CAD actions on the part detail page: one item in the page's
 * "More actions" menu, and the dialog it opens.
 *
 * Core renders the menu and a slot beside it; this fills the slot, so an
 * instance without the package gets no item.
 *
 * The `Manufacture` check lives here because it is a rule about generative CAD,
 * not about parts. The server enforces it independently in `parts-cad.ts`;
 * this only decides whether to offer the action.
 */
export function PartCadActions({ part }: SlotProps['part-detail-actions']) {
  const [open, setOpen] = useState(false)

  if (part.partType !== 'Manufacture') return null

  return (
    <>
      <MoreActionsItem onClick={() => setOpen(true)}>
        <Box className="h-4 w-4 mr-2" />
        Generate CAD
      </MoreActionsItem>

      {/* Beside the item, not inside the menu: the menu's content unmounts
          when it closes, and the dialog has to outlive that. */}
      <GenerateCadDialog open={open} onOpenChange={setOpen} part={part} />
    </>
  )
}
