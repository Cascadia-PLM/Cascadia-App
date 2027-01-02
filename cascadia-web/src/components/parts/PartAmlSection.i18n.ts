// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    manufacturerMpnRequired: 'Manufacturer and MPN are required',
    supplierRequired: 'Supplier is required for purchased parts',
    sourceAdded: 'Source added',
    sourceAddedDescription: '{{manufacturer}} {{mpn}} added to the AML',
    sourceRemoved: 'Source removed',
    sourceRemovedDescription: '{{manufacturer}} {{mpn}} removed from the AML',
    approvedSources: 'Approved Sources',
    approvedSourcesDescription:
      'Manufacturer parts approved to satisfy this part (AML)',
    addSource: 'Add Source',
    loading: 'Loading sources…',
    noApprovedSources:
      'No approved sources yet. Purchased parts should list at least one manufacturer part.',
    manufacturer: 'Manufacturer',
    supplier: 'Supplier',
    mpn: 'MPN',
    preferred: 'Preferred source',
    makePreferred: 'Make preferred',
    qualificationStatus: 'Qualification status',
    proposed: 'Proposed',
    approved: 'Approved',
    obsolete: 'Obsolete',
    removeFromAml: 'Remove from AML',
    addTitle: 'Add Approved Source',
    addDescription:
      'Identify the manufacturer part that satisfies this part. If a record with the same manufacturer and MPN already exists it is reused.',
    manufacturerLabel: 'Manufacturer *',
    supplierLabel: 'Supplier',
    supplierRequiredMark: ' *',
    mpnLabel: 'MPN *',
    datasheetUrl: 'Datasheet URL',
  },
  'zh-CN': {
    manufacturerMpnRequired: '制造商和 MPN 为必填项',
    supplierRequired: '采购零件必须提供供应商',
    sourceAdded: '来源已添加',
    sourceAddedDescription: '{{manufacturer}} {{mpn}} 已添加到 AML',
    sourceRemoved: '来源已移除',
    sourceRemovedDescription: '{{manufacturer}} {{mpn}} 已从 AML 移除',
    approvedSources: '批准的来源',
    approvedSourcesDescription: '批准用于满足此零件的制造商零件（AML）',
    addSource: '添加来源',
    loading: '加载来源中...',
    noApprovedSources: '暂无批准的来源。采购零件应至少列出一个制造商零件。',
    manufacturer: '制造商',
    supplier: '供应商',
    mpn: 'MPN',
    preferred: '首选来源',
    makePreferred: '设为首选',
    qualificationStatus: '认证状态',
    proposed: '提议中',
    approved: '已批准',
    obsolete: '已废弃',
    removeFromAml: '从 AML 移除',
    addTitle: '添加批准的来源',
    addDescription:
      '标识满足此零件的制造商零件。如果具有相同制造商和 MPN 的记录已存在，则会复用。',
    manufacturerLabel: '制造商 *',
    supplierLabel: '供应商',
    supplierRequiredMark: ' *',
    mpnLabel: 'MPN *',
    datasheetUrl: '数据手册 URL',
  },
} as const

export const partAmlSection_i18n_namespace = bundle(
  'parts.amlSection',
  messages,
)

declare global {
  interface I18nResources {
    'parts.amlSection': typeof messages.en
  }
}
