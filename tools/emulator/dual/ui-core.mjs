// E068 user-mode routine runner. Each invocation uses a real MN10300 call
// and return frame. Hardware service boundaries are always named in the trace.
// Memory map and ABI references: Ilia/pen-ep-mods, docs/specs/issue-97-emulator-harness.md
// and sdk/fw_api.toml. No ROM bytes are distributed here.
import { residentOE0 } from '../../../firmware/ep1.mjs';

export const B0 = 0x6f191420, B1 = 0xafc6f920;
export const hex = n => '0x' + (n >>> 0).toString(16);
export const WAIT = Symbol('awaiting guest input');
const CALL = 0x60300000, RET = CALL + 16, STACK = 0x60310000;

export function machine({ blocks, core: { mem, cpu, it }, limit = 5_000_000 }) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid E068 instruction budget');
  const { R, S, PC, SP, A0 } = cpu;
  mem.initMemory(64 << 20);
  it.resetInterp();
  const map = (base, size, offset, name) => {
    const off = mem.DRAM_OFF + offset;
    for (const address of [base, base + 0x40000000]) {
      mem.addRegion({ base: address, size, off, name, kind: mem.K_RAM });
    }
    const data = mem.U8.subarray(off, off + size);
    data.fill(0);
    return data;
  };
  const image = map(B0, blocks[0].length, 0, 'firmware');
  image.set(blocks[0]);
  // The E068 application loader skips the gaps between these reads.
  // Leave writable RAM, but never seed it with unreachable OE0 bytes.
  for (let i = 1; i < residentOE0.length; i++)
    image.fill(0, residentOE0[i-1][1]-B0, residentOE0[i][0]-B0);
  map(B1 - 0x40000000, blocks[1].length, 0x600000, 'language').set(blocks[1]);
  map(0x60000000, 0x400000, 0x1500000, 'settings and call frames');
  const trace = { instructions: 0, calls: [], standins: {} };
  const u32 = a => mem.ld32(a) >>> 0;
  const string = (a, len) => String.fromCharCode(...Array.from({ length: len }, (_, i) => mem.ld8(a + i)));
  const run = (name, entry, { d0 = 0, d1 = 0, a0 = 0, a1 = 0, a2 = 0, mask = 0, frame = 4,
    end = CALL + 7, start = CALL, handlers = {}, stack = [] } = {}) => {
    const remaining = limit - trace.instructions;
    if (remaining < 1) throw new Error('E068 UI instruction budget exhausted');
    cpu.resetCpu(remaining);
    mem.st8(CALL, 0xdd);
    for (let i = 0; i < 4; i++) mem.st8(CALL + 1 + i, (entry - CALL) >>> (8 * i));
    mem.st8(CALL + 5, mask);
    mem.st8(CALL + 6, frame);
    R[0] = d0; R[1] = d1; R[A0] = a0; R[A0 + 1] = a1;
    R[A0 + 2] = a2;
    R[PC] = start; R[SP] = STACK;
    stack.forEach((v, i) => mem.st32(STACK + 4 + i * 4, v));
    it.setBreakpoints([end, ...Object.keys(handlers).map(Number)]);
    try {
      for (;;) {
        const rc = it.run(remaining - S.insns);
        const pc = R[PC] >>> 0;
        if (rc !== it.RUN_BP) {
          const why = rc === it.RUN_LIMIT ? 'instruction limit' : JSON.stringify(S.fault ?? rc);
          throw new Error(name + ' stopped at ' + hex(pc) + ': ' + why);
        }
        if (pc === end) {
          if (end === CALL + 7 && R[SP] !== STACK) throw new Error(name + ' changed SP');
          return { d0: R[0] >>> 0, a0: R[A0] >>> 0 };
        }
        const h = handlers[pc];
        if (typeof h === 'function') {
          h();
          it.stepAny();
          continue;
        }
        // Only short-circuit the named stock service when entered via its
        // expected call frame. Firmware still executes the matching RET.
        const [service, serviceMask, serviceFrame, fn] = h;
        const ret = u32(R[SP] + serviceFrame);
        const long = mem.ld8(ret - 6) | mem.ld8(ret - 5) << 8 |
          mem.ld8(ret - 4) << 16 | mem.ld8(ret - 3) << 24;
        const short = long >> 16;
        if (mem.ld8(ret - 2) !== serviceMask || mem.ld8(ret - 1) !== serviceFrame ||
            !(mem.ld8(ret - 7) === 0xdd && ret - 7 + long === pc ||
              mem.ld8(ret - 5) === 0xcd && ret - 5 + short === pc))
          throw new Error(service + ' unexpected call frame returning to ' + hex(ret));
        trace.standins[service] = (trace.standins[service] ?? 0) + 1;
        const value = fn(R[0] >>> 0, R[1] >>> 0, R[A0] >>> 0);
        if (value === WAIT) return {waiting:true};
        if (value !== undefined) R[0] = value;
        mem.st8(RET, 0xdf); mem.st8(RET + 1, serviceMask); mem.st8(RET + 2, serviceFrame);
        R[PC] = RET;
      }
    } finally {
      trace.instructions += S.insns;
      trace.calls.push({ name, address: hex(start === CALL ? entry : start), stop: hex(R[PC]), instructions: S.insns });
      it.setBreakpoints([]);
    }
  };
  return { run, mem, cpu, map, u32, string, trace };
}
