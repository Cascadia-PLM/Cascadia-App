// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Software',
    createSoftware: 'Create Software',
    deleteTitle: 'Delete Software',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    deletedTitle: 'Software deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
    deleteFailed: 'Failed to delete software',
  },
  'zh-CN': {
    title: '软件',
    createSoftware: '创建软件',
    deleteTitle: '删除软件',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    deletedTitle: '软件已删除',
    deletedDescription: '{{itemNumber}} 已删除',
    deleteFailed: '删除软件失败',
  },
} as const

export const softwareIndex_i18n_namespace = bundle('software.index', messages)

declare global {
  interface I18nResources {
    'software.index': typeof messages.en
  }
}
