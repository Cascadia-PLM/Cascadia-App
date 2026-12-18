// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { forwardRef, useEffect, useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { cn } from '@/utils'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean
  success?: boolean
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    { className, type, error, success, 'aria-invalid': ariaInvalid, ...props },
    ref,
  ) => {
    const [shouldShake, setShouldShake] = useState(false)
    const [showCheck, setShowCheck] = useState(false)

    // Determine if input has error state (from error prop or aria-invalid attribute)
    const hasError = error || ariaInvalid

    // Trigger shake animation when error changes to true
    useEffect(() => {
      if (hasError) {
        setShouldShake(true)
        const timer = setTimeout(() => setShouldShake(false), 500)
        return () => clearTimeout(timer)
      }
    }, [hasError])

    // Show checkmark animation when success changes to true
    useEffect(() => {
      if (success) {
        setShowCheck(true)
      } else {
        setShowCheck(false)
      }
    }, [success])

    return (
      <div className="relative w-full">
        <input
          type={type}
          aria-invalid={ariaInvalid}
          className={cn(
            'flex h-8 w-full rounded-md border border-border-strong bg-surface px-2.5 py-1 text-sm text-fg ring-offset-surface transition-all',
            'file:border-0 file:bg-transparent file:text-sm file:font-medium',
            'placeholder:text-fg-muted',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50',
            // The autofill background has to repaint the field itself, so it
            // reads the surface variable rather than a literal — a hardcoded
            // white would leave autofilled inputs glowing against the calmed
            // light-mode palette in src/styles.css.
            '[&:-webkit-autofill]:shadow-[inset_0_0_0px_1000px_var(--surface)] [&:-webkit-autofill]:[-webkit-text-fill-color:var(--fg)]',
            hasError && 'border-danger focus-visible:ring-danger',
            success && 'border-success focus-visible:ring-success pr-10',
            shouldShake && 'animate-shake',
            className,
          )}
          ref={ref}
          {...props}
        />

        {/* Success checkmark icon */}
        {showCheck && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            <svg
              className="w-5 h-5 text-success-fg"
              viewBox="0 0 20 20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                className="animate-draw-check"
                d="M5 10l3 3 7-7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
      </div>
    )
  },
)

Input.displayName = 'Input'

export { Input }
