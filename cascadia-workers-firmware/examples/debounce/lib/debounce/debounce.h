// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

#pragma once
#include <stdint.h>

// Hardware-free: the caller passes the raw level and the time in.
struct Debounce {
  bool stable;
  bool candidate;
  uint32_t changedAtMs;
  uint32_t windowMs;
};

void debounce_init(Debounce &d, bool initial, uint32_t windowMs);

// Feed one raw sample. Returns true exactly when the stable level changes.
bool debounce_update(Debounce &d, bool raw, uint32_t nowMs);
