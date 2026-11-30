# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The pure half of AVR emulation: pins, stimuli, traces, expectations.

simavr knows ports and bits; a sketch knows Arduino pin numbers. The mapping
here is the ATmega328P's as wired on the Uno and the Nano (the
``standard`` variant of the Arduino AVR core, ``pins_arduino.h``):

    D0–D7   -> PD0–PD7      (D0/D1 are UART0 RX/TX)
    D8–D13  -> PB0–PB5      (D13 is LED_BUILTIN)
    A0–A5   -> PC0–PC5      (also digital pins 14–19, and ADC channels 0–5)
    A6, A7  -> ADC channels 6 and 7 only (Nano; no digital port)

Times are milliseconds of *simulated* time throughout, derived from the
simulator's cycle counter.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional, Union

from .models import (
    AdcStimulus,
    Expectation,
    ExpectationResult,
    GpioLevelExpectation,
    GpioStimulus,
    GpioTogglesExpectation,
    Stimulus,
    UartContainsExpectation,
    UartRxStimulus,
)

# Gap between the bytes of one uart_rx stimulus. Longer than a frame at 9600
# baud (1.04 ms), so the firmware's receive interrupt sees one byte at a time
# at any common baud rate.
UART_RX_BYTE_GAP_MS = 2
MAX_UART_LOG_CHARS = 65_536

_NAMED_PINS = {"LED_BUILTIN": 13, "SS": 10, "MOSI": 11, "MISO": 12, "SCK": 13, "SDA": 18, "SCL": 19}
_PORT_BITS = {"B": 6, "C": 6, "D": 8}


class PinError(ValueError):
    """The pin does not exist on this board."""


def map_atmega328p_pin(pin: Union[int, str]) -> tuple[str, int]:
    """Arduino pin (number or name) to ``(port letter, bit)`` on a 328P board.

    Accepts ``13``, ``"13"``, ``"D13"``, ``"A0"``, ``"PB5"`` and
    ``"LED_BUILTIN"`` (plus the SPI/I2C names).
    """
    if isinstance(pin, bool):
        raise PinError(f"{pin!r} is not a pin")
    number: Optional[int] = None
    if isinstance(pin, int):
        number = pin
    else:
        text = str(pin).strip().upper()
        if text in _NAMED_PINS:
            number = _NAMED_PINS[text]
        elif re.fullmatch(r"D?\d{1,2}", text):
            number = int(text.lstrip("D"))
        elif re.fullmatch(r"A\d", text):
            channel = int(text[1])
            if channel > 5:
                raise PinError(
                    f"{pin} is an analog-only input (ADC channel {channel}); it has no "
                    "digital level. Use an 'adc' stimulus for it."
                )
            number = 14 + channel
        elif re.fullmatch(r"P[A-Z]\d", text):
            port, bit = text[1], int(text[2])
            if port not in _PORT_BITS or bit >= _PORT_BITS[port]:
                raise PinError(f"{pin} is not an I/O pin of the ATmega328P on this board")
            return port, bit
        else:
            raise PinError(
                f"{pin!r} is not a pin name this board has; use an Arduino pin number "
                "(0-19), 'D13', 'A0'-'A5', 'PB5' or 'LED_BUILTIN'"
            )
    if 0 <= number <= 7:
        return "D", number
    if 8 <= number <= 13:
        return "B", number - 8
    if 14 <= number <= 19:
        return "C", number - 14
    raise PinError(f"pin {pin} does not exist on this board (digital pins are 0-19)")


def describe_pin(pin: Union[int, str]) -> str:
    port, bit = map_atmega328p_pin(pin)
    return f"pin {pin} (P{port}{bit})"


