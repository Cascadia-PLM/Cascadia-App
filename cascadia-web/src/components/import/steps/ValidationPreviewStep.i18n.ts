// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    heading: 'Review validation results',
    subheading:
      'Fix any errors before importing, or proceed with valid rows only',
    totalRows: 'Total Rows',
    valid: 'Valid',
    invalid: 'Invalid',
    bomStructureDetected: 'BOM Structure Detected',
    format: 'Format:',
    formatLevelBased: 'Level-based (indented)',
    formatParentChild: 'Parent-child references',
    bomRelationshipsCreated_one:
      '{{count}} parent-child relationship will be created',
    bomRelationshipsCreated_other:
      '{{count}} parent-child relationships will be created',
    bomWithExistingParents_one: '({{count}} with existing parent)',
    bomWithExistingParents_other: '({{count}} with existing parents)',
    bomStructureErrors: 'BOM Structure Errors',
    bomWarnings: 'BOM Warnings',
    rowsHaveErrors_one: '{{count}} row has errors',
    rowsHaveErrors_other: '{{count}} rows have errors',
    commonIssues: 'Common issues:',
    fieldErrors_one: '{{field}}: {{count}} error',
    fieldErrors_other: '{{field}}: {{count}} errors',
    show: 'Show:',
    allFilter: 'All ({{count}})',
    validFilter: 'Valid ({{count}})',
    invalidFilter: 'Invalid ({{count}})',
    row: 'Row',
    issues: 'Issues',
    errorBadge: 'Error',
    showingFirst:
      'Showing the first {{shown}} of {{total}} rows. Every row is checked; filter by status to see the rows that need fixing.',
    showingRows: 'Showing {{shown}} of {{total}} rows',
    willImport:
      'Will import {{valid}} valid {{itemType}}, skip {{invalid}} invalid',
  },
  'zh-CN': {
    heading: '检查验证结果',
    subheading: '导入前请修复所有错误，或仅导入有效行',
    totalRows: '总行数',
    valid: '有效',
    invalid: '无效',
    bomStructureDetected: '检测到物料清单结构',
    format: '格式：',
    formatLevelBased: '层级式（缩进）',
    formatParentChild: '父子引用',
    bomRelationshipsCreated_one: '将创建 {{count}} 条父子关系',
    bomRelationshipsCreated_other: '将创建 {{count}} 条父子关系',
    bomWithExistingParents_one: '（{{count}} 个含现有父项）',
    bomWithExistingParents_other: '（{{count}} 个含现有父项）',
    bomStructureErrors: '物料清单结构错误',
    bomWarnings: '物料清单警告',
    rowsHaveErrors_one: '{{count}} 行有错误',
    rowsHaveErrors_other: '{{count}} 行有错误',
    commonIssues: '常见问题：',
    fieldErrors_one: '{{field}}：{{count}} 个错误',
    fieldErrors_other: '{{field}}：{{count}} 个错误',
    show: '显示：',
    allFilter: '全部（{{count}}）',
    validFilter: '有效（{{count}}）',
    invalidFilter: '无效（{{count}}）',
    row: '行',
    issues: '问题',
    errorBadge: '错误',
    showingFirst:
      '显示前 {{shown}} 行，共 {{total}} 行。所有行均已检查；可按状态筛选需要修复的行。',
    showingRows: '显示 {{shown}} 行，共 {{total}} 行',
    willImport:
      '将导入 {{valid}} 个有效的{{itemType}}，跳过 {{invalid}} 个无效项',
  },
} as const

export const validationPreviewStep_i18n_namespace = bundle(
  'import.validationPreviewStep',
  messages,
)

declare global {
  interface I18nResources {
    'import.validationPreviewStep': typeof messages.en
  }
}
