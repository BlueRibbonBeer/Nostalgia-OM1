import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadCore,readFirmware,sha256} from './firmware.mjs';
import {tone} from './tone.mjs';
import {ui} from './ui.mjs';

const {EP1_STOCK,EP1_V21,EP1_V26,OM3_EMU} = process.env;

test('unverified E068 firmware has no ART comparison',() => {
  assert.equal(tone({blocks:[new Uint8Array(8)]}),undefined);
});

for (const [version,path] of [['1.4',EP1_STOCK],['2.1',EP1_V21],['2.6',EP1_V26]]) {
  test(version+' reads all six still-image ART tables in dial order',{skip:!path},() => {
    const {blocks} = readFirmware(path);
    const before = blocks.slice(0,2).map(sha256);
    const out = tone({blocks});
    assert.deepEqual(out.slots.map(s=>s.name),version === '1.4' ?
      ['POP ART','SOFT FOCUS','PALE&LIGHT COLOR','LIGHT TONE','GRAINY FILM','PIN HOLE'] :
      ['LEICA M','PRO-MIST','ORANGE & TEAL','EVERYTHING','TRI-X 400','CINE 800']);
    for (const [i,{curve,origin}] of out.slots.entries()) {
      assert.equal(origin,'ROM');
      assert.equal(curve.length,256);
      assert.ok(curve.every((v,j)=>Number.isInteger(v) && v >= 0 && v <= 255 && (!j || v>=curve[j-1])));
      const offset = [0x16d154,0x16cf54,0x16d354,0x16d554,0x16d954,0x16d754][i];
      for (const j of [0,51,128,255]) {
        assert.equal(curve[j],Math.round(blocks[0].readUInt16LE(offset+2*j)*255/1023));
      }
    }
    assert.deepEqual(JSON.parse(JSON.stringify(out)),out);
    assert.deepEqual(blocks.slice(0,2).map(sha256),before);
  });
}

test('2.6 SD results require the loader verdict and matching guest writes',
  {skip:!EP1_V26 || !OM3_EMU},async () => {
    const {blocks} = readFirmware(EP1_V26);
    const core = await loadCore();
    const looks = Array.from({length:6},(_,i) => {
      const bytes = Buffer.alloc(722);
      bytes.write('LUT1');
      bytes.writeUInt16LE(32,6);
      bytes.write('TEST '+(i+1),706);
      for (let j=0; j<256; j++) bytes.writeUInt16LE(i*12+j*2,16+j*2);
      return bytes;
    });
    assert.equal(tone({blocks,looks}),undefined);
    const {sd} = await ui({blocks,core,looks});
    const {slots} = tone({blocks,core,looks,sd});
    for (const [i,slot] of slots.entries()) {
      assert.equal(slot.origin,'SD');
      assert.equal(slot.name,'TEST '+(i+1));
      assert.equal(slot.curve[128],Math.round((i*12+256)*255/1023));
    }
    looks[1] = Buffer.alloc(0);
    const updated = await ui({blocks,core,looks});
    assert.equal(updated.sd[1].rejected,true);
    const current = tone({blocks,core,looks,sd:updated.sd});
    assert.deepEqual(current.slots[1],tone({blocks}).slots[1]);
    assert.equal(current.slots[2].origin,'SD');
    await ui({blocks,core});
    assert.equal(tone({blocks,core,looks,sd:updated.sd}),undefined);
  });
