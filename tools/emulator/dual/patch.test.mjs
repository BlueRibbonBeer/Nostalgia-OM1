import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readFirmware, sha256, STOCK, V26 } from './firmware.mjs';
import { applyOps, encodeFirmware } from '../../../firmware/ep1_patch.mjs';

const blocks = Array.from({length:5}, () => Buffer.from('01234567','hex'));
const op = {block:0, offset:'0x1', expect:'2345', new:'CDef'};

test('ordered writes copy within a decoded block and never alias the input', () => {
  const result = applyOps(blocks, [op, {
    block:0, offset:3, expect_sha256:sha256(Buffer.from([0x67])), parts:[{copy:1, length:1}],
  }, {
    block:3, offset:0, expect:'01234567', parts:[{hex:'cd'}, {copy:'0x00',length:3}],
  }]);
  assert.equal(result[0].toString('hex'), '01cdefcd');
  assert.equal(result[3].toString('hex'), 'cd012345');
  for (const b of result) b.fill(0);
  assert.ok(blocks.every(b => b.toString('hex') === '01234567'));
  assert.deepEqual(applyOps(blocks, []), blocks);
});

test('the operation list rejects unknown forms, out-of-range writes and mismatched preimages', () => {
  for (const invalid of [
    null, {}, {...op,block:4}, {...op,block:'0'}, {...op,block:-1}, {...op,offset:'1'},
    {...op,offset:'0x1px'}, {...op,offset:0.1}, {...op,offset:3}, {...op,offset:-1},
    {...op,offset:Number.MAX_SAFE_INTEGER+1}, {...op,expect:'aaaa'}, {...op,expect:'zzzz'},
    {...op,new:''}, {...op,new:'123'}, {...op,new:'11'}, {...op,new:'11xx'},
    {...op,parts:[{hex:'0000'}]}, {...op,expect_sha256:'0'.repeat(64)},
    {...op,replacement:'abcd'}, {block:0,offset:0,new:'01'},
    {block:0,offset:0,new:'01',expect_sha256:'0'.repeat(64)},
    ...[[],[{copy:3,length:2}],[{copy:0,length:0}],[{copy:0,length:5}],
      [{hex:'11'},{copy:0,length:4}], [{hex:'11',copy:0,length:1}], [{file:'x'}]]
      .map(parts=>({block:0,offset:0,parts,expect:'01234567'})),
  ]) assert.throws(() => applyOps(blocks, [invalid]), /Patch #1/);
  assert.throws(() => applyOps(blocks, [op,{...op,offset:2,expect:'ef67'}]), /Patch #2.*Overlapping/);
  assert.equal(blocks[0].toString('hex'),'01234567');
});

const stock = process.env.EP1_STOCK;
const v26 = process.env.EP1_V26;
const recipe = process.env.EP1_V26_RECIPE || new URL('../../../out-local/dual/ep1-26.json', import.meta.url);

test('encode the stock container byte-for-byte and refuse header or OM edits', {skip:!stock}, () => {
  const fw = readFirmware(stock);
  assert.equal(fw.hash, STOCK);
  assert.ok(encodeFirmware(fw).equals(readFileSync(stock)));
  fw.trailers[2][0] ^= 1;
  assert.throws(() => encodeFirmware(fw), /header\/trailer/);
  fw.headers[2][0] ^= 1;
  assert.throws(() => encodeFirmware(fw), /headers/);
  fw.headers[2][0] ^= 1;
  fw.trailers[2][0] ^= 1;
  fw.blocks[4][0] ^= 1;
  assert.throws(() => encodeFirmware(fw), /OM payload/);
});

test('the upstream 406 operations rebuild the pinned 2.6 release', {
  skip:!stock || !existsSync(recipe),
}, () => {
  const fw = readFirmware(stock);
  const {ops,stock_sha256,sha256:target} = JSON.parse(readFileSync(recipe, 'utf8'));
  assert.equal(stock_sha256, STOCK);
  assert.equal(target, V26);
  assert.equal(ops.length, 406);
  const built = encodeFirmware({...fw,blocks:applyOps(fw.blocks, ops)});
  assert.equal(sha256(built), V26);
  if (v26) assert.ok(built.equals(readFileSync(v26)));
});

test('write a local 2.6 edit, check the new checksum and decode every payload unchanged otherwise', {
  skip:!v26,
}, t => {
  const base = readFirmware(v26);
  assert.equal(base.hash, V26);
  const changed = applyOps(base.blocks, [{block:0,offset:'0x30d0a4',expect:'6a01',new:'ae00'}]);
  const dir = mkdtempSync(join(tmpdir(),'e068-pack-')), path = join(dir,'roundtrip.bin');
  t.after(() => { rmSync(path,{force:true}); rmdirSync(dir) });
  writeFileSync(path,encodeFirmware({...base,blocks:changed}),{flag:'wx'});
  const decoded = readFirmware(path);
  assert.notEqual(decoded.hash, base.hash);
  assert.equal(decoded.version,'unknown');
  assert.equal(decoded.blocks[0].readUInt16LE(0x30d0a4),174);
  assert.equal(base.blocks[0].readUInt16LE(0x30d0a4),362);
  assert.ok(decoded.blocks.every((b,i) => b.equals(changed[i])));
  assert.ok(decoded.headers.every((h,i) => h.equals(base.headers[i])));
  assert.ok(decoded.trailers.slice(1).every((h,i) => h.equals(base.trailers[i+1])));
  assert.notDeepEqual(decoded.trailers[0],base.trailers[0]);
  assert.equal(sha256(encodeFirmware(base)), V26);
});
