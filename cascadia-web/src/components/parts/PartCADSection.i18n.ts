// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    model3d: '3D CAD Model',
    comparingHint: 'Comparing two versions — pick each side in the panel',
    selectable_one: '{{count}} selectable part',
    selectable_other: '{{count}} selectable parts',
    interactive: 'Interactive 3D visualization',
    fromSource: ' (from {{number}})',
    compareTitle: 'Compare two versions of this part',
    hideViewer: 'Hide Viewer',
    hideViewerTitle: 'Hide 3D viewer',
    modelAvailable: '3D CAD Model Available',
    files_one: '{{count}} viewable CAD file attached',
    files_other: '{{count}} viewable CAD files attached',
    includesRelated: ' (includes related documents)',
    showViewer: 'Show 3D Viewer',
    showViewerTitle: 'Show 3D viewer',
  },
  'zh-CN': {
    model3d: '3D CAD 模型',
    comparingHint: '正在比较两个版本 — 请在面板中选择每一侧',
    selectable_one: '{{count}} 个可选零件',
    selectable_other: '{{count}} 个可选零件',
    interactive: '交互式 3D 可视化',
    fromSource: '（来自 {{number}}）',
    compareTitle: '比较此零件的两个版本',
    hideViewer: '隐藏查看器',
    hideViewerTitle: '隐藏 3D 查看器',
    modelAvailable: '3D CAD 模型可用',
    files_one: '已附加 {{count}} 个可查看 CAD 文件',
    files_other: '已附加 {{count}} 个可查看 CAD 文件',
    includesRelated: '（包含相关文档）',
    showViewer: '显示 3D 查看器',
    showViewerTitle: '显示 3D 查看器',
  },
} as const

export const partCADSection_i18n_namespace = bundle(
  'parts.cadSection',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadSection': typeof messages.en
  }
}
