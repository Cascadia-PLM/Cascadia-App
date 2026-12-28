// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadingApprovals: 'Loading approvals...',
    noApprovalInfo: 'No approval information available',
    description: 'Review and submit approvals for each workflow state',
    noRequirements: 'No approval requirements configured for this workflow',
    completed: 'Completed',
    upcoming: 'Upcoming',
    requiredProgress: '{{approved}}/{{required}} required',
    requiredApprovals: 'Required Approvals',
    optionalApprovals: 'Optional Approvals',
    alreadyVoted: 'You have already voted:',
    votedApproved: 'Approved by {{name}} on {{date}}',
    votedRejected: 'Rejected by {{name}} on {{date}}',
    votedApprovedNoDate: 'Approved by {{name}}',
    votedRejectedNoDate: 'Rejected by {{name}}',
    pending: 'Pending',
    voteApproved: 'Approved',
    voteRejected: 'Rejected',
    approvals: 'Approvals',
    noApproversConfigured: 'No approvers configured for this state',
    submitApproval: 'Submit Approval',
  },
  'zh-CN': {
    loadingApprovals: '正在加载审批...',
    noApprovalInfo: '暂无审批信息',
    description: '审阅并提交各工作流状态的审批',
    noRequirements: '此工作流未配置审批要求',
    completed: '已完成',
    upcoming: '即将到来',
    requiredProgress: '已满足 {{approved}}/{{required}}',
    requiredApprovals: '必需审批',
    optionalApprovals: '可选审批',
    alreadyVoted: '你已投票：',
    votedApproved: '由 {{name}} 于 {{date}} 批准',
    votedRejected: '由 {{name}} 于 {{date}} 驳回',
    votedApprovedNoDate: '由 {{name}} 批准',
    votedRejectedNoDate: '由 {{name}} 驳回',
    pending: '待处理',
    voteApproved: '已批准',
    voteRejected: '已驳回',
    approvals: '审批',
    noApproversConfigured: '此状态未配置审批人',
    submitApproval: '提交审批',
  },
} as const

export const approvalStatusPanel_i18n_namespace = bundle(
  'changeOrders.approvalStatusPanel',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.approvalStatusPanel': typeof messages.en
  }
}
