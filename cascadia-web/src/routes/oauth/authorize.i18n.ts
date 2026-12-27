// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    logoAlt: 'Cascadia PLM',
    missingRequest:
      'This address is missing the request it belongs to. Start again from the app.',
    cannotConnect: 'This app cannot be connected',
    takingYouBack: 'Taking you back to {{app}}…',
    checkingApp: 'Checking which app is asking…',
    readOnly: 'Read only',
    readOnlyDescription: 'Search and look things up. It cannot change anything.',
    readWrite: 'Read and make changes',
    readWriteDescription:
      'Also create and edit, within the permissions you already have.',
    connectQuestion: 'Connect {{app}} to Cascadia?',
    appDescription:
      '{{app}}, published by {{host}}, will act as you: {{user}}',
    whatItMayDo: 'What it may do',
    localWarning:
      'This hands access to a program running on this computer ({{host}}). Continue only if you just started connecting from {{app}} yourself.',
    sentBackTo: 'You will be sent back to {{host}}.',
    cancel: 'Cancel',
    connect: 'Connect',
    disconnectHint:
      'You can disconnect it at any time from your profile, under API Keys.',
  },
  'zh-CN': {
    logoAlt: 'Cascadia PLM',
    missingRequest: '此地址缺少对应的请求信息。请从应用重新发起连接。',
    cannotConnect: '无法连接此应用',
    takingYouBack: '正在返回 {{app}}…',
    checkingApp: '正在检查请求来源应用…',
    readOnly: '只读',
    readOnlyDescription: '可搜索和查看内容，但不能进行任何更改。',
    readWrite: '读取并允许更改',
    readWriteDescription: '在你已有的权限范围内创建和编辑内容。',
    connectQuestion: '将 {{app}} 连接到 Cascadia？',
    appDescription: '由 {{host}} 发布的 {{app}} 将以你的身份操作：{{user}}',
    whatItMayDo: '允许执行的操作',
    localWarning:
      '这会授权访问此计算机上运行的程序（{{host}}）。仅当你本人刚从 {{app}} 发起连接时才继续。',
    sentBackTo: '你将被送回 {{host}}。',
    cancel: '取消',
    connect: '连接',
    disconnectHint: '你可以随时在个人资料的 API 密钥中断开连接。',
  },
} as const

export const oauthAuthorize_i18n_namespace = bundle(
  'routes.oauthAuthorize',
  messages,
)

declare global {
  interface I18nResources {
    'routes.oauthAuthorize': typeof messages.en
  }
}
