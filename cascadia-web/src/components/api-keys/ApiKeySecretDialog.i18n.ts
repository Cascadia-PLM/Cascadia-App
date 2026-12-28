// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    apiKeyCreated: 'API key created',
    apiKeyRotated: 'API key rotated',
    copyNowDescription:
      'Copy this key now — only a hash is stored, so it cannot be shown again.',
    previousSecretWarning:
      'The previous secret stopped working immediately. Update every client using this key before it next runs.',
  },
  'zh-CN': {
    apiKeyCreated: 'API 密钥已创建',
    apiKeyRotated: 'API 密钥已轮换',
    copyNowDescription: '请立即复制此密钥——系统只保存哈希，因此无法再次显示。',
    previousSecretWarning:
      '旧密钥已立即失效。请在此密钥下次运行前更新所有使用它的客户端。',
  },
} as const

export const apiKeySecretDialog_i18n_namespace = bundle(
  'components.apiKeys.secretDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.secretDialog': typeof messages.en
  }
}
