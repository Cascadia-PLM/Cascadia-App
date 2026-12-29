// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    bomWithinDesign: 'BOM lines stay within one design',
    noDesign:
      'This item belongs to no design, so only library parts can be added.',
    onlyPartsPrefix: 'Only parts in ',
    onlyPartsSuffix:
      ' and the libraries can be added. To reference a part from another design, use a different relationship type.',
    thisItemDesign: 'this item’s design',
  },
  'zh-CN': {
    bomWithinDesign: '物料清单行仅限于同一个设计空间',
    noDesign: '此对象不属于任何设计空间，因此只能添加设计库中的零件。',
    onlyPartsPrefix: '只能添加位于 ',
    onlyPartsSuffix:
      ' 以及设计库中的零件。要引用其他设计空间中的零件，请使用其他关系类型。',
    thisItemDesign: '此对象所在的设计空间',
  },
} as const

export const bomTargetScope_i18n_namespace = bundle(
  'items.bomTargetScope',
  messages,
)

declare global {
  interface I18nResources {
    'items.bomTargetScope': typeof messages.en
  }
}
