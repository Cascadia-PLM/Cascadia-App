// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { APP_VERSION } from '@cascadia/commons/version'
import { buildStamp_i18n_namespace } from './BuildStamp.i18n'
import { BUILD_DIRTY, BUILD_LABEL, BUILD_SHA, BUILD_TAG } from '@/build-info'

/**
 * Which build is deployed, at the foot of the sidebar.
 *
 * The admin System card already shows `APP_VERSION`, but that is the upstream
 * release number and it does not move when this fork rebuilds — so it cannot
 * answer "did my deploy actually land?". The tag and commit can, and putting
 * them on every page means answering it does not need admin rights.
 *
 * Collapsed, there is 64px to work with, so only the commit is shown: it is
 * the half that changes between builds. Both states carry the full detail in
 * the tooltip, and the text is `select-all` so it can be clicked once and
 * pasted into a bug report.
 */
export function BuildStamp({ isOpen }: { isOpen: boolean }) {
  const { t } = useTranslation(buildStamp_i18n_namespace)
  const title = [
    t('version', { version: APP_VERSION }),
    t('build', { tag: BUILD_TAG }),
    BUILD_SHA && t('commit', { sha: BUILD_SHA }),
    BUILD_DIRTY && t('dirty'),
  ]
    .filter(Boolean)
    .join(' — ')

  return (
    <div
      className={`shrink-0 border-t border-border-strong ${
        isOpen ? 'px-4 py-2' : 'px-1 py-2'
      }`}
    >
      <p
        className={`select-all truncate font-mono text-[11px] leading-none text-fg-muted ${
          isOpen ? '' : 'text-center'
        }`}
        title={title}
        data-testid="build-stamp"
      >
        {isOpen ? BUILD_LABEL : BUILD_SHA || BUILD_TAG}
      </p>
    </div>
  )
}
