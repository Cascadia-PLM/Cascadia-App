// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What survives of a model's answer about a tool. The extraction call itself
 * (metering, image bounds, provider shapes) is core's and is tested there;
 * this is the part that is the Tool type's own, and it is pure.
 */

import { registerToolEnrichment, toolEnrichment } from './tool-enrichment'
import { enrichableItemTypes } from '@/items/enrichment/enrich-item'

describe('tool enrichment', () => {
  it('files a tool under the group its subtype belongs to, and keeps only capabilities its schema accepts', () => {
    const result = toolEnrichment.pick({
      fields: {
        name: 'VF-2',
        toolSubtype: 'cnc_mill',
        // Wrong group for a mill; the catalog decides, not the model.
        toolType: 'quality',
      },
      capabilities: {
        axes: 3,
        spindleSpeedRange: [100, 10000],
        toolChangerSlots: 20,
        // Not the [x, y, z] tuple the schema asks for.
        workVolume: '762 x 406 x 508',
        // Not a key the schema has.
        coolant: 'flood',
      },
      customAttributes: { Weight: '3,500 kg' },
    })

    expect(result.fields).toMatchObject({
      toolSubtype: 'cnc_mill',
      toolType: 'manufacturing',
    })
    expect(result.capabilities).toEqual({
      axes: 3,
      spindleSpeedRange: [100, 10000],
      toolChangerSlots: 20,
    })
  })

  it('drops a subtype outside the catalog rather than suggesting one the form cannot show', () => {
    const result = toolEnrichment.pick({
      fields: { name: 'Scanner', toolSubtype: 'quantum_forge' },
      capabilities: { resolution: 0.1 },
      customAttributes: {},
    })

    expect(result.fields.toolSubtype).toBeUndefined()
    expect(result.fields.name).toBe('Scanner')
    expect(result.capabilities).toBeUndefined()
  })

  it('suggests nothing from an answer that was not JSON', () => {
    expect(toolEnrichment.pick(null)).toEqual({ fields: {} })
  })

  it('registers Tool after core’s own Part', () => {
    registerToolEnrichment()
    expect(enrichableItemTypes()).toEqual(['Part', 'Tool'])
  })
})
