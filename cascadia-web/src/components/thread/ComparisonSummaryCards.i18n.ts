// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    nodes: 'nodes',
    nodesWithFields: 'nodes ({{count}} fields)',
    unchangedCount: '{{count}} unchanged',
    domainRequirements: 'Requirements',
    domainEngineering: 'Engineering',
    domainManufacturing: 'Manufacturing',
    domainValidation: 'Validation',
    relationshipChanges: 'Relationship Changes',
    relationshipAdded: '{{count}} added',
    relationshipRemoved: '{{count}} removed',
    relationshipModified: '{{count}} modified',
    coverageChanges: 'Coverage Changes',
    mbomCoverage: 'MBOM Coverage',
    requirementsCoverage: 'Requirements Coverage',
    testCoverage: 'Test Coverage',
    noChanges: 'No changes detected between these versions.',
    identicalThread: 'The digital thread structure is identical.',
  },
  'zh-CN': {
    nodes: '节点',
    nodesWithFields: '节点（{{count}} 个字段）',
    unchangedCount: '{{count}} 个未更改',
    domainRequirements: '需求',
    domainEngineering: '工程',
    domainManufacturing: '制造',
    domainValidation: '验证',
    relationshipChanges: '关系变更',
    relationshipAdded: '新增 {{count}}',
    relationshipRemoved: '移除 {{count}}',
    relationshipModified: '修改 {{count}}',
    coverageChanges: '覆盖率变更',
    mbomCoverage: '制造物料清单覆盖率',
    requirementsCoverage: '需求覆盖率',
    testCoverage: '测试覆盖率',
    noChanges: '这些版本之间未检测到变更。',
    identicalThread: '数字主线结构完全相同。',
  },
} as const

export const comparisonSummaryCards_i18n_namespace = bundle(
  'thread.comparisonSummaryCards',
  messages,
)

declare global {
  interface I18nResources {
    'thread.comparisonSummaryCards': typeof messages.en
  }
}
