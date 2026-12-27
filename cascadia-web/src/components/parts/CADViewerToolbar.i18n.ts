// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    resetView: 'Reset View (R)',
    hidePartTree: 'Hide part tree',
    showPartTree: 'Show part tree',
    noStructure: 'No part structure in this model',
    grid: 'Grid (G)',
    exitMeasure: 'Exit measurement',
    measure: 'Measure distance (points or faces)',
    background: 'Background',
    material: 'Material',
    originalColors: 'Original Colors',
    renderMode: 'Render mode',
    renderModeLabel: 'Render mode: {{mode}}',
    perspective: 'Perspective projection',
    orthographic: 'Orthographic projection',
    snapshot: 'Snapshot (PNG)',
    download: 'Download',
    exitFullscreen: 'Exit Fullscreen (F)',
    fullscreen: 'Fullscreen (F)',
    tris: 'tris',
  },
  'zh-CN': {
    resetView: '重置视图 (R)',
    hidePartTree: '隐藏零件树',
    showPartTree: '显示零件树',
    noStructure: '此模型中没有零件结构',
    grid: '网格 (G)',
    exitMeasure: '退出测量',
    measure: '测量距离（点或面）',
    background: '背景',
    material: '材质',
    originalColors: '原始颜色',
    renderMode: '渲染模式',
    renderModeLabel: '渲染模式：{{mode}}',
    perspective: '透视投影',
    orthographic: '正交投影',
    snapshot: '快照 (PNG)',
    download: '下载',
    exitFullscreen: '退出全屏 (F)',
    fullscreen: '全屏 (F)',
    tris: '三角面',
  },
} as const

export const cadViewerToolbar_i18n_namespace = bundle(
  'parts.cadViewerToolbar',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadViewerToolbar': typeof messages.en
  }
}
