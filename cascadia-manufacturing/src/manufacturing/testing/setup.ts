// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Per-file setup for this module's suites, run before core's own — and for
 * the suites of any package that runs the way a deployment with Manufacturing
 * does, which list this file ahead of their own setup (`vitest.config.ts`).
 *
 * Core's suite runs without any module, as core must. This one needs what a
 * deployment has: the module's definitions in core's tables before a core
 * file is evaluated, then its data layer. Where Manufacturing meets another
 * module is not set up here — those suites live in `cascadia-app`, the one
 * package that knows both.
 */

import './define'
import { registerManufacturingData } from '../../register.server'

registerManufacturingData()
