import assert from 'node:assert/strict';
import test from 'node:test';
import { boot, applicationProbe } from './boot.mjs';
import { loadCore, readFirmware, sha256 } from './firmware.mjs';

test('invalid startup requests stop before touching the CPU', async () => {
  for (const input of [{}, {blocks: []}, {version: 'unknown'}, {limit: 0}, {limit: 2.5}]) {
    const r = await boot(input);
    assert.equal(r.status, 'blocked');
    assert.equal(r.instructions, 0);
    assert.deepEqual(r.checkpoints, []);
  }
  assert.equal((await applicationProbe({calibration: 'unknown'})).status, 'blocked');
  assert.match((await applicationProbe({usb: 'unknown'})).reason, /USB/);
  assert.match((await applicationProbe({keyInput: 'unknown'})).reason, /key input/);
  assert.match((await applicationProbe({scpu: 'unknown'})).reason, /SCPU/);
  assert.match((await applicationProbe({mechanism: 'unknown'})).reason, /mechanism/);
  assert.match((await applicationProbe({sequence: 'unknown'})).reason, /sequence/);
  assert.match((await applicationProbe({frameClock: 1})).reason, /frame clock/);
  assert.match((await applicationProbe({imageClock: 1})).reason, /image clock/);
  for (const batteryAdc of [-1, 1024, 1.5]) {
    assert.match((await applicationProbe({batteryAdc})).reason, /10-bit/);
  }
});

