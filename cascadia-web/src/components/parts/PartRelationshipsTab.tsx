// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { partRelationshipsTab_i18n_namespace } from './PartRelationshipsTab.i18n'

import type { Part } from '@cascadia/commons/items/types/part'
import { DigitalThreadNavigator } from '@/components/thread'
import { PartRelationshipsPanel } from '@/components/items/PartRelationshipsPanel'
import { Slot } from '@/ui/slot-registry'
import { Card, CardContent } from '@/components/ui'

/**
 * The Relationships tab of the part page: digital thread, the relationships
 * panel, and whatever panels module packages add beneath it. Extracted from `PartDetail` — it is
 * independent of the page's edit state except for the one flag it takes.
 *
 * Structure edits follow the click-Edit policy: read-only until the user
 * enters edit mode, which holds the server-side checkout lock.
 */
export function PartRelationshipsTab({
  part,
  branchId,
  isEditing,
}: {
  part: Part
  branchId?: string
  isEditing: boolean
}) {
  const { t } = useTranslation(partRelationshipsTab_i18n_namespace)
  if (!part.id) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-fg-muted">{t('saveFirst')}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <DigitalThreadNavigator
        itemId={part.id}
        itemNumber={part.itemNumber}
        itemName={part.name}
        designId={part.designId}
      />
      <PartRelationshipsPanel
        itemId={part.id}
        itemType="Part"
        branchId={branchId}
        readOnly={!isEditing}
      />
      <Slot
        name="part-relationship-panels"
        props={{ part, branchId, isEditing }}
      />
    </>
  )
}
