// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: { ecoFallback: 'ECO' },
  'zh-CN': { ecoFallback: 'ECO' },
} as const

export const changeOrderConnectorEdge_i18n_namespace = bundle(
  'programs.changeOrderConnectorEdge',
  messages,
)

declare global {
  interface I18nResources {
    'programs.changeOrderConnectorEdge': typeof messages.en
  }
}
