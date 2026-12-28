// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Transition Properties',
    namePlaceholder: 'e.g., Submit for Review',
    descriptionPlaceholder: 'What happens when this transition is taken?',
    requiredApprovals: 'Minimum approvals to leave source state',
    requiredApprovalsHelp:
      '0 disables the count gate. Named approvers on the source state are checked in addition, and each must approve before the workflow can move on.',
    adHocInfo:
      'Ad-hoc transitions cannot carry guards or actions. Approvals are enforced through the minimum above and the approvers configured on the source state.',
    deleteTransition: 'Delete Transition',
  },
  'zh-CN': {
    title: '转换属性',
    namePlaceholder: '例如：提交评审',
    descriptionPlaceholder: '采用此转换时会发生什么？',
    requiredApprovals: '离开源状态所需的最少审批数',
    requiredApprovalsHelp:
      '0 表示禁用数量门槛。源状态上指定的审批人仍会额外检查，且每人必须在工作流继续前批准。',
    adHocInfo:
      '实例级自定义转换不能携带校验条件或操作。审批通过上方的最少审批数以及源状态上配置的审批人强制执行。',
    deleteTransition: '删除转换',
  },
} as const

export const instanceTransitionPropertiesPanel_i18n_namespace = bundle(
  'changeOrders.instanceTransitionPropertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.instanceTransitionPropertiesPanel': typeof messages.en
  }
}
