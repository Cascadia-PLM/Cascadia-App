// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    approvalSubmitted: 'Approval submitted',
    rejectionSubmitted: 'Rejection submitted',
    approvalRecorded: 'Your approval has been recorded',
    rejectionRecorded: 'Your rejection has been recorded',
    submitFailed: 'Failed to submit approval',
    description:
      'Review and submit your approval decision for this workflow state.',
    approveAs: 'Approve as',
    selectHowApprove: 'Select how to approve',
    yourself: 'Yourself',
    roleSuffix: '{{name}} (Role)',
    approvingAs: 'Approving as:',
    commentsOptional: 'Comments (optional)',
    commentsPlaceholder: 'Add any notes about your decision...',
    reject: 'Reject',
    approve: 'Approve',
    submitApproval: 'Submit Approval',
  },
  'zh-CN': {
    approvalSubmitted: '已提交审批',
    rejectionSubmitted: '已提交驳回',
    approvalRecorded: '你的批准已记录',
    rejectionRecorded: '你的驳回已记录',
    submitFailed: '提交审批失败',
    description: '审阅并提交你对此工作流状态的审批决定。',
    approveAs: '批准身份',
    selectHowApprove: '选择批准方式',
    yourself: '本人',
    roleSuffix: '{{name}}（角色）',
    approvingAs: '批准身份：',
    commentsOptional: '评论（可选）',
    commentsPlaceholder: '添加关于此决定的备注...',
    reject: '驳回',
    approve: '批准',
    submitApproval: '提交审批',
  },
} as const

export const approvalDialog_i18n_namespace = bundle(
  'changeOrders.approvalDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.approvalDialog': typeof messages.en
  }
}
