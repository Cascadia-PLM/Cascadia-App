// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    validationNameRequired: 'Name is required',
    validationCodeRequired: 'Code is required',
    validationCodeFormat: 'Code must be uppercase alphanumeric with hyphens',
    programName: 'Program Name',
    programNamePlaceholder: 'F-35 Lightning II Program',
    programCode: 'Program Code',
    programCodeHelp: 'Unique identifier (uppercase, hyphens allowed)',
    programCodePlaceholder: 'F35-PROG',
    selectStatus: 'Select status',
    statusActive: 'Active',
    statusOnHold: 'On Hold',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    programDescriptionPlaceholder: 'Program description...',
    customer: 'Customer',
    customerPlaceholder: 'U.S. Department of Defense',
    contractNumber: 'Contract Number',
    contractNumberPlaceholder: 'FA8615-09-C-6000',
    startDate: 'Start Date',
    targetEndDate: 'Target End Date',
    branchProtection: 'Branch protection',
    branchProtectionHelp:
      'What main protects once a design in this program has released items. "Released items only" still protects everything in the structure beneath a released item.',
    branchProtectionHelpAdmin:
      'What main protects once a design in this program has released items. Changing it requires an administrator.',
    selectProtectionScope: 'Select protection scope',
    scopeDesign: 'Whole design (default) — any release protects all items',
    scopeReleasedItems:
      'Released items only — and everything beneath them in the structure; other drafts stay editable on main',
    updateProgram: 'Update Program',
    createProgram: 'Create Program',
  },
  'zh-CN': {
    validationNameRequired: '名称为必填项',
    validationCodeRequired: '编码为必填项',
    validationCodeFormat: '编码必须由大写字母、数字和连字符组成',
    programName: '项目名称',
    programNamePlaceholder: '清华大学机械臂项目',
    programCode: '项目编码',
    programCodeHelp: '唯一标识符（大写字母，可包含连字符）',
    programCodePlaceholder: 'THU-ARM',
    selectStatus: '选择状态',
    statusActive: '进行中',
    statusOnHold: '暂缓',
    statusCompleted: '已完成',
    statusCancelled: '已取消',
    programDescriptionPlaceholder: '项目描述...',
    customer: '客户',
    customerPlaceholder: '清华大学',
    contractNumber: '合同编号',
    contractNumberPlaceholder: 'THU-2026-024',
    startDate: '开始日期',
    targetEndDate: '目标结束日期',
    branchProtection: '分支保护',
    branchProtectionHelp:
      '当项目中的某个设计空间已有发布对象后，main 分支会受到何种保护。“仅已发布对象”仍会保护已发布对象下方结构中的所有内容。',
    branchProtectionHelpAdmin:
      '当项目中的某个设计空间已有发布对象后，main 分支会受到何种保护。修改此设置需要管理员权限。',
    selectProtectionScope: '选择保护范围',
    scopeDesign: '整个设计空间（默认）——任何发布都会保护所有对象',
    scopeReleasedItems:
      '仅已发布对象——以及结构下位于其下方的所有内容；其他草稿仍可在 main 上编辑',
    updateProgram: '更新项目',
    createProgram: '创建项目',
  },
} as const

export const programForm_i18n_namespace = bundle('programs.form', messages)

declare global {
  interface I18nResources {
    'programs.form': typeof messages.en
  }
}
