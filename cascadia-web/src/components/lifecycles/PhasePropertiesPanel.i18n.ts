// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    phaseProperties: 'Phase Properties',
    namePlaceholder: 'e.g., Prototype, Production',
    resetRevisionOnEntry: 'Reset revision on entry',
    resetRevisionHelp:
      'When items enter this phase, their revision starts over',
    deletePhase: 'Delete Phase',
  },
  'zh-CN': {
    phaseProperties: '阶段属性',
    namePlaceholder: '例如：原型、量产',
    resetRevisionOnEntry: '进入阶段时重置修订',
    resetRevisionHelp: '当对象进入此阶段时，其修订将重新开始',
    deletePhase: '删除阶段',
  },
} as const

export const phasePropertiesPanel_i18n_namespace = bundle(
  'components.lifecycles.phasePropertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.phasePropertiesPanel': typeof messages.en
  }
}
