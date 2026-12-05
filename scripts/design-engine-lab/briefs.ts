// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * From-scratch design briefs for the design-engine lab.
 *
 * Each brief is what a user would type into a new collaborative session, plus
 * the facts the simulated user answers clarifications from. `expect` lists
 * what a complete design must contain — the checklist the report scores BOM
 * completeness against, written before any run so it cannot drift toward what
 * the engine happens to produce.
 */

export interface LabBrief {
  id: string
  description: string
  /** What the simulated user knows; answers to clarifications come from here. */
  persona: string
  /** Things a complete BOM must account for (matched loosely by the report). */
  expect: Array<{ label: string; anyOf: Array<string> }>
}

const SHOP = `Shop: one FDM printer (Prusa MK4-class, 250 x 210 x 220 mm, 0.4 mm nozzle, PLA and PETG), a drill press, hand tools, a soldering iron. No CNC, no laser. Buy standard hardware and electronics off the shelf. Metric fasteners. Hobby budget (under $150). Prefer in-house printed parts; purchase anything that is a standard component.`

/** The home metal shop the tool seed (`npm run db:seed:tools`) describes. */
const METAL_SHOP = `Shop: a home metal shop — MIG welder, benchtop manual mill and 7 x 14 lathe, band saw, drill press, angle grinder, bench grinder, a 36 in sheet-metal brake, an FDM printer and hand tools. No CNC, no laser or plasma table, no tube bender: bent tubes are sent out, straight tubes are cut, notched and welded in-house. Buy standard components off the shelf (engine or motor, wheels, tires, bearings, sprockets, chain, brake, seat, steering wheel, fasteners).`

/** What any kart must account for, whatever drives it. */
const KART_COMMON_EXPECT: LabBrief['expect'] = [
  { label: 'Welded frame / chassis', anyOf: ['frame', 'chassis'] },
  { label: 'Roll cage', anyOf: ['roll cage', 'cage', 'roll hoop', 'hoop'] },
  { label: 'Rear axle', anyOf: ['axle'] },
  { label: 'Axle bearings', anyOf: ['bearing', 'pillow block'] },
  { label: 'Drive chain', anyOf: ['chain'] },
  { label: 'Sprockets', anyOf: ['sprocket'] },
  { label: 'Wheels', anyOf: ['wheel', 'rim'] },
  { label: 'Tires', anyOf: ['tire', 'tyre'] },
  { label: 'Brake', anyOf: ['brake', 'caliper', 'disc', 'rotor'] },
  { label: 'Steering wheel', anyOf: ['steering wheel'] },
  { label: 'Steering shaft / column', anyOf: ['steering shaft', 'column'] },
  { label: 'Tie rods', anyOf: ['tie rod', 'tie-rod'] },
  { label: 'Spindles / kingpins', anyOf: ['spindle', 'kingpin', 'knuckle'] },
  { label: 'Seat', anyOf: ['seat'] },
  { label: 'Harness / seat belt', anyOf: ['harness', 'belt'] },
  { label: 'Pedals', anyOf: ['pedal'] },
  { label: 'Fasteners', anyOf: ['bolt', 'screw', 'nut'] },
]

