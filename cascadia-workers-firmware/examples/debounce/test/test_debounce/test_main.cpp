// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

#include <debounce.h>
#include <unity.h>

void setUp() {}
void tearDown() {}

void test_starts_at_initial_level() {
  Debounce d;
  debounce_init(d, false, 20);
  TEST_ASSERT_FALSE(d.stable);
  TEST_ASSERT_FALSE(debounce_update(d, false, 5));
}

void test_bounce_shorter_than_window_is_ignored() {
  Debounce d;
  debounce_init(d, false, 20);
  TEST_ASSERT_FALSE(debounce_update(d, true, 100));
  TEST_ASSERT_FALSE(debounce_update(d, false, 103));
  TEST_ASSERT_FALSE(debounce_update(d, true, 105));
  TEST_ASSERT_FALSE(debounce_update(d, true, 124));
  TEST_ASSERT_FALSE(d.stable);
}

void test_level_held_for_window_changes_once() {
  Debounce d;
  debounce_init(d, false, 20);
  debounce_update(d, true, 100);
  TEST_ASSERT_TRUE(debounce_update(d, true, 120));
  TEST_ASSERT_TRUE(d.stable);
  TEST_ASSERT_FALSE(debounce_update(d, true, 121));
}

void test_survives_millis_rollover() {
  Debounce d;
  debounce_init(d, false, 20);
  debounce_update(d, true, 0xFFFFFFF0u);
  TEST_ASSERT_TRUE(debounce_update(d, true, 0x00000010u));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_starts_at_initial_level);
  RUN_TEST(test_bounce_shorter_than_window_is_ignored);
  RUN_TEST(test_level_held_for_window_changes_once);
  RUN_TEST(test_survives_millis_rollover);
  return UNITY_END();
}
