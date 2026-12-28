// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    description:
      'Arrows run from the item the relationship is stated on to the item it points at{{example}}. The arrow beside a label points the same way; hover a label to read it in words.',
  },
  'zh-CN': {
    description:
      '箭头从陈述关系的对象指向其目标对象{{example}}。标签旁的箭头方向相同；将鼠标悬停在标签上可查看文字说明。',
  },
} as const

export const edgeDirectionLegend_i18n_namespace = bundle(
  'graph.edgeDirectionLegend',
  messages,
)

declare global {
  interface I18nResources {
    'graph.edgeDirectionLegend': typeof messages.en
  }
}
