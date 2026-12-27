// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    allPrograms: 'All Programs',
    allDesigns: 'All Designs',
  },
  'zh-CN': {
    allPrograms: '全部项目',
    allDesigns: '全部设计空间',
  },
} as const

export const breadcrumbs_i18n_namespace = bundle(
  'navigation.breadcrumbs',
  messages,
)

declare global {
  interface I18nResources {
    'navigation.breadcrumbs': typeof messages.en
  }
}
