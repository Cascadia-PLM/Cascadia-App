// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Programs',
    subtitle: 'Manage your programs and their products',
    createProgram: 'Create Program',
    totalPrograms: 'Total Programs',
    statusActive: 'Active',
    statusOnHold: 'On Hold',
    statusCompleted: 'Completed',
    allPrograms: 'All Programs',
    programCount_one: '{{count}} program in the system',
    programCount_other: '{{count}} programs in the system',
    deleteProgram: 'Delete Program',
    programDeleted: 'Program deleted',
    programDeletedDescription: '{{code}} has been deleted',
    failedToDeleteProgram: 'Failed to delete program',
  },
  'zh-CN': {
    title: '项目',
    subtitle: '管理项目和项目下的产品',
    createProgram: '创建项目',
    totalPrograms: '项目总数',
    statusActive: '进行中',
    statusOnHold: '暂缓',
    statusCompleted: '已完成',
    allPrograms: '全部项目',
    programCount_one: '系统中已有 {{count}} 个项目',
    programCount_other: '系统中已有 {{count}} 个项目',
    deleteProgram: '删除项目',
    programDeleted: '项目已删除',
    programDeletedDescription: '{{code}} 已被删除',
    failedToDeleteProgram: '删除项目失败',
  },
} as const

export const programsList_i18n_namespace = bundle('routes.programs', messages)

declare global {
  interface I18nResources {
    'routes.programs': typeof messages.en
  }
}
