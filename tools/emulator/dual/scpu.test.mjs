import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationProbe } from './boot.mjs';
import { loadCore, readFirmware } from './firmware.mjs';
import { createScpu } from './scpu.mjs';

const RST = 0x9ce00564, CS = 0x9ce00554, RDY = 0x9ce00508;
const MASK = 0x9ce00514, STATUS = 0x9ce00518;
const COUNT = 0x98c00010, CTRL = 0x98c00014, DATA = 0x98c00018, ACK = 0x98c00050;
function device() {
  const report = {}, regs = new Map();
  const chip = createScpu(report, regs);
  const read = a => chip.read(a, regs.get(a) ?? 0);
  const write = (a, v) => regs.set(a, chip.write(a, v));
  return {state: report.scpu, read, write, irq: chip.interrupt};
}

test('SIO3 observes the output latches, interrupt masks and W1C acknowledgements', () => {
  const {read, write, irq, state} = device();
  assert.equal(read(RDY), 0);
  write(CS, 0);
  write(RST, 1);
  assert.equal(read(RST), 17);
  assert.equal(read(CS), 0);
  assert.equal(read(RDY), 16);
  write(CS, 1);
  assert.equal(read(CS), 17);
  assert.equal(read(RDY), 0);
  write(CTRL, 0x10080);
  write(COUNT, 2);
  write(DATA, 7);
  assert.equal(irq(), 0);
  assert.equal(read(CTRL), 0x80);
  write(CTRL, 0);
  write(DATA, 8);
  assert.equal(irq(), 0);
  assert.equal(read(CTRL), 0x10000);
  write(CTRL, 0x80);
  assert.equal(irq(), 75);
  write(ACK, 0x200);
  assert.equal(irq(), 75);
  write(ACK, 0x100);
  assert.equal(irq(), 0);
  assert.equal(read(ACK), 0);
  assert.equal(read(STATUS), 1);
  assert.equal(read(RDY), 16);
  write(MASK, 1);
  assert.equal(irq(), 53);
  write(STATUS, 0);
  assert.equal(irq(), 53);
  write(STATUS, 1);
  assert.equal(read(STATUS), 0);
  assert.equal(read(RDY), 0);
  write(COUNT, 1);
  write(DATA, 0);
  assert.equal(irq(), 75);
  write(ACK, 0x100);
  assert.equal(irq(), 0);
  assert.equal(read(STATUS), 0);
  assert.deepEqual(state.transfers, [[7, 8], [0]]);
  assert.equal(state.rxModelled, false);
});

test('SIO3 cancels pending or partial TX when CS drops or reset is asserted', () => {
  const {read, write, irq, state} = device();
  write(CTRL, 0x80);
  write(COUNT, 2);
  write(CS, 1);
  write(DATA, 1);
  write(RST, 1);
  write(DATA, 2);
  write(CS, 0);
  write(CS, 1);
  write(DATA, 3);
  assert.equal(irq(), 0);
  write(DATA, 4);
  assert.equal(irq(), 75);
  write(RST, 0);
  assert.equal(irq(), 0);
  assert.equal(read(RDY), 0);
  assert.deepEqual(state.transfers, [[3, 4]]);
});

const {OM3_EMU, EP1_STOCK, EP1_V21, EP1_V26} = process.env;
for (const [version, path] of [['1.4', EP1_STOCK], ['2.1', EP1_V21], ['2.6', EP1_V26]]) {
  test(version + ' BC handshake with guest-controlled CS and no peer payload',
    {skip: !OM3_EMU || !path}, async () => {
      const fw = readFirmware(path), {cpu, it, mem} = await loadCore();
      assert.equal(fw.version, version);
      // Observe the guest's branches and callbacks without modifying registers.
      const visits = [];
      const watch = [0x6f1e7c21, 0x6f1e7cbc, 0x6f1e7d6d, 0x6f1e7dfd,
        0x6f1e7e88, 0x6f1e7ee9, 0x6f1e73a2, 0x6f1e7f6b, 0x6f1e81bc];
      const core = {mem, cpu, it: {...it, setProbes(points, handler) {
        if (!handler) return it.setProbes(points, handler);
        it.setProbes([...points, ...watch], pc => {
          if (watch.includes(pc)) visits.push([pc, cpu.R[cpu.D0] >>> 0]);
          if (points.includes(pc)) handler(pc);
        });
      }}};
      const report = await applicationProbe({...fw, core, usb: 'detached', scpu: 'tx',
        batteryAdc: 900, divResult: 0, limit: 8_000_000});
      assert.equal(report.status, 'blocked');
      assert.equal(report.instructions, 8_000_000, report.reason);
      assert.ok(!report.checkpoints.some(point => point.name === 'bc-scpu-cs-error-8221'));
      const {scpu, interrupts} = report;
      assert.equal(scpu.rxModelled, false);
      assert.equal(interrupts[76] ?? 0, 0);
      if (version === '1.4') {
        assert.deepEqual(visits.map(v => v[0]), watch.slice(0, 7));
        assert.equal(visits[0][1], 0); // no forced CS-high / 0x8221 path
        assert.equal(visits[6][1], 2); // guest has selected receive mode
        assert.deepEqual(scpu.csWrites, [0, 1]);
        assert.deepEqual(scpu.rdyReads, [1, 0, 0]);
        assert.deepEqual(scpu.transfers, [[1, 0], [0, 0, 0, 0]]);
        assert.equal(scpu.txAcknowledged, 2);
        assert.equal(scpu.readyAcknowledged, 1);
        assert.equal(interrupts[75], 2);
        assert.equal(interrupts[53], 1);
      } else {
        // Both patched builds skip this initialization during startup.
        assert.deepEqual(visits, []);
        assert.deepEqual(scpu.csWrites, [0]);
        assert.deepEqual(scpu.transfers, []);
        assert.equal(interrupts[75], 0);
        assert.equal(interrupts[53], 0);
      }
    });
}
