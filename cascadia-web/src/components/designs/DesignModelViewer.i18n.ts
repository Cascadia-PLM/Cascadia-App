// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    topLevelParts: 'Top-level parts of this design',
    model3d: '3D Model',
    topLevelPart: 'Top-level part',
    noModel: 'No viewable 3D model is attached to {{part}}.',
    noParts: 'This design has no top-level parts to display.',
  },
  'zh-CN': {
    topLevelParts: '此设计空间的顶层零件',
    model3d: '3D 模型',
    topLevelPart: '顶层零件',
    noModel: '{{part}} 未附加可查看的 3D 模型。',
    noParts: '此设计空间没有可显示的顶层零件。',
  },
} as const

export const designModelViewer_i18n_namespace = bundle(
  'designs.modelViewer',
  messages,
)

declare global {
  interface I18nResources {
    'designs.modelViewer': typeof messages.en
  }
}