def compile_stimuli(stimuli: list[Stimulus]) -> str:
    """The harness's stimuli file. Raises :class:`PinError` on a bad pin.

    Stable-sorted by time, so stimuli sharing a millisecond apply in the
    order the payload listed them.
    """
    rows: list[tuple[int, int, str]] = []
    for order, stimulus in enumerate(stimuli):
        if isinstance(stimulus, GpioStimulus):
            try:
                port, bit = map_atmega328p_pin(stimulus.pin)
            except PinError as exc:
                raise PinError(f"stimuli[{order}]: {exc}") from exc
            rows.append((stimulus.atMs, order, f"G {port} {bit} {int(stimulus.value)}"))
        elif isinstance(stimulus, UartRxStimulus):
            for offset, byte in enumerate(stimulus.text.encode("utf-8")):
                rows.append((stimulus.atMs + offset * UART_RX_BYTE_GAP_MS, order, f"U {byte}"))
        elif isinstance(stimulus, AdcStimulus):
            if stimulus.channel > 7:
                raise PinError(
                    f"stimuli[{order}]: ADC channel {stimulus.channel} does not exist "
                    "(channels are 0-7; A0 is channel 0)"
                )
            rows.append(
                (stimulus.atMs, order, f"A {stimulus.channel} {int(round(stimulus.millivolts))}")
            )
    rows.sort(key=lambda row: (row[0], row[1]))
    return "".join(f"{at_ms} {body}\n" for at_ms, _order, body in rows)


@dataclass
class SimTrace:
    """What the emulator observed."""

    uart: list[tuple[float, int]] = field(default_factory=list)
    pins: dict[tuple[str, int], list[tuple[float, int]]] = field(default_factory=dict)
    end_ms: float = 0.0
    # 'ok' ran the full time; 'halted' the CPU slept with interrupts off;
    # 'crashed' simavr gave up (bad opcode, stack smashed); 'incomplete' the
    # harness died before writing its last line.
    state: str = "incomplete"
    pin_events_dropped: int = 0
    # Pins the firmware connected to a timer's compare output at some point
    # in the run (hardware PWM). Their level is the timer's doing, and the
    # emulator does not always report it.
    timer_pins: set[tuple[str, int]] = field(default_factory=set)

    def uart_bytes(self) -> bytes:
        return bytes(byte for _ms, byte in self.uart)

    def uart_text(self) -> str:
        text = self.uart_bytes().decode("utf-8", errors="replace")
        if len(text) > MAX_UART_LOG_CHARS:
            text = "…" + text[-MAX_UART_LOG_CHARS:]
        return text


# OCnA and OCnB of timers 0, 1 and 2 on the ATmega328P.
_TIMER_OUTPUT_PINS = (
    (("D", 6), ("D", 5)),
    (("B", 1), ("B", 2)),
    (("B", 3), ("D", 3)),
)


def parse_events(text: str, f_cpu: int) -> SimTrace:
    """Read the harness's event file (see ``native/avr_sim.c``)."""
    trace = SimTrace()

    def to_ms(cycle: str) -> float:
        return int(cycle) * 1000.0 / f_cpu

    for raw in text.splitlines():
        parts = raw.split()
        try:
            if len(parts) == 3 and parts[0] == "U":
                trace.uart.append((to_ms(parts[1]), int(parts[2]) & 0xFF))
            elif len(parts) == 5 and parts[0] == "P":
                trace.pins.setdefault((parts[2], int(parts[3])), []).append(
                    (to_ms(parts[1]), int(parts[4]) & 1)
                )
            elif len(parts) == 4 and parts[0] == "T":
                for value, (pin_a, pin_b) in zip(
                    (int(parts[1]), int(parts[2]), int(parts[3])), _TIMER_OUTPUT_PINS
                ):
                    if value & 0xC0:
                        trace.timer_pins.add(pin_a)
                    if value & 0x30:
                        trace.timer_pins.add(pin_b)
            elif len(parts) >= 3 and parts[0] == "E":
                trace.end_ms = to_ms(parts[1])
                trace.state = parts[2]
                if len(parts) > 3:
                    trace.pin_events_dropped = int(parts[3])
        except ValueError:
            continue  # a truncated last line from a killed harness
    if trace.state == "incomplete":
        last = [ms for ms, _ in trace.uart[-1:]]
        last += [events[-1][0] for events in trace.pins.values() if events]
        trace.end_ms = max(last, default=0.0)
    return trace


def level_at(trace: SimTrace, port: str, bit: int, at_ms: float) -> tuple[int, Optional[float]]:
    """``(level, time of the change that set it)``. Low until first driven."""
    level, changed = 0, None
    for ms, value in trace.pins.get((port, bit), []):
        if ms > at_ms:
            break
        level, changed = value, ms
    return level, changed


