// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    emptyTitle: 'No previewable files attached',
    emptyDescription:
      'Attach a PDF, drawing, image, or text file to read it here.',
    checkoutToMarkup: 'Check out this item to mark it up',
  },
  'zh-CN': {
    emptyTitle: '未附加可预览的文件',
    emptyDescription: '附加 PDF、图纸、图片或文本文件即可在此查看。',
    checkoutToMarkup: '检出此对象以进行标注',
  },
} as const

export const itemFilePreviewPanel_i18n_namespace = bundle(
  'vault.itemFilePreviewPanel',
  messages,
)

declare global {
  interface I18nResources {
    'vault.itemFilePreviewPanel': typeof messages.en
  }
}
