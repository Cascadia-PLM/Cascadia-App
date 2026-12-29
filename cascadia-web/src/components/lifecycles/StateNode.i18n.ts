// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    initialState: 'Initial State',
    finalState: 'Final State',
    currentStateTitle: 'The state this item is in now',
    editState: 'Edit state',
    deleteState: 'Delete state',
  },
  'zh-CN': {
    initialState: '初始状态',
    finalState: '最终状态',
    currentStateTitle: '此对象当前所在状态',
    editState: '编辑状态',
    deleteState: '删除状态',
  },
} as const

export const stateNode_i18n_namespace = bundle(
  'components.lifecycles.stateNode',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.stateNode': typeof messages.en
  }
}
