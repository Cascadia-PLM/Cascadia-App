# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pins, stimuli and expectations — the half of emulation that decides a
verdict. A wrong pin map or an off-by-one in a time window is a false pass."""

from __future__ import annotations

import pytest

from firmware_worker.avr import (
    PinError,
    SimTrace,
    compile_stimuli,
    evaluate_expectations,
    level_at,
    map_atmega328p_pin,
    parse_events,
)
from firmware_worker.models import FirmwareEmulatePayload, dump_result

F_CPU = 16_000_000


def cyc(ms: float) -> int:
    return int(ms * F_CPU / 1000)


@pytest.mark.parametrize(
    "pin,expected",
    [
        (0, ("D", 0)),
        (2, ("D", 2)),
        (7, ("D", 7)),
        (8, ("B", 0)),
        (13, ("B", 5)),
        (14, ("C", 0)),
        (19, ("C", 5)),
        ("13", ("B", 5)),
        ("D2", ("D", 2)),
        ("d13", ("B", 5)),
        ("A0", ("C", 0)),
        ("A5", ("C", 5)),
        ("PB5", ("B", 5)),
        ("PD2", ("D", 2)),
        ("LED_BUILTIN", ("B", 5)),
    ],
)
def test_arduino_pins_map_to_the_328p_ports(pin, expected) -> None:
    assert map_atmega328p_pin(pin) == expected


@pytest.mark.parametrize("pin", [20, -1, "A6", "A7", "PB6", "PA0", "PE1", "GPIO2", "", True])
def test_pins_the_board_does_not_have_are_refused(pin) -> None:
    with pytest.raises(PinError):
        map_atmega328p_pin(pin)


def payload(stimuli=None, expectations=None) -> FirmwareEmulatePayload:
    return FirmwareEmulatePayload(
        sessionId="s",
        nodeTempId="n",
        userId="u",
        project={"board": "uno", "files": [{"path": "src/main.cpp", "content": ""}]},
        durationMs=1000,
        stimuli=stimuli or [],
        expectations=expectations or [],
    )


def test_stimuli_are_sorted_by_time_and_uart_text_is_spread_per_byte() -> None:
    text = compile_stimuli(
        payload(
            stimuli=[
                {"atMs": 300, "kind": "gpio", "pin": 2, "value": 1},
                {"atMs": 100, "kind": "gpio", "pin": "D2", "value": 0},
                {"atMs": 100, "kind": "uart_rx", "text": "ok"},
                {"atMs": 50, "kind": "adc", "channel": 0, "millivolts": 2500},
            ]
        ).stimuli
    )
    assert text.splitlines() == [
        "50 A 0 2500",
        "100 G D 2 0",
        "100 U 111",
        "102 U 107",
        "300 G D 2 1",
    ]


def test_a_stimulus_on_a_missing_pin_names_its_index() -> None:
    bad = payload(stimuli=[{"atMs": 1, "kind": "gpio", "pin": 42, "value": 1}])
    with pytest.raises(PinError, match=r"stimuli\[0\]"):
        compile_stimuli(bad.stimuli)


EVENTS = "\n".join(
    [f"U {cyc(10 + i)} {b}" for i, b in enumerate(b"boot\r\n")]
    + [
        f"P {cyc(5)} D 2 1",  # pull-up on the button
        f"P {cyc(100)} D 2 0",  # pressed
        f"P {cyc(130)} B 5 1",  # LED on after debounce
    ]
    + [f"U {cyc(131 + i)} {b}" for i, b in enumerate(b"LED:1\r\n")]
    + [f"P {cyc(400)} D 2 1", f"E {cyc(1000)} ok 0"]
)


def test_events_become_a_trace_in_simulated_milliseconds() -> None:
    trace = parse_events(EVENTS, F_CPU)
    assert trace.state == "ok" and trace.end_ms == 1000
    assert trace.uart_text() == "boot\r\nLED:1\r\n"
    assert trace.pins[("B", 5)] == [(130.0, 1)]
    assert level_at(trace, "D", 2, 99.9) == (1, 5.0)
    assert level_at(trace, "D", 2, 100) == (0, 100.0)
    assert level_at(trace, "B", 5, 0) == (0, None)


def test_a_truncated_event_file_is_incomplete_not_ok() -> None:
    trace = parse_events(f"U {cyc(3)} 65\nP {cyc(7)} B 5 1\nP 12", F_CPU)
    assert trace.state == "incomplete"
    assert trace.end_ms == 7


def run(expectations: list[dict]) -> list[dict]:
    trace = parse_events(EVENTS, F_CPU)
    verdicts = evaluate_expectations(payload(expectations=expectations).expectations, trace)
    return [dump_result(v) for v in verdicts]


def test_uart_contains_respects_the_deadline_of_the_last_byte() -> None:
    results = run(
        [
            {"kind": "uart_contains", "text": "LED:1"},
            {"kind": "uart_contains", "text": "LED:1", "withinMs": 135},
            {"kind": "uart_contains", "text": "LED:1", "withinMs": 134},
            {"kind": "uart_contains", "text": "LED:0"},
        ]
    )
    assert [r["pass"] for r in results] == [True, True, False, False]
    assert [r["index"] for r in results] == [0, 1, 2, 3]
    assert "after the 134 ms limit" in results[2]["detail"]
    # The failure quotes what the firmware did print.
    assert "boot" in results[3]["detail"]


def test_gpio_level_samples_the_level_in_force_at_that_time() -> None:
    results = run(
        [
            {"kind": "gpio_level", "pin": 13, "value": 0, "atMs": 129},
            {"kind": "gpio_level", "pin": 13, "value": 1, "atMs": 130},
            {"kind": "gpio_level", "pin": "LED_BUILTIN", "value": 0, "atMs": 500},
            {"kind": "gpio_level", "pin": 13, "value": 1, "atMs": 5000},
            {"kind": "gpio_level", "pin": 99, "value": 1, "atMs": 10},
        ]
    )
    assert [r["pass"] for r in results] == [True, True, False, False, False]
    assert "PB5" in results[2]["detail"] and "expected 0" in results[2]["detail"]
    assert "past the end of the run" in results[3]["detail"]
    assert "does not exist" in results[4]["detail"]


def test_gpio_toggles_counts_changes_inside_the_window_only() -> None:
    results = run(
        [
            {"kind": "gpio_toggles", "pin": 2, "minCount": 3, "withinMs": 1000},
            {"kind": "gpio_toggles", "pin": 2, "minCount": 3, "withinMs": 399},
            {"kind": "gpio_toggles", "pin": 7, "minCount": 1, "withinMs": 1000},
            {"kind": "gpio_toggles", "pin": 7, "minCount": 0, "withinMs": 1000},
        ]
    )
    assert [r["pass"] for r in results] == [True, False, False, True]
    assert "2 time(s)" in results[1]["detail"]


def test_an_empty_trace_fails_every_positive_expectation() -> None:
    verdicts = evaluate_expectations(
        payload(
            expectations=[
                {"kind": "uart_contains", "text": "x"},
                {"kind": "gpio_level", "pin": 13, "value": 1, "atMs": 0},
                {"kind": "gpio_toggles", "pin": 13, "minCount": 1, "withinMs": 10},
            ]
        ).expectations,
        SimTrace(),
    )
    assert [v.passed for v in verdicts] == [False, False, False]
    assert "printed nothing" in verdicts[0].detail
