// E068 function tests adapted from Ilia/pen-ep-mods, research_notes/E-P1 film name EXIF/
// emu_serialiser.mjs and emu_desc.mjs. See exif-LICENSE.txt for attribution and license.
// Only the caller, shot context and optional menu records are synthetic. Both the
// serialiser and the 2.6 description routine run from the supplied decoded firmware.
import { blockProfile } from './firmware.mjs';
const B0 = 0x6f191420, B1 = 0xafc6f920, SERIAL = 0x6f567151, DESC = 0x6f33a000;
const CTX = 0x60200000, OUT = 0x60300000, CALLER = OUT + 0x18000;
const SP = OUT + 0x1f000, RECORD = OUT + 0x1c000, FIELD = CTX + 1384;
const DEFAULT = 'OLYMPUS DIGITAL CAMERA';
const table = [58, 61, 60, 62, 59, 63].map(id => 0xafe8f234 + 16 * id);
const field = text => Buffer.from(text.padEnd(31, ' ') + '\0', 'ascii');

function serialiserCases(patched) {
  // The complete 2.6 release also replaces the English menu records in block 1.
  const names = ['PRO-MIST', 'LEICA M', 'ORANGE & TEAL', 'EVERYTHING', 'CINE 800', 'TRI-X 400'];
  const cases = [];
  for (const type of [0, 2, 1]) { // JPEG, ORF, second JPEG path
    for (const code of [3, 2, 69, 70, 71, 72, 73, 74, 78, 83, 75]) {
      const name = names[code >= 78 ? code - 78 : code - 69];
      cases.push({ type, code, expected: patched && name ? name : DEFAULT });
    }
    cases.push({ type, code: 70, record: 'KODAK 200', expected: patched ? 'KODAK 200' : DEFAULT });
  }
  cases.push({ type: 0, code: 70, record: 'A\x7fB\x1f~ ', expected: patched ? 'A?B?~ ' : DEFAULT });
  return cases;
}

function descriptionCases() {
  const cases = [3, 68, 75, 77, 84, 0, 0xffff].map(code => ({ code, expected: DEFAULT }));
  const add = (code, record, expected = record) => cases.push({ code, record, expected });
  for (let code = 69; code <= 74; code++) add(code, 'FILM' + code);
  for (let code = 78; code <= 83; code++) add(code, 'MOVIE' + code);
  add(70, 'X');
  add(71, 'ABCDEFGHIJKLMNO');
  add(72, '0123456789012345678901234567890');
  add(72, '01234567890123456789012345678901', DEFAULT);
  add(73, '', DEFAULT);
  add(74, 'A\u00e9B\x7f\x1f\u4e00 ', 'A?B??? ');
  add(70, 'A');
  return cases;
}

// Limit TIFF offsets to the buffer reserved for the result. A malformed pointer
// must never let the checker read the shot context or a menu record as output.
function readDescription(bytes, type) {
  const tiff = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = type === 2 ? 0x4f52 : 42; // ORF starts with "IIRO"
  if (tiff.readUInt16LE(0) !== 0x4949 || tiff.readUInt16LE(2) !== magic) throw Error('Invalid TIFF/ORF header');
  const ifd = tiff.readUInt32LE(4), count = tiff.readUInt16LE(ifd);
  if (ifd < 8 || ifd + 2 + 12 * count + 4 > tiff.length) throw Error('Invalid IFD0');
  for (let i = 0; i < count; i++) {
    const p = ifd + 2 + i * 12;
    if (tiff.readUInt16LE(p) !== 0x10e) continue;
    if (tiff.readUInt16LE(p + 2) !== 2 || tiff.readUInt32LE(p + 4) !== 32) {
      throw Error('ImageDescription must be ASCII[32]');
    }
    const offset = tiff.readUInt32LE(p + 8);
    if (offset + 32 > tiff.length) throw Error('ImageDescription outside TIFF buffer');
    return tiff.subarray(offset, offset + 32);
  }
  throw Error('Missing ImageDescription');
}

function init({ mem, cpu, it }, blocks) {
  mem.initMemory(32 << 20);
  it.resetInterp();
  cpu.setFetchGuard(null);
  cpu.setCoverage(null);
  function map(name, base, offset, size) {
    mem.addRegion({ name, base, size, kind: mem.K_RAM, off: mem.DRAM_OFF + offset });
  }
  map('block0', B0, 0, blocks[0].length);
  map('block1', B1, 0x600000, blocks[1].length);
  map('shot', CTX, 0x1500000, 0x20000);
  map('scratch', OUT, 0x1600000, 0x20000);
  mem.dbgWrite(B0, blocks[0]);
  mem.dbgWrite(B1, blocks[1]);
  prepareCaller(mem);
}

function prepareCaller(mem) {
  // Synthetic call serialiser,[d2,d3,a2,a3],36 with a breakpoint at its return.
  const call = Buffer.alloc(7);
  call[0] = 0xdd;
  call.writeInt32LE(SERIAL - CALLER, 1);
  call[5] = 0xf0;
  call[6] = 36;
  mem.dbgWrite(CALLER, call);
}

function substituteRecord(mem, code, name) {
  const entry = table[(code - 69) % 9], saved = mem.ld32(entry);
  mem.st16(RECORD, name.length);
  mem.st16(RECORD + 2, 1);
  mem.dbgWrite(RECORD + 4, Buffer.from(name + '\0', 'utf16le'));
  mem.st32(entry, RECORD);
  return () => mem.st32(entry, saved);
}

