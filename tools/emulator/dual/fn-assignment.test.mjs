import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyFnAssignment} from './fn-assignment.mjs';
import {applicationProbe} from './boot.mjs';
import {loadCore, readFirmware, sha256} from './firmware.mjs';

function fixture() {
  const slot = 0x60192114 + 8 * 0x861;
  const values = new Map([
    [0x6f3e9470,13], [0x6f3e9474,71], [0x6f49e4c4,362],
    [0x6f4a4800,71], [0x6f4a4804,0x6f330f60], [0x6f4a480c,22], [0x6f4a480e,2],
    [0x6f330f60,362], [0x6f330f72,174], [0x6f330f74,2000],
    [slot,0x18612], [slot + 4,0x601da900], [0x601da900,362],
  ]);
  const writes = [];
  const read = a => values.get(a);
  const mem = {ld16:read, ld32:read, st16(a,v) { writes.push([a,v]); values.set(a,v); }};
  const report = {guiQueue:{key:'fn',liveAt:300}, standIns:[]};
  return {values, writes, input:{mem, profile:'2.6', report, keyInput:'late', fnAssignment:174}};
}

test('Fn assignment touches only the active 16-bit parameter, once', () => {
  const {input,writes} = fixture();
  applyFnAssignment(input);
  assert.throws(() => applyFnAssignment(input), /first live poll/);
  assert.deepEqual(writes, [[0x601da900,174]]);
  assert.equal(input.report.guiQueue.fnAssignment.instruction, 300);
  assert.equal(input.report.standIns.length, 1);
});

test('a matching development default requires no write to the guest', () => {
  const {input,writes,values} = fixture();
  values.set(0x6f49e4c4,174);
  assert.throws(() => applyFnAssignment(input), /Unexpected initial/);
  values.set(0x601da900,174);
  applyFnAssignment(input);
  assert.deepEqual(writes,[]);
  assert.deepEqual(input.report.standIns,[]);
  assert.equal(input.report.guiQueue.fnAssignment.source,'firmware');
});

test('Fn assignment rejects unsupported versions, input modes, and unexpected RAM or ROM', () => {
  const {input,writes,values} = fixture();
  for (const patch of [{profile:'2.1'}, {keyInput:'gpio'}, {fnAssignment:2000}])
    assert.throws(() => applyFnAssignment({...input,...patch}), /first live poll/);
  for (const [addr,v] of values) {
    values.set(addr,0);
    assert.throws(() => applyFnAssignment(input), /Unexpected/);
    values.set(addr,v);
  }
  assert.deepEqual(writes, []);
  assert.equal(input.report.guiQueue.fnAssignment, undefined);
});

const {EP1_V26,OM3_EMU} = process.env;
test('E068 2.6 physical Fn reaches Picture Mode and posts OK only with binding 174', {
  skip: !EP1_V26 || !OM3_EMU,
}, async () => {
  const fw = readFirmware(EP1_V26);
  const before = fw.blocks.map(sha256);
  const input = {...fw, core:await loadCore(), batteryAdc:900, calibration:'firmware',
    usb:'detached', keyInput:'late', limit:40_500_000};
  const camera = await applicationProbe({...input,fnAssignment:174});
  assert.equal(camera.reason,'Instruction limit');
  const gui = camera.guiQueue;
  assert.deepEqual(gui.fnAssignment, {
    instruction:gui.liveAt, info:71, prm:'0x8612', address:'0x601da900',
    option:'0x6f330f72', previous:362, value:174, source:'fixture',
  });
  assert.ok(gui.liveAt <= gui.switch.pressAt && gui.switch.pressAt < gui.switch.releaseAt);
  assert.deepEqual(gui.events.map(e=>e.code),['0x0200000d','0x0201000d']);
  assert.ok(gui.events.every(e=>e.sent===12 && e.received===12));
  const [press] = gui.events;
  assert.equal(press.handler,'0x6f3b78e1');
  assert.equal(press.binding,174);
  assert.equal(press.boundHandler,'0x6f1b4900');
  assert.equal(press.followUpHandler,'0x6f3c6dc7');
  // Entry was followed by an actual Picture Mode screen, still open.
  const {mem} = input.core;
  assert.equal(mem.ld8(0x601e5d5c) & 2,2);
  assert.equal(mem.ld16(0x60244c16),174);
  assert.equal(mem.ld32(0x6f477c54),2);
  assert.equal(gui.pictureMode.open,true);
  assert.equal(gui.pictureMode.value,2);
  assert.deepEqual(gui.pictureMode.writes,[]);
  assert.deepEqual(gui.menuEvents,[]);
  const reset = (await applicationProbe(input)).guiQueue;
  assert.equal(reset.fnAssignment,undefined);
  assert.equal(reset.events[0].binding,362);
  assert.equal(reset.events[0].boundHandler,'0x6f3c8d52');
  assert.equal(reset.events[0].followUpHandler,undefined);
  assert.deepEqual(fw.blocks.map(sha256),before);
});

