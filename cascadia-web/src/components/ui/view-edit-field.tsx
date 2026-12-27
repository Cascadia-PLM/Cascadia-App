// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { viewEditField_i18n_namespace } from './view-edit-field.i18n'
import { Input } from './Input'
import { Textarea } from './Textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './Select'
import { Badge } from './Badge'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { cn } from '@/utils'

interface BaseFieldProps {
  label: string
  isEditing: boolean
  className?: string
  required?: boolean
  /**
   * Keep the label for assistive technology but hide it on screen — for a
   * field whose card title already says what it is (a Description card).
   */
  hideLabel?: boolean
}

/**
 * Whether the fields being rendered sit directly inside a {@link FieldList}.
 *
 * A field is a label/value pair. Inside a description list that pair is a
 * `<dt>`/`<dd>` group, which is what lets a screen reader announce the list and
 * read each label with its value. Outside one, `<dt>`/`<dd>` is invalid HTML
 * and the pairing is lost, so the fields fall back to neutral markup with the
 * same layout. A field that is forgotten outside a list stays valid.
 */
const FieldListContext = React.createContext(false)

/**
 * A description list of `ViewEdit*` fields. Use it instead of a raw `<dl>`.
 *
 * Every direct child must be a field (or a hand-written
 * `<div><dt/><dd/></div>` group): a wrapper `<div>` between the list and a
 * field breaks the list the same way a missing list does. To put something
 * beside a field's value, use its `adornment`; to span columns, give the
 * field the `className`.
 */
export function FieldList({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <FieldListContext.Provider value={true}>
      <dl className={className}>{children}</dl>
    </FieldListContext.Provider>
  )
}

/**
 * The value half of a field: a `<dd>` inside a {@link FieldList}, a `<div>`
 * outside one. Resets the context, so a list nested inside a value starts its
 * own.
 */
