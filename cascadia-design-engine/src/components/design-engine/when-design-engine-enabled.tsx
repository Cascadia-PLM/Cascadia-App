// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ComponentType } from 'react'
import { DESIGN_ENGINE_MODULE } from '@/design-engine/definitions'
import { useModuleEnabled } from '@/hooks/useFeatureModules'

/**
 * A slot contribution that renders only where the design engine is switched
 * on. A slot carries no module tag — core's registries filter nav groups and
 * tabs by one, but a slot is just a component — so each contribution asks.
 * Wrapping, rather than an early return inside each component, keeps the
 * question ahead of every hook the component itself calls.
 */
export function whenDesignEngineEnabled<TProps extends object>(
  Component: ComponentType<TProps>,
): ComponentType<TProps> {
  function Gated(props: TProps) {
    const enabled = useModuleEnabled(DESIGN_ENGINE_MODULE)
    return enabled ? <Component {...props} /> : null
  }
  Gated.displayName = `WhenDesignEngineEnabled(${Component.displayName ?? Component.name})`
  return Gated
}
