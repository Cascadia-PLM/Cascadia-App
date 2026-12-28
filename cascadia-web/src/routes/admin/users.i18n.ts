// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    userManagement: 'User Management',
    loadingUsers: 'Loading users...',
    userCount_one: '{{count}} User',
    userCount_other: '{{count}} Users',
    searchPlaceholder: 'Search by name or email...',
    noName: '(no name)',
    noUsersFound: 'No users found.',
  },
  'zh-CN': {
    userManagement: '用户管理',
    loadingUsers: '正在加载用户...',
    userCount_one: '{{count}} 个用户',
    userCount_other: '{{count}} 个用户',
    searchPlaceholder: '按姓名或邮箱搜索...',
    noName: '（无姓名）',
    noUsersFound: '未找到用户。',
  },
} as const

export const adminUsers_i18n_namespace = bundle('routes.admin.users', messages)

declare global {
  interface I18nResources {
    'routes.admin.users': typeof messages.en
  }
}
