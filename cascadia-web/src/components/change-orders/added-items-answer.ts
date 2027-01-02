// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { addedItemsAnswer_i18n_namespace } from './added-items-answer.i18n'
import { i18n } from '@/i18n'

/** The part of the answer to adding affected items that every dialog tells. */
export interface AddedItemsAnswer {
  data: { hasRestricted?: boolean }
}

/**
 * What to say after "added to the change order". Designs holding copies of the
 * items join the change order by themselves, except those the user or its
 * creator has no access to; the answer says that there are some.
 */
export function leftOutDesignsNote({ data }: AddedItemsAnswer): string {
  if (!data.hasRestricted) return ''
  const t = i18n.getFixedT(null, addedItemsAnswer_i18n_namespace)
  return ` ${t('note')}`
}
