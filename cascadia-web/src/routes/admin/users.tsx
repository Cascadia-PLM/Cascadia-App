// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyRound, Lock, Search, Users } from 'lucide-react'
import { adminUsers_i18n_namespace } from './users.i18n'
import type { AdminUser } from '@/query'
import { Badge, Button, Card, Input } from '@/components/ui'
import { PasswordResetDialog } from '@/components/users/PasswordResetDialog'
import { adminUserListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

export const Route = createFileRoute('/admin/users')({
  component: UsersPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(adminUserListQuery()),
})

function UsersPage() {
  const { t } = useTranslation(adminUsers_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const [searchQuery, setSearchQuery] = useState('')
  const {
    data: users = [],
    isPending,
    error,
  } = useQuery({
    ...adminUserListQuery(searchQuery),
    // Keep the current rows on screen while a new search resolves
    placeholderData: keepPreviousData,
  })

  const [resetUser, setResetUser] = useState<AdminUser | null>(null)

  const handleResetPassword = async (userId: string, password: string) => {
    await apiFetch(`/api/v1/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    })

    await invalidate('users')
  }

  const isLocked = (user: AdminUser) =>
    user.lockedUntil && new Date(user.lockedUntil) > new Date()

  if (isPending) {
    return (
      <div className="min-h-screen bg-canvas p-6">
        <div className="flex items-center gap-2 mb-6">
          <Users size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('userManagement')}
          </h1>
        </div>
        <p className="text-fg-muted">{t('loadingUsers')}</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-canvas p-6">
        <div className="flex items-center gap-2 mb-6">
          <Users size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('userManagement')}
          </h1>
        </div>
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          {error.message}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-canvas p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <Users size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('userManagement')}
          </h1>
        </div>
        <Badge variant="secondary">
          {t('userCount', { count: users.length })}
        </Badge>
      </div>

      {/* Search */}
      <div className="mb-6 max-w-sm">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-muted" />
          <Input
            placeholder={t('searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
      </div>

      {/* Users table */}
      <Card>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc('name')}</TableHead>
                <TableHead>{tc('email')}</TableHead>
                <TableHead>{tc('status')}</TableHead>
                <TableHead>{tc('roles')}</TableHead>
                <TableHead className="text-right">{tc('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium text-fg">
                    {user.name || t('noName')}
                  </TableCell>
                  <TableCell className="text-fg-secondary">
                    {user.email}
                  </TableCell>
                  <TableCell>
                    {isLocked(user) ? (
                      <Badge variant="destructive" className="gap-1">
                        <Lock className="h-3 w-3" />
                        {tc('locked')}
                      </Badge>
                    ) : user.active ? (
                      <Badge
                        variant="plain"
                        className="bg-success-soft text-success-fg"
                      >
                        {tc('active')}
                      </Badge>
                    ) : (
                      <Badge variant="secondary">{tc('inactive')}</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {user.roles.map((role) => (
                        <Badge
                          key={role.id}
                          variant="outline"
                          className="text-xs"
                        >
                          {role.name}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setResetUser(user)}
                    >
                      <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                      {tc('resetPassword')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {users.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="p-8 text-center text-fg-muted"
                  >
                    {t('noUsersFound')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      <PasswordResetDialog
        user={resetUser}
        open={resetUser !== null}
        onClose={() => setResetUser(null)}
        onSave={handleResetPassword}
      />
    </div>
  )
}
