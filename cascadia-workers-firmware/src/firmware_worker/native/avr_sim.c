// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/*
 * avr-sim-harness: run one AVR ELF in simavr for a fixed amount of *simulated*
 * time, apply a schedule of stimuli, and write everything observable to an
 * event file the Python side evaluates.
 *
 *   avr-sim-harness <elf> <mcu> <freq_hz> <duration_ms> <stimuli> <events>
 *
 * Stimuli file, one per line, sorted by time (the caller sorts):
 *   <at_ms> G <port letter> <bit> <0|1>   drive a pin from outside
 *   <at_ms> U <byte>                      one byte into UART0 RX
 *   <at_ms> A <channel> <millivolts>      voltage on ADC<channel>
 *
 * Event file:
 *   U <cycle> <byte>                 a byte the firmware transmitted on UART0
 *   P <cycle> <port> <bit> <level>   a pin changed level
 *   E <cycle> <state> <pin events dropped>   always the last line
 *
 * Time is the simulator's cycle counter, never the wall clock, so a run is
 * deterministic and the parent can convert with cycle * 1000 / freq.
 *
 * Linked against libsimavr (GPL-3.0): see THIRD-PARTY-NOTICES.
 */

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <simavr/avr_adc.h>
#include <simavr/avr_ioport.h>
#include <simavr/avr_uart.h>
#include <simavr/sim_avr.h>
#include <simavr/sim_elf.h>
#include <simavr/sim_io.h>
#include <simavr/sim_irq.h>

#define MAX_STIMULI 4096
#define MAX_PIN_EVENTS 400000UL
#define MAX_UART_BYTES 262144UL

typedef struct {
	uint64_t cycle;
	char kind;
	int a;
	int b;
} stimulus_t;

static avr_t *avr;
static FILE *events;
static uint8_t pin_level[26][8];
static unsigned long pin_events;
static unsigned long pin_events_dropped;
static unsigned long uart_bytes;

static void uart_out_hook(struct avr_irq_t *irq, uint32_t value, void *param)
{
	(void)irq;
	(void)param;
	if (uart_bytes++ < MAX_UART_BYTES)
		fprintf(events, "U %llu %u\n", (unsigned long long)avr->cycle,
			(unsigned)(value & 0xff));
}

static void pin_hook(struct avr_irq_t *irq, uint32_t value, void *param)
{
	(void)irq;
	intptr_t id = (intptr_t)param;
	int port = (int)(id >> 3), bit = (int)(id & 7);
	uint8_t level = value & 1;
	if (pin_level[port][bit] == level)
		return;
	pin_level[port][bit] = level;
	if (pin_events < MAX_PIN_EVENTS) {
		pin_events++;
		fprintf(events, "P %llu %c %d %u\n", (unsigned long long)avr->cycle,
			'A' + port, bit, (unsigned)level);
	} else {
		pin_events_dropped++;
	}
}

/* simavr's default sleep callback burns real time to track the wall clock. */
static void no_sleep(avr_t *a, avr_cycle_count_t how_long)
{
	(void)a;
	(void)how_long;
}

static void apply(const stimulus_t *s)
{
	if (s->kind == 'G') {
		char port = (char)s->a;
		int bit = s->b >> 1, level = s->b & 1;
		struct avr_irq_t *irq =
			avr_io_getirq(avr, AVR_IOCTL_IOPORT_GETIRQ(port), bit);
		if (!irq)
			return;
		/* Make the level stick: without this the next write to the PORT
		 * register re-raises the pull-up value over an external drive. */
		avr_ioport_external_t ext = {
			.name = port,
			.mask = (uint8_t)(1 << bit),
			.value = (uint8_t)(level << bit),
		};
		avr_ioctl(avr, AVR_IOCTL_IOPORT_SET_EXTERNAL(port), &ext);
		avr_raise_irq(irq, level);
	} else if (s->kind == 'U') {
		struct avr_irq_t *irq =
			avr_io_getirq(avr, AVR_IOCTL_UART_GETIRQ('0'), UART_IRQ_INPUT);
		if (irq)
			avr_raise_irq(irq, (uint32_t)(s->a & 0xff));
	} else if (s->kind == 'A') {
		struct avr_irq_t *irq =
			avr_io_getirq(avr, AVR_IOCTL_ADC_GETIRQ, ADC_IRQ_ADC0 + s->a);
		if (irq)
			avr_raise_irq(irq, (uint32_t)s->b);
	}
}

