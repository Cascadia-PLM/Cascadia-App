// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updateFailed: 'Failed to update the option condition',
    addFamilyFailed: 'Failed to add the option family',
    title: 'Option condition',
    description:
      'Tick the selections that put this line in the BOM. Nothing ticked means the line is always present.',
    namePlaceholder: 'Colour',
    valuesLabel: 'Values, comma separated',
    valuesPlaceholder: 'Black, White',
    addFamily: 'Add family',
    newFamily: '+ New family',
  },
  'zh-CN': {
    updateFailed: '更新选项条件失败',
    addFamilyFailed: '添加选项类别失败',
    title: '选项条件',
    description: '勾选使此行进入物料清单的选项。不勾选表示此行始终存在。',
    namePlaceholder: '颜色',
    valuesLabel: '值，用逗号分隔',
    valuesPlaceholder: '黑色，白色',
    addFamily: '添加选项类别',
    newFamily: '+ 新建选项类别',
  },
} as const

export const optionConditionPopover_i18n_namespace = bundle(
  'variants.optionConditionPopover',
  messages,
)

declare global {
  interface I18nResources {
    'variants.optionConditionPopover': typeof messages.en
  }
}
