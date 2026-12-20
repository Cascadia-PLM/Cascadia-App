// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useId,
} from 'react'
import { Label } from './Label'
import type { ReactElement, ReactNode } from 'react'
import { cn } from '@/utils'

/**
 * The id of the first child that brings its own. A label points at one
 * control, so the first form control wins when several are nested here.
 */
function findChildId(children: ReactNode): string | undefined {
  for (const child of Children.toArray(children)) {
    if (isValidElement(child)) {
      const { id } = (child as ReactElement<{ id?: string }>).props
      if (id) {
        return id
      }
    }
  }
  return undefined
}

/**
 * What a FormField knows about its control, for a control that is not the
 * direct child the clone below reaches. A Radix `<Select>` root renders no
 * element, so the id handed to it went nowhere and the label named nothing;
 * `SelectTrigger` reads this instead.
 */
export interface FormFieldControlProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
  'aria-required'?: true
}

const FormFieldContext = createContext<FormFieldControlProps | null>(null)

/** The enclosing FormField's control props, or null outside one. */
export function useFormFieldControl(): FormFieldControlProps | null {
  return useContext(FormFieldContext)
}

export interface FormFieldProps {
  label?: string
  error?: string
  helpText?: string
  required?: boolean
  children: ReactNode
  className?: string
  /** Optional ID for the form control. If not provided, one will be auto-generated. */
  id?: string
}

const FORM_ELEMENTS = new Set(['input', 'textarea', 'select', 'button'])

export function FormField({
  label,
  error,
  helpText,
  required,
  children,
  className,
  id: providedId,
}: FormFieldProps) {
  const generatedId = useId()
  // A child that already carries an id keeps it (the clone below only fills
  // one in when it is missing), so the label and the described-by ids have to
  // follow that id rather than the generated one they would never match.
  const fieldId = providedId ?? findChildId(children) ?? generatedId
  const errorId = `${fieldId}-error`
  const helpId = `${fieldId}-help`

  // Determine aria-describedby value
  const describedBy = error ? errorId : helpText ? helpId : undefined

  // Clone children to add accessibility props
  const childrenWithAriaProps = Children.map(children, (child) => {
    // A plain layout element (a wrapping <div>) is not the control: an id
    // there would point the label at the wrapper, and aria-required is not
    // allowed on it. Components and form elements still get the props.
    if (
      isValidElement(child) &&
      (typeof child.type !== 'string' || FORM_ELEMENTS.has(child.type))
    ) {
      const childElement = child as ReactElement<{
        id?: string
        name?: string
        'aria-describedby'?: string
        'aria-invalid'?: boolean
        'aria-required'?: boolean
      }>
      const ariaProps: Record<string, unknown> = {}

      // Add id if not already present
      if (!childElement.props.id) {
        ariaProps.id = fieldId
      }

      // Add accessibility attributes
      if (describedBy) {
        ariaProps['aria-describedby'] = describedBy
      }
      if (error) {
        ariaProps['aria-invalid'] = true
      }
      if (required) {
        ariaProps['aria-required'] = true
      }

      if (Object.keys(ariaProps).length > 0) {
        return cloneElement(childElement, ariaProps)
      }
    }
    return child
  })

  const control: FormFieldControlProps = {
    id: fieldId,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : undefined,
    'aria-required': required ? true : undefined,
  }

  return (
    <div className={cn('space-y-2', className)}>
      {label && (
        <Label htmlFor={fieldId}>
          {label}
          {required && (
            <span className="text-danger-fg ml-1" aria-hidden="true">
              *
            </span>
          )}
        </Label>
      )}
      <FormFieldContext.Provider value={control}>
        {childrenWithAriaProps}
      </FormFieldContext.Provider>
      {helpText && !error && (
        <p id={helpId} className="text-sm text-fg-muted">
          {helpText}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      )}
    </div>
  )
}
