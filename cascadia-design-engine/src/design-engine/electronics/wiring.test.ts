// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  checkWiring,
  findWiredControllers,
  netsOwnedBy,
  pinFunctionIssue,
} from './wiring'
import type { WiringCheckInput } from './wiring'
import type {
  PinAssignment,
  WiringDesign,
  WiringModule,
  WiringPin,
} from '../multidomain-types'
import type { BomNodeDraft } from '../types'

function node(
  tempId: string,
  name: string,
  partType: BomNodeDraft['partType'],
  children: Array<BomNodeDraft> = [],
): BomNodeDraft {
  return {
    tempId,
    name,
    partType,
    quantity: 1,
    children,
    requirementTempIds: [],
  } as unknown as BomNodeDraft
}

const io = (n: number, capabilities: Array<string>): WiringPin => ({
  label: `GPIO${n}`,
  kind: 'io',
  frameworkPin: String(n),
  capabilities,
})

const controller: WiringModule = {
  ref: 'U1',
  name: 'ESP32 dev board',
  bomTempId: 'mcu',
  pinoutSource: 'catalog',
  pins: [
    { label: '3V3', kind: 'power_out', voltage: 3.3 },
    { label: '5V', kind: 'power_in', voltage: 5 },
    { label: 'GND', kind: 'ground' },
    io(34, ['adc', 'input_only']),
    io(32, ['adc', 'pwm']),
    io(25, ['adc', 'dac', 'pwm']),
    io(23, ['pwm']),
    io(12, ['adc', 'pwm', 'strapping']),
    io(6, ['pwm', 'reserved']),
  ],
}

const joystick: WiringModule = {
  ref: 'JOY',
  name: 'Joystick',
  bomTempId: 'joy',
  pinoutSource: 'catalog',
  pins: [
    { label: '+5V', kind: 'power_in' },
    { label: 'GND', kind: 'ground' },
    { label: 'VRx', kind: 'output' },
  ],
}

const driver: WiringModule = {
  ref: 'DRV',
  name: 'Motor driver',
  bomTempId: 'drv',
  pinoutSource: 'catalog',
  pins: [
    { label: 'VCC', kind: 'power_in' },
    { label: 'GND', kind: 'ground' },
    { label: 'RPWM', kind: 'input' },
    { label: 'R_IS', kind: 'output', voltage: 5 },
  ],
}

const signal = (
  name: string,
  net: string,
  pin: string,
  fn: PinAssignment['function'],
): PinAssignment => ({
  signal: name,
  net,
  mcuRef: 'U1',
  mcuPin: pin,
  frameworkPin: pin.replace('GPIO', ''),
  function: fn,
})

function plan(overrides: Partial<WiringCheckInput> = {}): WiringCheckInput {
  return {
    controllerRef: 'U1',
    logicVoltage: 3.3,
    anyPinPeripherals: true,
    modules: [controller, joystick, driver],
    nets: [
      {
        name: 'GND',
        connections: [
          { ref: 'U1', pin: 'GND' },
          { ref: 'JOY', pin: 'GND' },
          { ref: 'DRV', pin: 'GND' },
        ],
      },
      {
        name: '3V3',
        connections: [
          { ref: 'U1', pin: '3V3' },
          { ref: 'JOY', pin: '+5V' },
          { ref: 'DRV', pin: 'VCC' },
        ],
      },
      {
        name: 'JOY_X',
        connections: [
          { ref: 'JOY', pin: 'VRx' },
          { ref: 'U1', pin: 'GPIO34' },
        ],
      },
      {
        name: 'DRV_PWM',
        connections: [
          { ref: 'U1', pin: 'GPIO25' },
          { ref: 'DRV', pin: 'RPWM' },
        ],
      },
    ],
    pinMap: [
      signal('JOY_X', 'JOY_X', 'GPIO34', 'adc'),
      signal('DRV_PWM', 'DRV_PWM', 'GPIO25', 'pwm'),
    ],
    ...overrides,
  }
}

describe('findWiredControllers', () => {
  const tree = (extra: Array<BomNodeDraft>) =>
    node('root', 'Cart', 'Manufacture', [
      node('mcu', 'ESP32-DevKitC V4 Development Board', 'Purchase'),
      node('brk', 'ESP32 Screw Terminal Breakout', 'Purchase'),
      node('drv', 'BTS7960 Motor Driver', 'Purchase'),
      ...extra,
    ])

  it('finds a bought dev board in a design that has firmware', () => {
    const found = findWiredControllers(
      tree([node('fw', 'Cart Firmware', 'Software')]),
    )
    expect(found.map((n) => n.tempId)).toEqual(['mcu'])
  })

  it('finds nothing when there is no firmware to run on it', () => {
    expect(findWiredControllers(tree([]))).toEqual([])
  })

  it('leaves a controller soldered to a custom board to the board path', () => {
    const root = node('root', 'Lamp', 'Manufacture', [
      node('pcb', 'Controller PCB Assembly', 'Manufacture', [
        node('mod', 'ESP32-WROOM-32E Module', 'Purchase'),
      ]),
      node('fw', 'Lamp Firmware', 'Software'),
    ])
    expect(findWiredControllers(root)).toEqual([])
  })
})

