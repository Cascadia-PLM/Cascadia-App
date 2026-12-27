// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    noGeometry: 'No geometry found in OBJ file',
  },
  'zh-CN': {
    noGeometry: 'OBJ 文件中未找到几何体',
  },
} as const

export const cadModel_i18n_namespace = bundle('parts.cadModel', messages)

declare global {
  interface I18nResources {
    'parts.cadModel': typeof messages.en
  }
}
