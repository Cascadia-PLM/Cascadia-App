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
    title: 'Designs',
    subtitle: 'Manage your design configurations, families, and libraries',
    createDesign: 'Create Design',
    total: 'Total',
    families: 'Families',
    programDesigns: '{{program}} Designs',
    allDesigns: 'All Designs',
    programFallback: 'Program',
    designsInProgram_one: '{{count}} design in this program',
    designsInProgram_other: '{{count}} designs in this program',
    designsInSystem_one: '{{count}} design in the system',
    designsInSystem_other: '{{count}} designs in the system',
  },
  'zh-CN': {
    archiveTitle: '归档设计空间',
    archiveDescription:
      '确定要归档 {{code}} 吗？该设计空间将不再出现在列表中，但数据会被保留。',
    archive: '归档',
    archivedTitle: '设计空间已归档',
    archivedDescription: '{{code}} 已归档',
    archiveFailed: '归档设计空间失败',
    title: '设计空间',
    subtitle: '管理设计空间、设计族和设计库',
    createDesign: '创建设计空间',
    total: '总数',
    families: '设计族',
    programDesigns: '{{program}} 设计空间',
    allDesigns: '全部设计空间',
    programFallback: '项目',
    designsInProgram_one: '此项目中有 {{count}} 个设计空间',
    designsInProgram_other: '此项目中有 {{count}} 个设计空间',
    designsInSystem_one: '系统中共有 {{count}} 个设计空间',
    designsInSystem_other: '系统中共有 {{count}} 个设计空间',
  },
} as const

export const designsList_i18n_namespace = bundle('routes.designs', messages)

declare global {
  interface I18nResources {
    'routes.designs': typeof messages.en
  }
}
