// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    customer: 'Customer',
    startDate: 'Start Date',
    targetEnd: 'Target End',
    filterPlaceholder: 'Filter...',
    statusActive: 'Active',
    statusOnHold: 'On Hold',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    openMenu: 'Open menu',
    viewDetails: 'View details',
    noProgramsFound: 'No programs found',
    noProgramsDescription: 'Create your first program to get started',
  },
  'zh-CN': {
    customer: '客户',
    startDate: '开始日期',
    targetEnd: '目标结束',
    filterPlaceholder: '筛选...',
    statusActive: '进行中',
    statusOnHold: '暂缓',
    statusCompleted: '已完成',
    statusCancelled: '已取消',
    openMenu: '打开菜单',
    viewDetails: '查看详情',
    noProgramsFound: '未找到项目',
    noProgramsDescription: '创建你的第一个项目以开始使用',
  },
} as const

export type ProgramTableMessageKey = keyof typeof messages.en

export const programTable_i18n_namespace = bundle('programs.table', messages)

declare global {
  interface I18nResources {
    'programs.table': typeof messages.en
  }
}
