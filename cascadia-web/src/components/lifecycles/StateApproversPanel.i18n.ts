// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    approvers: 'Approvers',
    approverTypeAria: 'Approver type',
    approverAria: 'Approver',
    selectRole: 'Select role...',
    selectUser: 'Select user...',
    noApprovers:
      'No approvers configured. Anyone can transition from this state.',
  },
  'zh-CN': {
    approvers: '审批人',
    approverTypeAria: '审批人类型',
    approverAria: '审批人',
    selectRole: '选择角色...',
    selectUser: '选择用户...',
    noApprovers: '未配置审批人。任何人都可以从该状态转换。',
  },
} as const

export const stateApproversPanel_i18n_namespace = bundle(
  'components.lifecycles.stateApproversPanel',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.stateApproversPanel': typeof messages.en
  }
}
