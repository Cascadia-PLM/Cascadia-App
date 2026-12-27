// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    specifyType: 'Please specify a relationship type',
    addFailed: 'Failed to add relationship',
    title: 'Add New Relationship Type',
    description:
      'Create a new relationship type and add the first related item',
    relationshipType: 'Relationship Type',
    selectOrCreate: 'Select or create a type...',
    customType: 'Custom Type...',
    customRelationshipType: 'Custom Relationship Type',
    customPlaceholder: 'Enter custom type name...',
    targetItemType: 'Target Item Type',
    searchItems: 'Search Items',
    searchPlaceholder: 'Search by item number or name...',
    noItems: 'No items found',
    relationshipDetails: 'Relationship Details',
    relationshipDetailsOptional: 'Relationship Details (Optional)',
    quantity: 'Quantity',
    required: ' (required)',
    bomQuantityHelp: 'A BOM line needs a decimal quantity, e.g. 4 or 2.5',
    quantityHelp: 'Quantity must be a decimal, e.g. 4 or 2.5',
    refDesignator: 'Ref Designator',
    findNumber: 'Find Number',
    addRelationship: 'Add Relationship',
  },
  'zh-CN': {
    specifyType: '请指定关系类型',
    addFailed: '添加关系失败',
    title: '添加新关系类型',
    description: '创建新的关系类型并添加第一个关联对象',
    relationshipType: '关系类型',
    selectOrCreate: '选择或创建类型...',
    customType: '自定义类型...',
    customRelationshipType: '自定义关系类型',
    customPlaceholder: '输入自定义类型名称...',
    targetItemType: '目标对象类型',
    searchItems: '搜索对象',
    searchPlaceholder: '按对象编号或名称搜索...',
    noItems: '未找到对象',
    relationshipDetails: '关系详情',
    relationshipDetailsOptional: '关系详情（可选）',
    quantity: '数量',
    required: '（必填）',
    bomQuantityHelp: '物料清单行需要填写数量（例如 4 或 2.5）',
    quantityHelp: '数量必须为数字（例如 4 或 2.5）',
    refDesignator: '元件位号',
    findNumber: '查找编号',
    addRelationship: '添加关系',
  },
} as const

export const newRelationshipTypeDialog_i18n_namespace = bundle(
  'items.newRelationshipTypeDialog',
  messages,
)

declare global {
  interface I18nResources {
    'items.newRelationshipTypeDialog': typeof messages.en
  }
}
