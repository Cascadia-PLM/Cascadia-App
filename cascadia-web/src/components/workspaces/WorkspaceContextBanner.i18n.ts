// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    viewingInWorkspace: 'Viewing in Workspace',
    workspaceNotice:
      'You are viewing this item in your workspace context. Changes made here are private until you convert to an ECO or merge with main.',
    viewWorkspace: 'View Workspace',
  },
  'zh-CN': {
    viewingInWorkspace: '正在工作区中查看',
    workspaceNotice:
      '您正在工作区上下文中查看此对象。在转换为工程变更单或合并到 main 之前，此处所做的更改均为私有。',
    viewWorkspace: '查看工作区',
  },
} as const

export const workspaceContextBanner_i18n_namespace = bundle(
  'workspaces.contextBanner',
  messages,
)

declare global {
  interface I18nResources {
    'workspaces.contextBanner': typeof messages.en
  }
}
