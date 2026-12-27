// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    download: 'Download file',
    file: 'File',
    primary: 'Primary',
  },
  'zh-CN': {
    download: '下载文件',
    file: '文件',
    primary: '主模型',
  },
} as const

export const graphFileNode_i18n_namespace = bundle(
  'items.graphFileNode',
  messages,
)

declare global {
  interface I18nResources {
    'items.graphFileNode': typeof messages.en
  }
}
