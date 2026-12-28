// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteTitle: 'Delete Change Order',
    deleteDescription:
      'Are you sure you want to delete {{itemNumber}}? This action cannot be undone.',
    deletedTitle: 'Change order deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
    deleteFailed: 'Failed to delete change order',
    createChangeOrder: 'Create Change Order',
    title: 'Change Orders',
  },
  'zh-CN': {
    deleteTitle: '删除工程变更单',
    deleteDescription: '确定要删除 {{itemNumber}} 吗？此操作无法撤销。',
    deletedTitle: '工程变更单已删除',
    deletedDescription: '{{itemNumber}} 已删除',
    deleteFailed: '删除工程变更单失败',
    createChangeOrder: '创建工程变更单',
    title: '工程变更单',
  },
} as const

export const changeOrdersList_i18n_namespace = bundle(
  'routes.changeOrders',
  messages,
)

declare global {
  interface I18nResources {
    'routes.changeOrders': typeof messages.en
  }
}
