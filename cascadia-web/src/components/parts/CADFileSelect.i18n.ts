// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    cadFile: 'CAD file',
    directFiles: 'Direct Files',
  },
  'zh-CN': {
    cadFile: 'CAD 文件',
    directFiles: '直接文件',
  },
} as const

export const cadFileSelect_i18n_namespace = bundle(
  'parts.cadFileSelect',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadFileSelect': typeof messages.en
  }
}
