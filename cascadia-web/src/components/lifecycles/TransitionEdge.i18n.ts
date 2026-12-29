// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    dragToReposition: 'Drag to reposition • Double-click to reset',
    transitionFallback: 'Transition',
    guardCount: '{{count}} guard(s)',
    actionCount: '{{count}} action(s)',
    customPosition: 'Custom position (double-click label to reset)',
    editTransition: 'Edit transition',
  },
  'zh-CN': {
    dragToReposition: '拖动以调整位置 • 双击以重置',
    transitionFallback: '转换',
    guardCount: '{{count}} 个校验条件',
    actionCount: '{{count}} 个操作',
    customPosition: '自定义位置（双击标签以重置）',
    editTransition: '编辑转换',
  },
} as const

export const transitionEdge_i18n_namespace = bundle(
  'components.lifecycles.transitionEdge',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.transitionEdge': typeof messages.en
  }
}
