// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    useDefault: 'Use default',
    updatedTitle: 'Design updated',
    updatedDescription: 'Details have been saved',
    updateFailed: 'Failed to update design',
    ecoWorkflow: 'ECO workflow',
    ecnWorkflow: 'ECN workflow',
    mcoWorkflow: 'MCO workflow',
    deviationWorkflow: 'Deviation workflow',
    xcoWorkflow: 'XCO workflow',
    noProgram: 'No Program',
    noFamily: 'No Family',
    descriptionPlaceholder: 'Design description...',
    noDescription: 'No description',
    program: 'Program',
    noProgramLower: 'No program',
    plannedQuantity: 'Planned Quantity',
    units: 'units',
    notSet: 'Not set',
    parentFamily: 'Parent Family',
    noFamilyLower: 'No family',
    changeOrderWorkflows: 'Change Order Workflows',
    allDefault: 'Every change type uses its default workflow.',
    workflowHelp:
      'The workflow chosen here applies to new change orders for this design. Change orders that already contain its parts keep the workflow they started with. Leave a type on Default to use the Change Order type setting.',
    customAttributes: 'Custom Attributes',
    noAttributes: 'No custom attributes defined.',
  },
  'zh-CN': {
    useDefault: '使用默认',
    updatedTitle: '设计空间已更新',
    updatedDescription: '详情已保存',
    updateFailed: '更新设计空间失败',
    ecoWorkflow: 'ECO 工作流',
    ecnWorkflow: 'ECN 工作流',
    mcoWorkflow: 'MCO 工作流',
    deviationWorkflow: '偏差工作流',
    xcoWorkflow: 'XCO 工作流',
    noProgram: '无项目',
    noFamily: '无设计族',
    descriptionPlaceholder: '设计空间描述...',
    noDescription: '无描述',
    program: '项目',
    noProgramLower: '无项目',
    plannedQuantity: '计划数量',
    units: '单位',
    notSet: '未设置',
    parentFamily: '父设计族',
    noFamilyLower: '未归入设计族',
    changeOrderWorkflows: '工程变更单工作流',
    allDefault: '所有变更类型均使用其默认工作流。',
    workflowHelp:
      '此处选择的工作流适用于此设计空间的新工程变更单。已包含其零件的工程变更单会保留其最初使用的工作流。将类型保留为“默认”以使用工程变更单类型设置。',
    customAttributes: '自定义属性',
    noAttributes: '未定义自定义属性。',
  },
} as const

export const designDetailsSection_i18n_namespace = bundle(
  'designs.detailsSection',
  messages,
)

declare global {
  interface I18nResources {
    'designs.detailsSection': typeof messages.en
  }
}
