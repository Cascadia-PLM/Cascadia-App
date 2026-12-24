// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

export const messages = {
  en: { designSessions: 'Design Sessions' },
  'zh-CN': { designSessions: '设计会话' },
}

export const designSessionsNav_i18n_namespace = bundle(
  'designEngine.designSessions',
  messages,
)