describe('checkWiring', () => {
  it('accepts a plan consistent with the pinouts', () => {
    expect(checkWiring(plan())).toEqual([])
  })

  it('rejects an analog signal on a pin with no converter', () => {
    const base = plan()
    const issues = checkWiring({
      ...base,
      nets: base.nets.map((n) =>
        n.name === 'JOY_X'
          ? {
              ...n,
              connections: [
                { ref: 'JOY', pin: 'VRx' },
                { ref: 'U1', pin: 'GPIO23' },
              ],
            }
          : n,
      ),
      pinMap: [
        signal('JOY_X', 'JOY_X', 'GPIO23', 'adc'),
        signal('DRV_PWM', 'DRV_PWM', 'GPIO25', 'pwm'),
      ],
    })
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain('GPIO23')
  })

  it('rejects a terminal the module does not have', () => {
    const base = plan()
    const issues = checkWiring({
      ...base,
      nets: [
        ...base.nets.slice(0, 3),
        {
          name: 'DRV_PWM',
          connections: [
            { ref: 'U1', pin: 'GPIO25' },
            { ref: 'DRV', pin: 'PWM_IN' },
          ],
        },
      ],
    })
    expect(issues.some((i) => i.includes('PWM_IN'))).toBe(true)
  })

  it('rejects a 5 V output wired straight to a 3.3 V controller pin', () => {
    const base = plan()
    const issues = checkWiring({
      ...base,
      nets: [
        ...base.nets,
        {
          name: 'DRV_ISENSE',
          connections: [
            { ref: 'DRV', pin: 'R_IS' },
            { ref: 'U1', pin: 'GPIO32' },
          ],
        },
      ],
      pinMap: [
        ...base.pinMap,
        signal('DRV_ISENSE', 'DRV_ISENSE', 'GPIO32', 'adc'),
      ],
    })
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain('level shifter')
  })

  it('rejects a module left without a ground', () => {
    const base = plan()
    const issues = checkWiring({
      ...base,
      nets: base.nets.map((n) =>
        n.name === 'GND'
          ? { ...n, connections: n.connections.filter((c) => c.ref !== 'DRV') }
          : n,
      ),
    })
    expect(issues).toEqual([expect.stringContaining('no ground')])
  })

  it('rejects a wired controller pin the firmware has no name for', () => {
    const base = plan()
    const issues = checkWiring({ ...base, pinMap: base.pinMap.slice(0, 1) })
    expect(issues).toEqual([expect.stringContaining('no pinMap entry')])
  })

  it('rejects one terminal on two nets', () => {
    const base = plan()
    const issues = checkWiring({
      ...base,
      nets: [
        ...base.nets,
        {
          name: 'EXTRA',
          connections: [
            { ref: 'U1', pin: 'GPIO25' },
            { ref: 'DRV', pin: 'RPWM' },
          ],
        },
      ],
    })
    expect(issues.some((i) => i.includes('both net'))).toBe(true)
  })
})

describe('pinFunctionIssue', () => {
  const pinOf = (label: string) => {
    const pin = controller.pins.find((p) => p.label === label)
    if (!pin) throw new Error(label)
    return pin
  }

  it('refuses an output on an input-only pin', () => {
    expect(pinFunctionIssue(pinOf('GPIO34'), 'gpio_out', true)).not.toBeNull()
    expect(pinFunctionIssue(pinOf('GPIO34'), 'gpio_in', true)).toBeNull()
  })

  it('refuses strapping and reserved pins for anything', () => {
    expect(pinFunctionIssue(pinOf('GPIO12'), 'gpio_in', true)).not.toBeNull()
    expect(pinFunctionIssue(pinOf('GPIO6'), 'pwm', true)).not.toBeNull()
  })

  it('routes a serial bus to any pin only where the controller can', () => {
    expect(pinFunctionIssue(pinOf('GPIO23'), 'i2c_sda', true)).toBeNull()
    expect(pinFunctionIssue(pinOf('GPIO23'), 'i2c_sda', false)).not.toBeNull()
  })

  it('refuses a supply pin as a signal', () => {
    expect(pinFunctionIssue(pinOf('3V3'), 'gpio_out', true)).not.toBeNull()
  })
})

describe('netsOwnedBy', () => {
  const box = node('box', 'Electronics Box', 'Manufacture', [
    node('mcu', 'ESP32 DevKit', 'Purchase'),
    node('drv', 'Motor Driver', 'Purchase'),
  ])
  const root = node('root', 'Cart', 'Manufacture', [
    box,
    node('joy', 'Joystick', 'Purchase'),
  ])
  const base = plan()
  const wiring = {
    controllerTempId: 'mcu',
    name: 'ESP32 DevKit',
    controllerRef: 'U1',
    modules: base.modules,
    nets: base.nets,
    pinMap: base.pinMap,
    status: 'wired',
  } satisfies WiringDesign

  it('gives a wire to the assembly that first holds both its ends', () => {
    expect(netsOwnedBy(box, wiring).map((n) => n.name)).toEqual(['DRV_PWM'])
    expect(netsOwnedBy(root, wiring).map((n) => n.name)).toEqual([
      'GND',
      '3V3',
      'JOY_X',
    ])
  })
})