function FieldValue({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  const inList = React.useContext(FieldListContext)
  const Tag = inList ? 'dd' : 'div'
  return (
    <FieldListContext.Provider value={false}>
      <Tag className={className}>{children}</Tag>
    </FieldListContext.Provider>
  )
}

/**
 * The label half of a field: a `<dt>` inside a {@link FieldList}, a `<div>`
 * outside one — associated with its control.
 *
 * How the association is made depends on what the control actually renders. A
 * native `<input>`/`<textarea>` takes `htmlFor` — and a `<label>` inside a
 * `<dt>` is valid HTML. A Radix `SelectTrigger` renders a `<button>`, and
 * `htmlFor` → button association is unreliable across assistive technology, so
 * those pass `labelId` instead and set `aria-labelledby` on the trigger.
 *
 * In view mode there is nothing to associate: the value sits in the `<dd>`,
 * which the definition list already pairs with this `<dt>`.
 */
function FieldLabel({
  label,
  isEditing,
  required,
  htmlFor,
  labelId,
  hidden,
}: {
  label: string
  isEditing: boolean
  required?: boolean
  htmlFor?: string
  labelId?: string
  hidden?: boolean
}) {
  const inList = React.useContext(FieldListContext)
  const Tag = inList ? 'dt' : 'div'
  const marker =
    required && isEditing ? (
      <span className="text-danger-fg ml-1" aria-hidden="true">
        *
      </span>
    ) : null

  return (
    <Tag
      className={cn('text-sm font-medium text-fg-muted', hidden && 'sr-only')}
    >
      {isEditing && htmlFor ? (
        <label htmlFor={htmlFor}>{label}</label>
      ) : (
        <span id={labelId}>{label}</span>
      )}
      {marker}
    </Tag>
  )
}

// Text Field
interface ViewEditTextProps extends BaseFieldProps {
  value: string | null | undefined
  onChange: (value: string) => void
  placeholder?: string
  emptyText?: string
  inputType?: string
  'data-testid'?: string
}

export function ViewEditText({
  label,
  value,
  onChange,
  isEditing,
  placeholder,
  emptyText = '-',
  inputType,
  className,
  required,
  hideLabel,
  'data-testid': testId,
}: ViewEditTextProps) {
  const id = React.useId()

  return (
    <div className={className}>
      <FieldLabel
        label={label}
        isEditing={isEditing}
        required={required}
        hidden={hideLabel}
        htmlFor={id}
      />
      <FieldValue className="mt-1">
        {isEditing ? (
          <Input
            id={id}
            aria-required={required || undefined}
            type={inputType ?? 'text'}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full"
            data-testid={testId}
          />
        ) : (
          <span className="text-sm text-fg">{value || emptyText}</span>
        )}
      </FieldValue>
    </div>
  )
}

// Textarea Field
interface ViewEditTextareaProps extends BaseFieldProps {
  value: string | null | undefined
  onChange: (value: string) => void
  placeholder?: string
  emptyText?: string
  rows?: number
}

export function ViewEditTextarea({
  label,
  value,
  onChange,
  isEditing,
  placeholder,
  emptyText = '-',
  rows = 3,
  className,
  required,
  hideLabel,
}: ViewEditTextareaProps) {
  const id = React.useId()

  return (
    <div className={className}>
      <FieldLabel
        label={label}
        isEditing={isEditing}
        required={required}
        hidden={hideLabel}
        htmlFor={id}
      />
      <FieldValue className="mt-1">
        {isEditing ? (
          <Textarea
            id={id}
            aria-required={required || undefined}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={rows}
            className="w-full"
          />
        ) : (
          <span className="text-sm text-fg whitespace-pre-wrap block">
            {value || emptyText}
          </span>
        )}
      </FieldValue>
    </div>
  )
}

// Select Field
interface SelectOption {
  value: string
  label: string
}

interface ViewEditSelectProps extends BaseFieldProps {
  value: string | null | undefined
  onChange: (value: string) => void
  options: Array<SelectOption>
  placeholder?: string
  emptyText?: string
  'data-testid'?: string
  /** Shown beside the value or control, inside the value cell. */
  adornment?: React.ReactNode
  /** Size the select to its content instead of the full width. */
  compact?: boolean
}

export function ViewEditSelect({
  label,
  value,
  onChange,
  isEditing,
  options,
  placeholder,
  emptyText = '-',
  className,
  required,
  hideLabel,
  'data-testid': testId,
  adornment,
  compact = false,
}: ViewEditSelectProps) {
  const { t: tc } = useTranslation(common_i18n_namespace)
  const resolvedPlaceholder = placeholder ?? tc('select')
  const selectedOption = options.find((opt) => opt.value === value)
  const labelId = React.useId()

  const select = (
    <Select value={value || ''} onValueChange={onChange}>
      <SelectTrigger
        className="w-full"
        aria-labelledby={labelId}
        aria-required={required || undefined}
      >
        <SelectValue placeholder={resolvedPlaceholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <div className={className} data-testid={testId}>
      <FieldLabel
        label={label}
        isEditing={isEditing}
        required={required}
        hidden={hideLabel}
        labelId={labelId}
      />
      <FieldValue
        className={cn(
          'mt-1',
          (compact || adornment != null) && 'flex items-center gap-4',
        )}
      >
        {isEditing ? (
          compact ? (
            // A flex item sized by its content: the trigger's full width
            // resolves against this wrapper, not the row.
            <div>{select}</div>
          ) : (
            select
          )
        ) : (
          <span className="text-sm text-fg">
            {selectedOption?.label || emptyText}
          </span>
        )}
        {adornment}
      </FieldValue>
    </div>
  )
}

// Number Field with optional unit
interface ViewEditNumberProps extends BaseFieldProps {
  value: number | string | null | undefined
  onChange: (value: string) => void
  unit?: string
  unitOptions?: Array<SelectOption>
  unitValue?: string
  onUnitChange?: (value: string) => void
  placeholder?: string
  emptyText?: string
  step?: string
  min?: number
  max?: number
}

export function ViewEditNumber({
  label,
  value,
  onChange,
  isEditing,
  unit,
  unitOptions,
  unitValue,
  onUnitChange,
  placeholder,
  emptyText = '-',
  step = '1',
  min,
  max,
  className,
  required,
  hideLabel,
}: ViewEditNumberProps) {
  const { t } = useTranslation(viewEditField_i18n_namespace)
  const displayValue =
    value !== null && value !== undefined && value !== ''
      ? `${value}${unit ? ` ${unit}` : ''}${unitValue ? ` ${unitValue}` : ''}`
      : emptyText

  const id = React.useId()

  return (
    <div className={className}>
      <FieldLabel
        label={label}
        isEditing={isEditing}
        required={required}
        hidden={hideLabel}
        htmlFor={id}
      />
      <FieldValue className="mt-1">
        {isEditing ? (
          <div className="flex gap-2">
            <Input
              id={id}
              aria-required={required || undefined}
              type="number"
              value={value ?? ''}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              step={step}
              min={min}
              max={max}
              className="flex-1"
            />
            {unitOptions && onUnitChange ? (
              <Select value={unitValue || ''} onValueChange={onUnitChange}>
                <SelectTrigger
                  className="w-24"
                  aria-label={t('unit', { label })}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {unitOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : unit ? (
              <span className="flex items-center text-fg-secondary px-2">
                {unit}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-sm text-fg">{displayValue}</span>
        )}
      </FieldValue>
    </div>
  )
}

// Currency Field
interface ViewEditCurrencyProps extends BaseFieldProps {
  value: number | string | null | undefined
  onChange: (value: string) => void
  currency?: string
  currencyOptions?: Array<SelectOption>
  onCurrencyChange?: (value: string) => void
  placeholder?: string
  emptyText?: string
}

export function ViewEditCurrency({
  label,
  value,
  onChange,
  isEditing,
  currency = 'USD',
  currencyOptions,
  onCurrencyChange,
  placeholder,
  emptyText = '-',
  className,
  required,
  hideLabel,
}: ViewEditCurrencyProps) {
  const { t } = useTranslation(viewEditField_i18n_namespace)
  const displayValue =
    value !== null && value !== undefined && value !== ''
      ? `${currency} ${parseFloat(String(value)).toFixed(2)}`
      : emptyText

  const id = React.useId()

  return (
    <div className={className}>
      <FieldLabel
        label={label}
        isEditing={isEditing}
        required={required}
        hidden={hideLabel}
        htmlFor={id}
      />
      <FieldValue className="mt-1">
        {isEditing ? (
          <div className="flex gap-2">
            {currencyOptions && onCurrencyChange ? (
              <Select value={currency} onValueChange={onCurrencyChange}>
                <SelectTrigger
                  className="w-24"
                  aria-label={t('currency', { label })}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencyOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="flex items-center text-fg-secondary px-2">
                {currency}
              </span>
            )}
            <Input
              id={id}
              aria-required={required || undefined}
              type="number"
              value={value ?? ''}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              step="0.01"
              className="flex-1"
            />
          </div>
        ) : (
          <span className="text-sm font-medium text-fg">{displayValue}</span>
        )}
      </FieldValue>
    </div>
  )
}

// Badge/Status Field (read-only displays as badge, edit mode uses select)
interface ViewEditBadgeProps extends BaseFieldProps {
  value: string | null | undefined
  onChange: (value: string) => void
  options: Array<SelectOption>
  variant?: (
    value: string,
  ) =>
    'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'outline'
  placeholder?: string
  emptyText?: string
  readOnly?: boolean // Some badge fields are always read-only (like state)
}

export function ViewEditBadge({
  label,
  value,
  onChange,
  isEditing,
  options,
  variant,
  placeholder,
  emptyText = '-',
  readOnly = false,
  className,
  required,
  hideLabel,
}: ViewEditBadgeProps) {
  const { t: tc } = useTranslation(common_i18n_namespace)
  const resolvedPlaceholder = placeholder ?? tc('select')
  const selectedOption = options.find((opt) => opt.value === value)
  const badgeVariant = variant ? variant(value || '') : 'default'

  const labelId = React.useId()

  return (
    <div className={className}>
      <FieldLabel
        label={label}
        isEditing={isEditing && !readOnly}
        required={required}
        hidden={hideLabel}
        labelId={labelId}
      />
      <FieldValue className="mt-1">
        {isEditing && !readOnly ? (
          <Select value={value || ''} onValueChange={onChange}>
            <SelectTrigger
              className="w-full"
              aria-labelledby={labelId}
              aria-required={required || undefined}
            >
              <SelectValue placeholder={resolvedPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : value ? (
          <Badge variant={badgeVariant}>{selectedOption?.label || value}</Badge>
        ) : (
          <span className="text-fg-muted">{emptyText}</span>
        )}
      </FieldValue>
    </div>
  )
}

// Static display field (always read-only, used for IDs, dates, etc.)
interface ViewEditStaticProps {
  label: string
  value: React.ReactNode
  className?: string
  mono?: boolean
}

export function ViewEditStatic({
  label,
  value,
  className,
  mono = false,
}: ViewEditStaticProps) {
  return (
    <div className={className}>
      <FieldLabel label={label} isEditing={false} />
      <FieldValue
        className={cn(
          'mt-1 text-sm text-fg inline-block',
          mono && 'text-sm font-mono text-fg-secondary',
        )}
      >
        {value || '-'}
      </FieldValue>
    </div>
  )
}
