// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    byUploader: 'by {{name}}',
    emptyMessage: 'No files found',
    emptyDescription: 'Files will appear here when uploaded to items',
  },
  'zh-CN': {
    byUploader: '由 {{name}} 上传',
    emptyMessage: '未找到文件',
    emptyDescription: '文件上传到对象后将显示在此处',
  },
} as const

export const fileTable_i18n_namespace = bundle('files.fileTable', messages)

declare global {
  interface I18nResources {
    'files.fileTable': typeof messages.en
  }
}