for (const [name, version] of [['EP1_STOCK', '1.4'], ['EP1_V21', '2.1'], ['EP1_V26', '2.6']]) {
  test('E068 ' + version + ' reset to serial prompt', {
    skip: !process.env[name] && 'Set ' + name + ' for the native regression',
  }, async () => {
    const fw = readFirmware(process.env[name]);
    assert.equal(fw.version, version);
    const before = fw.blocks.map(sha256);
    const core = await loadCore();
    const limited = await boot({...fw, core, limit: 1});
    assert.equal(limited.status, 'blocked');
    assert.equal(limited.instructions, 1);
    assert.match(limited.reason, /instruction limit/i);
    assert.equal(limited.console, '');

    // Negative control. Redirect guest register reads to an unmapped address.
    const mem = Object.create(core.mem);
    Object.defineProperty(mem, 'setStub', {value(stub) {
      core.mem.setStub(stub && {...stub, read: () => stub.read(0x9be00020, 4)});
    }});
    const unknown = await boot({...fw, core: {...core, mem}});
    assert.equal(unknown.status, 'blocked');
    assert.match(unknown.reason, /Unmodelled read at 0x9be00020/);

    const result = await boot({...fw, core, trace: true});
    assert.equal(result.status, 'passed', result.reason);
    assert.deepEqual(result.checkpoints.map(p => p.name), [
      'reset', 'flash-init-return', 'kernel-entry', 'scheduler-init', 'initial-task', 'idle',
    ]);
    assert.deepEqual(result.flashReads.slice(0, 2).map(r => [r.source, r.destination, r.backed]), [
      ['0x4006ec00', '0xaf1a0000', 0x1aa000], ['0x40551a00', '0xaf682e00', 0x5a0],
    ]);
    assert.ok(result.flashReads.slice(2).every(r => !r.backed));
    assert.ok(result.syscalls > 0 && result.interrupts[20] > 0 && result.interrupts[65] > 0);
    assert.equal(result.mmioTail.length, 64);
    assert.match(result.console, /Usr\r\nproc\r\nuS2\r\nprm\r\n/);
    assert.ok(result.console.endsWith(':-) '));
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
    assert.deepEqual(fw.blocks.map(sha256), before);
  });

  test('E068 ' + version + ' application loader and calibrated GUI queue diagnostic', {
    skip: !process.env[name] && 'Set ' + name + ' for the native regression',
  }, async () => {
    const fw = readFirmware(process.env[name]);
    assert.equal(fw.version, version);
    const before = fw.blocks.map(sha256);
    const core = await loadCore();
    const strict = await applicationProbe({...fw, core});
    assert.equal(strict.status, 'blocked');
    assert.equal(strict.calibration.applied, false);
    assert.deepEqual(strict.flashReads.slice(12).map(r => [r.source, r.destination, r.backed]), [
      ['0x80218c00', '0xaf34a000', 0x174850], ['0x803dac00', '0xaf50c000', 0xc082c],
    ]);
    assert.equal(strict.pc, '0x6f207817');
    assert.equal(strict.fault.d1, '0x00000000');
    assert.equal(strict.guiQueue.polls, 0);
    const begin = strict.checkpoints.find(p => p.name === 'application-loader').instruction;
    const limited = await applicationProbe({...fw, core, calibration: 'firmware', limit: begin + 10});
    assert.equal(limited.status, 'blocked');
    assert.match(limited.reason, /limit during calibration/);
    assert.equal(limited.calibration.applied, false);

    const assisted = await applicationProbe({...fw, core, calibration: 'firmware'});
    assert.equal(assisted.status, 'blocked');
    assert.equal(assisted.calibration.applied, true);
    assert.deepEqual(assisted.calibration.sample, [177, 195, 128, 128]);
    assert.ok(assisted.checkpoints.some(p => p.name === 'parameter-division'));
    assert.match(assisted.console, /Prcs3\r\nPr2\r\nm_m/);
    assert.equal(assisted.pc, '0x6f1a11d8');
    assert.equal(assisted.guiQueue.task, '0x201816d4');
    assert.equal(assisted.guiQueue.waitToken, '0x00000000');
    assert.deepEqual(assisted.sdCommands, [0, 8, 55, 0]);
    assert.ok(assisted.interrupts[88] && assisted.interrupts[98] && assisted.interrupts[13]);
    const codes = version === '2.6' ? ['0x0200000d', '0x0201000d'] : ['0x02000004', '0x02010004'];
    assert.deepEqual(assisted.guiQueue.events.map(e => e.code), codes);
    for (const event of assisted.guiQueue.events) {
      assert.equal(event.sent, 12);
      assert.equal(event.received, 12);
      assert.equal(event.filter, '0x6f390aeb');
    }
    const {overlay, ...record} = assisted;
    assert.equal(record.display.target, '0xaf03fc00');
    assert.equal(record.display.control, '0x00000002');
    assert.equal(record.display.commands.length, 11);
    assert.equal(record.display.glyphs, 33);
    assert.deepEqual([overlay.width, overlay.height], [320, 240]);
    assert.equal(sha256(overlay.rgba), '84367fbe630dea5652a83c76b59ce82e3d36570eb3e85a16ecedf9c500003712');
    assert.deepEqual(JSON.parse(JSON.stringify(record)), record);

    // A third reset in the same process, now with a charged battery. The
    // observed surface changes to the wait screen. Neither run reached a
    // working camera, even though the GUI thread received the input bytes.
    const powered = await applicationProbe({...fw, core, calibration: 'firmware', batteryAdc: 900});
    assert.equal(powered.status, 'blocked');
    assert.equal(powered.calibration.applied, true);
    assert.equal(powered.batteryAdc, 900);
    assert.equal(powered.guiQueue.task, '0x201816d4');
    assert.equal(powered.guiQueue.timeout, 0xffffffff);
    assert.deepEqual(powered.guiQueue.events.map(e => e.code), codes);
    assert.ok(powered.guiQueue.events.every(e => e.sent === 12 && e.received === 12));
    assert.deepEqual(powered.sdCommands, [0, 8, 55]);
    assert.equal(powered.display.control, '0x00000006');
    assert.equal(powered.display.target, '0xaf03fc00');
    assert.equal(powered.display.secondary, '0xaf0e8800');
    assert.equal(powered.display.commands.length, 14);
    assert.equal(powered.display.glyphs, 27);
    assert.ok(powered.checkpoints.some(c => c.name === 'usb-pc-idle'));
    assert.ok(powered.checkpoints.some(c => c.name === 'tpc-diagnostic'));
    assert.match(powered.console, /tpc 27000201 00000000/);
    assert.deepEqual(powered.usb, {mode: 'attached', mask: '0x00008009'});
    assert.equal(powered.interrupts[85], 0);
    assert.equal(sha256(powered.overlay.rgba), 'eeaa5f416e16dbe9efe7f9a7dfbb7af6130c957b4d709ad65e7b05a13d5b5efe');
    assert.deepEqual(fw.blocks.map(sha256), before);
  });

  test('E068 ' + version + ' USB interrupt and detached startup', {
    skip: !process.env[name] && 'Set ' + name + ' for the native regression',
  }, async () => {
    const fw = readFirmware(process.env[name]);
    const before = fw.blocks.map(sha256);
    const input = {...fw, core: await loadCore(), batteryAdc: 900, calibration: 'firmware'};
    const host = await applicationProbe({...input, usb: 'reset'});
    const hostIRQ = host.checkpoints.find(c => c.name === 'usb-interrupt');
    assert.equal(host.status, 'blocked');
    assert.equal(host.interrupts[85], 1);
    assert.ok(host.usb.resetRaised < hostIRQ.instruction && hostIRQ.instruction < host.usb.resetAcknowledged);
    assert.equal(host.usb.mask, '0x00008009');
    assert.ok(host.checkpoints.some(c => c.name === 'usb-pc-idle'));
    assert.match(host.console, /tpc 27000201 00000000/);

    const camera = await applicationProbe({...input, usb: 'detached', keyInput: 'gpio', limit: 23_800_000});
    assert.equal(camera.status, 'blocked');
    assert.equal(camera.usb.mask, '0x00000000');
    assert.equal(camera.interrupts[85], 0);
    assert.doesNotMatch(camera.console, /tpc 27000201/);
    assert.equal(camera.checkpoints.some(c => c.name === 'bc-scpu-cs-error-8221'), version === '1.4');
    assert.ok(camera.interrupts[79] > 0);
    assert.equal(camera.sio0.acknowledgements, camera.interrupts[79]);
    assert.deepEqual(camera.sio0.tx.slice(0, 3), [0, 0x55, 0x82]);
    assert.ok(camera.checkpoints.some(c => c.name === 'camera-ramp-callback'));
    assert.ok(camera.checkpoints.some(c => c.name === 'camera-command-wait'));
    assert.ok(!camera.checkpoints.some(c => c.name === 'usb-pc-idle'));
    assert.equal(camera.guiQueue.input, 'gpio');
    assert.ok(camera.checkpoints.some(c => c.name === 'camera-startup-resumed'));
    assert.deepEqual(camera.guiQueue.startupTokens, ['0x00000000', '0x00000000']);
    assert.deepEqual(camera.mechanism, {mode: 'home', sample: '0x00000001'});
    assert.doesNotMatch(camera.console, /mec 1500600/);
    assert.equal(camera.interrupts[19], 1);
    assert.equal(camera.interrupts[68], 2);
    assert.equal(camera.display.target, '0xaeeee400');
    assert.ok(Number(camera.display.control) & 1);
    assert.equal(camera.display.bitmaps.length, 1);
    const {pointer, width, height, x, y} = camera.display.bitmaps[0];
    assert.deepEqual([pointer, width, height, x, y], ['0xafd6a8d8', 312, 210, 8, 3]);
    assert.equal(sha256(camera.overlay.rgba), 'b26d9b5a8f0bacc3e96e0831e2b8b332b815dfd4046e9fb2cd3e50b3bb2e03a1');
    const {irq, pressAt, releaseAt} = camera.guiQueue.switch;
    assert.equal(irq, version === '2.6' ? 58 : 51);
    assert.equal(camera.interrupts[irq], version === '2.6' ? 1 : 2);
    assert.ok(pressAt < releaseAt);
    assert.equal(camera.guiQueue.events.length, 2);
    for (const event of camera.guiQueue.events) {
      assert.equal(event.call, '0x6f1a04c5');
      assert.equal(event.sent, 12);
      assert.equal(event.received, 12);
      assert.equal(event.startupWait, '0x6f3b9b19');
      assert.equal(event.discardedAt, '0x6f34abb4');
      assert.equal(event.filter, undefined);
    }
    const low = await applicationProbe({...input, usb: 'detached', mechanism: 'low'});
    assert.equal(low.status, 'blocked');
    assert.deepEqual(low.mechanism, {mode: 'low', sample: '0x00000000'});
    assert.match(low.console, /mec 15006007 0003000A/);
    assert.equal(low.interrupts[19], 4);
    assert.deepEqual(fw.blocks.map(sha256), before);
  });

  test('E068 ' + version + ' physical switch after camera startup', {
    skip: !process.env[name] && 'Set ' + name + ' for the native regression',
  }, async () => {
    const fw = readFirmware(process.env[name]);
    const before = fw.blocks.map(sha256);
    const input = {...fw, core: await loadCore(), batteryAdc: 900, calibration: 'firmware',
      usb: 'detached', keyInput: 'late', limit: 40_500_000};
    const camera = await applicationProbe(input);
    assert.equal(camera.status, 'blocked');
    assert.equal(camera.reason, 'Instruction limit');
    assert.equal(camera.instructions, input.limit);
    assert.equal(camera.halt, undefined);
    assert.doesNotMatch(camera.console, /WATCH_DOG|exp 0E000026|img 12010002|face 2F00080F/);
    assert.ok(camera.sio1Rx > 0 && camera.sio1Rx <= camera.sioTx.length);
    for (const line of [3, 6, 8, 9, 95]) assert.ok(camera.interrupts[line] > 0, 'IRQ ' + line);
    assert.ok(camera.sequence.acknowledgements > 0);
    assert.deepEqual(camera.sequence.commands.slice(0, 4), [
      {offset: 0, count: 14}, {offset: 0, count: 14},
      {offset: 0, count: 20}, {offset: 20, count: 20},
    ]);
    assert.ok(camera.imaging.acknowledgements > 0);
    assert.deepEqual(camera.imaging.buffers.slice(0, 3).map(b => b.address),
      ['0xae242800', '0xae637000', '0xaea2b800']);
    assert.ok(camera.display.commands.length > 20);
    assert.deepEqual([camera.overlay.width, camera.overlay.height], [320, 240]);
    const gui = camera.guiQueue;
    assert.ok(gui.liveAt <= gui.switch.pressAt && gui.switch.pressAt < gui.switch.releaseAt);
    assert.equal(gui.events.length, 2);
    for (const event of gui.events) {
      assert.equal(event.sent, 12);
      assert.equal(event.received, 12);
      assert.equal(event.discardedAt, undefined);
    }
    const press = gui.events[0];
    assert.equal(press.liveLoop, '0x6f3ba231');
    assert.equal(press.dispatch, '0x6f3d8069');
    if (version === '2.6') {
      assert.equal(press.handler, '0x6f3b78e1');
      assert.equal(press.binding, 362);
      assert.equal(press.boundHandler, '0x6f3c8d52');
      assert.equal(camera.face.detected, 0);
      assert.ok(camera.face.jobs >= camera.face.acknowledgements && camera.face.acknowledgements > 0);
      assert.ok(camera.interrupts[97] > 0);
    } else {
      assert.equal(press.handler, '0x6f3c6dc7');
      assert.equal(camera.interrupts[97], 0);
    }
    assert.deepEqual(fw.blocks.map(sha256), before);
  });
}

