// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

#include "debounce.h"

void debounce_init(Debounce &d, bool initial, uint32_t windowMs) {
  d.stable = initial;
  d.candidate = initial;
  d.changedAtMs = 0;
  d.windowMs = windowMs;
}

bool debounce_update(Debounce &d, bool raw, uint32_t nowMs) {
  if (raw != d.candidate) {
    d.candidate = raw;
    d.changedAtMs = nowMs;
    return false;
  }
  if (d.candidate != d.stable && (uint32_t)(nowMs - d.changedAtMs) >= d.windowMs) {
    d.stable = d.candidate;
    return true;
  }
  return false;
}
