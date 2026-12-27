// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    design: 'Design',
    designHelp: 'The design this part belongs to',
    targetBranch: 'Target Branch',
    branchRequiredError: 'Please select a branch to create this part on',
    branchRequiredHelp:
      'Select a change-order or workspace branch for the new part',
    branchOptionalHelp:
      'Optional: Create on a workspace branch for private development',
    selectBranch: 'Select branch...',
    mainBranchDefault: 'Main branch (default)',
    branchRequiredNotice:
      'This design is under change control. New parts must be created on an ECO or workspace branch.',
    branchOptionalNotice:
      'No branch selected - part will be created on the main branch. Select a workspace branch for private development work.',
    namePlaceholder: 'Widget Assembly',
    descriptionPlaceholder: 'Detailed description of the part...',
    selectOption: 'Select option',
    manufacture: 'Manufacture',
    purchase: 'Purchase',
    software: 'Software',
    phantom: 'Phantom',
    tracking: 'Tracking',
    notTracked: 'Not tracked',
    lotTracked: 'Lot tracked',
    serialTracked: 'Serial tracked',
    material: 'Material',
    materialPlaceholder: 'Steel, Aluminum, etc.',
    weight: 'Weight',
    cost: 'Cost',
    leadTime: 'Lead Time (days)',
    updatePart: 'Update Part',
    createPart: 'Create Part',
  },
  'zh-CN': {
    design: '设计空间',
    designHelp: '此零件所属的设计空间',
    targetBranch: '目标分支',
    branchRequiredError: '请选择要在此分支上创建的零件',
    branchRequiredHelp: '为新零件选择工程变更单或工作区分支',
    branchOptionalHelp: '可选：在工作区分支上创建以进行私有开发',
    selectBranch: '选择分支...',
    mainBranchDefault: 'main 分支（默认）',
    branchRequiredNotice:
      '此设计空间处于变更控制下。新零件必须在工程变更单或工作区分支上创建。',
    branchOptionalNotice:
      '未选择分支 - 零件将创建在 main 分支上。如需私有开发，请选择工作区分支。',
    namePlaceholder: '小部件装配',
    descriptionPlaceholder: '零件的详细描述...',
    selectOption: '选择选项',
    manufacture: '自制',
    purchase: '采购',
    software: '软件',
    phantom: '虚拟件',
    tracking: '追踪',
    notTracked: '不追踪',
    lotTracked: '批次追踪',
    serialTracked: '序列号追踪',
    material: '材料',
    materialPlaceholder: '钢、铝等',
    weight: '重量',
    cost: '成本',
    leadTime: '提前期（天）',
    updatePart: '更新零件',
    createPart: '创建零件',
  },
} as const

export const partForm_i18n_namespace = bundle('parts.form', messages)

declare global {
  interface I18nResources {
    'parts.form': typeof messages.en
  }
}
