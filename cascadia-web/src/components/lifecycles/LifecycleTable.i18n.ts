// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    searchLifecycles: 'Search lifecycles...',
    searchDescriptions: 'Search descriptions...',
    states: 'States',
    changeActions: 'Change Actions',
    editLifecycle: 'Edit lifecycle',
    noLifecyclesFound: 'No lifecycles found',
    emptyDescription: 'Create your first lifecycle to get started',
  },
  'zh-CN': {
    searchLifecycles: '搜索生命周期...',
    searchDescriptions: '搜索描述...',
    states: '状态',
    changeActions: '变更操作',
    editLifecycle: '编辑生命周期',
    noLifecyclesFound: '未找到生命周期',
    emptyDescription: '创建第一个生命周期以开始使用',
  },
} as const

export const lifecycleTable_i18n_namespace = bundle(
  'components.lifecycles.lifecycleTable',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.lifecycleTable': typeof messages.en
  }
}
