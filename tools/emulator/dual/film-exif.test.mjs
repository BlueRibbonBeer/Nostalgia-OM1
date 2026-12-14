import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {filmExifOps} from '../../../firmware/src/ep1/film-exif.mjs';
import {applyOps,encodeFirmware} from '../../../firmware/ep1_patch.mjs';
import {loadCore,readBuiltFirmware,readFirmware,sha256,V26} from './firmware.mjs';
import {exif,selectedExif} from './exif.mjs';
import {applicationProbe} from './boot.mjs';
import {machine} from './ui-core.mjs';
import {ui} from './ui.mjs';

const {EP1_V26:baseFile,OM3_EMU,OM3_TOOLCHAIN:tc} = process.env;
const native = {skip:!baseFile || !OM3_EMU};
const bank = 0xafe5f100;
const original = 'OLYMPUS DIGITAL CAMERA';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(),'ep1-exif-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return dir;
}

// Build only these two edits. The user's other menu edits can change freely.
async function fixture(t) {
  const base = readFirmware(baseFile);
  const ops = filmExifOps(base.blocks);
  const packed = encodeFirmware({...base,blocks:applyOps(base.blocks,ops)});
  const image = join(temp(t),'test.bin');
  writeFileSync(image,packed,{flag:'wx'});
  return readBuiltFirmware(image,{baseFile,ops,baseHash:V26,outputHash:sha256(packed)});
}

// The resource loader selects a single bank. OE1's directory uses flash
// addresses including the 32-byte container header, not decoded offsets.
function language(mem,oe1,index) {
  // Directory order differs from the language number inside some headers.
  const row = 32+16*index;
  const start = oe1.readUInt32LE(row)-0x40700020;
  const size = oe1.readUInt32LE(row+4);
  assert.match(oe1.toString('ascii',start+4,start+7),/^[A-Z]{3}$/);
  mem.dbgWrite(bank,oe1.subarray(start,start+size));
  return mem.ld32(bank+16)>>>0;
}

test('FL-08 refuses an unknown routine including changes to its pointer table',() => {
  assert.throws(() => filmExifOps([Buffer.alloc(16)]),/FL-08/);
  if (baseFile) {
    const {blocks} = readFirmware(baseFile);
    blocks[0][0x1a8c60] ^= 1;
    assert.throws(() => filmExifOps(blocks),/FL-08/);
  }
});

test('the two FL-08 edits match the MN10300 source', {skip:!tc || !baseFile},t => {
  const source = resolve(import.meta.dirname,'../../../firmware/src/ep1/film-exif.s');
  const dir = temp(t);
  const run = (path,args) => execFileSync(resolve(tc,path),args,{cwd:dir});
  run('gas/as-new',['--fatal-warnings','-o','film.o',source]);
  run('ld/ld-new',['--no-relax','-Ttext','0x6f33a000','-e','0x6f33a000','-o','film.elf','film.o']);
  run('binutils/objcopy',['-O','binary','-j','.text','film.elf','film.bin']);
  const data = readFileSync(join(dir,'film.bin'));
  const ops = filmExifOps(readFirmware(baseFile).blocks);
  assert.equal(data.length,0x79);
  for (const op of ops) {
    const start = Number(op.offset)-0x1a8be0;
    assert.equal(data.subarray(start,start+op.new.length/2).toString('hex'),op.new);
  }
});

test('unmodified 2.6 follows glyph bytes as pointers in both Chinese banks',native,async () => {
  const {blocks} = readFirmware(baseFile);
  const core = await loadCore();
  for (const [id,table,bad] of [[5,0xaff46274,0x5ef60157],[6,0xaff4df60,0x33333303]]) {
    const {mem} = machine({blocks,core});
    assert.equal(language(mem,blocks[1],id),table);
    assert.equal(mem.ld32(0xafe8f604)>>>0,bad);
    assert.throws(() => selectedExif(core,{selected:7,name:original},70),/pc=0x6f33a023/);
    assert.equal(core.cpu.S.fault.addr>>>0,bad);
  }
});

test('after reset, FL-08 preserves the camera description outside ENU in JPEG and ORF',native,async t => {
  const fw = await fixture(t), core = await loadCore();
  // Reset and wait for the guest to install its default Japanese resources.
  // The shot context and subsequent bank switches are fixture inputs.
  const camera = await applicationProbe({...fw,core,keyInput:'late',usb:'detached',fnAssignment:174,
    divResult:0,batteryAdc:900,limit:40_500_000});
  assert.equal(camera.guiQueue.pictureMode?.open,true,camera.reason);
  const {mem} = core;
  assert.equal(mem.ld32(0x6018bf14)>>>0,bank);
  assert.equal(mem.ld32(bank+16)>>>0,0xaff0a5f0);
  assert.equal(mem.ld32(0xafe8f604)>>>0,0xff515cff);
  for (let index=0; index<34; index++) {
    if (index) language(mem,fw.blocks[1],index);
    const tag = Buffer.from(mem.dbgRead(bank+4,3)).toString('ascii');
    const name = tag==='ENU' ? 'LEICA M' : original;
    const result = selectedExif(core,{selected:7,name},70);
    assert.deepEqual([result.jpeg,result.orf],[name,name],tag);
  }
});

test('English EXIF stays intact and reads the actual SD loader name',native,async t => {
  const {blocks} = await fixture(t), core = await loadCore();
  const report = await exif({blocks,core});
  assert.equal(report.passed,63,report.reason);
  const lut = Buffer.alloc(722);
  lut.write('LUT1');
  lut.writeUInt16LE(32,6);
  lut.write('SD FILM',706);
  const menu = await ui({blocks,core,looks:[lut,null,null,null,null,null]});
  assert.equal(menu.partial.status,'passed',menu.reason);
  assert.equal(menu.sd[0].loaded,true);
  assert.equal(menu.artCode,70);
  const result = selectedExif(core,menu.state,menu.artCode);
  assert.deepEqual([result.jpeg,result.orf],['SD FILM','SD FILM']);
});
