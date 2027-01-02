// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    failedToSave: 'Failed to save policy',
    expirationPolicy: 'Expiration policy',
    loadingPolicy: 'Loading policy…',
    policyDescription:
      'Applied when a key is issued. Changing it never shortens a key already in the field — revoke those explicitly.',
    defaultLifetime: 'Default lifetime (days)',
    noDefault: 'No default',
    defaultLifetimeHelp:
      'Used when a key is created without an explicit expiry. Blank means no default.',
    maxLifetime: 'Maximum lifetime (days)',
    noCeiling: 'No ceiling',
    maxLifetimeHelp:
      'Requests beyond this are rejected, not silently clamped. Also how long a connected app may go before its owner must sign in again. Blank means no ceiling.',
    requireExpiry: 'Require an expiry',
    requireExpiryHelp:
      'Reject key creation that would produce a key that never expires.',
    policySaved: 'Policy saved.',
    savePolicy: 'Save policy',
    restoreDefaults: 'Restore defaults',
  },
  'zh-CN': {
    failedToSave: '保存策略失败',
    expirationPolicy: '过期策略',
    loadingPolicy: '加载策略中...',
    policyDescription:
      '应用于密钥签发时。更改此策略不会缩短已在使用的密钥有效期——请显式撤销这些密钥。',
    defaultLifetime: '默认有效期（天）',
    noDefault: '无默认值',
    defaultLifetimeHelp:
      '创建密钥时未指定明确过期时间时使用。留空表示无默认值。',
    maxLifetime: '最大有效期（天）',
    noCeiling: '无上限',
    maxLifetimeHelp:
      '超出此限制的请求会被拒绝，而不是被静默截断。这也是一项已连接应用在所有者必须重新登录前可保持的最长时间。留空表示无上限。',
    requireExpiry: '要求设置过期时间',
    requireExpiryHelp: '拒绝创建永不过期的密钥。',
    policySaved: '策略已保存。',
    savePolicy: '保存策略',
    restoreDefaults: '恢复默认值',
  },
} as const

export const apiKeyPolicyCard_i18n_namespace = bundle(
  'components.apiKeys.policyCard',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.policyCard': typeof messages.en
  }
}
