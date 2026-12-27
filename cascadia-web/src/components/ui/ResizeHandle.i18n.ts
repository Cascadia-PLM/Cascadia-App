// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    resizePanel: 'Resize panel',
    resizeValue: '{{width}} pixels',
  },
  'zh-CN': {
    resizePanel: '调整面板宽度',
    resizeValue: '{{width}} 像素',
  },
} as const

export const resizeHandle_i18n_namespace = bundle('ui.resizeHandle', messages)

declare global {
  interface I18nResources {
    'ui.resizeHandle': typeof messages.en
  }
}
