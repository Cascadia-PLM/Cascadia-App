// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Component-catalog wire types: the JSONB column shapes the schema declares
 * and the entry shape the catalog API returns. Declared apart from the schema
 * and `CatalogService` so the web package can name them; both re-export.
 */

// ============================================================================
// JSONB Type Definitions
// ============================================================================

export interface CatalogDimensions {
  width?: number // mm
  height?: number
  depth?: number
  diameter?: number
  weight?: number // grams
}

export interface CatalogMountingFeature {
  type: string // "bolt_circle", "flange", "shaft", "pin_header", "screw_terminal"
  specs: Record<string, unknown> // e.g., { boltCircleDiameter: 31, boltSize: 3, pattern: "square" }
}

/** What a pin can do beyond plain digital input and output. */
export type CatalogPinCapability =
  | 'adc'
  | 'dac'
  | 'pwm'
  | 'i2c_sda'
  | 'i2c_scl'
  | 'spi'
  | 'uart_tx'
  | 'uart_rx'
  /** Cannot drive an output. */
  | 'input_only'
  /** Sampled at reset to choose a boot mode; an external load can stop it booting. */
  | 'strapping'
  /** Wired to something on the board itself (flash, the USB bridge). */
  | 'reserved'

/**
 * One pin or terminal of a board or module, as printed on it.
 *
 * `io` is a controller pin firmware can drive or read; `input` and `output`
 * are a module's signal terminals, named from the module's side.
 */
export interface CatalogPin {
  label: string // "GPIO34", "VIN", "RPWM"
  kind:
    'io' | 'input' | 'output' | 'power_in' | 'power_out' | 'ground' | 'passive'
  /** What firmware calls it: "34", "A0". Set on a controller's `io` pins. */
  frameworkPin?: string
  capabilities?: Array<CatalogPinCapability>
  /** Volts: the level an output drives, or the rail a power pin carries. */
  voltage?: number
  note?: string
}

export interface CatalogElectrical {
  voltage?: string // "12V", "5-24V"
  current?: string // "1.7A"
  power?: string
  interface?: string // "STEP/DIR", "I2C", "UART"
  pinout?: string
  /** The pinout as data: what wiring is planned and checked against. */
  pins?: Array<CatalogPin>
  /** Volts on a controller's IO pins, and the most they tolerate. */
  logicVoltage?: number
  /** PlatformIO board id, for a board firmware is built for. */
  platformBoard?: string
  /** Whether I2C, SPI and UART can be routed to any free IO pin (ESP32). */
  anyPinPeripherals?: boolean
}

export interface CatalogSupplier {
  name: string // "Amazon", "DigiKey"
  partNumber?: string
  approximatePrice: number // USD
  url?: string
  lastVerified?: string // ISO date
}

export interface CatalogStockSize {
  label: string // "500mm", "300x300mm"
  dimensions: Record<string, number> // { length: 500 } or { width: 300, height: 300 }
  supplierPartNumber?: string
  approximatePrice?: number
}

export interface CatalogEntryWithCategory {
  id: string
  name: string
  description: string | null
  category: { id: string; name: string; slug: string }
  entryType: 'component' | 'raw_stock'
  dimensions: CatalogDimensions | null
  mountingFeatures: Array<CatalogMountingFeature>
  electrical: CatalogElectrical | null
  specs: Record<string, string>
  stockSizes: Array<CatalogStockSize> | null
  suppliers: Array<CatalogSupplier>
  designNotes: string | null
  tags: Array<string>
  verified: boolean
}
