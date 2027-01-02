// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    resetView: 'Reset view',
    dragToPan: 'Drag to pan',
    vectorDrawing: 'Vector drawing',
  },
  'zh-CN': {
    resetView: '重置视图',
    dragToPan: '拖动平移',
    vectorDrawing: '矢量图',
  },
} as const

export const svgViewer_i18n_namespace = bundle('vault.svgViewer', messages)

declare global {
  interface I18nResources {
    'vault.svgViewer': typeof messages.en
  }
}
