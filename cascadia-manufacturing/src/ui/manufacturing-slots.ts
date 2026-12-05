// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The places on this module's own pages where another package may render
 * something. Declared here, by declaration merging on core's `SlotProps`,
 * because whoever renders a slot owns its contract — and these pages are
 * this module's.
 *
 * A package that fills one cannot name it without importing this module, so
 * a contribution from another optional package is registered by the app's
 * client composition root (`cascadia-app/src/modules.client.ts`).
 */

import type { QualificationRow } from '@/query/manufacturing-queries'

declare module '@/ui/slot-registry' {
  interface SlotProps {
    /**
     * Extra cards on the physical part page, between the documents card and
     * the genealogy.
     */
    'physical-part-sections': { physicalPartId: string }
    /**
     * Extra cards in a work order's qualification section, below the
     * uncertified-materials list. `rows` are the rollup's — what fills them
     * is whichever module registered a qualification source, and that module
     * renders them here.
     */
    'work-order-qualification-sections': {
      workOrderId: string
      rows: Array<QualificationRow>
    }
  }
}

export {}
