// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    itemAdded: 'Item Added',
    itemAddedDescription: '{{itemNumber}} has been added to the change order.',
    addFailed: 'Failed to add item to the change order',
    title: 'Add to Change Order',
    description: 'Add {{itemNumber}} to this engineering change order.',
    currentValue: 'Current: Rev {{revision}} ({{state}})',
    resolvingActions: 'Resolving available actions...',
    selectAction: 'Select action',
    noActionForState:
      'No change action is available for items in {{state}} state.',
    targetLabel: 'Target:',
    describeChangePlaceholder: 'Describe the change...',
    addToEco: 'Add to ECO',
  },
  'zh-CN': {
    itemAdded: '已添加对象',
    itemAddedDescription: '{{itemNumber}} 已添加到工程变更单。',
    addFailed: '向工程变更单添加对象失败',
    title: '添加到工程变更单',
    description: '将 {{itemNumber}} 添加到此工程变更单。',
    currentValue: '当前：修订 {{revision}}（{{state}}）',
    resolvingActions: '正在解析可用操作...',
    selectAction: '选择操作',
    noActionForState: '状态为 {{state}} 的对象没有可用的变更操作。',
    targetLabel: '目标：',
    describeChangePlaceholder: '描述变更...',
    addToEco: '添加到工程变更单',
  },
} as const

export const addToChangeOrderDialog_i18n_namespace = bundle(
  'changeOrders.addToChangeOrderDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.addToChangeOrderDialog': typeof messages.en
  }
}
