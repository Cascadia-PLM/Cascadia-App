// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    failedLoadParents: 'Failed to load parent items',
    addedDescription_one: '{{count}} item has been added to the change order.',
    addedDescription_other:
      '{{count}} items have been added to the change order.',
    title: 'Add Item with Parent Chain',
    description:
      '{{itemNumber}} has parent assemblies. Select which parents to include in this ECO.',
    parentsNewRevision: 'Parents that will take a new revision',
    otherParents: 'Other parents (no new revision)',
    noChangeNeeded: 'no change needed',
    levelValue: 'Level {{level}}',
    parentOf: 'Parent of {{itemNumber}}',
    addButton_one: 'Add {{count}} Item to ECO',
    addButton_other: 'Add {{count}} Items to ECO',
    nothingToAdd: 'Nothing to add',
    nothingToAddDescription:
      'None of the selected items are in a state this change order can act on.',
    itemsAdded: 'Items Added',
    failedAddItemsChangeOrder: 'Failed to add items to the change order',
    noActionAvailable: 'No action available',
    describeChangePlaceholder: 'Describe the change...',
  },
  'zh-CN': {
    failedLoadParents: '加载父项失败',
    addedDescription_one: '已将 {{count}} 个对象添加到工程变更单。',
    addedDescription_other: '已将 {{count}} 个对象添加到工程变更单。',
    title: '添加对象及其父项链',
    description: '{{itemNumber}} 有父装配。选择要包含在此工程变更单中的父项。',
    parentsNewRevision: '将生成新修订的父项',
    otherParents: '其他父项（无新修订）',
    noChangeNeeded: '无需变更',
    levelValue: '层级 {{level}}',
    parentOf: '{{itemNumber}} 的父项',
    addButton_one: '将 {{count}} 个对象添加到工程变更单',
    addButton_other: '将 {{count}} 个对象添加到工程变更单',
    nothingToAdd: '没有可添加的对象',
    nothingToAddDescription: '所选对象均不处于此工程变更单可操作的状态。',
    itemsAdded: '已添加对象',
    failedAddItemsChangeOrder: '向工程变更单添加对象失败',
    noActionAvailable: '无可用操作',
    describeChangePlaceholder: '描述变更...',
  },
} as const

export const parentPropagationDialog_i18n_namespace = bundle(
  'changeOrders.parentPropagationDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.parentPropagationDialog': typeof messages.en
  }
}
