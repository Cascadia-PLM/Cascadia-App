// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    properties: 'Properties',
    notSet: 'Not set ({{count}})',
  },
  'zh-CN': {
    properties: '属性',
    notSet: '未设置 ({{count}})',
  },
} as const

export const propertyList_i18n_namespace = bundle('ui.propertyList', messages)

declare global {
  interface I18nResources {
    'ui.propertyList': typeof messages.en
  }
}
