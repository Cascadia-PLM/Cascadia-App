// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: { design: 'Design' },
  'zh-CN': { design: '设计空间' },
} as const

export const programModelViewer_i18n_namespace = bundle(
  'programs.modelViewer',
  messages,
)

declare global {
  interface I18nResources {
    'programs.modelViewer': typeof messages.en
  }
}
