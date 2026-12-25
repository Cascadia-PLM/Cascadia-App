// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/** The languages the app ships. Add a locale here and every bundle must supply it. */
export type Locale = 'en' | 'zh-CN'

/** Native names shown by the language switcher. */
export const LOCALE_NAMES = {
  en: 'English',
  'zh-CN': '简体中文',
} satisfies Record<Locale, string>
