// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadingRoles: 'Loading roles...',
    roleManagement: 'Role Management',
    roleCount_one: '{{count}} Role',
    roleCount_other: '{{count}} Roles',
    noDescription: 'No description',
    permissions: 'Permissions:',
    noPermissionsDefined: 'No permissions defined',
    roleDefinitions: 'Role Definitions',
    administratorLabel: 'Administrator:',
    administratorDescription:
      'Full system access including user and system management',
    powerUserLabel: 'Power User:',
    powerUserDescription:
      'Can create and edit all item types, manage workflows',
    approverLabel: 'Approver:',
    approverDescription: 'Can approve items and change states, limited editing',
    userLabel: 'User:',
    userDescription: 'Can create and edit draft items, view released items',
    viewOnlyLabel: 'View Only:',
    viewOnlyDescription: 'Read-only access to all items',
  },
  'zh-CN': {
    loadingRoles: '正在加载角色...',
    roleManagement: '角色管理',
    roleCount_one: '{{count}} 个角色',
    roleCount_other: '{{count}} 个角色',
    noDescription: '无描述',
    permissions: '权限：',
    noPermissionsDefined: '未定义权限',
    roleDefinitions: '角色定义',
    administratorLabel: '管理员：',
    administratorDescription: '完全系统访问权限，包括用户和系统管理',
    powerUserLabel: '高级用户：',
    powerUserDescription: '可创建和编辑所有对象类型，管理流程',
    approverLabel: '审批者：',
    approverDescription: '可审批对象并更改状态，编辑权限受限',
    userLabel: '用户：',
    userDescription: '可创建和编辑草稿对象，查看已发布对象',
    viewOnlyLabel: '只读用户：',
    viewOnlyDescription: '对所有对象具有只读访问权限',
  },
} as const

export const adminRoles_i18n_namespace = bundle('routes.admin.roles', messages)

declare global {
  interface I18nResources {
    'routes.admin.roles': typeof messages.en
  }
}
