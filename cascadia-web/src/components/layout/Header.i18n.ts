// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    logoAlt: 'Cascadia PLM',
  },
  'zh-CN': {
    logoAlt: 'Cascadia PLM',
  },
} as const

export const header_i18n_namespace = bundle('layout.header', messages)

declare global {
  interface I18nResources {
    'layout.header': typeof messages.en
  }
}
