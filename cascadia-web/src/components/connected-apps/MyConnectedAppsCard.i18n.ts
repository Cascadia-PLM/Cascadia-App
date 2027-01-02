// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Connected apps',
    description:
      'Apps that signed in as you, with no key to copy. They reach Cascadia through its MCP endpoint and can never do more than you can.',
    claudeInstruction:
      'In Claude, add a custom connector with this address, then sign in when it asks:',
    claudeCodeInstruction: 'In Claude Code, run these two commands:',
  },
  'zh-CN': {
    title: '已连接应用',
    description:
      '以你的身份登录的应用，无需复制密钥。它们通过 MCP 端点访问 Cascadia，且权限永远不会超过你本人。',
    claudeInstruction:
      '在 Claude 中，使用此地址添加自定义连接器，然后在提示时登录：',
    claudeCodeInstruction: '在 Claude Code 中，运行以下两条命令：',
  },
} as const

export const myConnectedAppsCard_i18n_namespace = bundle(
  'components.connectedApps.myCard',
  messages,
)

declare global {
  interface I18nResources {
    'components.connectedApps.myCard': typeof messages.en
  }
}
