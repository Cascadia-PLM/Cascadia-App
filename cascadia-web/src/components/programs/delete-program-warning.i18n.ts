// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    warning:
      'Delete {{code}}? This cannot be undone. If it still has designs, move them to another program first: they are not deleted with it. Only an administrator can delete a program that still has designs, and every user can then open those designs.',
  },
  'zh-CN': {
    warning:
      '确定要删除 {{code}} 吗？此操作无法撤销。如果该项目中仍有设计空间，请先将它们移至其他项目：它们不会随项目一起删除。只有管理员可以删除仍有设计空间的项目，删除后所有用户都可以打开这些设计空间。',
  },
} as const

export const deleteProgramWarning_i18n_namespace = bundle(
  'programs.deleteWarning',
  messages,
)

declare global {
  interface I18nResources {
    'programs.deleteWarning': typeof messages.en
  }
}
