// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    resizeColumn: 'Resize {{column}} column',
    resizeColumnValue: '{{width}} pixels',
    dragResizeTitle: 'Drag to resize. Double-click to fit.',
    moveColumnEarlier: 'Move {{column}} earlier',
    moveColumnLater: 'Move {{column}} later',
    resetColumns: 'Reset columns',
  },
  'zh-CN': {
    resizeColumn: '调整 {{column}} 列宽',
    resizeColumnValue: '{{width}} 像素',
    dragResizeTitle: '拖动调整列宽，双击自动适应内容',
    moveColumnEarlier: '将 {{column}} 前移',
    moveColumnLater: '将 {{column}} 后移',
    resetColumns: '重置列设置',
  },
} as const

export const dataGridLayout_i18n_namespace = bundle(
  'ui.dataGridLayout',
  messages,
)

declare global {
  interface I18nResources {
    'ui.dataGridLayout': typeof messages.en
  }
}
