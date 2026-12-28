// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import {
  Activity,
  Ban,
  MoreHorizontal,
  Pencil,
  Play,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { apiKeyTable_i18n_namespace } from './ApiKeyTable.i18n'
import type { AdminApiKeyRecord, ApiKeyRecord } from '@/query'
import type { ApiKeyStatus } from '@cascadia/commons/auth/api-key-types'
import { Badge, Button } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { common_i18n_namespace } from '@/i18n/common.i18n'

const STATUS_VARIANT: Record<
  ApiKeyStatus,
  'success' | 'warning' | 'secondary' | 'outline'
> = {
  active: 'success',
  disabled: 'warning',
  expired: 'secondary',
  revoked: 'outline',
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** Days remaining, or null when the key does not expire / already lapsed. */
function daysUntil(value: string | null): number | null {
  if (!value) return null
  const ms = new Date(value).getTime() - Date.now()
  if (ms <= 0) return null
  return Math.ceil(ms / (24 * 60 * 60 * 1000))
}

export interface ApiKeyTableProps {
  keys: Array<ApiKeyRecord | AdminApiKeyRecord>
  /** Admin tables show an Owner column; self-service does not. */
  showOwner?: boolean
  onEdit: (key: ApiKeyRecord) => void
  onRotate: (key: ApiKeyRecord) => void
  onToggleDisabled: (key: ApiKeyRecord) => void
  onRevoke: (key: ApiKeyRecord) => void
  onViewActivity: (key: ApiKeyRecord) => void
  busyKeyId?: string | null
}

function hasOwner(
  key: ApiKeyRecord | AdminApiKeyRecord,
): key is AdminApiKeyRecord {
  return 'userEmail' in key
}

export function ApiKeyTable({
  keys,
  showOwner = false,
  onEdit,
  onRotate,
  onToggleDisabled,
  onRevoke,
  onViewActivity,
  busyKeyId,
}: ApiKeyTableProps) {
  const { t } = useTranslation(apiKeyTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  const statusLabel = (status: ApiKeyStatus): string => {
    switch (status) {
      case 'active':
        return tc('active')
      case 'disabled':
        return tc('disabled')
      case 'expired':
        return t('statusExpired')
      case 'revoked':
        return t('statusRevoked')
    }
  }

  if (keys.length === 0) {
    return <p className="text-sm text-fg-muted">{t('empty')}</p>
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tc('name')}</TableHead>
            {showOwner && <TableHead>{t('owner')}</TableHead>}
            <TableHead>{t('permissions')}</TableHead>
            <TableHead>{tc('roles')}</TableHead>
            <TableHead>{t('expires')}</TableHead>
            <TableHead>{tc('lastUsed')}</TableHead>
            <TableHead>{tc('status')}</TableHead>
            <TableHead className="text-right">{tc('actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {keys.map((key) => {
            const remaining = daysUntil(key.expiresAt)
            const isRevoked = key.status === 'revoked'
            const permissionCount = key.permissions
              ? Object.keys(key.permissions).length
              : null

            return (
              <TableRow key={key.id}>
                <TableCell>
                  <div className="font-medium">{key.name}</div>
                  <code className="text-xs text-fg-muted">
                    {key.keyPrefix}…
                  </code>
                  {key.rotatedAt && (
                    <div className="text-xs text-fg-muted">
                      {t('rotated', { date: formatDate(key.rotatedAt) })}
                    </div>
                  )}
                </TableCell>

                {showOwner && (
                  <TableCell>
                    {hasOwner(key) ? (
                      <>
                        <div>{key.userName ?? '—'}</div>
                        <div className="text-xs text-fg-muted">
                          {key.userEmail}
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                )}

                <TableCell>
                  {permissionCount === null ? (
                    <Badge variant="outline" className="text-xs">
                      {t('allOwnerPermissions')}
                    </Badge>
                  ) : (
                    <span className="text-xs">
                      {t('resourceCount', { count: permissionCount })}
                    </span>
                  )}
                </TableCell>

                <TableCell>
                  {key.roles === null ? (
                    <span
                      className="inline-flex items-center gap-1 text-xs text-warning-fg"
                      title={t('allOwnerRolesTitle')}
                    >
                      <ShieldAlert className="w-3 h-3" />
                      {t('allOwnerRoles')}
                    </span>
                  ) : key.roles.length === 0 ? (
                    <Badge variant="secondary" className="text-xs">
                      {tc('none')}
                    </Badge>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {key.roles.map((role) => (
                        <Badge
                          key={role}
                          variant="secondary"
                          className="text-xs"
                        >
                          {role}
                        </Badge>
                      ))}
                    </div>
                  )}
                </TableCell>

                <TableCell>
                  <div>{formatDate(key.expiresAt)}</div>
                  {remaining !== null && remaining <= 14 && (
                    <div className="text-xs text-warning-fg">
                      {t('daysLeft', { count: remaining })}
                    </div>
                  )}
                </TableCell>

                <TableCell>{formatDate(key.lastUsedAt)}</TableCell>

                <TableCell>
                  <Badge
                    variant={STATUS_VARIANT[key.status]}
                    className="text-xs capitalize"
                  >
                    {statusLabel(key.status)}
                  </Badge>
                </TableCell>

                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyKeyId === key.id}
                        aria-label={t('actionsFor', { name: key.name })}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onViewActivity(key)}>
                        <Activity className="w-4 h-4 mr-2" />
                        {t('viewActivity')}
                      </DropdownMenuItem>

                      {/* A revoked key is a historical record: readable, not
                          editable. Everything below would be a no-op on it. */}
                      {!isRevoked && (
                        <>
                          <DropdownMenuItem onClick={() => onEdit(key)}>
                            <Pencil className="w-4 h-4 mr-2" />
                            {t('editNameScope')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => onToggleDisabled(key)}
                          >
                            {key.status === 'disabled' ? (
                              <>
                                <Play className="w-4 h-4 mr-2" />
                                {tc('enable')}
                              </>
                            ) : (
                              <>
                                <Ban className="w-4 h-4 mr-2" />
                                {tc('disable')}
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => onRotate(key)}>
                            <RefreshCw className="w-4 h-4 mr-2" />
                            {t('rotateSecret')}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => onRevoke(key)}
                            className="text-danger-fg focus:text-danger-fg"
                          >
                            <Ban className="w-4 h-4 mr-2" />
                            {t('revokePermanently')}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
