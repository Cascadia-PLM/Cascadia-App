// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'State Properties',
    stateId: 'State ID',
    namePlaceholder: 'e.g., Eng Review, Quality Review',
    color: 'Color',
    instructions: 'Instructions',
    instructionsPlaceholder: 'Instructions for reviewers at this step...',
    stateType: 'State Type',
    finalState: 'Final State',
    completesWorkflow: '(completes workflow)',
    onCompletion: 'On Completion',
    chooseReleaseOrCancel: 'Choose release or cancel…',
    releaseOption: 'Release — merge branches, assign revisions',
    cancelOption: 'Cancel — archive branches without merging',
    finalKindRequired:
      'Required: choose what completing the workflow in this state does. It is never inferred from the state name.',
    loadingApprovers: 'Loading approvers...',
    eachRequiredApprover:
      'Each required approver must approve before the workflow can leave this state.',
    addApprover: 'Add Approver',
    approverType: 'Approver type',
    selectUser: 'Select user',
    selectRole: 'Select role',
    currentStateWarning: 'This is the current state. It cannot be removed.',
    gray: 'Gray',
    orange: 'Orange',
    cyan: 'Cyan',
    approvers: 'Approvers',
    noApproversConfigured: 'No approvers configured for this state',
    approver: 'Approver',
  },
  'zh-CN': {
    title: '状态属性',
    stateId: '状态 ID',
    namePlaceholder: '例如：工程评审、质量评审',
    color: '颜色',
    instructions: '说明',
    instructionsPlaceholder: '此步骤给评审人的说明...',
    stateType: '状态类型',
    finalState: '终态',
    completesWorkflow: '（完成工作流）',
    onCompletion: '完成时',
    chooseReleaseOrCancel: '选择发布或取消...',
    releaseOption: '发布——合并分支并分配修订',
    cancelOption: '取消——归档分支但不合并',
    finalKindRequired:
      '必填：选择在此状态完成工作流时的操作。它绝不会从状态名称推断。',
    loadingApprovers: '加载审批人中...',
    eachRequiredApprover: '每个必需审批人在工作流离开此状态前都必须批准。',
    addApprover: '添加审批人',
    approverType: '审批人类型',
    selectUser: '选择用户',
    selectRole: '选择角色',
    currentStateWarning: '这是当前状态，无法移除。',
    gray: '灰色',
    orange: '橙色',
    cyan: '青色',
    approvers: '审批人',
    noApproversConfigured: '此状态未配置审批人',
    approver: '审批人',
  },
} as const

export const instanceStatePropertiesPanel_i18n_namespace = bundle(
  'changeOrders.instanceStatePropertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.instanceStatePropertiesPanel': typeof messages.en
  }
}
