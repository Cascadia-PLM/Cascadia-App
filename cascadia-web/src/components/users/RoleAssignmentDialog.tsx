// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { roleAssignmentDialog_i18n_namespace } from './RoleAssignmentDialog.i18n'
import type { Role, UserWithRoles } from '@cascadia/commons/auth/types'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface RoleAssignmentDialogProps {
  user: UserWithRoles | null
  roles: Array<Role>
  open: boolean
  onClose: () => void
  onSave: (userId: string, roleIds: Array<string>) => Promise<void>
}

export function RoleAssignmentDialog({
  user,
  roles,
  open,
  onClose,
  onSave,
}: RoleAssignmentDialogProps) {
  const { t } = useTranslation(roleAssignmentDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError } = useErrorHandler()
  const [selectedRoles, setSelectedRoles] = useState<Set<string>>(new Set())
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (user) {
      setSelectedRoles(new Set(user.roles.map((r) => r.id)))
    }
  }, [user])

  const handleToggleRole = (roleId: string) => {
    const newSelected = new Set(selectedRoles)
    if (newSelected.has(roleId)) {
      newSelected.delete(roleId)
    } else {
      newSelected.add(roleId)
    }
    setSelectedRoles(newSelected)
  }

  const handleSave = async () => {
    if (!user) return

    setIsSubmitting(true)
    try {
      await onSave(user.id, Array.from(selectedRoles))
      onClose()
    } catch (error) {
      handleError(error, { title: t('failedAssignRoles') })
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!user) return null

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{t('manageRoles')}</DialogTitle>
          <DialogDescription>
            {t('assignRolesDescription', { name: user.name || user.email })}
          </DialogDescription>
        </DialogHeader>

        <div className="py-6 space-y-4">
          {roles.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('noRolesAvailable')}</p>
          ) : (
            roles.map((role) => (
              <label
                key={role.id}
                className="flex items-start gap-3 p-3 rounded-lg border border-border-strong cursor-pointer hover:bg-surface-muted"
              >
                <Checkbox
                  checked={selectedRoles.has(role.id)}
                  onCheckedChange={() => handleToggleRole(role.id)}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <div className="font-medium text-fg">{role.name}</div>
                  {role.description && (
                    <div className="text-sm text-fg-muted">
                      {role.description}
                    </div>
                  )}
                </div>
              </label>
            ))
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            {tc('cancel')}
          </Button>
          <Button onClick={handleSave} disabled={isSubmitting}>
            {isSubmitting ? tc('saving') : t('saveRoles')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
