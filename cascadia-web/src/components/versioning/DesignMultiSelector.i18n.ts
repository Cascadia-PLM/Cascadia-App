// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    selectDesigns: 'Select designs...',
    designsAria: 'Designs',
    noDesignsAvailable: 'No designs available',
  },
  'zh-CN': {
    selectDesigns: '选择设计空间...',
    designsAria: '设计空间',
    noDesignsAvailable: '暂无可用设计空间',
  },
} as const

export const designMultiSelector_i18n_namespace = bundle(
  'versioning.designMultiSelector',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.designMultiSelector': typeof messages.en
  }
}
