// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

#include <Arduino.h>
#include <debounce.h>
#include "pins.h"

static Debounce button;
static bool ledOn = false;

void setup() {
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  Serial.begin(115200);
  debounce_init(button, false, DEBOUNCE_MS);
  Serial.println("READY");
}

void loop() {
  // Active low: the button pulls the pin to ground.
  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  if (debounce_update(button, pressed, millis()) && button.stable) {
    ledOn = !ledOn;
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
    Serial.print("LED:");
    Serial.println(ledOn ? 1 : 0);
  }
}
