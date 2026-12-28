// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    toolSelect: 'Select',
    toolHighlight: 'Highlight',
    toolBox: 'Box',
    toolFreehand: 'Freehand',
    toolComment: 'Comment',
    toolTextLabel: 'Text label',
    couldNotDisplay: 'This PDF could not be displayed',
    previousPage: 'Previous page',
    nextPage: 'Next page',
    resetZoom: 'Reset zoom to fit width',
    loading: 'Loading {{name}}...',
    document: 'document',
  },
  'zh-CN': {
    toolSelect: '选择',
    toolHighlight: '高亮',
    toolBox: '矩形框',
    toolFreehand: '自由绘制',
    toolComment: '评论',
    toolTextLabel: '文本标签',
    couldNotDisplay: '无法显示此 PDF',
    previousPage: '上一页',
    nextPage: '下一页',
    resetZoom: '重置缩放以适应宽度',
    loading: '正在加载 {{name}}...',
    document: '文档',
  },
} as const

export const pdfViewer_i18n_namespace = bundle('vault.pdfViewer', messages)

declare global {
  interface I18nResources {
    'vault.pdfViewer': typeof messages.en
  }
}
