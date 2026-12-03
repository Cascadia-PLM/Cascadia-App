// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Per-file setup for this module's suites, run before core's own.
 *
 * Core's suite runs without any module, as core must. This one needs what a
 * deployment has: the module's definitions in core's tables before a core
 * file is evaluated, then its data layer. The order of the two imports is the
 * order `cascadia-app` keeps in its entry points.
 */

import './define'
import { registerSystemArchitectureData } from '../../register.server'

registerSystemArchitectureData()
