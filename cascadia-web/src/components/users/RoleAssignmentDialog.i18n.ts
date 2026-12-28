// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    failedAssignRoles: 'Failed to assign roles',
    manageRoles: 'Manage Roles',
    assignRolesDescription: 'Assign roles to {{name}}',
    noRolesAvailable: 'No roles available',
    saveRoles: 'Save Roles',
  },
  'zh-CN': {
    failedAssignRoles: '分配角色失败',
    manageRoles: '管理角色',
    assignRolesDescription: '为 {{name}} 分配角色',
    noRolesAvailable: '没有可用的角色',
    saveRoles: '保存角色',
  },
} as const

export const roleAssignmentDialog_i18n_namespace = bundle(
  'components.users.roleAssignmentDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.users.roleAssignmentDialog': typeof messages.en
  }
}
