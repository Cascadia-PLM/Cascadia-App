// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    typePart: 'Part',
    typeRequirement: 'Requirement',
    typeDocument: 'Document',
    typeTestCase: 'TestCase',
    selectItem: 'Select {{itemNumber}}',
    filterByItemNumber: 'Filter by item number...',
    domain: 'Domain',
    severity: 'Severity',
    impactPath: 'Impact Path',
    reason: 'Reason',
    requiredAction: 'Required Action',
    selectAllItems: 'Select all items',
    selectedOfItems: '{{selected}} of {{total}} selected',
    itemCount: '{{count}} items',
    emptyMessage: 'No impacted items found',
    emptyDescription: 'This change does not appear to impact any other items',
  },
  'zh-CN': {
    typePart: '零件',
    typeRequirement: '需求',
    typeDocument: '文档',
    typeTestCase: '测试用例',
    selectItem: '选择 {{itemNumber}}',
    filterByItemNumber: '按对象编号筛选...',
    domain: '领域',
    severity: '严重程度',
    impactPath: '影响路径',
    reason: '原因',
    requiredAction: '所需操作',
    selectAllItems: '选择所有对象',
    selectedOfItems: '已选 {{selected}} / {{total}}',
    itemCount: '{{count}} 个对象',
    emptyMessage: '未找到受影响对象',
    emptyDescription: '此变更似乎不会影响任何其他对象',
  },
} as const

export const impactResultsTable_i18n_namespace = bundle(
  'impact.impactResultsTable',
  messages,
)

declare global {
  interface I18nResources {
    'impact.impactResultsTable': typeof messages.en
  }
}
