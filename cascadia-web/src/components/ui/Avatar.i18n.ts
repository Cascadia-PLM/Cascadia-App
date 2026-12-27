// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    userAvatar: 'User avatar',
    avatar: 'Avatar',
  },
  'zh-CN': {
    userAvatar: '用户头像',
    avatar: '头像',
  },
} as const

export const avatar_i18n_namespace = bundle('ui.avatar', messages)

declare global {
  interface I18nResources {
    'ui.avatar': typeof messages.en
  }
}
