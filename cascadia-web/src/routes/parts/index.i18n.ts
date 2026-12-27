// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteTitle: 'Delete Part',
    deleteDescription:
      'Are you sure you want to delete {{number}}? This action cannot be undone.',
    deletedTitle: 'Part deleted',
    deletedDescription: '{{number}} has been deleted',
    deleteFailed: 'Failed to delete part',
    title: 'Parts',
    createPart: 'Create Part',
  },
  'zh-CN': {
    deleteTitle: '删除零件',
    deleteDescription: '确定要删除 {{number}} 吗？此操作无法撤销。',
    deletedTitle: '零件已删除',
    deletedDescription: '{{number}} 已删除',
    deleteFailed: '删除零件失败',
    title: '零件',
    createPart: '创建零件',
  },
} as const

export const partsList_i18n_namespace = bundle('routes.parts', messages)

declare global {
  interface I18nResources {
    'routes.parts': typeof messages.en
  }
}
