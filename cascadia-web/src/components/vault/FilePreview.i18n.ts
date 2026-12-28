// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    previewFailed: 'Preview failed',
    cannotPreview:
      '{{fileName}} cannot be previewed. Download it to open it in another application.',
    previewUnavailable: 'Preview unavailable',
    loading: 'Loading {{fileName}}...',
  },
  'zh-CN': {
    previewFailed: '预览失败',
    cannotPreview: '{{fileName}} 无法预览。请下载后在另一个应用中打开。',
    previewUnavailable: '预览不可用',
    loading: '正在加载 {{fileName}}...',
  },
} as const

export const filePreview_i18n_namespace = bundle('vault.filePreview', messages)

declare global {
  interface I18nResources {
    'vault.filePreview': typeof messages.en
  }
}