export const BRIEFS: Array<LabBrief> = [
  {
    id: 'pan-tilt',
    description:
      'A desktop pan-tilt mount for a Raspberry Pi Camera Module 3. Two MG90S micro servos (one pan, one tilt), a weighted printed base about 80 mm across, a pan platform that rotates on the pan servo, a tilt cradle that holds the camera board on its four M2 mounting holes, and cable relief for the ribbon cable. Pan range 180 degrees, tilt range 90 degrees. Everything custom is 3D printed.',
    persona: `${SHOP} Servos are MG90S with the stock horns and screws. The camera is the standard (not wide) Camera Module 3: 25 x 24 mm board, M2 holes on a 21 x 12.5 mm pattern. Servos are driven by an external controller that is out of scope; only the mechanical mount and the fasteners and servos themselves are in scope. Base can be weighted with M8 steel nuts pressed into pockets.`,
    expect: [
      { label: 'Two servos', anyOf: ['servo', 'mg90'] },
      { label: 'Printed base', anyOf: ['base'] },
      { label: 'Pan platform / bracket', anyOf: ['pan'] },
      { label: 'Tilt cradle / camera holder', anyOf: ['tilt', 'cradle'] },
      { label: 'Camera module', anyOf: ['camera'] },
      { label: 'Camera M2 fasteners', anyOf: ['m2'] },
      {
        label: 'Servo mounting screws',
        anyOf: ['servo screw', 'self-tapping', 'm2.5', 'servo mounting'],
      },
      { label: 'Servo horns', anyOf: ['horn'] },
      {
        label: 'Base weight / ballast',
        anyOf: ['weight', 'ballast', 'm8', 'nut'],
      },
      { label: 'Feet / anti-slip', anyOf: ['feet', 'foot', 'pad', 'bumper'] },
    ],
  },
  {
    id: 'linear-axis',
    description:
      'A benchtop belt-driven single-axis linear stage with 300 mm of travel. A 2040 aluminium T-slot extrusion as the beam, an MGN12H linear rail and carriage on top, a NEMA 17 stepper at one end driving a GT2 6 mm belt over a 20-tooth pulley, an idler with belt tensioning at the other end, a carriage plate with a belt clamp and a 4x M5 mounting pattern for a payload of up to 2 kg, and two end-stop switches. Printed motor mount, idler mount, carriage plate and feet.',
    persona: `${SHOP} Extrusion is 2040 V-slot or T-slot, cut to length by the supplier. Rail is MGN12H, 400 mm long. Motor is a standard NEMA 17 (42 mm, 5 mm D-shaft, 31 mm bolt pattern, M3). Belt is GT2 6 mm open-ended, clamped at the carriage. Idler is a 20T GT2 toothed idler on an M5 bolt, tensioned by sliding the idler mount. End stops are microswitches (e.g. Omron SS-5GL). The stepper driver and controller are out of scope. T-nuts and M5 button-head screws for the extrusion; M3 for the rail and motor.`,
    expect: [
      { label: 'Extrusion beam', anyOf: ['extrusion', '2040'] },
      { label: 'Linear rail', anyOf: ['rail', 'mgn12'] },
      {
        label: 'Rail carriage block',
        anyOf: ['carriage block', 'mgn12h', 'bearing block', 'carriage'],
      },
      { label: 'Stepper motor', anyOf: ['nema', 'stepper'] },
      { label: 'Drive pulley', anyOf: ['pulley'] },
      { label: 'Idler', anyOf: ['idler'] },
      { label: 'Timing belt', anyOf: ['belt'] },
      { label: 'Motor mount', anyOf: ['motor mount', 'motor bracket'] },
      { label: 'Idler mount / tensioner', anyOf: ['idler mount', 'tension'] },
      { label: 'Carriage plate', anyOf: ['carriage plate', 'payload plate'] },
      { label: 'Belt clamp', anyOf: ['clamp'] },
      {
        label: 'End-stop switches',
        anyOf: ['switch', 'end stop', 'endstop', 'end-stop'],
      },
      { label: 'T-nuts', anyOf: ['t-nut', 't nut', 'tnut'] },
      { label: 'M5 fasteners', anyOf: ['m5'] },
      { label: 'M3 fasteners', anyOf: ['m3'] },
      { label: 'Feet', anyOf: ['feet', 'foot'] },
    ],
  },
  {
    id: 'pi-enclosure',
    description:
      'A wall-mountable enclosure for a Raspberry Pi 4 Model B with a 30 mm cooling fan. Two-piece printed shell: a base with four M2.5 standoffs on the Pi mounting pattern and a snap-or-screw lid with a fan mount and vent slots. Cut-outs for USB-C power, both micro-HDMI ports, the audio jack, the USB and Ethernet ports, and the microSD slot. Two keyhole slots on the back for wall screws. The lid is held with four M3 screws into heat-set inserts.',
    persona: `${SHOP} The Pi 4B board is 85 x 56 mm with M2.5 holes on a 58 x 49 mm pattern. Fan is a 30 x 30 x 7 mm 5 V fan on M3 screws at 24 mm pitch, mounted in the lid over the CPU. Heat-set inserts are M3 x 4 mm brass (4.2 mm outer). Wall thickness 2 mm. The Pi itself is included in the BOM as a purchased item so the assembly shows it. No GPIO access needed.`,
    expect: [
      { label: 'Enclosure base', anyOf: ['base', 'bottom'] },
      { label: 'Enclosure lid', anyOf: ['lid', 'cover', 'top'] },
      { label: 'Raspberry Pi board', anyOf: ['raspberry', 'pi 4'] },
      { label: 'Cooling fan', anyOf: ['fan'] },
      { label: 'Heat-set inserts', anyOf: ['insert'] },
      { label: 'Lid screws M3', anyOf: ['m3'] },
      { label: 'Board screws M2.5', anyOf: ['m2.5'] },
      { label: 'Fan screws', anyOf: ['fan screw', 'm3'] },
    ],
  },
  {
    id: 'env-monitor',
    description:
      'A mains-USB-powered Wi-Fi environment monitor for a greenhouse shelf. A custom two-layer PCB carries an ESP32-WROOM-32E module, a BME280 temperature/humidity/pressure sensor on I2C, an input for a capacitive soil-moisture probe (analog 0-3 V on a 3-pin JST header), a status LED, a user button, a USB-C power input (5 V only, no data) and a 3.3 V regulator. A two-piece 3D-printed enclosure holds the board on four M3 standoffs, with a vented chamber over the BME280 that is baffled off from the regulator heat, a light pipe or window for the LED, an opening for the USB-C connector and the probe header, and two keyhole slots for wall mounting. Firmware reads the sensors every 60 seconds, reports JSON lines on the serial port, blinks the LED on each reading, and treats a long press of the button as a request to print a self-test.',
    persona: `${SHOP} The PCB will be ordered from a standard two-layer fab (1.6 mm, 0.2 mm track/space minimum) and hand-soldered, so prefer 0805 passives and modules over fine-pitch parts. BME280 is the bare sensor in LGA package if hand-solderable is impractical use a 4-pin breakout header footprint instead; either is acceptable, choose one. Regulator is an AMS1117-3.3 with the datasheet capacitors. USB-C receptacle needs the two 5.1 k CC pull-downs. ESP32 needs its EN pull-up and RC, a boot strap on IO0 (the user button can share it), and 3.3 V decoupling. Wi-Fi credentials and the network side are out of scope: serial output only. Target accuracy: temperature within 0.5 C of ambient, so keep the sensor away from the regulator and the ESP32. Board about 50 x 40 mm. Firmware in the Arduino framework for ESP32.`,
    expect: [
      { label: 'Controller PCB assembly', anyOf: ['pcb', 'board'] },
      { label: 'ESP32 module', anyOf: ['esp32'] },
      { label: 'BME280 sensor', anyOf: ['bme280'] },
      { label: '3.3 V regulator', anyOf: ['ams1117', 'regulator', 'ldo'] },
      {
        label: 'USB-C connector',
        anyOf: ['usb-c', 'usb c', 'usb type-c', 'type-c'],
      },
      { label: 'Probe header / JST', anyOf: ['jst', 'header'] },
      { label: 'Status LED', anyOf: ['led'] },
      {
        label: 'Button / tactile switch',
        anyOf: ['button', 'tactile', 'switch'],
      },
      { label: 'Resistors', anyOf: ['resistor'] },
      { label: 'Capacitors', anyOf: ['capacitor'] },
      { label: 'Soil moisture probe', anyOf: ['soil', 'moisture', 'probe'] },
      { label: 'Enclosure base', anyOf: ['base', 'bottom'] },
      { label: 'Enclosure lid', anyOf: ['lid', 'cover', 'top'] },
      { label: 'Board mounting screws', anyOf: ['m3', 'screw'] },
      { label: 'Firmware', anyOf: ['firmware', 'software'] },
    ],
  },
  {
    id: 'fan-controller',
    description:
      'A temperature-controlled 12 V fan controller for a 3D-printer enclosure. A custom two-layer PCB with an Arduino Nano-compatible ATmega328P module in sockets, a 10 k NTC thermistor input (voltage divider into an ADC pin), a logic-level N-channel MOSFET low-side switch with flyback diode driving a 12 V 0.3 A fan with PWM, a 5 V regulator from the 12 V barrel-jack input, a status LED and a mode button. A 3D-printed case holds the board and clips onto a 2020 aluminium extrusion, with the thermistor on a 2-pin header for a remote lead and a 2-pin fan header. Firmware turns the fan on above 35 C and off below 30 C (hysteresis), scales PWM from 40% to 100% between 35 C and 50 C, reports temperature and duty on the serial port once a second, and cycles auto / always-on / off with the button.',
    persona: `${SHOP} Use a through-hole friendly design: the Nano module in two 15-pin female headers, TO-220 or SOT-23 MOSFET (IRLZ44N or AO3400 class) with a 100 ohm gate resistor and 10 k pull-down, 1N5819 flyback diode across the fan header, 7805-class or small buck module for 5 V into the Nano 5V pin, thermistor divider with a 10 k 1% resistor to 5 V and the NTC (B=3950) to ground, 100 nF filter on the ADC node. PWM on Arduino pin D9, thermistor on A0, LED on D4, button on D2 with the internal pull-up. Barrel jack 5.5/2.1 mm. Board about 60 x 45 mm with four M3 holes. Two-layer fab, 1.6 mm. Firmware in the Arduino framework for the Nano (ATmega328P); keep the control logic in a hardware-free library so it can be unit-tested on a PC.`,
    expect: [
      { label: 'Controller PCB assembly', anyOf: ['pcb', 'board'] },
      { label: 'Arduino Nano module', anyOf: ['nano', 'atmega328'] },
      { label: 'Pin headers / sockets', anyOf: ['header', 'socket'] },
      { label: 'MOSFET', anyOf: ['mosfet', 'irlz', 'ao3400'] },
      { label: 'Flyback diode', anyOf: ['diode', '1n58'] },
      { label: '5 V regulator', anyOf: ['7805', 'regulator', 'buck'] },
      { label: 'NTC thermistor', anyOf: ['ntc', 'thermistor'] },
      { label: 'Barrel jack', anyOf: ['barrel', 'dc jack', 'power jack'] },
      { label: 'Fan', anyOf: ['fan'] },
      { label: 'Status LED', anyOf: ['led'] },
      { label: 'Button', anyOf: ['button', 'tactile', 'switch'] },
      { label: 'Resistors', anyOf: ['resistor'] },
      { label: 'Capacitors', anyOf: ['capacitor'] },
      { label: 'Case', anyOf: ['case', 'enclosure', 'housing'] },
      { label: 'Extrusion clip / mount', anyOf: ['clip', 'mount', 't-nut'] },
      { label: 'Firmware', anyOf: ['firmware', 'software'] },
    ],
  },
  {
    id: 'turntable',
    description:
      'A motorized photography turntable for objects up to 3 kg. A 200 mm platter rides on a lazy-susan style thrust bearing and is driven by a NEMA 17 stepper through a GT2 belt reduction (20-tooth pulley on the motor, 80-tooth printed pulley on the platter hub) inside a 3D-printed base with four feet. A custom controller PCB carries a Raspberry Pi Pico, a TMC2209 stepper driver module, a 12 V barrel-jack input with a 5 V buck module for the Pico, a rotary encoder with push switch, and a 0.96 inch I2C OLED on a 4-pin header. Firmware provides continuous rotation at 0.5 to 10 rpm set by the encoder, an indexed mode that steps a set number of stops per revolution with a pause at each for a camera trigger output (opto-isolated 2.5 mm jack), and smooth acceleration so the object does not slip.',
    persona: `${SHOP} The thrust bearing is a purchased 120 mm lazy-susan bearing; the platter and hub pulley are printed (the platter in two halves if it does not fit the bed, joined with dowels). Motor is a standard NEMA 17 (42 mm, 5 mm shaft, 31 mm M3 pattern), 1.8 degree, with 16x microstepping on the TMC2209 (STEP/DIR/EN, standalone mode, Vref pot). GT2 6 mm closed belt; pick the length from the centre distance. Controller: Pico on two 20-pin headers, TMC2209 SilentStepStick-style module on two 8-pin headers with a 100 uF capacitor on motor supply, MP1584-class buck module set to 5 V into VSYS through a Schottky diode, EC11 encoder, PC817 optocoupler for the camera trigger with a 330 ohm LED resistor. STEP on GP2, DIR on GP3, EN on GP4, encoder A/B on GP6/GP7, switch on GP8, I2C0 SDA/SCL on GP16/GP17, camera trigger on GP15. Board about 70 x 50 mm with four M3 holes, mounted inside the base. Firmware in the Arduino framework for the Pico; keep the motion profile (trapezoidal acceleration, steps per revolution with the 4:1 reduction) in a hardware-free library with unit tests.`,
    expect: [
      { label: 'Platter', anyOf: ['platter', 'turntable top'] },
      { label: 'Base housing', anyOf: ['base'] },
      { label: 'Thrust / lazy-susan bearing', anyOf: ['bearing', 'lazy'] },
      { label: 'Stepper motor', anyOf: ['nema', 'stepper'] },
      {
        label: 'Motor pulley',
        anyOf: ['20t', '20-tooth', 'motor pulley', 'pulley'],
      },
      { label: 'Platter pulley / hub', anyOf: ['80t', '80-tooth', 'hub'] },
      { label: 'Timing belt', anyOf: ['belt'] },
      { label: 'Controller PCB assembly', anyOf: ['pcb', 'board'] },
      { label: 'Raspberry Pi Pico', anyOf: ['pico', 'rp2040'] },
      { label: 'TMC2209 driver', anyOf: ['tmc2209', 'driver'] },
      { label: 'Buck module', anyOf: ['buck', 'mp1584', 'regulator'] },
      { label: 'Rotary encoder', anyOf: ['encoder', 'ec11'] },
      { label: 'OLED display', anyOf: ['oled', 'display'] },
      { label: 'Optocoupler', anyOf: ['opto', 'pc817'] },
      { label: 'Barrel jack', anyOf: ['barrel', 'dc jack', 'power jack'] },
      { label: 'Feet', anyOf: ['feet', 'foot'] },
      { label: 'Motor fasteners M3', anyOf: ['m3'] },
      { label: 'Firmware', anyOf: ['firmware', 'software'] },
    ],
  },
  {
    id: 'go-kart',
    description:
      "Let's design a go-kart. Top speed 30mph. Single-seater. Roll cage. We'll send tubes out for bending, but everything else we'll do in-house. Paved road only, large-adult capacity. Gas engine.",
    persona: `${METAL_SHOP} Driver up to 6 ft 4 in (193 cm) and 275 lb (125 kg). Yard-kart style, not a racing kart: a welded steel tube frame with a roll cage over the driver, about 1.9 m long and 1.2 m wide, ground clearance about 60 mm since it only runs on pavement. Engine is a 212 cc 6.5 hp horizontal-shaft four-stroke (Predator 212 class, 3/4 in keyed shaft, its own fuel tank), driving a 1 in keyed live rear axle through a centrifugal clutch and #35 chain; pick the sprockets for about 30 mph at 3600 rpm. Wheels and tires are purchased kart items (about 11 in rear, 10 in front, on 5 in rims). One mechanical or hydraulic disc brake on the rear axle. Ackermann steering with a steering wheel, a shaft with a pitman arm, two tie rods and kingpin spindles. Purchased bucket seat with a four-point harness. Throttle and brake pedals, a throttle cable, and an engine kill switch within reach. Roll cage and frame in 1 in x 0.083 in wall mild steel tube; the bent tubes go to a tube bender with a drawing. Budget about $1500. Use engineering judgement for anything not stated.`,
    expect: KART_COMMON_EXPECT.concat([
      { label: 'Gas engine', anyOf: ['engine', '212'] },
      { label: 'Centrifugal clutch', anyOf: ['clutch', 'torque converter'] },
      { label: 'Throttle cable', anyOf: ['throttle cable', 'cable'] },
      { label: 'Kill switch', anyOf: ['kill', 'switch'] },
    ]),
  },
  {
    // Run with `--variant-of <the go-kart session>`: the description is the
    // change, said the way a user would say it of a design they already have.
    id: 'go-kart-electric',
    description:
      "Let's make a new design based on this one, but make it electric.",
    persona: `${METAL_SHOP} This is the same kart as before — same frame, roll cage, seat, steering, wheels, brake and driver (up to 6 ft 4 in, 275 lb) — with the gas engine, its clutch, exhaust, fuel and throttle cable replaced by an electric drive. Keep everything that does not have to change. 48 V system: a brushed or brushless DC motor of about 1.5 to 2 kW (MY1020 class) with its matched off-the-shelf controller, driving the same 1 in live rear axle by #35 chain; pick the sprockets for about 30 mph. Battery: a purchased 48 V 20 Ah or larger LiFePO4 pack with its own BMS, in a steel tray or box welded or bolted to the frame, with a main fuse, a contactor or key switch, an emergency-stop within reach, and a charge port. Throttle is a purchased hall-effect foot pedal wired to the controller. No custom circuit board and no firmware: the controller is bought, and wiring is a harness. About 30 minutes of run time is enough. Budget about $1200 on top of the existing kart. Use engineering judgement for anything not stated.`,
    expect: KART_COMMON_EXPECT.concat([
      { label: 'Electric motor', anyOf: ['motor'] },
      { label: 'Motor controller', anyOf: ['controller', 'esc'] },
      { label: 'Battery pack', anyOf: ['battery', 'lifepo4', 'pack'] },
      { label: 'Battery tray / box', anyOf: ['tray', 'battery box', 'mount'] },
      {
        label: 'Main fuse / contactor',
        anyOf: ['fuse', 'contactor', 'breaker'],
      },
      { label: 'Emergency stop', anyOf: ['emergency', 'e-stop', 'kill'] },
      { label: 'Throttle pedal', anyOf: ['throttle'] },
      { label: 'Charger / charge port', anyOf: ['charg'] },
    ]),
  },
  {
    // A step down from the kart: no rider, no steering linkage, no roll cage,
    // four identical drive corners and a flat bed.
    id: 'farm-cart',
    description:
      'An electric powered utility cart for use around the farm. 4-wheel drive, with 4 direct-drive geared wheelchair motors, skid steer style. Joystick steering, through a simple off-the-shelf controller (an ESP32 dev board, no custom circuit board) and firmware.',
    persona: `${METAL_SHOP} Nobody rides it: the operator walks beside it and drives it from a handheld wired pendant with a joystick. A welded rectangular frame of straight 1.5 in x 0.083 in wall square mild steel tube (nothing bent, nothing sent out), carrying a flat cargo bed about 1200 x 800 mm with low removable sides, deck height about 450 mm. Payload 150 kg (330 lb) of feed, tools or firewood over grass, gravel and packed dirt; top speed walking pace, about 4 mph (6 km/h). Four purchased 24 V right-angle geared wheelchair motors (about 250 W each, with their electromagnetic parking brakes, 17 mm keyed output shaft), one bolted at each corner of the frame with the wheel directly on the gearbox output shaft through a keyed hub — no chain, no belt, no axle, no suspension, no steering linkage. Wheels are purchased 13 in (about 330 mm) pneumatic knobby tires on steel rims. Skid steer by joystick: left pair and right pair driven together, each pair by one purchased 24 V brushed DC motor driver with PWM and direction inputs (30 A continuous class, two motors in parallel per driver). The controller is an off-the-shelf ESP32 dev board (ESP32-DevKitC class) on a purchased screw-terminal breakout, powered from a purchased 24 V to 5 V buck converter; it reads the pendant's two-axis analog joystick and a deadman button, and commands the two drivers and a purchased relay module that releases the motor parking brakes. Firmware for the ESP32 is in scope and is simple: joystick deadband, arcade-to-tank mixing, acceleration ramping, stop and brakes on when the deadman is released or the joystick reads out of range. No radio, no app. Power is two purchased 12 V 35 Ah or larger sealed batteries in series in a steel tray under the bed, with a main fuse or breaker, a key switch or contactor, an emergency-stop on the pendant or the cart, and a charge port. A sheet-metal box bent on the brake holds the ESP32, the drivers, the relay module and the buck converter. No custom circuit board: every electronic module is bought and wired by a harness. Ground clearance about 150 mm. Budget about $1500. Use engineering judgement for anything not stated.`,
    expect: [
      { label: 'Welded frame / chassis', anyOf: ['frame', 'chassis'] },
      { label: 'Cargo bed / deck', anyOf: ['bed', 'deck', 'platform'] },
      { label: 'Bed sides', anyOf: ['side', 'rail', 'wall', 'gate'] },
      { label: 'Four gear motors', anyOf: ['motor'] },
      {
        label: 'Motor mounts',
        anyOf: ['motor mount', 'motor bracket', 'mount'],
      },
      { label: 'Wheel hubs', anyOf: ['hub'] },
      { label: 'Wheels', anyOf: ['wheel', 'rim'] },
      { label: 'Tires', anyOf: ['tire', 'tyre'] },
      { label: 'Motor drivers', anyOf: ['driver', 'motor controller'] },
      { label: 'ESP32 controller', anyOf: ['esp32', 'microcontroller'] },
      { label: 'Firmware', anyOf: ['firmware', 'software'] },
      { label: 'Batteries', anyOf: ['battery', 'batteries'] },
      { label: 'Battery tray / box', anyOf: ['tray', 'battery box'] },
      {
        label: 'Main fuse / contactor',
        anyOf: ['fuse', 'contactor', 'breaker'],
      },
      { label: 'Emergency stop', anyOf: ['emergency', 'e-stop'] },
      { label: 'Pendant / joystick', anyOf: ['pendant', 'joystick'] },
      { label: 'Electronics enclosure', anyOf: ['enclosure', 'box'] },
      { label: 'Charger / charge port', anyOf: ['charg'] },
      { label: 'Wiring harness', anyOf: ['harness', 'wiring', 'cable'] },
      { label: 'Fasteners', anyOf: ['bolt', 'screw', 'nut'] },
    ],
  },
  {
    // A small variant to exercise revision on a design with a board and
    // firmware: run with `--variant-of <a turntable session>`.
    id: 'turntable-heavy',
    description:
      'Make a new design based on this one, but for objects up to 10 kg, with a 300 mm platter.',
    persona: `${SHOP} Same turntable, scaled up: a 300 mm platter (printed in segments, or a purchased acrylic disc), a larger lazy-susan bearing rated for the load, and whatever the base needs to carry it without tipping. Keep the motor, the belt reduction ratio, the controller board and the firmware unless the load makes one of them inadequate. Use engineering judgement for anything not stated.`,
    expect: [
      { label: 'Platter', anyOf: ['platter', '300'] },
      { label: 'Thrust / lazy-susan bearing', anyOf: ['bearing', 'lazy'] },
      { label: 'Base housing', anyOf: ['base'] },
      { label: 'Stepper motor', anyOf: ['nema', 'stepper'] },
      { label: 'Controller PCB assembly', anyOf: ['pcb', 'board'] },
      { label: 'Firmware', anyOf: ['firmware', 'software'] },
    ],
  },
]

export function getBrief(id: string): LabBrief {
  const brief = BRIEFS.find((b) => b.id === id)
  if (!brief) {
    throw new Error(
      `Unknown brief "${id}". Known: ${BRIEFS.map((b) => b.id).join(', ')}`,
    )
  }
  return brief
}
