// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    filesSubtitle: 'Browse all files in the vault',
    vaultFileCount_one: '{{count}} file in the vault',
    vaultFileCount_other: '{{count}} files in the vault',
    categoryUpdatedTitle: 'Category updated',
    categoryResetDescription:
      '{{fileName}} is back to its auto-detected category',
    categoryTaggedDescription: '{{fileName}} is now tagged {{category}}',
    deleteConfirmDescription:
      'Are you sure you want to delete "{{name}}"? This action cannot be undone.',
    cannotDeleteCheckedOut: 'Cannot delete a file that is checked out',
    fileDeletedTitle: 'File deleted',
    fileDeletedDescription: '{{name}} has been deleted',
  },
  'zh-CN': {
    filesSubtitle: '浏览文件库中的所有文件',
    vaultFileCount_one: '文件库中有 {{count}} 个文件',
    vaultFileCount_other: '文件库中有 {{count}} 个文件',
    categoryUpdatedTitle: '类别已更新',
    categoryResetDescription: '{{fileName}} 已恢复为自动检测的类别',
    categoryTaggedDescription: '{{fileName}} 现已标记为 {{category}}',
    deleteConfirmDescription: '确定要删除“{{name}}”吗？此操作无法撤销。',
    cannotDeleteCheckedOut: '无法删除已检出的文件',
    fileDeletedTitle: '文件已删除',
    fileDeletedDescription: '{{name}} 已删除',
  },
} as const

export const filesIndex_i18n_namespace = bundle('files.index', messages)

declare global {
  interface I18nResources {
    'files.index': typeof messages.en
  }
}
