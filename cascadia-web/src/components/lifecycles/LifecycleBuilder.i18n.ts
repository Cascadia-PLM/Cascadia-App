// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    defaultTransitionName: 'Transition',
    newTransition: 'New Transition',
    newState: 'New State',
    phaseName: 'Phase {{number}}',
    addState: 'Add State',
    addPhase: 'Add Phase',
    autoLayout: 'Auto Layout',
    infoStates_one: '{{count}} state',
    infoStates_other: '{{count}} states',
    infoTransitions_one: '{{count}} transition',
    infoTransitions_other: '{{count}} transitions',
    infoPhases_one: '{{count}} phase',
    infoPhases_other: '{{count}} phases',
  },
  'zh-CN': {
    defaultTransitionName: '转换',
    newTransition: '新建转换',
    newState: '新建状态',
    phaseName: '阶段 {{number}}',
    addState: '添加状态',
    addPhase: '添加阶段',
    autoLayout: '自动布局',
    infoStates_one: '{{count}} 个状态',
    infoStates_other: '{{count}} 个状态',
    infoTransitions_one: '{{count}} 个转换',
    infoTransitions_other: '{{count}} 个转换',
    infoPhases_one: '{{count}} 个阶段',
    infoPhases_other: '{{count}} 个阶段',
  },
} as const

export const lifecycleBuilder_i18n_namespace = bundle(
  'components.lifecycles.lifecycleBuilder',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.lifecycleBuilder': typeof messages.en
  }
}