int main(int argc, char **argv)
{
	if (argc != 7) {
		fprintf(stderr,
			"usage: %s <elf> <mcu> <freq_hz> <duration_ms> <stimuli> <events>\n",
			argv[0]);
		return 64;
	}
	const char *elf_path = argv[1], *mcu = argv[2];
	uint32_t freq = (uint32_t)strtoul(argv[3], NULL, 10);
	uint64_t duration_ms = strtoull(argv[4], NULL, 10);

	static stimulus_t stimuli[MAX_STIMULI];
	size_t n_stimuli = 0;
	FILE *sf = fopen(argv[5], "r");
	if (!sf) {
		fprintf(stderr, "cannot open stimuli file %s\n", argv[5]);
		return 65;
	}
	char line[256];
	while (fgets(line, sizeof line, sf) && n_stimuli < MAX_STIMULI) {
		unsigned long long at_ms;
		char kind, port;
		int a, b;
		stimulus_t *s = &stimuli[n_stimuli];
		if (sscanf(line, "%llu G %c %d %d", &at_ms, &port, &a, &b) == 4) {
			s->kind = 'G';
			s->a = port;
			s->b = (a << 1) | (b & 1);
		} else if (sscanf(line, "%llu A %d %d", &at_ms, &a, &b) == 3) {
			s->kind = 'A';
			s->a = a;
			s->b = b;
		} else if (sscanf(line, "%llu %c %d", &at_ms, &kind, &a) == 3 &&
			   kind == 'U') {
			s->kind = 'U';
			s->a = a;
			s->b = 0;
		} else {
			continue;
		}
		s->cycle = at_ms * (uint64_t)freq / 1000ULL;
		n_stimuli++;
	}
	fclose(sf);

	elf_firmware_t fw;
	memset(&fw, 0, sizeof fw);
	if (elf_read_firmware(elf_path, &fw) != 0) {
		fprintf(stderr, "cannot read ELF %s\n", elf_path);
		return 66;
	}
	fw.frequency = freq;
	fw.vcc = fw.avcc = fw.aref = 5000;

	avr = avr_make_mcu_by_name(mcu);
	if (!avr) {
		fprintf(stderr, "simavr does not know the MCU '%s'\n", mcu);
		return 67;
	}
	avr_init(avr);
	avr_load_firmware(avr, &fw);
	avr->log = LOG_ERROR;
	avr->sleep = no_sleep;

	events = fopen(argv[6], "w");
	if (!events) {
		fprintf(stderr, "cannot open events file %s\n", argv[6]);
		return 65;
	}

	/* Take UART0 away from simavr's own stdout echo and hook the bytes. */
	uint32_t flags = 0;
	avr_ioctl(avr, AVR_IOCTL_UART_GET_FLAGS('0'), &flags);
	flags &= ~AVR_UART_FLAG_STDIO;
	avr_ioctl(avr, AVR_IOCTL_UART_SET_FLAGS('0'), &flags);
	struct avr_irq_t *uart_out =
		avr_io_getirq(avr, AVR_IOCTL_UART_GETIRQ('0'), UART_IRQ_OUTPUT);
	if (uart_out)
		avr_irq_register_notify(uart_out, uart_out_hook, NULL);

	for (int port = 0; port < 26; port++) {
		for (int bit = 0; bit < 8; bit++) {
			struct avr_irq_t *irq = avr_io_getirq(
				avr, AVR_IOCTL_IOPORT_GETIRQ('A' + port), bit);
			if (irq)
				avr_irq_register_notify(
					irq, pin_hook,
					(void *)(intptr_t)((port << 3) | bit));
		}
	}

	uint64_t end = duration_ms * (uint64_t)freq / 1000ULL;
	size_t next = 0;
	int state = cpu_Running;
	/*
	 * Which timer compare outputs the firmware ever connected to a pin
	 * (the COMnx bits of TCCRnA, megaX8 addresses). A pin driven that way
	 * is not written through its port register, and simavr does not
	 * report its level in every waveform mode — so the harness says which
	 * pins those are, and the caller does not read their silence as "the
	 * firmware never drove the pin".
	 */
	uint8_t com0 = 0, com1 = 0, com2 = 0;
	while (avr->cycle < end) {
		while (next < n_stimuli && stimuli[next].cycle <= avr->cycle)
			apply(&stimuli[next++]);
		state = avr_run(avr);
		com0 |= avr->data[0x44];
		com1 |= avr->data[0x80];
		com2 |= avr->data[0xB0];
		if (state == cpu_Done || state == cpu_Crashed)
			break;
	}
	fprintf(events, "T %u %u %u\n", (unsigned)(com0 & 0xF0),
		(unsigned)(com1 & 0xF0), (unsigned)(com2 & 0xF0));

	const char *verdict = state == cpu_Crashed ? "crashed"
			      : state == cpu_Done  ? "halted"
						   : "ok";
	fprintf(events, "E %llu %s %lu\n", (unsigned long long)avr->cycle, verdict,
		pin_events_dropped);
	fclose(events);
	return 0;
}
