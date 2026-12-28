// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    emailHelp: "User's email address (used for login)",
    nameHelp: "User's full name",
    password: 'Password',
    passwordHelp: 'Minimum 8 characters',
    providerHelp: 'Authentication provider',
    selectProvider: 'Select provider',
    providerLocal: 'Local',
    providerId: 'Provider ID',
    providerIdHelp: 'External provider user ID',
    providerIdPlaceholder: 'External ID',
    activeStatus: 'Active Status',
    activeStatusHelp: 'Active users can log in',
    selectStatus: 'Select status',
    createUser: 'Create User',
    updateUser: 'Update User',
  },
  'zh-CN': {
    emailHelp: '用户的邮箱地址（用于登录）',
    nameHelp: '用户的全名',
    password: '密码',
    passwordHelp: '至少 8 个字符',
    providerHelp: '身份验证提供商',
    selectProvider: '选择提供商',
    providerLocal: '本地',
    providerId: '提供商 ID',
    providerIdHelp: '外部提供商用户 ID',
    providerIdPlaceholder: '外部 ID',
    activeStatus: '启用状态',
    activeStatusHelp: '启用状态的用户可以登录',
    selectStatus: '选择状态',
    createUser: '创建用户',
    updateUser: '更新用户',
  },
} as const

export const userForm_i18n_namespace = bundle(
  'components.users.userForm',
  messages,
)

declare global {
  interface I18nResources {
    'components.users.userForm': typeof messages.en
  }
}