def _fmt_ms(ms: float) -> str:
    return f"{ms:.1f} ms" if ms != int(ms) else f"{int(ms)} ms"


def _uart_excerpt(trace: SimTrace) -> str:
    text = trace.uart_text()
    if not text:
        return "the firmware printed nothing on UART0"
    excerpt = text if len(text) <= 300 else "…" + text[-300:]
    return f"UART0 output was {excerpt!r}"


def _evaluate_one(index: int, expectation: Expectation, trace: SimTrace) -> ExpectationResult:
    def verdict(passed: bool, detail: str) -> ExpectationResult:
        return ExpectationResult(index=index, kind=expectation.kind, passed=passed, detail=detail)

    def unobservable(name: str) -> ExpectationResult:
        return ExpectationResult(
            index=index,
            kind=expectation.kind,
            passed=False,
            unobservable=True,
            detail=(
                f"{name} is driven by a timer compare output (hardware PWM), and the "
                "emulator reported no level for it, so this expectation establishes "
                "nothing either way. Check the behaviour through the serial output, or "
                "on a pin the firmware writes directly."
            ),
        )

    if isinstance(expectation, UartContainsExpectation):
        needle = expectation.text.encode("utf-8")
        limit = expectation.withinMs if expectation.withinMs is not None else trace.end_ms
        position = trace.uart_bytes().find(needle)
        if position < 0:
            return verdict(
                False,
                f"{expectation.text!r} never appeared in {_fmt_ms(trace.end_ms)} of "
                f"simulated time; {_uart_excerpt(trace)}",
            )
        completed_ms = trace.uart[position + len(needle) - 1][0] if needle else 0.0
        if completed_ms <= limit:
            return verdict(True, f"{expectation.text!r} complete at {_fmt_ms(completed_ms)}")
        return verdict(
            False,
            f"{expectation.text!r} appeared at {_fmt_ms(completed_ms)}, after the "
            f"{_fmt_ms(limit)} limit",
        )

    try:
        port, bit = map_atmega328p_pin(expectation.pin)
    except PinError as exc:
        return verdict(False, str(exc))
    name = f"pin {expectation.pin} (P{port}{bit})"

    if isinstance(expectation, GpioLevelExpectation):
        if expectation.atMs > trace.end_ms:
            return verdict(
                False,
                f"{name} was not sampled: {_fmt_ms(expectation.atMs)} is past the end of "
                f"the run ({_fmt_ms(trace.end_ms)}, emulator state '{trace.state}')",
            )
        level, changed = level_at(trace, port, bit, expectation.atMs)
        since = f"since {_fmt_ms(changed)}" if changed is not None else "never driven"
        detail = f"{name} was {level} at {_fmt_ms(expectation.atMs)} ({since})"
        # Before comparing: a level the emulator never reported agrees with
        # an expected 0 only by default.
        if changed is None and (port, bit) in trace.timer_pins:
            return unobservable(name)
        if level == expectation.value:
            return verdict(True, detail)
        return verdict(False, f"{detail}; expected {expectation.value}")

    if isinstance(expectation, GpioTogglesExpectation):
        changes = [ms for ms, _ in trace.pins.get((port, bit), []) if ms <= expectation.withinMs]
        window = min(float(expectation.withinMs), trace.end_ms)
        detail = f"{name} changed level {len(changes)} time(s) in the first {_fmt_ms(window)}"
        if changes:
            detail += f" (first at {_fmt_ms(changes[0])}, last at {_fmt_ms(changes[-1])})"
        if len(changes) >= expectation.minCount:
            return verdict(True, detail)
        if not trace.pins.get((port, bit)) and (port, bit) in trace.timer_pins:
            return unobservable(name)
        return verdict(False, f"{detail}; expected at least {expectation.minCount}")

    return verdict(False, f"unknown expectation kind {expectation.kind!r}")  # pragma: no cover


def evaluate_expectations(
    expectations: list[Expectation], trace: SimTrace
) -> list[ExpectationResult]:
    """One verdict per expectation, in order, each saying what was observed."""
    return [_evaluate_one(i, expectation, trace) for i, expectation in enumerate(expectations)]
