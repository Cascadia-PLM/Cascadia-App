// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Shield, Trash2, UserPlus } from 'lucide-react'
import { programTeamCard_i18n_namespace } from './ProgramTeamCard.i18n'
import type {
  Program,
  ProgramMember,
  ProgramMemberRole,
} from '@cascadia/commons/types/program'
import type { ProgramTeamCardMessageKey } from './ProgramTeamCard.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  activeUserListQuery,
  authSessionQuery,
  programMembersQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

const ROLE_VALUES: Array<ProgramMemberRole> = [
  'admin',
  'lead',
  'engineer',
  'viewer',
]

const ROLE_LABEL_KEYS: Record<ProgramMemberRole, ProgramTeamCardMessageKey> = {
  admin: 'roleAdmin',
  lead: 'roleLead',
  engineer: 'roleEngineer',
  viewer: 'roleViewer',
}

function roleVariant(
  role: string,
): 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'outline' {
  switch (role) {
    case 'admin':
      return 'destructive'
    case 'lead':
      return 'warning'
    case 'engineer':
      return 'default'
    default:
      return 'secondary'
  }
}

function flagBadge(label: string, on: boolean | null) {
  return (
    <Badge
      variant={on ? 'success' : 'outline'}
      className={on ? '' : 'opacity-50'}
    >
      {label}
    </Badge>
  )
}

/**
 * The program's team: who is a member, in which program role, with which
 * ECO/product flags.
 *
 * Everyone with access to the program sees the list; add/edit/remove render
 * only for program admins (add also for leads, without the admin role
 * option) and top-level administrators. That gating is presentation only —
 * every mutation is re-checked server-side by the members routes.
 */
