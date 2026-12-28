// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    approvedMessage:
      'Approved: go ahead with {{subject}}, exactly as previewed.',
    cancelledMessage: 'Cancelled: do not go ahead with {{subject}}.',
    subjectNamed: '{{tool}} for "{{name}}"',
    subjectGeneric: 'the {{tool}} operation',
    title: 'Cascadia Chat',
    thinking: 'Thinking...',
    viewHistory: 'View history',
    newConversation: 'New conversation',
    conversationHistory: 'Conversation History',
    noConversations: 'No conversations yet',
    conversationAria: 'Conversation',
    howCanIHelp: 'How can I help you?',
    helpDescription:
      'Ask questions about your PLM data, find items, or get help with workflows.',
  },
  'zh-CN': {
    approvedMessage: '已批准：按预览内容继续执行{{subject}}。',
    cancelledMessage: '已取消：不要继续执行{{subject}}。',
    subjectNamed: '{{tool}}（针对“{{name}}”）',
    subjectGeneric: '{{tool}} 操作',
    title: 'Cascadia 聊天',
    thinking: '思考中...',
    viewHistory: '查看历史',
    newConversation: '新建对话',
    conversationHistory: '对话历史',
    noConversations: '尚无对话',
    conversationAria: '对话',
    howCanIHelp: '我能帮你做什么？',
    helpDescription:
      '你可以询问 PLM 数据相关问题、查找对象，或获取工作流程方面的帮助。',
  },
} as const

export const chatPanel_i18n_namespace = bundle('components.ai.panel', messages)

declare global {
  interface I18nResources {
    'components.ai.panel': typeof messages.en
  }
}
