import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { browserSlots, readLooks } from './card.mjs';
import { readFirmware, sha256, STOCK } from './firmware.mjs';
import { frame } from './frame.mjs';
import { acceptance, html, matrix, runJob, session, verdict } from './lab.mjs';
import { serve } from './server.mjs';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'om-dual-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  return dir;
}

test('two independent E068 images plus one E147 session, never accept absent results', () => {
  const jobs = matrix({model:'all',mode:'all',images:['a','b'],main:'c'});
  assert.deepEqual(jobs.map(j => j.id),['E068-1-boot','E068-1-app','E068-1-ui','E068-1-exif','E068-2-boot','E068-2-app','E068-2-ui','E068-2-exif','E147-ui']);
  assert.deepEqual(jobs.map(j => j.image),['a','a','a','a','b','b','b','b','c']);
  const passed={status:'passed'}, blocked={status:'blocked'};
  assert.equal(verdict([passed]),'passed');
  assert.equal(verdict([passed,blocked]),'blocked');
  for (const set of [[], [passed,{}], [blocked,{status:'failed'}]]) assert.equal(verdict(set),'failed');
  assert.throws(() => matrix({model:'E147',mode:'boot',images:[]}));
  assert.throws(() => matrix({model:'E068',mode:'ui',images:['a'],keys:['shot:other']}),/keys/);
  assert.throws(() => matrix({model:'E068',mode:'app',images:['a'],scenario:'constructor'}),/scenario/);
  assert.throws(() => matrix({model:'E068',mode:'ui',images:['a'],scenario:'camera'}),/scenario/);
});

test('six read-only slots preserve bad card bytes for the guest, reject oversized files', t => {
  const dir = scratch(t), file=join(dir,'ART4.LUT');
  assert.deepEqual(readLooks(),Array(6).fill(null));
  writeFileSync(file,'not a LUT');
  const slots=readLooks(dir);
  assert.deepEqual(slots.map(x=>x?.toString()??null),[null,null,null,'not a LUT',null,null]);
  slots[3].fill(1);
  assert.equal(readFileSync(file,'utf8'),'not a LUT');
  assert.deepEqual(browserSlots(slots.map(s => s?.toString('base64') ?? null)), slots);
  for (const bad of [[], Array(6).fill('..'), Array(6).fill(Buffer.alloc(1025).toString('base64'))]) {
    assert.throws(() => browserSlots(bad));
  }
  writeFileSync(file,Buffer.alloc(1025));
  assert.throws(()=>readLooks(dir),/1024/);
});

test('replayed buttons require an observable state change and complete evidence',()=>{
  const job = {mode:'ui',model:'E147'};
  const step = (gui,sha256) => ({status:'passed',gui,frame:{sha256}});
  const shot = step('SS_COMMON/s', '1'), menu = step('SS_MENU/m','2'), changed = step('SS_MENU/m','3');
  assert.equal(acceptance(job,[shot,menu,changed,shot]).status,'passed');
  assert.equal(acceptance(job,[shot,menu,changed]).status,'failed');
  assert.equal(acceptance(job,[shot,menu,menu,shot]).status,'failed');
  const end = {status:'blocked',reason:'timeout'};
  assert.equal(acceptance(job,[shot,end]).status,'blocked');
  const local = {status:'blocked',partial:{status:'passed'},version:'2.6',state:{screen:'live',selected:7}};
  assert.equal(acceptance({model:'E068',mode:'ui'},Array(4).fill(local)).status,'failed');
});

test('RGBA and alpha survive PNG export',()=>{
  const rgba=Uint8Array.from([255,12,0,93,1,15,210,255]);
  const {png,sha256:hash}=frame({width:1,height:2,rgba});
  assert.equal(hash,sha256(rgba));
  assert.deepEqual([...inflateSync(png.subarray(41,41+png.readUInt32BE(33)))],[0,255,12,0,93,0,1,15,210,255]);
  assert.throws(()=>frame({width:4,height:1,rgba}),/Invalid/);
});

test('viewer serves only listed frames and local control requests',async t=>{
  const report={records:[{id:'E068-1-ui',steps:[],reason:'</script><i>invalid</i>'}]};
  assert.ok(!html(report).includes('</script><i>'));
  const app=await serve(report,[],scratch(t),0);
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.address().port;
  assert.equal((await fetch(base+'/')).status,200);
  assert.equal((await fetch(base+'/firmware.mjs')).status,403);
  const post=origin=>fetch(base+'/step/E068-1-ui/start',{method:'POST',headers:{Origin:origin,'x-om-lab':'1'}});
  assert.equal((await post('http://example.org')).status,403);
  assert.equal((await post(base)).status,400);
});

