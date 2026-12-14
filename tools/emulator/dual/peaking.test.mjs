import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildEp1} from '../../../firmware/ep1.mjs';
import {peakingOps} from '../../../firmware/src/ep1/peaking.mjs';
import {loadCore,readBuiltFirmware,readFirmware,sha256} from './firmware.mjs';
import {machine} from './ui-core.mjs';

const {EP1_V26:stock,OM3_EMU,OM3_TOOLCHAIN}=process.env;
const native={skip:!stock||!OM3_EMU||!OM3_TOOLCHAIN};

// Run the actual frame hook twice: first it latches the requested colors,
// then it computes the mask. Only the final LCD service is a stand-in.
function measure(core,blocks,sample,{color=1,strength=0,zebra=0,mf=1,live=1}={}) {
  const {run,mem:{st32,st8},map,u32,trace}=machine({core,blocks});
  for(let i=0;i<4096;i++)st32(0x60192118+8*i,0x60100000+128*i);
  for(const [d0,d1] of [[264,color],[30,zebra],[399,strength]])
    run('setInfo',0x6f34ca65,{d0,d1,mask:0xe0,frame:16});
  st8(0x601f79a5,mf); st8(0x601f79ad,live); st8(0x60266769,1);
  st32(0x6025d328,60); st8(0x6025b8ed,5); st8(0x6025b900,1); st32(0x6025d664,0);
  const luma=map(0x6e242800,3840*240,0x1a00000,'Y0/Y1/Cb/Cr');
  const mask=map(0x6ee20000,320*240,0x1b00000,'overlay');
  luma.fill(128);
  for(let y=0;y<240;y++)for(let x=0;x<320;x++)luma[3840*y+6*x-(x&1)]=sample(x,y);
  const lcd=[];
  for(let i=0;i<2;i++)run('overlay',0x6f1b5f00,{mask:0xf0,frame:20,handlers:{
    0x6f520f17:['LCD service',0xe0,16,(d0,d1)=>{
      lcd.push([d0,d1]);
      st8(0x6025b909,d0===2?2:0);
      return 0;
    }],
  }});
  assert.ok(mask.every(i=>i===0||i===2||i===3));
  return {mask:Buffer.from(mask),peak:mask.filter(i=>i===2).length,
    zebra:mask.filter(i=>i===3).length,lcd,color:u32(0x6025d1d4)&0xffffff,
    warning:u32(0x6025d1d8)&0xffffff,instructions:trace.calls.at(-1).instructions};
}

test('Peaking requires an exact E068 overlay routine before assembly',()=>{
  assert.throws(()=>peakingOps([Buffer.alloc(0x25000)],()=>assert.fail()),/expected the 2.6/);
});

