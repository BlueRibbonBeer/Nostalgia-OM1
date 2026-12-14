// E068 BC sub-CPU, transmit-only experiment. 0x6f1e7182 names the GPIOs
// RST (79), CS (77), RDY (69) and RQ (96). Only the first three are used
// here. Timing is inferred from the guest's waits, not a hardware capture.
const RST = 0x9ce00564, CS = 0x9ce00554, RDY = 0x9ce00508;
const RDY_ENABLE = 0x9ce00514, RDY_STATUS = 0x9ce00518;
const COUNT = 0x98c00010, CONTROL = 0x98c00014, DATA = 0x98c00018;
const SPACE = 0x98c0001c, ACK = 0x98c00050;

// read() and write() refine the board's ordinary register values. The caller
// stores the value returned by write(). interrupt() is a level query only.
export function createScpu(report, regs) {
  const state = report.scpu = {
    mode: 'tx', csWrites: [], rdyReads: [], transfers: [],
    txAcknowledged: 0, readyAcknowledged: 0, rxModelled: false,
    source: 'Guest SIO3 TX bytes, simulated FIFO timing and RDY pulse. No BC response.',
  };
  let pending = false, pulse = false, command = true, fifo = [];
  const high = a => !!(regs.get(a) & 1);
  const sample = (values, v) => {
    if (values.length < 32) values.push(v);
  };
  return {
    read(a, v) {
      // 0x6f29c38b writes output bit 0. 0x6f29c339 reads pin bit 4.
      if (a === CS || a === RST) return (v & ~16) | (high(a) ? 16 : 0);
      if (a === RDY) {
        // 0x6f1e7cbc waits for high after reset, 0x6f1e7d6d for low
        // after CS assertion and 0x6f1e7ee9 for low after the RDY IRQ.
        const level = high(RST) && (!high(CS) || pulse) ? 1 : 0;
        sample(state.rdyReads, level);
        return (v & ~16) | (level << 4);
      }
      if (a === RDY_STATUS) return (v & ~1) | Number(pulse);
      if (a === SPACE) return 1; // 0x6f2a1db8, instantaneous TX drain
      if (a === CONTROL) return (v & ~0x10000) | (pending ? 0x10000 : 0);
      return v;
    },
    write(a, v) {
      if (a === CS) sample(state.csWrites, v & 1);
      if ((a === RST || a === CS) && !(v & 1)) {
        pending = pulse = false;
        command = true;
        fifo = [];
      }
      if (a === CONTROL) return v & ~0x10000;
      if (a === COUNT) fifo = [];
      if (a === DATA && high(RST) && high(CS) && !pending) {
        // Bound the capture to the short command and clock transfers used
        // by BC at boot. Do not acknowledge incomplete or oversized frames.
        const n = regs.get(COUNT);
        if (n > 0 && n <= 32 && fifo.length < n) {
          fifo.push(v & 255);
          if (fifo.length === n) {
            pending = true;
            sample(state.transfers, fifo);
          }
        }
      }
      if (a === ACK) {
        // TX ISR tests bit 16 at 0x6f2a23e1 and clears it at 0x6f2a21d7.
        if (pending && (v & 0x100)) {
          pending = false;
          state.txAcknowledged++;
          // One simulated RDY edge for the command. The next TX writes
          // supply receive clocks. Never synthesize RX bytes or IRQ 76.
          if (command) pulse = true;
          command = false;
        }
        return (regs.get(a) ?? 0) & ~v;
      }
      if (a === RDY_STATUS) {
        if (pulse && (v & 1)) {
          pulse = false;
          state.readyAcknowledged++;
        }
        return (regs.get(a) ?? 0) & ~v;
      }
      return v;
    },
    interrupt() {
      if (pending && (regs.get(CONTROL) & 0x80)) return 75;
      if (pulse && high(RDY_ENABLE)) return 53;
      return 0;
    },
  };
}
