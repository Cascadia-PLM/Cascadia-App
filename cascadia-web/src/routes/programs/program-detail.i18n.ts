// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    statusActive: 'Active',
    statusOnHold: 'On Hold',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    programUpdated: 'Program updated',
    programUpdatedDescription: '{{code}} has been updated successfully',
    failedToUpdateProgram: 'Failed to update program',
    deleteProgram: 'Delete Program',
    programDeleted: 'Program deleted',
    programDeletedDescription: '{{code}} has been deleted',
    failedToDeleteProgram: 'Failed to delete program',
    overview: 'Overview',
    team: 'Team',
    overviewDescription: 'Program details and metadata',
    programCode: 'Program Code',
    customer: 'Customer',
    contractNumber: 'Contract Number',
    startDate: 'Start Date',
    targetEndDate: 'Target End Date',
    programGraph: 'Program Graph',
    programGraphDescription:
      'Drill down from this program to its designs, their items, and everything connected to them',
    changeHistory: 'Change History',
    changeHistoryDescription:
      'Timeline of changes across all designs in this program',
    designsTitle: 'Designs',
    designCount_one: '{{count}} design in this program',
    designCount_other: '{{count}} designs in this program',
    addDesign: 'Add Design',
    noDesigns:
      'No designs in this program yet. Click "{{action}}" to create one.',
    customAttributes: 'Custom Attributes',
    noCustomAttributes: 'No custom attributes defined.',
    metadata: 'Metadata',
    created: 'Created',
    lastModified: 'Last Modified',
    programId: 'Program ID',
    yourRole: 'Your Role',
    designTypeEngineering: 'Engineering',
    designTypeLibrary: 'Library',
    designTypeFamily: 'Family',
    roleAdmin: 'Admin',
    roleLead: 'Lead',
    roleEngineer: 'Engineer',
    roleViewer: 'Viewer',
  },
  'zh-CN': {
    statusActive: '进行中',
    statusOnHold: '暂缓',
    statusCompleted: '已完成',
    statusCancelled: '已取消',
    programUpdated: '项目已更新',
    programUpdatedDescription: '{{code}} 已成功更新',
    failedToUpdateProgram: '更新项目失败',
    deleteProgram: '删除项目',
    programDeleted: '项目已删除',
    programDeletedDescription: '{{code}} 已被删除',
    failedToDeleteProgram: '删除项目失败',
    overview: '概览',
    team: '团队',
    overviewDescription: '项目详情和元数据',
    programCode: '项目编码',
    customer: '客户',
    contractNumber: '合同编号',
    startDate: '开始日期',
    targetEndDate: '目标结束日期',
    programGraph: '项目图谱',
    programGraphDescription:
      '从该项目向下查看其设计空间、其中的对象，以及与它们关联的所有内容',
    changeHistory: '变更历史',
    changeHistoryDescription: '该项目中所有设计空间的变更时间线',
    designsTitle: '设计空间',
    designCount_one: '该项目中有 {{count}} 个设计空间',
    designCount_other: '该项目中有 {{count}} 个设计空间',
    addDesign: '添加设计空间',
    noDesigns: '该项目中还没有设计空间。点击“{{action}}”创建一个。',
    customAttributes: '自定义属性',
    noCustomAttributes: '尚未定义自定义属性。',
    metadata: '元数据',
    created: '创建时间',
    lastModified: '最后修改',
    programId: '项目 ID',
    yourRole: '你的角色',
    designTypeEngineering: '工程',
    designTypeLibrary: '库',
    designTypeFamily: '族',
    roleAdmin: '管理员',
    roleLead: '负责人',
    roleEngineer: '工程师',
    roleViewer: '查看者',
  },
} as const

export type ProgramDetailMessageKey = keyof typeof messages.en

export const programDetail_i18n_namespace = bundle(
  'routes.programDetail',
  messages,
)

declare global {
  interface I18nResources {
    'routes.programDetail': typeof messages.en
  }
}
