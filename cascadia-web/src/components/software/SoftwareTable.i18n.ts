// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    firmware: 'Firmware',
    application: 'Application',
    library: 'Library',
    configuration: 'Configuration',
    fpga: 'FPGA',
    internal: 'Internal',
    external: 'External',
    targetHardware: 'Target Hardware',
    emptyMessage: 'No software items found',
    emptyDescription: 'Create your first software item to get started',
  },
  'zh-CN': {
    firmware: '固件',
    application: '应用',
    library: '库',
    configuration: '配置',
    fpga: 'FPGA',
    internal: '内部',
    external: '外部',
    targetHardware: '目标硬件',
    emptyMessage: '未找到软件对象',
    emptyDescription: '创建你的第一个软件对象以开始',
  },
} as const

export const softwareTable_i18n_namespace = bundle(
  'software.softwareTable',
  messages,
)

declare global {
  interface I18nResources {
    'software.softwareTable': typeof messages.en
  }
}
