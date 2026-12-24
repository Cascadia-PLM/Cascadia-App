// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from './bundle'

/** Words shared by two or more modules; anything used once stays next to its owner. */
export const messages = {
  en: {},
  'zh-CN': {},
}

export const common_i18n_namespace = bundle('common', messages)

declare global {
  interface I18nResources {
    common: typeof messages.en
  }
}
