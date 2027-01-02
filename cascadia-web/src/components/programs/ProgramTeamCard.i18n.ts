// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    roleAdmin: 'Admin',
    roleLead: 'Lead',
    roleEngineer: 'Engineer',
    roleViewer: 'Viewer',
    removeMember: 'Remove member',
    removeMemberDescription:
      'Remove {{name}} from {{code}}? They will lose access to everything in this program.',
    memberRemoved: 'Member removed',
    memberRemovedDescription: '{{email}} was removed',
    failedToRemoveMember: 'Failed to remove member',
    team: 'Team',
    memberCount_one: '{{count}} member of this program',
    memberCount_other: '{{count}} members of this program',
    addMember: 'Add Member',
    memberColumn: 'Member',
    roleColumn: 'Role',
    permissionsColumn: 'Permissions',
    joinedColumn: 'Joined',
    canCreateEco: 'Create change orders',
    canApproveEco: 'Approve change orders',
    canManageDesigns: 'Manage Designs',
    editRolePermissions: 'Edit role & permissions',
    removeFromProgram: 'Remove from program',
    memberAdded: 'Member added',
    memberAddedDescription: 'The user now has access to this program',
    failedToAddMember: 'Failed to add member',
    addTeamMember: 'Add team member',
    addTeamMemberDescription:
      'Grant a user access to {{code}}. Their program role sets the default ECO and product permissions.',
    user: 'User',
    selectUserPlaceholder: 'Select a user…',
    searchUsersPlaceholder: 'Search users…',
    noUsersAvailable: 'No users available to add.',
    programRole: 'Program role',
    memberUpdated: 'Member updated',
    memberUpdatedDescription: '{{email}} was updated',
    failedToUpdateMember: 'Failed to update member',
    editTeamMember: 'Edit team member',
    editTeamMemberDescription:
      "{{name}} — changing the role resets these permissions to the role's defaults unless you set them here.",
    canCreateChangeOrders: 'Can create change orders',
    canApproveChangeOrders: 'Can approve change orders',
    canManageDesignsFlag: 'Can manage designs',
  },
  'zh-CN': {
    roleAdmin: '管理员',
    roleLead: '负责人',
    roleEngineer: '工程师',
    roleViewer: '查看者',
    removeMember: '移除成员',
    removeMemberDescription:
      '确定将 {{name}} 从 {{code}} 中移除吗？该用户将失去对项目中所有内容的访问权限。',
    memberRemoved: '成员已移除',
    memberRemovedDescription: '{{email}} 已被移除',
    failedToRemoveMember: '移除成员失败',
    team: '团队',
    memberCount_one: '该项目有 {{count}} 名成员',
    memberCount_other: '该项目有 {{count}} 名成员',
    addMember: '添加成员',
    memberColumn: '成员',
    roleColumn: '角色',
    permissionsColumn: '权限',
    joinedColumn: '加入时间',
    canCreateEco: '创建工程变更单',
    canApproveEco: '审批工程变更单',
    canManageDesigns: '管理设计空间',
    editRolePermissions: '编辑角色和权限',
    removeFromProgram: '从项目中移除',
    memberAdded: '成员已添加',
    memberAddedDescription: '该用户现在可以访问此项目',
    failedToAddMember: '添加成员失败',
    addTeamMember: '添加团队成员',
    addTeamMemberDescription:
      '授予用户访问 {{code}} 的权限。其项目角色决定默认的工程变更单和产品权限。',
    user: '用户',
    selectUserPlaceholder: '选择用户...',
    searchUsersPlaceholder: '搜索用户...',
    noUsersAvailable: '没有可添加的用户。',
    programRole: '项目角色',
    memberUpdated: '成员已更新',
    memberUpdatedDescription: '{{email}} 已更新',
    failedToUpdateMember: '更新成员失败',
    editTeamMember: '编辑团队成员',
    editTeamMemberDescription:
      '{{name}} —— 更改角色会将这些权限重置为该角色的默认值，除非你在此处另行设置。',
    canCreateChangeOrders: '可以创建工程变更单',
    canApproveChangeOrders: '可以审批工程变更单',
    canManageDesignsFlag: '可以管理设计空间',
  },
} as const

export type ProgramTeamCardMessageKey = keyof typeof messages.en

export const programTeamCard_i18n_namespace = bundle('programs.team', messages)

declare global {
  interface I18nResources {
    'programs.team': typeof messages.en
  }
}