test('E068 1.4 reproduces three guest fatal branches when clocks are withheld', {
  skip: !process.env.EP1_STOCK && 'Set EP1_STOCK for the native regression',
}, async () => {
  const input = {...readFirmware(process.env.EP1_STOCK), core: await loadCore(),
    batteryAdc: 900, calibration: 'firmware', usb: 'detached', keyInput: 'gpio', limit: 40_500_000};
  for (const [fixture, pc, task, log] of [
    [{sequence: 'silent'}, '0x6f2150fe', '0x2140acc3', /take 25000A08 00000006 00000258/],
    [{frameClock: false}, '0x6f28f7e2', '0x208849e3', /WATCH_DOG_TIMER1/],
    [{imageClock: false}, '0x6f565180', '0x205c41b6', /exp 0E000026/],
  ]) {
    const r = await applicationProbe({...input, ...fixture});
    assert.equal(r.status, 'blocked');
    assert.match(r.reason, /self-loop/);
    assert.match(r.console, log);
    assert.equal(r.pc, pc);
    assert.deepEqual(r.halt, {pc, task, opcode: 'ca 00', instruction: 'bra ' + pc, at: r.instructions});
  }
});

test('E068 2.6 cycles through all Picture Modes and ART filters in each direction', {
  skip: !process.env.EP1_V26 && 'Set EP1_V26 for the native regression',
}, async () => {
  const fw = readFirmware(process.env.EP1_V26);
  const before = fw.blocks.map(sha256);
  const input = {...fw, core: await loadCore(), batteryAdc: 900, usb: 'detached',
    divResult: 0, keyInput: 'late', fnAssignment: 174, limit: 60_000_000};
  for (const [key, order] of [
    ['right', [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2]],
    ['left', [1, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]],
  ]) {
    const menuKeys = [...Array(12).fill(key), 'ok'];
    const result = await applicationProbe({...input, menuKeys});
    assert.equal(result.status, 'blocked');
    assert.equal(result.reason, 'Instruction limit');
    const {pictureMode, menuEvents, menuSwitches} = result.guiQueue;
    assert.equal(pictureMode.before, 2);
    assert.deepEqual(pictureMode.writes.map(w => w.value), order);
    assert.ok(pictureMode.writes.every(w => w.pc === '0x6f34cab1'));
    assert.equal(pictureMode.value, 2);
    assert.equal(pictureMode.open, false);
    assert.equal(pictureMode.result, 0);
    assert.deepEqual(menuSwitches.map(s => s.key), menuKeys);
    assert.equal(menuEvents.length, 2 * menuKeys.length);
    assert.ok(menuEvents.every(e => e.sent === 12 && e.received === 12));
    // OK closes the picker. The release is received by its parent.
    assert.ok(menuEvents.slice(0, -1).every(e => e.menuLoop === '0x6f3911bd'));
    assert.ok(menuEvents.at(-2).instruction < pictureMode.closedAt);
    assert.ok(menuEvents.at(-1).instruction > pictureMode.closedAt);
    assert.deepEqual(fw.blocks.map(sha256), before);
  }
});
