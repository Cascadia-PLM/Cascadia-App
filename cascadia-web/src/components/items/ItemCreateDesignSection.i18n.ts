// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    design: 'Design',
    selectDesign: 'Select a design...',
    targetBranch: 'Target Branch',
    selectBranch: 'Select branch...',
    mainBranch: 'Main branch (default)',
    branchRequired:
      'This design is under change control. New {{item}} must be created on an ECO or workspace branch.',
    branchOptional:
      'No branch selected - {{item}} will be created on the main branch. Select a workspace branch for private development work.',
    selectBranchError: 'Please select a branch to create this {{item}} on',
  },
  'zh-CN': {
    design: '设计空间',
    selectDesign: '选择设计空间...',
    targetBranch: '目标分支',
    selectBranch: '选择分支...',
    mainBranch: 'main 分支（默认）',
    branchRequired:
      '此设计空间处于变更控制下。新的{{item}}必须在工程变更单或工作区分支上创建。',
    branchOptional:
      '未选择分支 - {{item}}将创建在 main 分支上。如需私有开发，请选择工作区分支。',
    selectBranchError: '请选择要创建此{{item}}的分支',
  },
} as const

export const itemCreateDesignSection_i18n_namespace = bundle(
  'items.createDesignSection',
  messages,
)

declare global {
  interface I18nResources {
    'items.createDesignSection': typeof messages.en
  }
}
