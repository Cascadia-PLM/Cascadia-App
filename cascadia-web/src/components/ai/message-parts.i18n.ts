// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    defaultConfirmationMessage: 'Please confirm this operation.',
  },
  'zh-CN': {
    defaultConfirmationMessage: '请确认此操作。',
  },
} as const

export const messageParts_i18n_namespace = bundle(
  'components.ai.messageParts',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.messageParts': typeof messages.en
  }
}
