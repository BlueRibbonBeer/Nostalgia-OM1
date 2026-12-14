import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadCore,readFirmware,sha256} from './firmware.mjs';
import {ui} from './ui.mjs';

const {EP1_STOCK,EP1_V21,EP1_V26,OM3_EMU} = process.env;
const stock = {skip:!EP1_STOCK || !OM3_EMU}, patched = {skip:!EP1_V26 || !OM3_EMU};
async function fixture(path) {
  const {blocks} = readFirmware(path);
  const core = await loadCore();
  return options => ui({blocks,core,...options});
}

test('unknown E068 blocks cannot enter fixed-address routines', async () => {
  const result = await ui({blocks:[new Uint8Array(8)]});
  assert.equal(result.status,'blocked');
  assert.equal(result.trace,undefined);
});

test('1.4 OK reaches the picker, left wraps, back preserves the preview, OK commits',stock,async () => {
  const run = await fixture(EP1_STOCK);
  const result = await run({keys:['fn','ok','left','menu','ok','right','right','ok']});
  assert.equal(result.status,'blocked');
  assert.equal(result.partial.status,'passed',result.reason);
  assert.equal(result.entry.descriptor,13);
  assert.equal(result.entry.fnPostedOK,false);
  assert.equal(result.options.length,6);
  assert.equal(result.overlay,undefined);
  assert.deepEqual(result.sd,[]);
  assert.equal(result.entry.item,174);
  assert.equal(result.entry.returned,true);
  assert.deepEqual(result.entry.writes,[1,2]);
  assert.deepEqual(result.events.map(e=>e.cursor),[1,1,6,6,6,1,2,2]);
  assert.deepEqual(result.events.map(e=>e.selected),[1,1,1,6,6,6,6,2]);
  assert.deepEqual(result.state,{screen:'live',cursor:2,selected:2,name:'NATURAL'});
});

test('2.1 guest strings and Super Control Panel dispatch', {skip:!EP1_V21 || !OM3_EMU},async () => {
  const run = await fixture(EP1_V21);
  const result = await run({keys:['ok','right','ok']});
  assert.equal(result.partial.status,'passed',result.reason);
  assert.equal(result.entry.item,174);
  assert.equal(result.entry.returned,true);
  assert.deepEqual(result.entry.writes,[2]);
  assert.deepEqual(result.options.map(o=>o.name),['EVERY','NATURAL','OTEAL','PORTRAIT','LEICA M','CUSTOM']);
  assert.equal(result.state.name,'NATURAL');
  assert.equal(result.overlay,undefined);
  assert.deepEqual(result.sd,[]);
});

test('2.6 Fn release posts OK, changes the descriptor, moves and commits the mode',patched,async () => {
  const run = await fixture(EP1_V26);
  const result = await run({keys:['fn','right','ok']});
  assert.equal(result.status,'blocked');
  assert.equal(result.partial.status,'passed',result.reason);
  assert.equal(result.entry.fnPostedOK,true);
  assert.equal(result.entry.descriptor,2);
  assert.equal(result.entry.returned,true);
  assert.equal(result.entry.submissions,2);
  assert.deepEqual(result.entry.dispatch,['0x2000008','0x2010008','0x2000004']);
  assert.deepEqual(result.entry.writes,[8]);
  assert.deepEqual(result.entry.osd,{address:'0x6f52de5e',command:12,width:960,height:720});
  assert.equal(result.options.length,12);
  assert.deepEqual(result.events.map(e=>[e.screen,e.cursor,e.selected]),[
    ['pictureMode',7,7],['pictureMode',8,7],['live',8,8]]);
  assert.equal(result.state.name,'PRO-MIST');
  assert.equal(result.artCode,69);
  assert.deepEqual([result.overlay.peaking,result.overlay.zebra],[5488,4352]);
  assert.equal(sha256(result.overlay.rgba),'93fd2f663beea589b34dd38c77f4875d7bc7c54e7ab0897c0208ebf568cfe051');
  assert.equal(result.trace.standins['read-only SD service'],6);
  assert.equal(result.trace.calls.reduce((n,c)=>n+c.instructions,0),result.trace.instructions);
});

