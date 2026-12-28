// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    searchEmails: 'Search emails...',
    searchNames: 'Search names...',
    providerLocal: 'Local',
    providerGoogle: 'Google',
    providerMicrosoft: 'Microsoft',
    providerGithub: 'GitHub',
    filterByRole: 'Filter by role...',
    noRoles: 'No roles',
    lastLogin: 'Last Login',
    manageRoles: 'Manage roles',
    noUsersFound: 'No users found',
    emptyDescription: 'Create your first user to get started',
  },
  'zh-CN': {
    searchEmails: '搜索邮箱...',
    searchNames: '搜索姓名...',
    providerLocal: '本地',
    providerGoogle: 'Google',
    providerMicrosoft: 'Microsoft',
    providerGithub: 'GitHub',
    filterByRole: '按角色筛选...',
    noRoles: '无角色',
    lastLogin: '最后登录',
    manageRoles: '管理角色',
    noUsersFound: '未找到用户',
    emptyDescription: '创建第一个用户以开始使用',
  },
} as const

export const userTable_i18n_namespace = bundle(
  'components.users.userTable',
  messages,
)

declare global {
  interface I18nResources {
    'components.users.userTable': typeof messages.en
  }
}
