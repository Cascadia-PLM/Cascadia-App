// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    dashboard: 'Dashboard',
    parts: 'Parts',
    partsDescription: 'Manage your parts library',
    designs: 'Designs',
    designsDescription: 'Engineering designs',
    programs: 'Programs',
    programsDescription: 'Program management',
    changeOrders: 'Change Orders',
    changeOrdersDescription: 'Engineering changes',
    new: 'New',
    recentParts: 'Recent Parts',
    recentPartsDescription: 'Latest created parts',
    viewAll: 'View All',
    noPartsYet: 'No parts yet',
    createFirstPart: 'Create First Part',
    changeOrdersOpened: 'Change Orders Opened',
    partsReleased: 'Parts Released',
    lastSevenDays: 'Last 7 days ({{total}} total)',
    changeOrdersSeries: 'Change Orders',
    partsReleasedSeries: 'Parts Released',
    partsByType: 'Parts by Type',
    partsByTypeDescription: 'Distribution of part types',
    noPartsData: 'No parts data available',
    totalParts: '{{total}} total parts',
    partsValue: '{{value}} parts',
    openTasksByPriority: 'Open Tasks by Priority',
    openTasksDescription: 'Task distribution by priority level',
    noOpenTasks: 'No open tasks',
    openTasks: '{{total}} open tasks',
    tasksSeries: 'Tasks',
  },
  'zh-CN': {
    dashboard: '仪表盘',
    parts: '零件',
    partsDescription: '管理你的零件库',
    designs: '设计空间',
    designsDescription: '工程设计',
    programs: '项目',
    programsDescription: '项目管理',
    changeOrders: '工程变更单',
    changeOrdersDescription: '工程变更',
    new: '新建',
    recentParts: '最近零件',
    recentPartsDescription: '最新创建的零件',
    viewAll: '查看全部',
    noPartsYet: '暂无零件',
    createFirstPart: '创建第一个零件',
    changeOrdersOpened: '新建工程变更单',
    partsReleased: '已发布零件',
    lastSevenDays: '最近 7 天（共 {{total}} 个）',
    changeOrdersSeries: '工程变更单',
    partsReleasedSeries: '已发布零件',
    partsByType: '按类型统计零件',
    partsByTypeDescription: '零件类型分布',
    noPartsData: '暂无零件数据',
    totalParts: '共 {{total}} 个零件',
    partsValue: '{{value}} 个零件',
    openTasksByPriority: '按优先级统计未完成任务',
    openTasksDescription: '任务按优先级分布',
    noOpenTasks: '暂无未完成任务',
    openTasks: '{{total}} 个未完成任务',
    tasksSeries: '任务',
  },
} as const

export const dashboard_i18n_namespace = bundle('routes.dashboard', messages)

declare global {
  interface I18nResources {
    'routes.dashboard': typeof messages.en
  }
}
