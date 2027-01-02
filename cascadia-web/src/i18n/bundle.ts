// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import i18n from './i18n'
import type { Locale } from './locales'

declare global {
  interface I18nResources {}
}

/** One message table per supported locale. */
export type Bundle<T = string> = Record<Locale, T>

/**
 * Register a module's translations with i18next and return the namespace so
 * the component can pass it straight to `useTranslation`.
 *
 *   export const sidebar_i18n_namespace = bundle('layout.sidebar', { en, zh })
 */
export function bundle<
  TMessage extends Bundle<unknown>,
  TNamespace extends string,
>(namespace: TNamespace, messages: TMessage): TNamespace {
  for (const locale of Object.keys(messages) as Array<Locale>) {
    i18n.addResourceBundle(locale, namespace, messages[locale], true, true)
  }
  return namespace
}
