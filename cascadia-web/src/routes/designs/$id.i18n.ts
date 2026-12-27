// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    archiveTitle: 'Archive Design',
    archiveDescription:
      'Are you sure you want to archive {{code}}? The design will no longer appear in lists but data will be preserved.',
    archive: 'Archive',
    archivedTitle: 'Design archived',
    archivedDescription: '{{code}} has been archived',
    archiveFailed: 'Failed to archive design',
    members: 'Members',
    items: 'Items',
    graph: 'Graph',
    history: 'History',
    changeOrders: 'Change Orders',
    baselines: 'Baselines',
    structure: 'Structure',
  },
  'zh-CN': {
    archiveTitle: '归档设计空间',
    archiveDescription:
      '确定要归档 {{code}} 吗？该设计空间将不再出现在列表中，但数据会被保留。',
    archive: '归档',
    archivedTitle: '设计空间已归档',
    archivedDescription: '{{code}} 已归档',
    archiveFailed: '归档设计空间失败',
    members: '成员',
    items: '对象',
    graph: '图谱',
    history: '历史',
    changeOrders: '工程变更单',
    baselines: '基线',
    structure: '结构',
  },
} as const

export const designDetail_i18n_namespace = bundle(
  'routes.designDetail',
  messages,
)

declare global {
  interface I18nResources {
    'routes.designDetail': typeof messages.en
  }
}
