// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useForm } from '@tanstack/react-form'
import { useTranslation } from 'react-i18next'
import {
  userCreateSchema,
  userUpdateSchema,
} from '@cascadia/commons/auth/types'
import { userForm_i18n_namespace } from './UserForm.i18n'
import { zodValidator } from '@/form-validation'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Button,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

interface UserFormProps {
  user?: {
    email?: string
    name?: string
    provider?: string
    providerId?: string
    active?: boolean
  }
  mode: 'create' | 'edit'
  onSubmit: (data: any) => void | Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
}

export function UserForm({
  user,
  mode,
  onSubmit,
  onCancel,
  isSubmitting,
}: UserFormProps) {
  const { t } = useTranslation(userForm_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const schema = mode === 'create' ? userCreateSchema : userUpdateSchema

  const form = useForm({
    defaultValues: {
      email: user?.email || '',
      name: user?.name || '',
      password: '',
      provider: user?.provider || 'local',
      providerId: user?.providerId || '',
      active: user?.active ?? true,
    },
    validators: {
      onSubmit: zodValidator(schema),
    },
    onSubmit: async ({ value }) => {
      if (mode === 'edit') {
        const { active: _active, password: _password, ...editable } = value
        await onSubmit(editable)
        return
      }
      await onSubmit(value)
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        form.handleSubmit()
      }}
      className="space-y-6"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Email */}
        <form.Field name="email">
          {(field) => (
            <FormField
              label={tc('email')}
              required
              error={field.state.meta.errors[0]}
              helpText={t('emailHelp')}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                type="email"
                placeholder="user@example.com"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Name */}
        <form.Field name="name">
          {(field) => (
            <FormField
              label={tc('name')}
              required
              error={field.state.meta.errors[0]}
              helpText={t('nameHelp')}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="John Doe"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Password (only for create mode) */}
        {mode === 'create' && (
          <form.Field name="password">
            {(field) => (
              <FormField
                label={t('password')}
                required
                error={field.state.meta.errors[0]}
                helpText={t('passwordHelp')}
              >
                <Input
                  name={field.name}
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  onBlur={field.handleBlur}
                  type="password"
                  placeholder="••••••••"
                  error={!!field.state.meta.errors.length}
                />
              </FormField>
            )}
          </form.Field>
        )}

        {/* Provider */}
        <form.Field name="provider">
          {(field) => (
            <FormField
              label={tc('provider')}
              error={field.state.meta.errors[0]}
              helpText={t('providerHelp')}
            >
              <Select
                value={field.state.value}
                onValueChange={(value) => field.handleChange(value)}
              >
                <SelectTrigger error={field.state.meta.errors.length > 0}>
                  <SelectValue placeholder={t('selectProvider')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="local">{t('providerLocal')}</SelectItem>
                  <SelectItem value="azure">Azure AD</SelectItem>
                  <SelectItem value="google">Google</SelectItem>
                  <SelectItem value="github">GitHub</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Provider ID (only if provider is not local) */}
        <form.Field name="provider">
          {(providerField) => (
            <>
              {providerField.state.value !== 'local' && (
                <form.Field name="providerId">
                  {(field) => (
                    <FormField
                      label={t('providerId')}
                      error={field.state.meta.errors[0]}
                      helpText={t('providerIdHelp')}
                    >
                      <Input
                        name={field.name}
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                        onBlur={field.handleBlur}
                        placeholder={t('providerIdPlaceholder')}
                        error={!!field.state.meta.errors.length}
                      />
                    </FormField>
                  )}
                </form.Field>
              )}
            </>
          )}
        </form.Field>

        {/* Account status has its own endpoint so deactivation can revoke sessions. */}
        {mode === 'create' && (
          <form.Field name="active">
            {(field) => (
              <FormField
                label={t('activeStatus')}
                error={field.state.meta.errors[0]}
                helpText={t('activeStatusHelp')}
              >
                <Select
                  value={field.state.value ? 'true' : 'false'}
                  onValueChange={(value) =>
                    field.handleChange(value === 'true')
                  }
                >
                  <SelectTrigger error={field.state.meta.errors.length > 0}>
                    <SelectValue placeholder={t('selectStatus')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">{tc('active')}</SelectItem>
                    <SelectItem value="false">{tc('inactive')}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </form.Field>
        )}
      </div>

      {/* Form Actions */}
      <div className="flex justify-end gap-4 pt-4 border-t">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {tc('cancel')}
          </Button>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? tc('saving')
            : mode === 'create'
              ? t('createUser')
              : t('updateUser')}
        </Button>
      </div>
    </form>
  )
}
