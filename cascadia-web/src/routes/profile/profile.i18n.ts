// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    profile: 'Profile',
    profileSubtitle: 'Manage your account information',
    accountInformation: 'Account Information',
    personalDetails: 'Your personal details',
    user: 'User',
    notSet: 'Not set',
    name: 'Name',
    email: 'Email',
    editingComingSoon:
      'Profile detail editing and additional settings coming soon',
    apiKeys: 'API Keys',
    apiKeysDescription: 'Credentials for headless clients that act as you',
    apiKeysLongDescription:
      'Issue keys for CI jobs, CAD connectors, and MCP; scope each one to the permissions and roles its client actually needs, and review where it has been used. Apps you connected by signing in, such as Claude, are listed there too.',
    manageApiKeys: 'Manage API Keys',
    changePassword: 'Change Password',
    changePasswordDescription:
      'Verify your current password before choosing a new one',
    currentPassword: 'Current Password',
    newPassword: 'New Password',
    confirmNewPassword: 'Confirm New Password',
    passwordLength: '8 to 128 characters',
    passwordTooShort: 'New password must be at least 8 characters',
    passwordTooLong: 'New password must not exceed 128 characters',
    passwordsDoNotMatch: 'New passwords do not match',
    passwordChanged:
      'Password changed. Your other sessions have been signed out.',
    passwordChangeFailed: 'Failed to change password',
    changing: 'Changing...',
    backToProfile: 'Back to profile',
    apiKeysSubtitle:
      'Credentials for headless clients that act as you — CI jobs, CAD connectors, and MCP — and the apps you have signed in from.',
    yourKeys: 'Your keys',
    activeCount: '{{count}} active',
    activeCount_one: '{{count}} active',
    keysScopeDescription:
      'A key can only ever do less than you can, never more. Scope each one to what its client actually needs — if it leaks, the scope is the blast radius.',
    loadingKeys: 'Loading keys…',
    usingAKey: 'Using a key',
    usingAKeyDescription:
      'Send it as a bearer token on any /api/v1 request.',
    mcpHint: 'The same key authenticates the MCP endpoint at /api/mcp.',
  },
  'zh-CN': {
    profile: '个人资料',
    profileSubtitle: '管理你的账户信息',
    accountInformation: '账户信息',
    personalDetails: '你的个人资料',
    user: '用户',
    notSet: '未设置',
    name: '姓名',
    email: '邮箱',
    editingComingSoon: '个人资料详细编辑和更多设置即将推出',
    apiKeys: 'API 密钥',
    apiKeysDescription: '供以你的身份运行的无头客户端使用',
    apiKeysLongDescription:
      '为 CI 任务、CAD 连接器和 MCP 签发密钥；按客户端实际需要的权限和角色进行限制，并查看使用情况。你通过登录连接的应用（例如 Claude）也会列在这里。',
    manageApiKeys: '管理 API 密钥',
    changePassword: '修改密码',
    changePasswordDescription: '设置新密码前请先验证当前密码',
    currentPassword: '当前密码',
    newPassword: '新密码',
    confirmNewPassword: '确认新密码',
    passwordLength: '8 到 128 个字符',
    passwordTooShort: '新密码长度至少为 8 个字符',
    passwordTooLong: '新密码长度不能超过 128 个字符',
    passwordsDoNotMatch: '两次输入的新密码不一致',
    passwordChanged: '密码已修改，你的其他会话已被注销。',
    passwordChangeFailed: '修改密码失败',
    changing: '修改中...',
    backToProfile: '返回个人资料',
    apiKeysSubtitle:
      '供以你的身份运行的无头客户端（CI 任务、CAD 连接器和 MCP）使用，以及你已登录连接的应用。',
    yourKeys: '你的密钥',
    activeCount: '{{count}} 个启用',
    activeCount_one: '{{count}} 个启用',
    keysScopeDescription:
      '密钥的权限永远不能超过你本人。请按客户端实际需要限制范围——即使泄露，影响范围也仅限于此。',
    loadingKeys: '正在加载密钥…',
    usingAKey: '使用密钥',
    usingAKeyDescription: '在任意 /api/v1 请求中将其作为 Bearer 令牌发送。',
    mcpHint: '同一个密钥也可用于认证 /api/mcp 的 MCP 端点。',
  },
} as const

export const profile_i18n_namespace = bundle('routes.profile', messages)

declare global {
  interface I18nResources {
    'routes.profile': typeof messages.en
  }
}
