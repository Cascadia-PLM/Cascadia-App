// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    navigation: 'Navigation',
    pinMenu: 'Pin menu open',
    pinMenuAria: 'Pin menu',
    unpinMenu: 'Unpin menu',
    collapseMenu: 'Collapse menu',
    expandMenu: 'Expand menu',
    dashboard: 'Dashboard',
    organization: 'Organization',
    programs: 'Programs',
    designs: 'Designs',
    allDesigns: 'All Designs',
    myWorkspaces: 'My Workspaces',
    analytics: 'Analytics',
    reports: 'Reports',
    system: 'System',
    lifecycles: 'Lifecycles',
    users: 'Users',
    administration: 'Administration',
    settings: 'Settings',
    rolesPermissions: 'Roles & Permissions',
    itemTypes: 'Item Types',
    apiKeys: 'API Keys',
    jobs: 'Jobs',
    domainEvents: 'Domain Events',
    webhooks: 'Webhooks',
    aiAssistant: 'AI Assistant',
  },
  'zh-CN': {
    navigation: '导航',
    pinMenu: '固定菜单并保持展开',
    pinMenuAria: '固定菜单',
    unpinMenu: '取消固定',
    collapseMenu: '收起菜单',
    expandMenu: '展开菜单',
    dashboard: '仪表盘',
    organization: '组织',
    programs: '项目',
    designs: '设计空间',
    allDesigns: '全部设计空间',
    myWorkspaces: '我的工作区',
    analytics: '分析',
    reports: '报表',
    system: '系统',
    lifecycles: '生命周期',
    users: '用户',
    administration: '管理',
    settings: '设置',
    rolesPermissions: '角色与权限',
    itemTypes: '对象类型',
    apiKeys: 'API 密钥',
    jobs: '后台作业',
    domainEvents: '领域事件',
    webhooks: 'Webhooks', // 保留英文：Webhooks 是通用技术名词，不翻译
    aiAssistant: 'AI 助手',
  },
} as const

export const sidebar_i18n_namespace = bundle('layout.sidebar', messages)

declare global {
  interface I18nResources {
    'layout.sidebar': typeof messages.en
  }
}