export function ProgramTeamCard({ program }: { program: Program }) {
  const { data: members = [] } = useQuery(programMembersQuery(program.id))
  const { data: session } = useQuery(authSessionQuery())
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { t } = useTranslation(programTeamCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const roleOptions = ROLE_VALUES.map((value) => ({
    value,
    label: t(ROLE_LABEL_KEYS[value] as never),
  }))

  const isSystemAdmin = session?.setupStatus?.isAdmin ?? false
  const isProgramAdmin = program.userRole === 'admin' || isSystemAdmin
  const canAddMembers = isProgramAdmin || program.userRole === 'lead'
  // A lead may add members but not mint admins — mirror the server rule so
  // the option is not offered and then rejected.
  const grantableRoles = isProgramAdmin
    ? roleOptions
    : roleOptions.filter((r) => r.value !== 'admin')

  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<ProgramMember | null>(null)

  const removeMember = (member: ProgramMember) => {
    confirm({
      title: t('removeMember'),
      description: t('removeMemberDescription', {
        name: member.user.name ?? member.user.email,
        code: program.code,
      }),
      actionLabel: tc('remove'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(
            `/api/v1/programs/${program.id}/members/${member.userId}`,
            { method: 'DELETE' },
          )
          showSuccess(
            t('memberRemoved'),
            t('memberRemovedDescription', { email: member.user.email }),
          )
          await invalidate('programs')
        } catch (error) {
          handleError(error, { title: t('failedToRemoveMember') })
        }
      },
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>{t('team')}</CardTitle>
          <CardDescription>
            {t('memberCount', { count: members.length })}
          </CardDescription>
        </div>
        {canAddMembers && (
          <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus className="h-4 w-4 mr-2" />
            {t('addMember')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('memberColumn')}</TableHead>
              <TableHead>{t('roleColumn')}</TableHead>
              <TableHead>{t('permissionsColumn')}</TableHead>
              <TableHead>{t('joinedColumn')}</TableHead>
              {isProgramAdmin && <TableHead className="w-24" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow key={member.id}>
                <TableCell>
                  <div>
                    <p className="font-medium text-fg">
                      {member.user.name ?? member.user.email}
                    </p>
                    <p className="text-sm text-fg-muted">{member.user.email}</p>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={roleVariant(member.role)}>
                    {t(ROLE_LABEL_KEYS[member.role] as never)}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {flagBadge(t('canCreateEco'), member.canCreateEco)}
                    {flagBadge(t('canApproveEco'), member.canApproveEco)}
                    {flagBadge(t('canManageDesigns'), member.canManageDesigns)}
                  </div>
                </TableCell>
                <TableCell className="text-fg-muted">
                  {new Date(member.joinedAt).toLocaleDateString()}
                </TableCell>
                {isProgramAdmin && (
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t('editRolePermissions')}
                        onClick={() => setEditing(member)}
                      >
                        <Shield className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t('removeFromProgram')}
                        onClick={() => removeMember(member)}
                      >
                        <Trash2 className="h-4 w-4 text-danger-fg" />
                      </Button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>

      {canAddMembers && (
        <AddMemberDialog
          program={program}
          existingUserIds={members.map((m) => m.userId)}
          grantableRoles={grantableRoles}
          open={addOpen}
          onOpenChange={setAddOpen}
        />
      )}
      {editing && (
        <EditMemberDialog
          program={program}
          member={editing}
          onOpenChange={(open) => {
            if (!open) setEditing(null)
          }}
        />
      )}
    </Card>
  )
}

function AddMemberDialog({
  program,
  existingUserIds,
  grantableRoles,
  open,
  onOpenChange,
}: {
  program: Program
  existingUserIds: Array<string>
  grantableRoles: Array<{ value: ProgramMemberRole; label: string }>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { t } = useTranslation(programTeamCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // Only fetch the picker list once the dialog is opened by someone who may
  // add members.
  const { data: users = [] } = useQuery({
    ...activeUserListQuery(),
    enabled: open,
  })

  const [userId, setUserId] = useState('')
  const userLabelId = useId()
  const [role, setRole] = useState<ProgramMemberRole>('engineer')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const candidates = users.filter((u) => !existingUserIds.includes(u.id))

  const handleAdd = async () => {
    if (!userId) return
    setIsSubmitting(true)
    try {
      await apiFetch(`/api/v1/programs/${program.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId, role }),
      })
      showSuccess(t('memberAdded'), t('memberAddedDescription'))
      setUserId('')
      setRole('engineer')
      onOpenChange(false)
      await invalidate('programs')
    } catch (error) {
      handleError(error, { title: t('failedToAddMember') })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('addTeamMember')}</DialogTitle>
          <DialogDescription>
            {t('addTeamMemberDescription', { code: program.code })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label id={userLabelId}>{t('user')}</Label>
            <SearchableSelect
              aria-labelledby={userLabelId}
              value={userId}
              onValueChange={setUserId}
              options={candidates.map((u) => ({
                value: u.id,
                label: u.name ? `${u.name} (${u.email})` : u.email,
              }))}
              placeholder={t('selectUserPlaceholder')}
              searchPlaceholder={t('searchUsersPlaceholder')}
              emptyMessage={t('noUsersAvailable')}
            />
          </div>
          <div className="space-y-2">
            <Label>{t('programRole')}</Label>
            <Select
              value={role}
              onValueChange={(v) => setRole(v as ProgramMemberRole)}
            >
              <SelectTrigger aria-label={t('programRole')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {grantableRoles.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button onClick={handleAdd} disabled={!userId || isSubmitting}>
            {isSubmitting ? tc('adding') : t('addMember')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EditMemberDialog({
  program,
  member,
  onOpenChange,
}: {
  program: Program
  member: ProgramMember
  onOpenChange: (open: boolean) => void
}) {
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { t } = useTranslation(programTeamCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  const [role, setRole] = useState<ProgramMemberRole>(member.role)
  const [canCreateEco, setCanCreateEco] = useState(!!member.canCreateEco)
  const [canApproveEco, setCanApproveEco] = useState(!!member.canApproveEco)
  const [canManageDesigns, setCanManageDesigns] = useState(
    !!member.canManageDesigns,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSave = async () => {
    setIsSubmitting(true)
    try {
      await apiFetch(
        `/api/v1/programs/${program.id}/members/${member.userId}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            role,
            canCreateEco,
            canApproveEco,
            canManageDesigns,
          }),
        },
      )
      showSuccess(
        t('memberUpdated'),
        t('memberUpdatedDescription', { email: member.user.email }),
      )
      onOpenChange(false)
      await invalidate('programs')
    } catch (error) {
      handleError(error, { title: t('failedToUpdateMember') })
    } finally {
      setIsSubmitting(false)
    }
  }

  const flags: Array<{
    label: string
    value: boolean
    set: (v: boolean) => void
  }> = [
    {
      label: t('canCreateChangeOrders'),
      value: canCreateEco,
      set: setCanCreateEco,
    },
    {
      label: t('canApproveChangeOrders'),
      value: canApproveEco,
      set: setCanApproveEco,
    },
    {
      label: t('canManageDesignsFlag'),
      value: canManageDesigns,
      set: setCanManageDesigns,
    },
  ]

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('editTeamMember')}</DialogTitle>
          <DialogDescription>
            {t('editTeamMemberDescription', {
              name: member.user.name ?? member.user.email,
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t('programRole')}</Label>
            <Select
              value={role}
              onValueChange={(v) => setRole(v as ProgramMemberRole)}
            >
              <SelectTrigger aria-label={t('programRole')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLE_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(ROLE_LABEL_KEYS[value] as never)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-3">
            {flags.map((flag) => (
              <label
                key={flag.label}
                className="flex items-center gap-3 cursor-pointer"
              >
                <Checkbox
                  checked={flag.value}
                  onCheckedChange={(checked) => flag.set(checked === true)}
                />
                <span className="text-sm text-fg">{flag.label}</span>
              </label>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button onClick={handleSave} disabled={isSubmitting}>
            {isSubmitting ? tc('saving') : tc('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
