// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    notFound: 'no longer exist',
    forbidden: 'are not yours to affirm',
    notSuspectable: 'carry no affirmation',
    affirmedOf: 'Affirmed {{affirmed}} of {{total}} links',
    noneAffirmed: 'No links were affirmed',
    couldNotAffirm: 'Could not affirm link',
    suspect: 'Suspect',
    affirm: 'Affirm',
    affirmAll: 'Affirm all suspect ({{count}})',
    timeline: 'Timeline of changes to this item',
  },
  'zh-CN': {
    notFound: '已不存在',
    forbidden: '无权确认',
    notSuspectable: '无需确认',
    affirmedOf: '已确认 {{total}} 条链接中的 {{affirmed}} 条',
    noneAffirmed: '未确认任何链接',
    couldNotAffirm: '无法确认链接',
    suspect: '可疑',
    affirm: '确认',
    affirmAll: '确认全部可疑项 ({{count}})',
    timeline: '此对象的变更时间线',
  },
} as const

export const suspectLinks_i18n_namespace = bundle(
  'items.suspectLinks',
  messages,
)

declare global {
  interface I18nResources {
    'items.suspectLinks': typeof messages.en
  }
}
