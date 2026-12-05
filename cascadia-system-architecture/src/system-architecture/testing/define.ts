// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

// A side-effect import, so it can be the first one in a file: the module's
// definitions have to be in core's tables before any core file is evaluated.
import { defineSystemArchitecture } from '@/system-architecture/definitions'

defineSystemArchitecture()
