// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the modules *are*, declared to core before anything else runs.
 *
 * The fourth composition root, and the one with an ordering rule the others
 * do not have: **every entry point imports this file first**. A module
 * package's item types, edge types, numbering and permission resource join
 * tables in commons, and a good deal of core derives lists from those tables
 * as its files are first evaluated — the AI tools' item-type enum, the
 * create-request union, the browser's detail-route map. Imports are
 * evaluated in the order they are written, so first here means before all of
 * them; a definition that arrived later would be missing from each, with
 * nothing to say so.
 *
 * Shared by the server and the browser: nothing imported here may reach a
 * database or a component.
 */

import { defineDesignEngine } from '@cascadia/design-engine/design-engine/definitions'
import { defineManufacturing } from '@cascadia/manufacturing/manufacturing/definitions'
import { defineRequirements } from '@cascadia/requirements/requirements/definitions'
import { defineSystemArchitecture } from '@cascadia/system-architecture/system-architecture/definitions'

// Manufacturing first, as core had it: permission resources and item types
// keep the order they were listed in. Then in dependency order: system
// architecture extends an edge type that requirements declares.
defineManufacturing()
defineRequirements()
defineSystemArchitecture()
// Last: it adds no item type, only the switch for its own surface.
defineDesignEngine()
