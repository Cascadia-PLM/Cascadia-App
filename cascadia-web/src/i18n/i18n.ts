// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { LOCALE_NAMES } from './locales'
import type { Locale } from './locales'

const supportedLngs = Object.keys(LOCALE_NAMES) as Array<Locale>

function applyDocumentLang(lng: string | undefined): void {
  if (typeof document !== 'undefined' && lng) {
    document.documentElement.lang = lng
  }
}

if (!i18next.isInitialized) {
  void i18next
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: {},
      supportedLngs,
      fallbackLng: {
        // A browser that reports plain "zh" (or a non-CN Chinese tag) should
        // land on the simplified-Chinese bundle rather than English.
        zh: ['zh-CN'],
        'zh-Hans': ['zh-CN'],
        'zh-SG': ['zh-CN'],
        default: ['en'],
      },
      defaultNS: 'common',
      // No async backend: init synchronously so a module-level `bundle()`
      // can call addResourceBundle while the app module graph is loading.
      initAsync: false,
      interpolation: { escapeValue: false },
      detection: {
        order: ['localStorage', 'navigator'],
        lookupLocalStorage: 'cascadia-locale',
        caches: ['localStorage'],
      },
    })

  i18next.on('languageChanged', applyDocumentLang)
  applyDocumentLang(i18next.resolvedLanguage ?? i18next.language)
}

export default i18next
