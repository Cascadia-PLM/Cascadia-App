// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    nameRequired: 'Name is required',
    codeRequired: 'Code is required',
    codeFormat: 'Code must be uppercase alphanumeric with hyphens',
    invalidProgram: 'Invalid program selection',
    invalidFamily: 'Invalid family selection',
    positiveInteger: 'Must be a positive integer',
    designName: 'Design Name',
    designNamePlaceholder: 'UAV Type 1 Configuration',
    designCode: 'Design Code',
    designCodeHelp: 'Unique identifier (uppercase, hyphens allowed)',
    familyHelp: 'A family groups related variant designs',
    selectType: 'Select type',
    program: 'Program',
    programHelp: 'Optional program association',
    programHelpRequired: 'A program in which you manage designs',
    selectProgram: 'Select program',
    noProgram: 'No Program',
    parentFamily: 'Parent Family',
    parentFamilyHelp: 'Optional: group this design under a family',
    loadingFamilies: 'Loading families...',
    selectFamily: 'Select family (optional)',
    noFamily: 'No Family',
    plannedQuantity: 'Planned Quantity',
    plannedQuantityHelp: 'Number of units planned',
    workflows: 'Change Order Workflows',
    workflowsHelp:
      'Choose the workflow used when a change order of each type is created for this design. Leave on Default to use the Change Order type setting.',
    ecoWorkflow: 'ECO workflow',
    ecnWorkflow: 'ECN workflow',
    mcoWorkflow: 'MCO workflow',
    deviationWorkflow: 'Deviation workflow',
    xcoWorkflow: 'XCO workflow',
    useDefault: 'Use default',
    descriptionPlaceholder: 'Design description...',
    updateDesign: 'Update Design',
    createDesign: 'Create Design',
  },
  'zh-CN': {
    nameRequired: '名称为必填项',
    codeRequired: '编码为必填项',
    codeFormat: '编码必须由大写字母、数字和连字符组成',
    invalidProgram: '无效的项目选择',
    invalidFamily: '无效的设计族选择',
    positiveInteger: '必须为正整数',
    designName: '设计空间名称',
    designNamePlaceholder: '机械臂 V1 配置',
    designCode: '设计空间编码',
    designCodeHelp: '唯一标识符（大写字母，可包含连字符）',
    familyHelp: '设计族用于组织相关的变体设计空间',
    selectType: '选择类型',
    program: '项目',
    programHelp: '可选的项目关联',
    programHelpRequired: '你负责管理设计空间的项目',
    selectProgram: '选择项目',
    noProgram: '无项目',
    parentFamily: '父设计族',
    parentFamilyHelp: '可选：将此设计空间归入某个设计族',
    loadingFamilies: '正在加载设计族...',
    selectFamily: '选择设计族（可选）',
    noFamily: '无设计族',
    plannedQuantity: '计划数量',
    plannedQuantityHelp: '计划单位数量',
    workflows: '工程变更单工作流',
    workflowsHelp:
      '选择为此设计空间创建各类型工程变更单时使用的工作流。保留为“默认”以使用工程变更单类型设置。',
    ecoWorkflow: 'ECO 工作流',
    ecnWorkflow: 'ECN 工作流',
    mcoWorkflow: 'MCO 工作流',
    deviationWorkflow: '偏差工作流',
    xcoWorkflow: 'XCO 工作流',
    useDefault: '使用默认',
    descriptionPlaceholder: '设计空间描述...',
    updateDesign: '更新设计空间',
    createDesign: '创建设计空间',
  },
} as const

export const designForm_i18n_namespace = bundle('designs.form', messages)

declare global {
  interface I18nResources {
    'designs.form': typeof messages.en
  }
}
