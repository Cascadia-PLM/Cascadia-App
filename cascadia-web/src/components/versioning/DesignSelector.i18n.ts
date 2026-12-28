// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    selectDesign: 'Select a design',
    noDesign: 'No Design',
    unknownDesign: 'Unknown Design',
  },
  'zh-CN': {
    selectDesign: '选择设计空间',
    noDesign: '无设计',
    unknownDesign: '未知设计空间',
  },
} as const

export const designSelector_i18n_namespace = bundle(
  'versioning.designSelector',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.designSelector': typeof messages.en
  }
}
