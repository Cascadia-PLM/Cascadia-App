// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    notice:
      'Part of this structure is in programs you do not have access to. Those items, and everything under them, are not shown here and are left out of anything exported from it. Ask your administrator for access to the other programs this structure uses.',
  },
  'zh-CN': {
    notice:
      '此结构的一部分位于你无权访问的项目中。这些对象及其下所有内容均未在此处显示，也不会出现在其导出内容中。请联系管理员申请访问此结构所使用的其他项目。',
  },
} as const

export const restrictedStructureNotice_i18n_namespace = bundle(
  'bom.restrictedStructureNotice',
  messages,
)

declare global {
  interface I18nResources {
    'bom.restrictedStructureNotice': typeof messages.en
  }
}
