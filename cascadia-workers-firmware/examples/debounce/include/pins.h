// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

#pragma once
#include <Arduino.h>

#define BUTTON_PIN 4
// esp32dev declares no LED_BUILTIN; its on-board LED is GPIO 2.
#ifdef LED_BUILTIN
#define LED_PIN LED_BUILTIN
#else
#define LED_PIN 2
#endif
#define DEBOUNCE_MS 20
