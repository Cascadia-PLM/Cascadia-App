// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit, Eye, Key, MoreVertical, Shield, Trash2 } from 'lucide-react'
import { userTable_i18n_namespace } from './UserTable.i18n'
import type { UserWithRoles } from '@cascadia/commons/auth/types'
import type { DataGridColumn, Row } from '@/components/ui'
import { Badge, Button, DataGrid } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/ContextMenu'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface UserTableProps {
  users: Array<UserWithRoles>
  onEdit?: (user: UserWithRoles) => void
  onDelete?: (user: UserWithRoles) => void
  onManageRoles?: (user: UserWithRoles) => void
  onResetPassword?: (user: UserWithRoles) => void
}

export function UserTable({
  users,
  onEdit,
  onDelete,
  onManageRoles,
  onResetPassword,
}: UserTableProps) {
  const { t } = useTranslation(userTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const columns: Array<DataGridColumn<UserWithRoles>> = [
    {
      id: 'email',
      header: tc('email'),
      accessorKey: 'email',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('searchEmails'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/users/$id"
            params={{ id: row.original.id }}
            className="font-medium text-accent-fg hover:text-accent-fg hover:underline"
          >
            {row.original.email}
          </Link>
        ) : (
          <span className="font-medium">{row.original.email}</span>
        ),
    },
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('searchNames'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'provider',
      header: tc('provider'),
      accessorKey: 'provider',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: t('providerLocal'), value: 'local' },
        { label: t('providerGoogle'), value: 'google' },
        { label: t('providerMicrosoft'), value: 'microsoft' },
        { label: t('providerGithub'), value: 'github' },
      ],
      cell: ({ getValue }) => {
        const value = (getValue() as string) || 'local'
        return (
          <Badge variant="secondary">
            {value === 'local' ? t('providerLocal') : value}
          </Badge>
        )
      },
    },
    {
      id: 'roles',
      header: tc('roles'),
      accessorFn: (row) => {
        // Deduplicate roles by ID for filtering/display
        const uniqueRoles = Array.from(
          new Map(row.roles.map((r) => [r.id, r])).values(),
        )
        return uniqueRoles.map((r) => r.name).join(', ')
      },
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('filterByRole'),
      cell: ({ row }) => {
        const uniqueRoles = Array.from(
          new Map(row.original.roles.map((r) => [r.id, r])).values(),
        )

        return (
          <div className="flex gap-1 flex-wrap">
            {uniqueRoles.length > 0 ? (
              uniqueRoles.map((role) => (
                <Badge key={role.id} variant="default">
                  {role.name}
                </Badge>
              ))
            ) : (
              <span className="text-fg-subtle text-sm">{t('noRoles')}</span>
            )}
          </div>
        )
      },
    },
    {
      id: 'active',
      header: tc('status'),
      accessorKey: 'active',
      enableFiltering: true,
      filterType: 'select',
      filterOptions: [
        { label: tc('active'), value: 'true' },
        { label: tc('inactive'), value: 'false' },
      ],
      cell: ({ getValue }) => {
        const isActive = getValue() as boolean
        return (
          <Badge variant={isActive ? 'success' : 'destructive'}>
            {isActive ? tc('active') : tc('inactive')}
          </Badge>
        )
      },
    },
    {
      id: 'lastLogin',
      header: t('lastLogin'),
      accessorKey: 'lastLogin',
      enableSorting: true,
      cell: ({ getValue }) => {
        const lastLogin = getValue() as string | null
        return lastLogin
          ? new Date(lastLogin).toLocaleDateString()
          : tc('never')
      },
    },
  ]

  const renderRowActions = (row: Row<UserWithRoles>) => {
    const user = row.original
    const hasActions =
      user.id || onEdit || onManageRoles || onResetPassword || onDelete
    if (!hasActions) return null

    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost">
            <MoreVertical className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {user.id && (
            <DropdownMenuItem asChild>
              <Link to="/users/$id" params={{ id: user.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(user)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onManageRoles && (
            <DropdownMenuItem onClick={() => onManageRoles(user)}>
              <Shield className="mr-2 h-4 w-4" />
              {t('manageRoles')}
            </DropdownMenuItem>
          )}
          {onResetPassword && user.provider === 'local' && (
            <DropdownMenuItem onClick={() => onResetPassword(user)}>
              <Key className="mr-2 h-4 w-4" />
              {tc('resetPassword')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(user)}
                className="text-danger-fg focus:text-danger-fg"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {tc('delete')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const renderContextMenuItems = useCallback(
    (row: Row<UserWithRoles>) => {
      const user = row.original
      const hasActions = onEdit || onManageRoles || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(user)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onManageRoles && (
            <ContextMenuItem onClick={() => onManageRoles(user)}>
              <Shield className="mr-2 h-4 w-4" />
              {t('manageRoles')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(user)}
                className="text-danger-fg focus:text-danger-fg"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {tc('delete')}
              </ContextMenuItem>
            </>
          )}
        </>
      )
    },
    [onEdit, onManageRoles, onDelete, t, tc],
  )

  const getRowUrl = useCallback((row: UserWithRoles) => {
    return row.id ? `/users/${row.id}` : undefined
  }, [])

  return (
    <DataGrid
      data={users}
      columns={columns}
      getRowId={(row) => row.id || row.email}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      renderContextMenuItems={renderContextMenuItems}
      emptyMessage={t('noUsersFound')}
      emptyDescription={t('emptyDescription')}
      exportFilename="users"
    />
  )
}
