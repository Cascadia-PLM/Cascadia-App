// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    unit: '{{label}} unit',
    currency: '{{label}} currency',
  },
  'zh-CN': {
    unit: '{{label}} 单位',
    currency: '{{label}} 货币',
  },
} as const

export const viewEditField_i18n_namespace = bundle('ui.viewEditField', messages)

declare global {
  interface I18nResources {
    'ui.viewEditField': typeof messages.en
  }
}
