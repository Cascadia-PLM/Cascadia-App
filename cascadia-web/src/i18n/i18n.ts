// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { LOCALE_NAMES } from './locales'
import type { Locale } from './locales'

const supportedLngs = Object.keys(LOCALE_NAMES) as Array<Locale>

if (!i18next.isInitialized) {
  void i18next
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: {},
      supportedLngs,
      fallbackLng: 'en',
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

  i18next.on('languageChanged', (lng) => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lng
    }
  })
}

export default i18next
