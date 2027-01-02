// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    addedDescription_one: '{{count}} item added to the change order.',
    addedDescription_other: '{{count}} items added to the change order.',
    title: 'Add {{count}} Items to Change Order',
    description:
      'Review the change actions for each item before adding them to the ECO.',
    addButton_one: 'Add {{count}} Item to ECO',
    addButton_other: 'Add {{count}} Items to ECO',
    nothingToAdd: 'Nothing to add',
    nothingToAddDescription:
      'None of the selected items are in a state this change order can act on.',
    itemsAdded: 'Items Added',
    failedAddItemsChangeOrder: 'Failed to add items to the change order',
    noActionAvailable: 'No action available',
    describeChangesPlaceholder: 'Describe the changes...',
  },
  'zh-CN': {
    addedDescription_one: '已将 {{count}} 个对象添加到工程变更单。',
    addedDescription_other: '已将 {{count}} 个对象添加到工程变更单。',
    title: '向工程变更单添加 {{count}} 个对象',
    description: '在将对象添加到工程变更单之前，审阅每个对象的变更操作。',
    addButton_one: '将 {{count}} 个对象添加到工程变更单',
    addButton_other: '将 {{count}} 个对象添加到工程变更单',
    nothingToAdd: '没有可添加的对象',
    nothingToAddDescription: '所选对象均不处于此工程变更单可操作的状态。',
    itemsAdded: '已添加对象',
    failedAddItemsChangeOrder: '向工程变更单添加对象失败',
    noActionAvailable: '无可用操作',
    describeChangesPlaceholder: '描述变更...',
  },
} as const

export const batchAddToChangeOrderDialog_i18n_namespace = bundle(
  'changeOrders.batchAddToChangeOrderDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.batchAddToChangeOrderDialog': typeof messages.en
  }
}
