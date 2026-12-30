// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What to say before deleting a program. Designs are never deleted with it: a
 * program that still holds some can be deleted by an administrator only, and
 * leaves them in no program, where every user can open them.
 */
export function deleteProgramWarning(code: string): string {
  return `Delete ${code}? This cannot be undone. If it still has designs, move them to another program first: they are not deleted with it. Only an administrator can delete a program that still has designs, and every user can then open those designs.`
}
