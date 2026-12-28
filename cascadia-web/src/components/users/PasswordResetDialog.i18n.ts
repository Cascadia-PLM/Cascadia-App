// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    passwordMinLength: 'Password must be at least 8 characters',
    passwordMaxLength: 'Password must not exceed 128 characters',
    passwordsMismatch: 'Passwords do not match',
    failedReset: 'Failed to reset password',
    resetDescription:
      'Set a new password for {{name}}. This will sign them out of all active sessions.',
    newPassword: 'New Password',
    passwordHelp: '8 to 128 characters',
    confirmPassword: 'Confirm Password',
    resetting: 'Resetting...',
  },
  'zh-CN': {
    passwordMinLength: '密码长度至少为 8 个字符',
    passwordMaxLength: '密码长度不得超过 128 个字符',
    passwordsMismatch: '两次输入的密码不一致',
    failedReset: '重置密码失败',
    resetDescription: '为 {{name}} 设置新密码。这将使其退出所有活跃会话。',
    newPassword: '新密码',
    passwordHelp: '8 到 128 个字符',
    confirmPassword: '确认密码',
    resetting: '正在重置...',
  },
} as const

export const passwordResetDialog_i18n_namespace = bundle(
  'components.users.passwordResetDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.users.passwordResetDialog': typeof messages.en
  }
}
