// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    restrictRoles: 'Restrict roles',
    rolesHelp:
      'Roles are checked separately from permissions. Turn this off and the key clears every role gate its owner can — including branch-protection bypass on import.',
    noRolesOwner: 'The owner holds no roles, so this key clears no role gates.',
    nothingSelected:
      'Nothing selected — the key clears no role gates. This is the right default for most integrations.',
    restrictPermissions: 'Restrict permissions',
    permissionsHelp:
      "Off means the key inherits the owner's full role-derived permissions.",
    resource: 'Resource',
    noPermissionsSelected:
      'No permissions selected — this key can authenticate but will be denied at every permission gate.',
  },
  'zh-CN': {
    restrictRoles: '限制角色',
    rolesHelp:
      '角色与权限分开检查。关闭此选项后，密钥将清除其所有者可清除的所有角色限制——包括导入时绕过分支保护。',
    noRolesOwner: '所有者没有任何角色，因此此密钥不会清除任何角色限制。',
    nothingSelected:
      '未选择任何角色——此密钥不会清除任何角色限制。这对大多数集成是合适的默认值。',
    restrictPermissions: '限制权限',
    permissionsHelp: '关闭表示密钥继承所有者从其角色获得的全部权限。',
    resource: '资源',
    noPermissionsSelected:
      '未选择任何权限——此密钥可以通过身份验证，但会在每个权限检查点被拒绝。',
  },
} as const

export const apiKeyScopeEditor_i18n_namespace = bundle(
  'components.apiKeys.scopeEditor',
  messages,
)

declare global {
  interface I18nResources {
    'components.apiKeys.scopeEditor': typeof messages.en
  }
}
