// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    operationFailed: 'The operation failed',
    newKey: 'New key',
    rotateSecret: 'Rotate secret',
    rotateDescription:
      '"{{name}}" keeps its scope and activity history, but its current secret stops working immediately. Every client using it will fail until updated.',
    revokeTitle: 'Revoke API key',
    revokeDescription:
      '"{{name}}" ({{prefix}}…) stops working immediately and cannot be re-enabled. To pause a key temporarily, disable it instead.',
    revokePermanently: 'Revoke permanently',
  },
  'zh-CN': {
    operationFailed: '操作失败',
    newKey: '新建密钥',
    rotateSecret: '轮换密钥',
    rotateDescription:
      '“{{name}}”将保留其范围和活动历史，但当前密钥会立即失效。所有使用它的客户端在更新前都会失败。',
    revokeTitle: '撤销 API 密钥',
    revokeDescription:
      '“{{name}}”（{{prefix}}...）会立即失效且无法重新启用。若要临时暂停密钥，请改用禁用。',
    revokePermanently: '永久撤销',
  },
} as const

export const apiKeyManager_i18n_namespace = bundle(
  'components.apiKeys.manager',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.manager': typeof messages.en
  }
}