test('menu keys require Fn Picture Mode, arrow keys and at most one final OK', async () => {
  const late = {keyInput:'late',usb:'detached',fnAssignment:174};
  for (const input of [{menuKeys:['left']}, ...['ok',['menu'],['ok','right'],['ok','ok'],[null]]
    .map(menuKeys=>({...late,menuKeys}))]) {
    const result = await applicationProbe(input);
    assert.match(result.reason,/Menu keys require/);
    assert.equal(result.instructions,0);
  }
});

for (const [menuKeys,values] of [
  [['right'],[3]], [['right','ok'],[3]], [['left','left','ok'],[1,12]],
]) {
  test('E068 2.6 physical Fn ' + menuKeys.join(' '), {skip:!EP1_V26 || !OM3_EMU}, async () => {
    const core = await loadCore();
    const camera = await applicationProbe({...readFirmware(EP1_V26),core,batteryAdc:900,
      calibration:'firmware',usb:'detached',keyInput:'late',fnAssignment:174,menuKeys,limit:40_500_000});
    assert.equal(camera.reason,'Instruction limit');
    const {guiQueue:gui} = camera;
    const {pictureMode:mode,menuEvents:events,menuSwitches:switches} = gui;
    const confirm = menuKeys.at(-1) === 'ok';
    assert.equal(mode.item,174);
    assert.equal(mode.before,2);
    assert.equal(mode.value,values.at(-1));
    assert.equal(core.mem.ld8(0x601dc1c4),mode.value);
    assert.deepEqual(mode.writes.map(w=>w.value),values);
    assert.ok(mode.writes.every(w=>w.pc==='0x6f34cab1' && mode.openedAt < w.instruction));
    assert.equal(mode.open,!confirm);
    assert.equal(mode.result,confirm ? 0 : undefined);
    assert.equal(core.mem.ld32(0x6f477c54),confirm ? 13 : 2);
    assert.ok(gui.switch.releaseAt < mode.openedAt && mode.openedAt <= switches[0].pressAt);
    assert.deepEqual(switches.map(s=>s.key),menuKeys);
    assert.equal(events.length,2*menuKeys.length);
    for (const [i,key] of menuKeys.entries()) {
      const id = {ok:'04',left:'07',right:'08'}[key];
      const [down,up] = events.slice(2*i,2*i+2);
      assert.equal(down.code,'0x020000'+id);
      assert.equal(up.code,'0x020100'+id);
      assert.ok([down,up].every(e=>e.sent===12 && e.received===12 && e.key===key));
      assert.equal(down.menuLoop,'0x6f3911bd');
      assert.ok(switches[i].pressAt < down.instruction && switches[i].releaseAt < up.instruction);
      if (key === 'ok') {
        assert.equal(switches[i].irq,51);
        assert.ok(down.instruction < mode.closedAt);
      } else {
        assert.equal(switches[i].irq,58);
        assert.equal(up.menuLoop,'0x6f3911bd');
      }
    }
  });
}
