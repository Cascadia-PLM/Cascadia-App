// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { CORE_ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import { bundle } from '@/i18n/bundle'

const names = {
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
    Part_plural: '零件',
    Document: '文档',
    Document_plural: '文档',
    Task: '任务',
    Task_plural: '任务',
    ChangeOrder: '工程变更单',
    ChangeOrder_plural: '工程变更单',
    Issue: '问题',
    Issue_plural: '问题',
    Software: '软件',
  } as const,
} as const

bundle('items.coreTypes', names)

const descriptions = {
  en: {
    Part: 'A physical or logical component in the product structure',
    Document: 'A version-controlled container for engineering documents',
    Task: 'A unit of work tracked to completion',
    ChangeOrder:
      'An engineering change order that controls changes to released items',
    Issue: 'A problem or defect tracked to resolution',
    Software: 'A firmware or software configuration item with managed source',
  } as const,
  'zh-CN': {
    Part: '产品结构中的物理或逻辑组件',
    Document: '受版本控制的工程文档容器',
    Task: '跟踪至完成的工作任务',
    ChangeOrder: '用于控制已发布对象变更的工程变更单',
    Issue: '跟踪至关闭的问题或缺陷',
    Software: '源码受版本管理的固件或软件配置项',
  } as const,
} as const

bundle('items.coreTypes.description', descriptions)

type CoreItemTypeKey = keyof typeof CORE_ITEM_TYPE_DEFINITIONS

// Core's item types are a closed set: each namespace must cover every key.
type MissingNameKey = Exclude<CoreItemTypeKey, keyof typeof names.en>
const _NamesComplete: MissingNameKey extends never ? true : never = true
void _NamesComplete

type MissingDescriptionKey = Exclude<
  CoreItemTypeKey,
  keyof typeof descriptions.en
>
const _DescriptionsComplete: MissingDescriptionKey extends never
  ? true
  : never = true
void _DescriptionsComplete

declare global {
  interface I18nResources {
    'items.coreTypes': typeof names.en
    'items.coreTypes.description': typeof descriptions.en
  }
}
