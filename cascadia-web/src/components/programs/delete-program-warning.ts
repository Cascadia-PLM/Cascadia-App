// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What to say before deleting a program. Designs are never deleted with it: a
 * program that still holds some can be deleted by an administrator only, and
 * leaves them in no program, where every user can open them.
 */
import { deleteProgramWarning_i18n_namespace } from './delete-program-warning.i18n'
import { i18n } from '@/i18n'

export function deleteProgramWarning(code: string): string {
  const t = i18n.getFixedT(null, deleteProgramWarning_i18n_namespace)
  return t('warning', { code })
}
