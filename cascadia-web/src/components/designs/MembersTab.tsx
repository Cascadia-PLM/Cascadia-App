// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { common_i18n_namespace } from '@/i18n/common.i18n'


import { useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ExternalLink,
  Eye,
  Loader2,
  MoreVertical,
  Package,
  Plus,
  UserMinus,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { membersTab_i18n_namespace } from './MembersTab.i18n'

import { AddMemberDialog } from './AddMemberDialog'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'

interface MemberDesign {
  id: string
  code: string
  name: string
  description: string | null
  designType: string
  itemCount: number
  hasReleases: boolean
  latestTag: string | null
  createdAt: string
}

interface MembersTabProps {
  designId: string
  designCode: string
  programId: string | null
  readOnly?: boolean
}

export function MembersTab({
  designId,
  designCode,
  programId,
  readOnly = false,
}: MembersTabProps) {
  const { t } = useTranslation(membersTab_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const [members, setMembers] = useState<Array<MemberDesign>>([])
  const [loading, setLoading] = useState(true)
  const [addDialogOpen, setAddDialogOpen] = useState(false)

  // Fetch family members
  const fetchMembers = useCallback(async () => {
    setLoading(true)
    try {
      const response = await apiFetch<{
        data: { members: Array<MemberDesign> }
      }>(`/api/v1/designs/${designId}/members`)
      setMembers(response.data.members)
    } catch {
      setMembers([])
    } finally {
      setLoading(false)
    }
  }, [designId])

  useEffect(() => {
    fetchMembers()
  }, [fetchMembers])

  // Handle removing a member from the family
  const handleRemoveMember = (memberId: string, memberCode: string) => {
    confirm({
      title: t('removeTitle'),
      description: t('removeDescription', {
        member: memberCode,
        family: designCode,
      }),
      actionLabel: tc('remove'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(
            `/api/v1/designs/${designId}/members?designId=${memberId}`,
            {
              method: 'DELETE',
            },
          )
          await fetchMembers()
        } catch (error) {
          handleError(error, { title: t('removeFailed') })
        }
      },
    })
  }

  // Handle successful member add
  const handleMemberAdded = () => {
    setAddDialogOpen(false)
    fetchMembers()
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t('memberDesigns')}</CardTitle>
              <CardDescription>
                {t('count', { count: members.length })}
              </CardDescription>
            </div>
            {!readOnly && (
              <Button onClick={() => setAddDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                {t('addMember')}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <div className="text-center py-12 border rounded-lg">
              <Package className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
              <p className="text-fg-muted">{t('emptyTitle')}</p>
              <p className="text-sm text-fg-subtle mt-2">
                {t('emptyDescription')}
              </p>
              {!readOnly && (
                <Button
                  onClick={() => setAddDialogOpen(true)}
                  className="mt-4"
                  variant="outline"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {t('addMemberDesign')}
                </Button>
              )}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc('code')}</TableHead>
                  <TableHead>{tc('name')}</TableHead>
                  <TableHead className="text-right">{t('items')}</TableHead>
                  <TableHead>{tc('status')}</TableHead>
                  <TableHead>{t('latestBaseline')}</TableHead>
                  <TableHead className="text-right">{tc('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell>
                      <Link
                        to="/designs/$id"
                        params={{ id: member.id }}
                        className="font-medium text-accent-fg hover:underline flex items-center gap-2"
                      >
                        <Package className="h-4 w-4" />
                        {member.code}
                      </Link>
                    </TableCell>
                    <TableCell className="text-fg-secondary">
                      {member.name}
                    </TableCell>
                    <TableCell className="text-right">
                      {member.itemCount}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={member.hasReleases ? 'success' : 'secondary'}
                      >
                        {member.hasReleases
                          ? t('hasReleases')
                          : t('inDevelopment')}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {member.latestTag ? (
                        <Badge variant="outline">{member.latestTag}</Badge>
                      ) : (
                        <span className="text-fg-subtle">-</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                          >
                            <MoreVertical className="h-4 w-4" />
                            <span className="sr-only">{t('openMenu')}</span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link to="/designs/$id" params={{ id: member.id }}>
                              <Eye className="mr-2 h-4 w-4" />
                              {t('viewDesign')}
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link
                              to="/designs/$id"
                              params={{ id: member.id }}
                              target="_blank"
                            >
                              <ExternalLink className="mr-2 h-4 w-4" />
                              {t('openInNewTab')}
                            </Link>
                          </DropdownMenuItem>
                          {!readOnly && (
                            <DropdownMenuItem
                              onClick={() =>
                                handleRemoveMember(member.id, member.code)
                              }
                              className="text-warning-fg focus:text-warning-fg"
                            >
                              <UserMinus className="mr-2 h-4 w-4" />
                              {t('removeFromFamily')}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add Member Dialog */}
      <AddMemberDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        familyDesignId={designId}
        familyDesignCode={designCode}
        programId={programId}
        existingMemberIds={members.map((m) => m.id)}
        onSuccess={handleMemberAdded}
      />
    </>
  )
}
