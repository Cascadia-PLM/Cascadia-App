// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    transitionProperties: 'Transition Properties',
    namePlaceholder: 'e.g., Submit, Approve, Release',
    descriptionPlaceholder: 'What happens during this transition?',
    requiredApprovals: 'Required approvals',
    requiredApprovalsHelp:
      'Minimum distinct approvals recorded at the source state before this transition can fire. Applies on top of any named approvers on that state. 0 means named approvers alone decide.',
    guards: 'Guards',
    addGuard: 'Add Guard',
    guardsHelp: 'Conditions that must be met before this transition can occur',
    newGuard: 'New Guard',
    guardNamePlaceholder: 'Guard name',
    guardTypeAria: 'Guard type',
    fieldValue: 'Field Value',
    userRole: 'User Role',
    fieldNamePlaceholder: 'Field name (e.g., description)',
    operatorAria: 'Operator',
    valueToCompare: 'Value to compare',
    rolesPlaceholder: 'Roles (comma-separated)',
    guardErrorMessagePlaceholder: 'Error message when guard fails',
    removeGuard: 'Remove Guard',
    addAction: 'Add Action',
    actionsHelp: 'Operations to perform during the transition',
    newAction: 'New Action',
    actionNamePlaceholder: 'Action name',
    actionTypeAria: 'Action type',
    sendNotification: 'Send Notification',
    updateField: 'Update Field',
    runAria: 'Run',
    beforeTransition: 'Before Transition',
    afterTransition: 'After Transition',
    notificationSettings: 'Notification Settings',
    templateLabel: 'Template:',
    workflowTransitionNotification: 'Workflow Transition Notification',
    recipients: 'Recipients',
    noRecipients: 'No recipients configured',
    recipientTypeAria: 'Recipient type',
    selectUser: 'Select user',
    selectRole: 'Select role',
    recipientNotice:
      'Recipients will only be notified if they have permission to view the item.',
    removeAction: 'Remove Action',
    approvals: 'Approvals',
    approvalsNote:
      "Approvals are enforced through state approvers: open the source state's properties and add the required approvers there. Every required approver must approve before the workflow can leave that state.",
    deleteTransition: 'Delete Transition',
  },
  'zh-CN': {
    transitionProperties: '转换属性',
    namePlaceholder: '例如：提交、审批、发布',
    descriptionPlaceholder: '此转换期间会发生什么？',
    requiredApprovals: '必需审批数',
    requiredApprovalsHelp:
      '此转换可触发前，源状态上必须记录的最少不同审批数。应用于该状态上所有指定审批人之上。0 表示仅由指定审批人决定。',
    guards: '校验条件',
    addGuard: '添加校验条件',
    guardsHelp: '此转换发生前必须满足的条件',
    newGuard: '新建校验条件',
    guardNamePlaceholder: '校验条件名称',
    guardTypeAria: '校验条件类型',
    fieldValue: '字段值',
    userRole: '用户角色',
    fieldNamePlaceholder: '字段名（例如 description）',
    operatorAria: '运算符',
    valueToCompare: '要比较的值',
    rolesPlaceholder: '角色（逗号分隔）',
    guardErrorMessagePlaceholder: '校验条件失败时的错误消息',
    removeGuard: '移除校验条件',
    addAction: '添加操作',
    actionsHelp: '转换期间要执行的操作',
    newAction: '新建操作',
    actionNamePlaceholder: '操作名称',
    actionTypeAria: '操作类型',
    sendNotification: '发送通知',
    updateField: '更新字段',
    runAria: '执行',
    beforeTransition: '转换前',
    afterTransition: '转换后',
    notificationSettings: '通知设置',
    templateLabel: '模板：',
    workflowTransitionNotification: '工作流转换通知',
    recipients: '收件人',
    noRecipients: '未配置收件人',
    recipientTypeAria: '收件人类型',
    selectUser: '选择用户',
    selectRole: '选择角色',
    recipientNotice: '仅当收件人有权查看该对象时才会通知他们。',
    removeAction: '移除操作',
    approvals: '审批',
    approvalsNote:
      '审批通过状态审批人强制执行：打开源状态的属性，并在其中添加所需的审批人。所有必需的审批人都必须批准后，工作流才能离开该状态。',
    deleteTransition: '删除转换',
  },
} as const

export const transitionPropertiesPanel_i18n_namespace = bundle(
  'components.lifecycles.transitionPropertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.transitionPropertiesPanel': typeof messages.en
  }
}
