// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteTitle: 'Delete Document',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    deletedTitle: 'Document deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
    deleteFailed: 'Failed to delete document',
    title: 'Documents',
    createDocument: 'Create Document',
  },
  'zh-CN': {
    deleteTitle: '删除文档',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    deletedTitle: '文档已删除',
    deletedDescription: '{{itemNumber}} 已删除',
    deleteFailed: '删除文档失败',
    title: '文档',
    createDocument: '创建文档',
  },
} as const

export const documentsList_i18n_namespace = bundle('routes.documents', messages)

declare global {
  interface I18nResources {
    'routes.documents': typeof messages.en
  }
}