test('2.6 successive Fn sessions and an open picker receive distinct button edges',patched,async () => {
  const run = await fixture(EP1_V26);
  const keys = ['fn','right','ok','fn','left','ok'];
  const result = await run({keys});
  assert.equal(result.partial.status,'passed',result.reason);
  assert.deepEqual(result.events.map(e=>e.selected),[7,7,8,8,8,7]);
  assert.deepEqual(result.entry.dispatch,['0x2000007','0x2010007','0x2000004']);
  assert.equal(result.entry.returned,true);
  assert.equal(result.artCode,70);
  const open = await run({keys:[...keys,'fn','left','right','right']});
  assert.equal(open.partial.status,'passed',open.reason);
  assert.equal(open.entry.returned,false);
  assert.equal(open.entry.preview,8);
  assert.deepEqual(open.entry.writes,[6,7,8]);
  assert.deepEqual(open.state,{screen:'pictureMode',selected:7,cursor:8,name:'LEICA M'});
  const mixed = await run({keys:['fn','right','menu','ok','left','ok']});
  assert.equal(mixed.partial.status,'passed',mixed.reason);
  assert.deepEqual(mixed.events.map(e=>e.selected),[7,7,8,8,8,7]);
});

test('2.6 steps through all twelve entries, wraps, and resets the camera context',patched,async () => {
  const run = await fixture(EP1_V26);
  const result = await run({keys:['fn',...Array(12).fill('right'),'ok']});
  assert.equal(result.partial.status,'passed',result.reason);
  assert.deepEqual(result.entry.writes,[8,9,10,11,12,1,2,3,4,5,6,7]);
  assert.equal(result.state.name,'LEICA M');
  assert.equal(result.trace.calls.find(c=>c.name === 'Fn release').stop,'0x60300007');
  const back = await run({keys:['ok','main+1','menu']});
  assert.equal(back.entry.dispatch.at(-1),'0x2000085');
  assert.equal(back.entry.returned,true);
  assert.equal(back.state.name,'PRO-MIST');
});

test('2.6 guest loader keeps rejected and missing slots intact, mutates only emulated RAM',patched,async () => {
  const run = await fixture(EP1_V26);
  const valid = Buffer.alloc(722);
  valid.write('LUT1');
  valid.writeUInt16LE(32,6);
  valid.write('NEW LABEL',706);
  const falling = Buffer.from(valid);
  falling.writeUInt16LE(1000,16);
  const result = await run({looks:[valid,falling,null,Buffer.alloc(0),null,valid.subarray(0,721)]});
  assert.equal(result.partial.status,'passed',result.reason);
  assert.deepEqual(result.sd.map(s=>s.loaded),[true,false,false,false,false,false]);
  assert.deepEqual(result.sd.map(s=>s.rejected),[false,true,false,true,false,true]);
  assert.equal(result.sd[1].name,'PRO-MIST');
  assert.equal(result.state.name,'NEW LABEL');
  assert.equal((await run({})).state.name,'LEICA M');
});

test('instruction exhaustion is reported and cannot imply UI success',patched,async () => {
  const run = await fixture(EP1_V26);
  const result = await run({limit:100});
  assert.equal(result.status,'blocked');
  assert.equal(result.partial.status,'blocked');
  assert.match(result.reason,/instruction limit/);
  assert.equal(result.trace.instructions,100);
  assert.equal(result.overlay,undefined);
});

test('2.6 processes host luma and accepts an empty overlay on a black frame',patched,async () => {
  const run = await fixture(EP1_V26);
  const luma = new Uint8Array(320*240);
  const black = await run({luma});
  assert.equal(black.partial.status,'passed',black.reason);
  assert.deepEqual([black.overlay.peaking,black.overlay.zebra],[0,0]);
  assert.ok(black.overlay.rgba.every((b,i)=>b === (i%4 === 3 ? 255 : 0)));
  luma.fill(249);
  const bright = await run({luma});
  assert.ok(bright.overlay.zebra>0);
  assert.ok(luma.every(b=>b === 249));
  const bad = await run({luma:luma.subarray(1)});
  assert.equal(bad.status,'failed');
  assert.match(bad.reason,/320x240/);
});

for (const [profile,path,open,start] of [
  ['1.4',EP1_STOCK,'ok',1],['2.1',EP1_V21,'ok',1],['2.6',EP1_V26,'fn',7],
]) {
  test(profile+' picker translates signed wheel counts', {skip:!path || !OM3_EMU},async () => {
    const run = await fixture(path);
    const result = await run({keys:[open,'main+1','main+1','main-1','ok']});
    assert.equal(result.partial.status,'passed',result.reason);
    assert.deepEqual(result.entry.writes,[start+1,start+2,start+1]);
    assert.equal(result.entry.dispatch.filter(code=>code === '0x2030041').length,3);
    assert.deepEqual(result.events.map(e=>e.cursor),[start,start+1,start+2,start+1,start+1]);
    assert.equal(result.state.selected,start+1);
  });
}
