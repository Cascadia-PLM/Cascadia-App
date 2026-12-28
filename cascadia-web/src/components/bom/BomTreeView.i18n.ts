// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    selectItem: 'Select {{itemNumber}}',
    fromDesign: 'From {{name}}',
  },
  'zh-CN': {
    selectItem: '选择 {{itemNumber}}',
    fromDesign: '来自 {{name}}',
  },
} as const

export const bomTreeView_i18n_namespace = bundle('bom.bomTreeView', messages)

declare global {
  interface I18nResources {
    'bom.bomTreeView': typeof messages.en
  }
}
