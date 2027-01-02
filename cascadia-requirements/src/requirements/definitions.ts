// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this module *is*, as data: its feature module, its three item types
 * and their numbering, the traceability edge types and its permission
 * resources.
 *
 * Shared by the server and the browser, so it imports nothing that reaches a
 * database or a component. `defineRequirements()` is called from
 * `cascadia-app/src/modules.definitions.ts`, which every entry point imports
 * before anything else — core derives a good many lists from these tables as
 * its files are first evaluated, and a definition that arrived later would be
 * missing from each of them.
 *
 * Always called, whether or not the deployment runs the module: a deployment
 * that switched it off still holds whatever was created while it was on, and
 * a release or a checkout that meets such a row has to know its type.
 */

import type {} from './item-types.i18n'
import { registerPermissionResource } from '@cascadia/commons/auth/permissions'
import { registerImportType } from '@cascadia/commons/import/field-configs'
import { registerItemTypeDefinition } from '@cascadia/commons/items/item-type-definitions'
import { registerNumberingScheme } from '@cascadia/commons/items/numbering/schemes'
import { registerRelationshipType } from '@cascadia/commons/items/relationships/catalog'
import { defineFeatureModule } from '@cascadia/commons/modules/feature-modules'
import {
  ALLOCATED_TO_RELATIONSHIP,
  DERIVES_FROM_RELATIONSHIP,
  EVIDENCES_RELATIONSHIP,
  SATISFIES_RELATIONSHIP,
  VALIDATES_RELATIONSHIP,
  VERIFIED_BY_RELATIONSHIP,
} from './relationships'
import { ItemTypeText } from '@/items/item-type-text'
import { REQUIREMENT_FIELDS } from '@/import/field-configs/requirement-fields'
import { validateRequirementHierarchy } from '@/import/requirement-hierarchy'
import { importRequirementRowSchema } from '@/import/types/requirement'
import {
  requirementRelationships,
  requirementSchema,
  requirementTypeSchema,
} from '@/items/types/requirement'
import { testCaseRelationships, testCaseSchema } from '@/items/types/testcase'
import { testPlanRelationships, testPlanSchema } from '@/items/types/testplan'

declare module '@cascadia/commons/modules/feature-modules' {
  interface PackageFeatureModules {
    requirements: true
  }
}

declare module '@cascadia/commons/import/types' {
  interface PackageImportItemTypes {
    Requirement: true
  }
}

declare module '@cascadia/commons/auth/permissions' {
  interface PackageResourceTypes {
    requirements: true
    test_plans: true
    test_cases: true
  }
}

/** The id of this package's feature module. */
export const REQUIREMENTS_MODULE = 'requirements'

/**
 * The well-known ids of the three default lifecycles. They were core's
 * (`LIFECYCLE_IDS`, where the gap is noted) and existing databases hold rows
 * under them, so they do not change.
 */
export const REQUIREMENTS_LIFECYCLE_IDS = {
  requirement: '00000000-0000-4000-8000-000000000105',
  testPlan: '00000000-0000-4000-8000-000000000107',
  testCase: '00000000-0000-4000-8000-000000000108',
} as const

/** The digital-thread lanes this module's items sit in. */
export const REQUIREMENTS_THREAD_DOMAIN = 'requirements'
export const VALIDATION_THREAD_DOMAIN = 'validation'

/**
 * The item types that can satisfy a requirement, and so the ones one may be
 * allocated to. A package that brings a logical home for a requirement — a
 * system element, an interface — adds its own with `extendRelationshipEnds`.
 */
const SATISFYING_TYPES = ['Part', 'Software', 'Document'] as const

export const REQUIREMENTS_ITEM_TYPES = [
  'Requirement',
  'TestPlan',
  'TestCase',
] as const

let done = false

