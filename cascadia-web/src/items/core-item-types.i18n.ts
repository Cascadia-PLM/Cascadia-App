// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { CORE_ITEM_TYPE_I18N_NAMESPACE } from '@cascadia/commons/items/item-type-definitions'
import type { CORE_ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import { bundle } from '@/i18n/bundle'

type CoreItemTypeKey = keyof typeof CORE_ITEM_TYPE_DEFINITIONS

const messages = {
  en: {
    Part: 'Part',
    Part_plural: 'Parts',
    Document: 'Document',
    Document_plural: 'Documents',
    Task: 'Task',
    Task_plural: 'Tasks',
    ChangeOrder: 'Change Order',
    ChangeOrder_plural: 'Change Orders',
    Issue: 'Issue',
    Issue_plural: 'Issues',
    Software: 'Software',
  } as const,
  'zh-CN': {
    Part: '零件',
    Document: '文档',
    Task: '任务',
    ChangeOrder: '工程变更单',
    Issue: '问题',
    Software: '软件',
  } as const,
} as const

type MissingKey = Exclude<CoreItemTypeKey, keyof typeof messages.en>
const _KeysComplete: MissingKey extends never ? true : never = true
void _KeysComplete

bundle(CORE_ITEM_TYPE_I18N_NAMESPACE, messages)

declare global {
  interface I18nResources {
    'items.coreTypes': typeof messages.en
  }
}
