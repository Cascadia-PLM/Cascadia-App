// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    newTransition: 'New Transition',
    newState: 'New State',
    failedSave: 'Failed to save',
    addState: 'Add State',
    autoLayout: 'Auto Layout',
    saveChanges: 'Save Changes',
  },
  'zh-CN': {
    newTransition: '新转换',
    newState: '新状态',
    failedSave: '保存失败',
    addState: '添加状态',
    autoLayout: '自动布局',
    saveChanges: '保存更改',
  },
} as const

export const lifecycleInstanceEditor_i18n_namespace = bundle(
  'changeOrders.lifecycleInstanceEditor',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.lifecycleInstanceEditor': typeof messages.en
  }
}