test('2.6 local controls replay switch inputs from reset and end on OK', {
  skip: !process.env.EP1_V26 || !process.env.OM3_EMU,
}, async t=>{
  const [job]=matrix({model:'E068',mode:'app',images:[process.env.EP1_V26]});
  const report={records:[{...job,version:'2.6',steps:[]}]};
  const app=await serve(report,[job],scratch(t),0);
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.address().port;
  const press=key=>fetch(base+'/step/'+job.id+'/'+key,{method:'POST',headers:{Origin:base,'x-om-lab':'1'}});
  assert.equal((await press('right')).status,409);
  assert.equal((await press('fn174')).status,400);
  for(const [key,value] of [['start',2],['left',1],['ok',1]]){
    const r=await press(key);
    assert.equal(r.status,200);
    const s=await r.json();
    assert.ok(s.physical?.complete,s.reason);
    assert.equal(s.guiQueue.pictureMode.value,value);
    assert.equal(s.guiQueue.pictureMode.open,key!=='ok');
    assert.match(s.frame.src,/^data:image\/png;base64,/);
  }
  assert.equal((await press('right')).status,409);
});

test('child failure and deadline are not successes',async t=>{
  const dir=scratch(t),file=join(dir,'short.bin');
  writeFileSync(file,'bad');
  const job=matrix({model:'E068',mode:'boot',images:[file]})[0];
  const result=await runJob(job, dir);
  assert.equal(result.status,'failed');
  assert.match(result.reason,/Expected an E068/);
  const slow=session({...job, timeout:1});
  t.after(()=>slow.close());
  assert.equal((await slow.step()).status,'blocked');
  assert.equal(slow.closed,true);
});

test('2.6 virtual card → guest Fn menu → glyphs → JPEG and ORF', {
  skip: !process.env.EP1_V26 || !process.env.OM3_EMU,
}, async t=>{
  const dir = scratch(t);
  const lut = Buffer.alloc(722);
  lut.write('LUT1');
  lut.writeUInt16LE(32,6);
  for(let i=0;i<256;i++) lut.writeUInt16LE(4*i,16+i*2);
  lut.write('LOCAL PROFILE',706);
  const slot=join(dir,'ART2.LUT');
  writeFileSync(slot,lut);
  const [job] = matrix({model:'E068',mode:'ui',images:[process.env.EP1_V26],looksDir:dir});
  const result = await runJob(job,dir);
  assert.equal(result.status,'blocked',result.reason);
  const [start, menu, change, end] = result.steps;
  assert.equal(start.partial.status,'passed');
  assert.equal(start.slots[1],sha256(lut));
  assert.equal(start.sd[1].loaded,true);
  assert.equal(menu.lcd.nativeFramebuffer,false);
  assert.equal(menu.frame.width,960);
  assert.equal(change.lcd.name,'LOCAL PROFILE');
  assert.equal(change.tone.slots[1].name,change.lcd.name);
  assert.equal(change.tone.slots[1].origin,'SD');
  assert.equal(change.lcd.trace.labelOverride,false);
  assert.equal(change.lcd.trace.standins['read-only SD service'],6);
  assert.notEqual(change.frame.sha256,menu.frame.sha256);
  assert.equal(end.state.name,'LOCAL PROFILE');
  assert.equal(end.selectedExif.jpeg,end.state.name);
  assert.equal(end.selectedExif.orf,end.state.name);
  assert.equal(end.frame.width,320);
  assert.ok(end.overlay.peaking&&end.overlay.zebra);
  for(const s of result.steps){
    const png=readFileSync(join(dir,job.id,s.frame.file));
    assert.equal(png.readUInt32BE(16),s.frame.width);
    assert.equal(png.readUInt32BE(20),s.frame.height);
  }
  assert.deepEqual(readFileSync(slot),lut);
});

test('E068 identification, trailer and payload integrity', {skip:!process.env.EP1_STOCK},t=>{
  const dir=scratch(t),file=join(dir,'input.bin');
  const original=readFileSync(process.env.EP1_STOCK);
  const fw=readFirmware(process.env.EP1_STOCK);
  assert.equal(fw.hash,STOCK);
  assert.equal(sha256(fw.blocks[0]),'e9530ead9854f41c959952d2ea9a849adbad5d21ad5014b898f86378bbc0d63d');
  for(const [offset,re] of [[2,/header/],[original.length-32,/trailer/],[32,/checksum/]]){
    original[offset]^=1;
    writeFileSync(file,original);
    assert.throws(()=>readFirmware(file),re);
    original[offset]^=1;
  }
});

