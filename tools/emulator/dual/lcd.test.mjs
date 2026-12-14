import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadCore,readFirmware,sha256} from './firmware.mjs';
import {ui} from './ui.mjs';
import {lcd} from './lcd.mjs';

const {EP1_STOCK,EP1_V26,OM3_EMU} = process.env;
const stock = {skip:!EP1_STOCK || !OM3_EMU}, patched = {skip:!EP1_V26 || !OM3_EMU};

async function fixture(file,keys,looks) {
  const {blocks} = readFirmware(file);
  const core = await loadCore();
  const menu = await ui({blocks,core,keys,looks});
  assert.equal(menu.partial.status,'passed',menu.reason);
  return {blocks,core,options:menu.options,state:menu.state};
}

test('E068 preview requires an open menu and known firmware',async () => {
  const idle = await lcd({state:{screen:'live'}});
  assert.match(idle.reason,/No E068 Picture Mode/);
  const unknown = await lcd({state:{screen:'pictureMode'},blocks:[new Uint8Array(8)]});
  assert.match(unknown.reason,/Unverified/);
  assert.equal(unknown.rgba,undefined);
});

test('1.4 prints title and six icons through OSD, cursor follows guest',stock,async () => {
  const input = await fixture(EP1_STOCK,['ok','right']);
  const display = await lcd(input);
  assert.equal(display.reason,undefined,display.reason);
  assert.equal(display.nativeFramebuffer,false);
  assert.match(display.source,/host-composed/);
  assert.deepEqual([display.width,display.height,display.rgba.length],[960,720,960*720*4]);
  assert.equal(display.name,'NATURAL');
  assert.equal(input.state.name,'VIVID');
  const {commands,standins,instructions} = display.trace;
  assert.deepEqual(commands[0],{gui:424,x:4,y:54,w:110,h:23,glyphs:12});
  assert.equal(commands[1].glyphs,7);
  assert.deepEqual(commands.slice(-6).map(c=>c.gui),[972,966,962,968,960,952]);
  assert.equal(standins['glyph submission'],29);
  assert.ok(instructions > 10000);
  assert.equal(sha256(display.rgba),'a382321a6835199f2cf4564556c214a05fd56442baf1b8d55e44cb8639f72b37');
  const luma = new Uint8Array(320*240);
  luma[0] = 71;
  const preview = await lcd({...input,luma});
  assert.equal(preview.background,'input luma');
  assert.deepEqual([...preview.rgba.subarray(8,16)],[71,71,71,255,0,0,0,255]);
  assert.deepEqual(preview.trace,display.trace);
  const exhausted = await lcd({...input,limit:20});
  assert.match(exhausted.reason,/instruction limit/);
  assert.equal(exhausted.rgba,undefined);
});

test('2.6 draws all twelve mode names and scrolls the seven-icon strip',patched,async () => {
  const input = await fixture(EP1_V26,['fn']);
  const hashes = new Set();
  for (const {id:cursor,name} of input.options) {
    const display = await lcd({...input,state:{...input.state,cursor}});
    assert.equal(display.reason,undefined,display.reason);
    assert.equal(display.name,name);
    assert.equal(display.trace.commands[1].glyphs,name.length);
    assert.equal(display.trace.labelOverride,false);
    const ids = display.trace.commands.map(c=>c.gui);
    assert.equal(ids.includes(1068),cursor>4);
    assert.equal(ids.includes(1069),cursor<9);
    if (cursor>6) assert.ok(ids.includes(1348+cursor-7));
    hashes.add(sha256(display.rgba));
  }
  assert.equal(hashes.size,12);
});

test('2.6 mirrors SD labels in guest RAM without modifying the input ROM',patched,async () => {
  const look = Buffer.alloc(722);
  look.write('LUT1');
  look.writeUInt16LE(32,6);
  look.write('NEW LABEL',706);
  const input = await fixture(EP1_V26,['fn'],[look]);
  const before = sha256(input.blocks[1]);
  const result = await lcd(input);
  assert.equal(result.name,'NEW LABEL',result.reason);
  assert.equal(result.trace.commands[1].glyphs,9);
  assert.equal(result.trace.labelOverride,true);
  assert.equal(sha256(input.blocks[1]),before);
  const original = await ui({blocks:input.blocks,core:input.core,keys:['fn']});
  const restored = await lcd({...input,options:original.options,state:original.state});
  assert.equal(restored.name,'LEICA M',restored.reason);
  assert.equal(restored.trace.labelOverride,false);
  assert.notEqual(sha256(restored.rgba),sha256(result.rgba));
});
