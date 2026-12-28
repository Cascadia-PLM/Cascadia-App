// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteMarkup: 'Delete markup',
  },
  'zh-CN': {
    deleteMarkup: '删除标注',
  },
} as const

export const pdfAnnotationLayer_i18n_namespace = bundle(
  'vault.pdfAnnotationLayer',
  messages,
)

declare global {
  interface I18nResources {
    'vault.pdfAnnotationLayer': typeof messages.en
  }
}