test('application report isolates camera boot, PC mode, USB reset and calibration controls', {
  skip: !process.env.EP1_V26 || !process.env.OM3_EMU,
}, async t=>{
  const dir=scratch(t);
  const [job]=matrix({model:'E068',mode:'app',images:[process.env.EP1_V26]});
  const record=await runJob(job,dir);
  assert.equal(record.status,'blocked',record.reason);
  assert.deepEqual(record.steps.map(s=>s.key),['start','splash','camera','key','fn174','right','confirm','pc','reset','assisted','low','scpu']);
  const [strict,splash,camera,key,fn174,right,confirm,pc,reset,high,low,scpu]=record.steps;
  assert.equal(strict.pc,'0x6f207817');
  assert.equal(strict.frame,undefined);
  assert.equal(camera.usb.mode,'detached');
  assert.equal(camera.calibration.applied,false);
  assert.ok(camera.calibration.observed.instruction>camera.division.instruction);
  assert.deepEqual(camera.calibration.observed.sample,[177,195,128,128]);
  assert.equal(camera.division.assumedQuotient,0);
  assert.equal(camera.guiQueue.input,'gpio');
  assert.equal(camera.guiQueue.switch.irq,58);
  assert.equal(camera.display.bitmaps[0].width,312);
  assert.ok(camera.display.commands.some(c=>c.resource===1558));
  assert.equal(splash.frame.sha256,'b26d9b5a8f0bacc3e96e0831e2b8b332b815dfd4046e9fb2cd3e50b3bb2e03a1');
  assert.notEqual(camera.frame.sha256,splash.frame.sha256);
  assert.ok(camera.guiQueue.liveAt && camera.imaging.baseWrites > 1);
  assert.equal(key.guiQueue.events[0].binding,362);
  assert.equal(fn174.guiQueue.events[0].binding,174);
  assert.equal(fn174.guiQueue.events[0].followUpHandler,'0x6f3c6dc7');
  assert.equal(fn174.display.layers.length,3);
  assert.ok(fn174.display.commands.some(c=>c.resource===966));
  assert.equal(fn174.guiQueue.fnAssignment.previous,362);
  assert.equal(fn174.instructions,40_500_000);
  assert.equal(fn174.guiQueue.pictureMode.value,2);
  assert.equal(right.guiQueue.pictureMode.value,3);
  assert.equal(right.guiQueue.pictureMode.open,true);
  assert.equal(confirm.guiQueue.pictureMode.value,3);
  assert.equal(confirm.guiQueue.pictureMode.open,false);
  assert.notEqual(fn174.frame.sha256,right.frame.sha256);
  assert.notEqual(right.frame.sha256,confirm.frame.sha256);
  assert.notEqual(key.frame.sha256,fn174.frame.sha256);
  assert.ok(camera.ipc.requests.some(r=>r.queue==='0x2340acc3' && r.command==='0x00000019' && r.repliedAt));
  assert.equal(scpu.scpu.rxModelled,false);
  assert.equal(scpu.scpu.mode,'tx');
  assert.ok(!camera.checkpoints.some(c=>c.name==='usb-pc-idle'));
  assert.equal(camera.ipc.truncated,false);
  for (const queue of ['0x2340acc3','0x22660ea5','0x23435005']) {
    assert.ok(camera.ipc.requests.some(r=>r.queue===queue && r.sentAt<r.acceptedAt && r.acceptedAt<r.repliedAt));
  }
  assert.ok(pc.checkpoints.some(c=>c.name==='usb-pc-idle'));
  assert.ok(reset.usb.resetRaised<reset.usb.resetAcknowledged);
  assert.equal(pc.frame.sha256,reset.frame.sha256);
  assert.equal(pc.frame.sha256,high.frame.sha256);
  assert.equal(high.batteryAdc,900);
  assert.equal(low.batteryAdc,0);
  assert.notEqual(high.frame.sha256,low.frame.sha256);
  for(const s of [high,low]){
    assert.ok(s.calibration.applied && s.display.glyphs);
    assert.equal(s.overlay.rgba,undefined);
    assert.equal(s.frame.png,undefined);
    const bytes=readFileSync(join(dir,job.id,s.frame.file));
    assert.equal(bytes.readUInt32BE(16),320);
    assert.equal(bytes.readUInt32BE(20),240);
  }
});