function runCase({ mem, cpu, it }, { type, code, expected, record }, limit, observe) {
  const direct = type === undefined;
  cpu.resetCpu(limit);
  const { R, A0, PC } = cpu;
  mem.dbgWrite(CTX, Buffer.alloc(0x20000, direct ? 0xee : 0));
  mem.dbgWrite(OUT, Buffer.alloc(CALLER - OUT));
  mem.dbgWrite(CALLER + 0x1000, Buffer.alloc(0x7000));
  mem.dbgWrite(FIELD, field(DEFAULT));
  mem.st16(CTX + 28216, code);
  if (direct) {
    R[0] = 0x55aa;
    R[1] = 0x1234;
    R[2] = 0x33333333;
    R[3] = 0x44444444;
    R[A0 + 2] = 0x11111111;
    R[A0 + 3] = 0x22222222;
  } else {
    mem.st16(CTX + 28144, type);
    mem.st16(CTX + 28218, code);
    mem.st32(CTX + 48, 20000);
  }
  R[A0] = CTX;
  R[A0 + 1] = OUT;
  R[cpu.SP] = SP;
  R[PC] = direct ? DESC : CALLER;
  const stop = direct ? SERIAL + 5 : CALLER + 7;
  it.setBreakpoints([stop]);
  const restore = record === undefined ? null : substituteRecord(mem, code, record);
  let rc;
  try { rc = it.run(limit); } finally { restore?.(); }
  if (rc === it.RUN_LIMIT) return 'limit';
  if (rc !== it.RUN_BP || R[PC] !== stop) {
    throw Error(`Unexpected stop rc=${rc} pc=0x${(R[PC] >>> 0).toString(16)}`);
  }
  if (R[cpu.SP] !== SP) throw Error('Stack pointer changed');
  if (direct) {
    if (R[0] !== 0x4949 || R[1] !== 0x1234 || R[A0] !== CTX || R[A0 + 1] !== OUT || mem.ld32(SP + 12) !== CTX) {
      throw Error('Description routine changed the serialiser calling convention');
    }
    if (mem.ld8(FIELD - 1) !== 0xee || mem.ld8(FIELD + 32) !== 0xee) throw Error('Field guard overwritten');
  }
  const actual = direct ? mem.dbgRead(FIELD, 32) : readDescription(mem.dbgRead(OUT, 0x8000), type);
  observe?.(Buffer.from(actual).toString('ascii').replace(/\x00$/, '').trimEnd());
  if (!field(expected).equals(actual)) {
    throw Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(Buffer.from(actual).toString('ascii'))}`);
  }
  return 'passed';
}

// Called at the end of a menu replay. Reuse its real SD-loaded string table
// and firmware-computed ART code. Only the shot context and output are seeded.
// This is a terminal probe: the next UI step replays in a fresh memory map.
export function selectedExif(core, state, code, limit = 5_000_000) {
  const english=(core.mem.ld32(0xafe5f110)>>>0)===0xafe8f234;
  const expected = english && state.selected >= 7 ? state.name : DEFAULT;
  if (!Number.isInteger(code) || (state.selected >= 7 && (code < 69 || code > 74))) {
    throw Error('No valid Picture Mode remapping for EXIF');
  }
  const result = {code, instructions:0};
  prepareCaller(core.mem);
  try {
    for (const [kind,type] of [['jpeg',0],['orf',2]]) {
      const rc = runCase(core, {type,code,expected}, limit, value => {result[kind] = value});
      result.instructions += core.cpu.S.insns;
      if (rc === 'limit') return {...result,status:'blocked',reason:'EXIF instruction limit'};
    }
    return {...result,status:'passed'};
  } finally {
    core.it.setBreakpoints([]);
  }
}

export async function exif({ blocks, core, limit = 5_000_000 }) {
  const blocked = reason => ({ status: 'blocked', reason, passed: 0, failed: 0, skipped: 63, total: 63, insns: 0 });
  if (!(blocks?.[0] instanceof Uint8Array && blocks[1] instanceof Uint8Array)) return blocked('Need E068 blocks 0 and 1');
  if (!Number.isSafeInteger(limit) || limit < 1) return blocked('Invalid per-case instruction limit');
  const firmware = blockProfile(blocks), patched = firmware === '2.6';
  if (!firmware) return blocked('Unknown E068 block pair');
  if (!core?.mem || !core.cpu || !core.it) return blocked('Missing om-emu core');
  const report = {
    status: 'passed', reason: '', firmware, limit,
    total: 63, passed: 0, failed: 0, skipped: 63, insns: 0, failures: [],
    serialiser: { total: 37, passed: 0 }, description: { total: 26, passed: 0 },
  };
  if (!patched) report.description.skipReason = 'This firmware has no 2.6 film-name routine';
  init(core, blocks);
  try {
    for (const [suite, cases] of [['serialiser', serialiserCases(patched)], ['description', patched ? descriptionCases() : []]]) {
      for (const [index, fixture] of cases.entries()) {
        const id = `${suite} #${index + 1} code=${fixture.code}`;
        try {
          if (runCase(core, fixture, limit) === 'limit') {
            report.status = report.failed ? 'failed' : 'blocked';
            report.reason = `${id} reached the instruction limit (${limit})`;
            return report;
          }
          report[suite].passed++;
          report.passed++;
        } catch (e) {
          report.failures.push({ id, reason: e.message ?? String(e) });
          report.failed++;
        } finally {
          report.insns += core.cpu.S.insns;
          report.skipped = report.total - report.passed - report.failed;
        }
      }
    }
  } finally {
    core.it.setBreakpoints([]);
  }
  report.status = report.failed ? 'failed' : 'passed';
  report.reason = report.failures[0]?.reason ?? (patched ? 'Serialiser and film-name checks passed' : 'Serialiser passed. Film-name cases require 2.6');
  return report;
}
