// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { MoreHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui'

type ItemProps = ComponentPropsWithoutRef<typeof DropdownMenuItem>

/** Adds an item to the enclosing menu; returns the function that removes it. */
type RegisterItem = (id: string, props: () => ItemProps) => () => void

const RegisterItemContext = createContext<RegisterItem | null>(null)

interface MoreActionsMenuProps {
  /** The page's own menu items. They come last, below contributed ones. */
  children: ReactNode
  /**
   * Components that add to the menu, usually a `<Slot>`. They are rendered
   * beside the menu, not inside it, so they stay mounted while it is closed:
   * a contribution can keep the open state of a dialog. What it wants in the
   * menu it renders as a `MoreActionsItem`.
   */
  contributions?: ReactNode
}

/**
 * The "More actions" overflow menu of a detail page header: one menu for the
 * page's own secondary actions and for whatever a module adds to them.
 *
 * A menu's content exists only while it is open, so a contribution cannot
 * live in it. It lives beside the menu and hands its items over instead; the
 * menu renders them itself, as ordinary items with the menu's keyboard
 * handling.
 */
export function MoreActionsMenu({
  children,
  contributions,
}: MoreActionsMenuProps) {
  const { t } = useTranslation(common_i18n_namespace)
  // The ids say which items exist, in the order they registered. Their props
  // are read when the menu opens, so an item is always drawn as last rendered.
  const [itemIds, setItemIds] = useState<Array<string>>([])
  const itemProps = useRef(new Map<string, () => ItemProps>())

  const register = useCallback<RegisterItem>((id, props) => {
    itemProps.current.set(id, props)
    setItemIds((ids) => [...ids, id])
    return () => {
      itemProps.current.delete(id)
      setItemIds((ids) => ids.filter((other) => other !== id))
    }
  }, [])

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            aria-label={t('moreActions')}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {itemIds.map((id) => (
            <DropdownMenuItem key={id} {...itemProps.current.get(id)?.()} />
          ))}
          {itemIds.length > 0 && <DropdownMenuSeparator />}
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
      <RegisterItemContext.Provider value={register}>
        {contributions}
      </RegisterItemContext.Provider>
    </>
  )
}

/**
 * One contributed item of the enclosing `MoreActionsMenu`. Takes what a
 * `DropdownMenuItem` takes and renders nothing where it stands: the menu
 * draws it, above the page's own items.
 */
export function MoreActionsItem(props: ItemProps) {
  const register = useContext(RegisterItemContext)
  const id = useId()
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })
  useEffect(() => register?.(id, () => latest.current), [register, id])
  return null
}
