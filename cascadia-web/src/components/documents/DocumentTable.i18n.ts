// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    searchFiles: 'Search files...',
    emptyMessage: 'No documents found',
    emptyDescription: 'Create your first document to get started',
  },
  'zh-CN': {
    searchFiles: '搜索文件...',
    emptyMessage: '未找到文档',
    emptyDescription: '创建您的第一个文档以开始使用',
  },
} as const

export const documentTable_i18n_namespace = bundle(
  'documents.documentTable',
  messages,
)

declare global {
  interface I18nResources {
    'documents.documentTable': typeof messages.en
  }
}
