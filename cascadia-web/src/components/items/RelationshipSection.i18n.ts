// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    sourceRevised: 'this item revised since the link was affirmed',
    targetRevised: 'the target revised since the link was affirmed',
    removeTitle: 'Remove Relationship',
    removeDescription: 'Are you sure you want to remove this relationship?',
    removeFailed: 'Failed to remove relationship',
    findNumber: 'Find #',
    itemNumber: 'Item Number',
    filterItemNumber: 'Filter item number...',
    rev: 'Rev',
    filterName: 'Filter name...',
    state: 'State',
    qty: 'Qty',
    refDesignator: 'Ref Designator',
    filterRefDes: 'Filter ref des...',
    trace: 'Trace',
    affirmTitle:
      'Record that this claim still holds for the versions its ends now name',
    editRelationship: 'Edit relationship',
    removeRelationship: 'Remove relationship',
    relationships: 'Relationships',
    loading: 'Loading relationships...',
    newRelationshipType: 'New Relationship Type',
    noRelationshipsYet: 'No relationships yet',
    addFirst: 'Add First Relationship',
    affirmAll: 'Record that every suspect claim of this type still holds',
    emptyMessage: 'No relationships',
    emptyDescription: 'Add items to this relationship type',
  },
  'zh-CN': {
    sourceRevised: '此对象在上次确认链接后已修订',
    targetRevised: '目标对象在上次确认链接后已修订',
    removeTitle: '移除关系',
    removeDescription: '确定要移除此关系吗？',
    removeFailed: '移除关系失败',
    findNumber: '查找编号',
    itemNumber: '对象编号',
    filterItemNumber: '筛选对象编号...',
    rev: '修订',
    filterName: '筛选名称...',
    state: '状态',
    qty: '数量',
    refDesignator: '元件位号',
    filterRefDes: '筛选元件位号...',
    trace: '追溯',
    affirmTitle: '记录此声明对其当前两端版本仍然成立',
    editRelationship: '编辑关系',
    removeRelationship: '移除关系',
    relationships: '关系',
    loading: '正在加载关系...',
    newRelationshipType: '新建关系类型',
    noRelationshipsYet: '暂无关系',
    addFirst: '添加第一条关系',
    affirmAll: '记录此类型的全部可疑声明仍然成立',
    emptyMessage: '暂无关系',
    emptyDescription: '向此关系类型添加对象',
  },
} as const

export const relationshipSection_i18n_namespace = bundle(
  'items.relationshipSection',
  messages,
)

declare global {
  interface I18nResources {
    'items.relationshipSection': typeof messages.en
  }
}
