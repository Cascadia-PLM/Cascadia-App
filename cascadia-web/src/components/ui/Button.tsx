// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Slot } from '@radix-ui/react-slot'
import { forwardRef } from 'react'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/utils'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link'
  size?: 'default' | 'sm' | 'lg' | 'icon'
  asChild?: boolean
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'default',
      size = 'default',
      asChild = false,
      onClick,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button'

    // `[&_svg]:shrink-0` keeps an icon at its declared size. `cn` is plain
    // clsx, so a size variant's `px-*` and a caller's `p-0` both reach the
    // DOM and Tailwind's source order lets the padding win; without this an
    // icon-only button squeezes its glyph to the leftover width — to nothing
    // at all once the padding exceeds the button.
    const baseStyles =
      'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-95 hover:scale-[1.02] hover:shadow-md [&_svg]:shrink-0'

    const variants = {
      default: 'bg-accent text-on-accent hover:bg-accent-hover',
      destructive: 'bg-danger text-on-accent hover:bg-danger-hover',
      outline:
        'border border-border-strong bg-transparent text-fg hover:bg-surface-muted',
      secondary: 'bg-surface-strong text-fg hover:bg-surface-stronger',
      ghost: 'text-fg hover:bg-surface-muted',
      link: 'text-accent-fg underline-offset-4 hover:underline',
    }

    const sizes = {
      default: 'h-10 px-4 py-2',
      sm: 'h-9 rounded-md px-3',
      lg: 'h-11 rounded-md px-8',
      icon: 'h-10 w-10',
    }

    return (
      <Comp
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        ref={ref}
        onClick={onClick}
        {...props}
      />
    )
  },
)

Button.displayName = 'Button'

export { Button }
