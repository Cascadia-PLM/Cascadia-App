// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    accountMenu: ', account menu for {{name}}',
    userFallback: 'User',
    profile: 'Profile',
    apiKeys: 'API Keys',
    logout: 'Logout',
  },
  'zh-CN': {
    accountMenu: '，{{name}} 的账户菜单',
    userFallback: '用户',
    profile: '个人资料',
    apiKeys: 'API 密钥',
    logout: '退出登录',
  },
} as const

export const profileDropdown_i18n_namespace = bundle(
  'layout.profileDropdown',
  messages,
)

declare global {
  interface I18nResources {
    'layout.profileDropdown': typeof messages.en
  }
}