test('2.6 directional MF overlay on the MN10300 core',native,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'e068-outline-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const patches=join(dir,'patches.json');
  writeFileSync(patches,JSON.stringify({base:'2.6',softPeaking:true,ops:[]}));
  const {image,proof,build}=await buildEp1({stock,patches,out:join(dir,'build'),
    version:'test',sourceHash:'a'.repeat(64)});
  assert.equal(build.softPeaking,true);
  const original=readFirmware(stock).blocks;
  const updated=(await readBuiltFirmware(image,proof)).blocks;
  const core=await loadCore();
  const before=(sample,opts)=>measure(core,original,sample,opts);
  const after=(sample,opts)=>measure(core,updated,sample,opts);
  const edge=(x,y)=>x<159?100:20;

  await t.test('patch bounds exclude the LCD service and the import code',()=>{
    assert.equal(proof.ops.length,2);
    for(const [i,[from,to]] of [[0x6f1b60a9,0x6f1b6115],[0x6f1b6134,0x6f1b6200]].entries()) {
      const op=proof.ops[i];
      assert.equal(op.block,0);
      assert.equal(Number(op.offset)+0x6f191420,from);
      assert.ok(from+op.new.length/2<=to);
    }
    const bad=Buffer.from(original[0]);
    bad[0x6f1b6134-0x6f191420]=0;
    assert.throws(()=>peakingOps([bad],()=>Buffer.alloc(240)),/tail is in use/);
    assert.throws(()=>peakingOps(original,()=>Buffer.alloc(344)),/outside/);
  });

  await t.test('one pixel per scanline on either grid phase, both diagonals and clipped borders',()=>{
    const fat=before(edge),thin=after(edge);
    assert.equal(fat.peak,480);
    assert.equal(thin.peak,240);
    assert.equal(sha256(fat.mask),'cb1fa3b44bdf834c3e20cb6068515e5da49b17ad7b22a3e20bbc510da2e8d4a7');
    assert.equal(sha256(thin.mask),'44700838acb85c38503a7992831f03624ba76288abc6699855c7457f09a0122b');
    assert.equal(before(x=>x<160?100:20).peak,0);
    for(const x0 of [1,159,160,318,319]) {
      const {mask}=after(x=>x<x0?20:100);
      assert.ok(mask.every((v,i)=>v===(i%320===x0-1?2:0)));
    }
    for(const y0 of [1,120,238,239]) {
      const {mask}=after((x,y)=>y<y0?100:20);
      assert.ok(mask.every((v,i)=>v===(Math.floor(i/320)===y0-1?2:0)));
    }
    for(const sample of [(x,y)=>x+y>311?120:40,(x,y)=>x-y>50?120:40]) {
      const {mask,peak}=after(sample);
      assert.equal(peak,240);
      for(let y=0;y<240;y++)assert.equal(mask.subarray(y*320,y*320+320).filter(v=>v===2).length,1);
    }
    assert.equal(after(x=>Math.min(220,Math.max(0,x*22-1600))).peak,0);
  });

  await t.test('MF, live gate, three palette colors and all contrast thresholds',()=>{
    for(const opts of [{color:0},{mf:0},{live:0}]){
      const r=after(edge,opts);
      assert.equal(r.peak,0);
      assert.deepEqual(r.lcd,[]);
    }
    for(const [color,rgb] of [[1,0xff],[2,0xffff],[3,0xffffff]]) {
      const old=before(edge,{color}),r=after(edge,{color});
      assert.equal(r.color,rgb);
      assert.equal(r.color,old.color);
      assert.deepEqual(r.lcd,[[2,0x1f01]]);
    }
    for(const [strength,threshold] of [[0,40],[1,64],[2,24]]) {
      const contrast=delta=>after(x=>x<159?20+delta:20,{strength}).peak;
      assert.equal(contrast(threshold-1),0);
      assert.equal(contrast(threshold),240);
    }
  });

  await t.test('stock zebra coverage wins over the contours even at high contrast',()=>{
    const scene=(x,y)=>x>=210&&x<274&&y>30&&y<100?250:(x+y)%27<13?100:46;
    const base=before(scene,{zebra:2}),soft=after(scene,{zebra:2});
    assert.deepEqual([base.peak,soft.peak,base.zebra,soft.zebra],[5488,5476,4352,4352]);
    assert.equal(sha256(soft.mask),'676c6d72efc19545a4e836060edf9c73e317f5d52400493f27d7b123acd0bfb2');
    assert.ok(soft.instructions<1.2*base.instructions);
    for(const zebra of [1,2,3]) {
      const levels=x=>Math.floor(x*256/320);
      const old=before(levels,{zebra});
      const r=after(levels,{zebra,mf:0});
      assert.equal(r.warning,0xff00ff);
      assert.equal(r.warning,old.warning);
      assert.equal(r.peak,0);
      assert.ok(r.zebra>0 && old.mask.every((v,i)=>(v===3)===(r.mask[i]===3)));
    }
    const busy=after(x=>x%4<2?0:120);
    assert.ok(busy.peak<=320*240/2);
    assert.ok(busy.instructions<1_250_000);
  });
});
