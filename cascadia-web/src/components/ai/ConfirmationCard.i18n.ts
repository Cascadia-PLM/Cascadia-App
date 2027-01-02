// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    expiredMessage:
      'This confirmation expired and nothing was changed. Ask again to get a fresh one.',
    confirmAction: 'Confirm Action',
    typeLabel: 'Type:',
    nameLabel: 'Name:',
    designLabel: 'Design:',
    changeOrderLabel: 'Change order:',
    actionTransition: 'Transition',
    actionRelationship: 'Add Relationship',
  },
  'zh-CN': {
    expiredMessage: '此确认已过期，未做任何更改。请再次请求以获取新的确认。',
    confirmAction: '确认操作',
    typeLabel: '类型：',
    nameLabel: '名称：',
    designLabel: '设计空间：',
    changeOrderLabel: '工程变更单：',
    actionTransition: '转换',
    actionRelationship: '添加关系',
  },
} as const

export const confirmationCard_i18n_namespace = bundle(
  'components.ai.confirmationCard',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.confirmationCard': typeof messages.en
  }
}
