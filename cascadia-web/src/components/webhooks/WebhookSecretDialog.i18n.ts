// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    subscriptionCreated: 'Subscription created',
    signingSecretRotated: 'Signing secret rotated',
    copyDescription:
      'Copy this secret now. It is stored encrypted and is never shown again — a lost secret is rotated, not recovered.',
    copyToClipboard: 'Copy to clipboard',
    copyFailed:
      'Copying to the clipboard failed. Select the secret above and copy it by hand before closing this.',
    rotatedWarning:
      'The previous secret stopped working immediately. Deliveries signed with it will fail verification until the receiver is updated.',
    createdHelp1:
      'Give this to the receiver so it can verify deliveries. Every request carries an',
    createdHelp2: 'header of the form',
    createdHelp3: ', an HMAC-SHA256 over',
    createdHelp4: 'using the exact bytes received.',
    haveCopied: 'I have copied it',
  },
  'zh-CN': {
    subscriptionCreated: '订阅已创建',
    signingSecretRotated: '签名密钥已轮换',
    copyDescription:
      '请立即复制此密钥。它以加密形式存储，且不会再次显示——丢失的密钥只能轮换，无法找回。',
    copyToClipboard: '复制到剪贴板',
    copyFailed: '复制到剪贴板失败。请在关闭前选择上方密钥并手动复制。',
    rotatedWarning:
      '旧密钥已立即失效。在接收方更新之前，使用它签名的投递将无法通过验证。',
    createdHelp1: '将此密钥交给接收方以验证投递。每个请求都带有一个',
    createdHelp2: '请求头，格式为',
    createdHelp3: '，即对',
    createdHelp4: '使用接收到的确切字节计算的 HMAC-SHA256。',
    haveCopied: '我已复制',
  },
} as const

export const webhookSecretDialog_i18n_namespace = bundle(
  'components.webhooks.secretDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.webhooks.secretDialog': typeof messages.en
  }
}
