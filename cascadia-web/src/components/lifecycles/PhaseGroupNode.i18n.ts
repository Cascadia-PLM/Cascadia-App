// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    resetsRevisionOnEntry: 'Resets revision on entry',
    editPhase: 'Edit phase',
    deletePhase: 'Delete phase',
  },
  'zh-CN': {
    resetsRevisionOnEntry: '进入阶段时重置修订',
    editPhase: '编辑阶段',
    deletePhase: '删除阶段',
  },
} as const

export const phaseGroupNode_i18n_namespace = bundle(
  'components.lifecycles.phaseGroupNode',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.phaseGroupNode': typeof messages.en
  }
}
