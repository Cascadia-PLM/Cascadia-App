// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    startGuidedTour: 'Start guided tour',
  },
  'zh-CN': {
    startGuidedTour: '开始引导教程',
  },
} as const

export const startTourButton_i18n_namespace = bundle(
  'layout.startTourButton',
  messages,
)

declare global {
  interface I18nResources {
    'layout.startTourButton': typeof messages.en
  }
}
