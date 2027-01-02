// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    empty: 'No API keys yet. Create one to let a headless client authenticate.',
    owner: 'Owner',
    permissions: 'Permissions',
    expires: 'Expires',
    rotated: 'Rotated {{date}}',
    allOwnerPermissions: 'All owner permissions',
    resourceCount_one: '{{count}} resource',
    resourceCount_other: '{{count}} resources',
    allOwnerRoles: 'All owner roles',
    allOwnerRolesTitle:
      'This key inherits every role its owner holds, including role-gated actions like import branch-protection bypass.',
    statusExpired: 'Expired',
    statusRevoked: 'Revoked',
    daysLeft: '{{count}}d left',
    actionsFor: 'Actions for {{name}}',
    viewActivity: 'View activity',
    editNameScope: 'Edit name & scope',
    rotateSecret: 'Rotate secret',
    revokePermanently: 'Revoke permanently',
  },
  'zh-CN': {
    empty: '尚无 API 密钥。创建一个密钥以便无头客户端通过身份验证。',
    owner: '所有者',
    permissions: '权限',
    expires: '过期时间',
    rotated: '轮换于 {{date}}',
    allOwnerPermissions: '所有所有者权限',
    resourceCount_one: '{{count}} 个资源',
    resourceCount_other: '{{count}} 个资源',
    allOwnerRoles: '所有所有者角色',
    allOwnerRolesTitle:
      '此密钥继承其所有者拥有的所有角色，包括导入时绕过分支保护等受角色限制的操作。',
    statusExpired: '已过期',
    statusRevoked: '已撤销',
    daysLeft: '剩余 {{count}} 天',
    actionsFor: '{{name}} 的操作',
    viewActivity: '查看活动',
    editNameScope: '编辑名称和范围',
    rotateSecret: '轮换密钥',
    revokePermanently: '永久撤销',
  },
} as const

export const apiKeyTable_i18n_namespace = bundle(
  'components.apiKeys.table',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.table': typeof messages.en
  }
}
