// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    quickJump: 'Quick Jump:',
    createTag: 'Create Tag',
  },
  'zh-CN': {
    quickJump: '快速跳转：',
    createTag: '创建标签',
  },
} as const

export const quickJumpPills_i18n_namespace = bundle(
  'designs.quickJumpPills',
  messages,
)

declare global {
  interface I18nResources {
    'designs.quickJumpPills': typeof messages.en
  }
}
