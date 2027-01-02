// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    transitionSuccessTitle: 'Workflow Transition Complete',
    transitionSuccessMessage:
      '{{itemNumber}} has been transitioned to {{state}}',
    transitionFailed: 'Transition failed',
    transitionErrorTitle: 'Failed to complete workflow transition',
    noActionsGuards: 'No workflow actions available (guards not satisfied)',
  },
  'zh-CN': {
    transitionSuccessTitle: '工作流转换完成',
    transitionSuccessMessage: '{{itemNumber}} 已转换到 {{state}}',
    transitionFailed: '转换失败',
    transitionErrorTitle: '完成工作流转换失败',
    noActionsGuards: '没有可用的工作流操作（校验条件未满足）',
  },
} as const

export const transitionActions_i18n_namespace = bundle(
  'components.lifecycles.transitionActions',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.transitionActions': typeof messages.en
  }
}