/** Declare the module to core. Idempotent. */
export function defineRequirements(): void {
  if (done) return
  done = true

  defineFeatureModule({
    id: REQUIREMENTS_MODULE,
    label: 'Requirements',
    description:
      'Requirements and their verification: requirements, test plans, test cases, the traceability matrix and gap analysis.',
    itemTypes: [...REQUIREMENTS_ITEM_TYPES],
    // No API paths: a deployment without the module never mounts its routes,
    // so there is nothing for the server's gate to refuse.
    apiPrefixes: [],
    apiPatterns: [],
    webPrefixes: ['/requirements', '/test-plans', '/test-cases'],
    eventTypePrefixes: ['requirement.', 'test.'],
    threadDomains: [REQUIREMENTS_THREAD_DOMAIN, VALIDATION_THREAD_DOMAIN],
    requires: [],
  })

  registerPermissionResource('requirements', {
    Administrator: ['create', 'read', 'update', 'delete', 'approve'],
    'Power User': ['create', 'read', 'update', 'delete'],
    Approver: ['read', 'update', 'approve'],
    User: ['create', 'read', 'update'],
    'View Only': ['read'],
  })
  for (const resource of ['test_plans', 'test_cases'] as const) {
    registerPermissionResource(resource, {
      Administrator: ['create', 'read', 'update', 'delete', 'approve'],
      'Power User': ['create', 'read', 'update', 'delete'],
      Approver: ['read', 'update', 'approve'],
      User: ['create', 'read', 'update'],
      'View Only': ['read'],
    })
  }

  registerItemTypeDefinition({
    name: 'Requirement',
    batchCreatable: true,
    dashboardStat: 'requirements',
    createToolFields: {
      requirementType: requirementTypeSchema
        .optional()
        .describe(
          `Type of requirement (Requirements only). One of: ${requirementTypeSchema.options.join(', ')}`,
        ),
    },
    resource: 'requirements',
    detailPath: '/requirements',
    label: ItemTypeText('modules.requirements.itemTypes', 'Requirement'),
    description: ItemTypeText(
      'modules.requirements.itemTypes.description',
      'Requirement',
    ),
    icon: 'ListChecks',
    schema: requirementSchema,
    lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.requirement,
    relationships: requirementRelationships,
    searchableFields: [
      'itemNumber',
      'name',
      'description',
      'category',
      'source',
    ],
    displayField: 'itemNumber',
  })
  registerItemTypeDefinition({
    name: 'TestPlan',
    resource: 'test_plans',
    detailPath: '/test-plans',
    label: ItemTypeText('modules.requirements.itemTypes', 'TestPlan'),
    description: ItemTypeText(
      'modules.requirements.itemTypes.description',
      'TestPlan',
    ),
    icon: 'ClipboardList',
    schema: testPlanSchema,
    lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.testPlan,
    relationships: testPlanRelationships,
    searchableFields: ['itemNumber', 'name', 'scope', 'environment'],
    displayField: 'itemNumber',
  })
  registerItemTypeDefinition({
    name: 'TestCase',
    resource: 'test_cases',
    detailPath: '/test-cases',
    label: ItemTypeText('modules.requirements.itemTypes', 'TestCase'),
    description: ItemTypeText(
      'modules.requirements.itemTypes.description',
      'TestCase',
    ),
    icon: 'TestTube2',
    schema: testCaseSchema,
    lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.testCase,
    relationships: testCaseRelationships,
    searchableFields: ['itemNumber', 'name', 'preconditions', 'testType'],
    displayField: 'itemNumber',
  })

  for (const [itemType, prefix] of [
    ['Requirement', 'REQ'],
    ['TestPlan', 'TP'],
    ['TestCase', 'TC'],
  ] as const) {
    registerNumberingScheme(itemType, {
      segments: [
        { type: 'literal', value: prefix },
        { type: 'sequence', scope: 'global', padding: 6 },
      ],
      allowManualEntry: true,
    })
  }

  // The requirements sheet: every row a requirement, its parent named by
  // item number in the same sheet or already in the design.
  registerImportType({
    itemType: 'Requirement',
    fields: REQUIREMENT_FIELDS,
    requiresDesign: true,
    supportsBom: false,
    apiEndpoint: '/api/v1/import/requirements',
    singularLabel: 'Requirement',
    pluralLabel: 'Requirements',
    rowSchema: importRequirementRowSchema,
    validateSheet: validateRequirementHierarchy,
    buildRequest: (rows, context) => ({
      designId: context.designId,
      branchId: context.importAsReleased ? undefined : context.branchId,
      rows: rows.map(({ mappedData: row }) => ({
        itemNumber: row.itemNumber,
        name: row.name,
        revision: row.revision || '-',
        description: row.description,
        type: row.type,
        priority: row.priority,
        category: row.category,
        source: row.source,
        acceptanceCriteria: row.acceptanceCriteria,
        verificationMethod: row.verificationMethod,
        parentItemNumber: row.parentItemNumber,
        attributes: row.attributes,
      })),
      importAsReleased: context.importAsReleased,
    }),
  })

  registerRelationshipType({
    value: SATISFIES_RELATIONSHIP,
    label: 'Satisfies',
    description: 'This item satisfies the requirement',
    sourceTypes: SATISFYING_TYPES,
    targetTypes: ['Requirement'],
    guardEnd: 'target-when-source-exempt',
    suspectable: true,
    composite: false,
    sysmlName: 'Satisfy',
  })
  registerRelationshipType({
    value: ALLOCATED_TO_RELATIONSHIP,
    label: 'Allocated to',
    description: 'This requirement is allocated to the item that will meet it',
    sourceTypes: ['Requirement'],
    targetTypes: [...SATISFYING_TYPES],
    guardEnd: 'target-when-source-exempt',
    suspectable: true,
    composite: false,
    sysmlName: 'Allocate',
  })
  registerRelationshipType({
    value: VERIFIED_BY_RELATIONSHIP,
    label: 'Verifies',
    description: 'This test case verifies the requirement',
    sourceTypes: ['TestCase'],
    targetTypes: ['Requirement'],
    guardEnd: 'target-when-source-exempt',
    suspectable: true,
    composite: false,
    sysmlName: 'Verify',
  })
  registerRelationshipType({
    value: VALIDATES_RELATIONSHIP,
    label: 'Validates',
    description: 'This test case validates the part',
    sourceTypes: ['TestCase'],
    targetTypes: ['Part'],
    guardEnd: 'target-when-source-exempt',
    suspectable: true,
    composite: false,
  })
  registerRelationshipType({
    value: DERIVES_FROM_RELATIONSHIP,
    label: 'Derives from',
    description: 'This requirement is derived from the parent requirement',
    sourceTypes: ['Requirement'],
    targetTypes: ['Requirement'],
    guardEnd: 'target-when-source-exempt',
    suspectable: false,
    composite: false,
    sysmlName: 'Derive',
  })
  // Where this module meets manufacturing execution: a physical unit or lot
  // carrying evidence that a requirement was met. The source type is the MES
  // module's; without it nothing can be the source and the edge is inert.
  registerRelationshipType({
    value: EVIDENCES_RELATIONSHIP,
    label: 'Evidences',
    description:
      'This physical instance carries evidence that the requirement was met',
    sourceTypes: ['PhysicalPart'],
    targetTypes: ['Requirement'],
    guardEnd: 'source',
    suspectable: false,
    composite: false,
  })
}
