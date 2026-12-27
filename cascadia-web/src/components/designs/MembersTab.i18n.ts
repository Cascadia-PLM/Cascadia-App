// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    removeTitle: 'Remove from Family',
    removeDescription:
      'Are you sure you want to remove {{member}} from the {{family}} family? The design will become standalone but will not be deleted.',
    removeFailed: 'Failed to remove member',
    memberDesigns: 'Member Designs',
    count_one: '{{count}} design in this family',
    count_other: '{{count}} designs in this family',
    addMember: 'Add Member',
    emptyTitle: 'No member designs in this family yet',
    emptyDescription:
      'Add existing designs or create new ones to organize your variants',
    addMemberDesign: 'Add Member Design',
    items: 'Items',
    latestBaseline: 'Latest Baseline',
    hasReleases: 'Has Releases',
    inDevelopment: 'In Development',
    openMenu: 'Open menu',
    viewDesign: 'View Design',
    openInNewTab: 'Open in New Tab',
    removeFromFamily: 'Remove from Family',
  },
  'zh-CN': {
    removeTitle: '从设计族中移除',
    removeDescription:
      '确定要从设计族“{{family}}”中移除 {{member}} 吗？移除后它将变为独立设计空间，但不会被删除。',
    removeFailed: '移除成员失败',
    memberDesigns: '成员设计空间',
    count_one: '此设计族中有 {{count}} 个设计空间',
    count_other: '此设计族中有 {{count}} 个设计空间',
    addMember: '添加成员',
    emptyTitle: '此设计族中暂无成员设计空间',
    emptyDescription: '添加现有设计空间或创建新的设计空间以组织您的变体',
    addMemberDesign: '添加成员设计空间',
    items: '对象',
    latestBaseline: '最新基线',
    hasReleases: '已有发布',
    inDevelopment: '开发中',
    openMenu: '打开菜单',
    viewDesign: '查看设计空间',
    openInNewTab: '在新标签页打开',
    removeFromFamily: '从设计族中移除',
  },
} as const

export const membersTab_i18n_namespace = bundle('designs.membersTab', messages)

declare global {
  interface I18nResources {
    'designs.membersTab': typeof messages.en
  }
}
