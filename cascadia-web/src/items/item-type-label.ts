// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type {} from '@/i18n/bundle'

type I18nNamespace = keyof I18nResources & string
type I18nKey<TNamespace extends I18nNamespace> =
  keyof I18nResources[TNamespace] & string

/** A field-safe item type label ref, mirroring NavLabel. */
export type ItemTypeLabel = {
  [TNamespace in I18nNamespace]: {
    readonly ns: TNamespace
    readonly key: I18nKey<TNamespace>
  }
}[I18nNamespace]

/** Build an ItemTypeLabel; namespace and key are checked against I18nResources. */
export function itemTypeLabel<TNamespace extends I18nNamespace>(
  ns: TNamespace,
  key: I18nKey<TNamespace>,
): ItemTypeLabel {
  return { ns, key } as ItemTypeLabel
}
