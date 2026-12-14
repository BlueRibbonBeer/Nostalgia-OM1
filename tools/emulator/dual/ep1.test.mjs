import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {applicationProbe} from './boot.mjs';
import {V26,blockProfile,loadCore,readBuiltFirmware,readFirmware,sha256} from './firmware.mjs';
import {buildEp1,labelOps} from '../../../firmware/ep1.mjs';
import {buildTargets} from './build.mjs';
import {matrix} from './lab.mjs';

const {EP1_V26:baseFile,OM3_TOOLCHAIN,OM3_EMU} = process.env;
const patch = {block:0,offset:'0x30d0a4',expect:'6a010000',asm:'fn.s'};
const config = {base:'2.6',mode2Label:'TEST 01',ops:[patch]};

test('preview cannot mix E068 bases or use the E147 stock as its default input',() => {
  const env = {OM3_TOOLCHAIN:'unused',OM3_STOCK:'om3.bin'};
  const plan = images => matrix({model:'all',mode:'all',images,main:'main.bin'});
  assert.throws(() => buildTargets(plan([]),'unused',{env}),/EP1_V26/);
  assert.throws(() => buildTargets(plan(['a','b']),'unused',{env}),/single base/);
  assert.throws(() => buildTargets(plan(['a']),'unused',{env:{OM3_TOOLCHAIN:'unused'}}),/OM3_STOCK/);
});

test('Nostalgia-OM preview uses one build.py E068 image and the shared VERSION for every E-P1 mode',{
  skip:!baseFile || !OM3_TOOLCHAIN,
},async t => {
  const dir = mkdtempSync(join(tmpdir(),'nostalgia preview '));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const jobs = matrix({model:'E068',mode:'all',images:[baseFile]});
  buildTargets(jobs,dir);
  assert.equal(jobs.length,4);
  const {image,build,proof} = jobs[0];
  assert.ok(jobs.every(j=>j.image===image && j.build===build && j.proof===proof));
  assert.equal(image,join(dir,'build','E068','E068-development.bin'));
  assert.equal(build.version,readFileSync(new URL('../../../firmware/VERSION',import.meta.url),'utf8').trim());
  assert.equal(build.model,'E068');
  assert.match(build.source_sha256,/^[0-9a-f]{64}$/);
  assert.equal(build.package_sha256,(await readBuiltFirmware(image,proof)).hash);
  assert.ok(!('ops' in build) && !('baseFile' in build));
});

// Keep the fixture independent of the editable sources in firmware/src/ep1.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'nostalgia-ep1-'));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const patches = join(root,'patches.json');
  writeFileSync(join(root,'fn.s'),'.text\n.long 174\n');
  writeFileSync(join(root,'other.s'),'.text\n.long data\n.data\ndata: .long 174\n');
  return (data=config) => {
    writeFileSync(patches,JSON.stringify(data));
    return buildEp1({patches,stock:baseFile,version:'Test',sourceHash:sha256(readFileSync(patches)),
      out:join(mkdtempSync(join(root,'run-')),'E068')});
  };
}

test('menu label replacements preserve the seven UTF-16 character slots', () => {
  const ops = labelOps('A1');
  assert.equal(ops.length,4);
  for (const op of ops) {
    assert.equal(op.block,1);
    assert.equal(Buffer.from(op.new,'hex').toString('utf16le'),'A1     ');
    assert.equal(op.expect.length,op.new.length);
  }
  for (const bad of ['',null,'  ','•','ABC\n','12345678','lab','ABC\u0000'])
    assert.throws(() => labelOps(bad),/mode2Label/);
});

test('mistyped or ineffective E068 patches fail before producing an image',{skip:!baseFile},async t => {
  const build = fixture(t);
  await assert.rejects(build({...config,typo:true}),/2.6 patches/);
  await assert.rejects(build({...config,ops:[{...patch,asm:'../fn.s'}]}),/local .s|OM3_TOOLCHAIN/);
  if (OM3_TOOLCHAIN)
    await assert.rejects(build({...config,ops:[{...patch,asm:'other.s'}]}),/Keep all patch data in .text/);
  await assert.rejects(build({...config,ops:[{block:0,offset:patch.offset,expect:'00',new:'01'}]}),/Original bytes/);
  await assert.rejects(build({...config,ops:[],mode2Label:'NATURAL'}),/no changes/);
});

test('a verified 2.6 build is reproducible and only a matching replay inherits its address map',{
  skip:!baseFile || !OM3_TOOLCHAIN,
},async t => {
  const build = fixture(t);
  const a = await build(), b = await build();
  assert.deepEqual(a.build,b.build);
  assert.equal(a.build.model,'E068');
  assert.equal(a.build.package_sha256,sha256(readFileSync(a.image)));
  assert.deepEqual(a.build.changedBlocks,[0,1]);
  assert.equal(a.build.patches,5);
  assert.equal(a.proof.ops[0].new,'ae000000');
  assert.equal(sha256(readFileSync(baseFile)),V26);
  const raw = readFirmware(a.image);
  assert.equal(raw.version,'unknown');
  assert.equal(blockProfile(raw.blocks),undefined);
  const custom = await readBuiltFirmware(a.image,a.proof);
  assert.equal(blockProfile(custom.blocks),'2.6');
  assert.equal(custom.blocks[0].readUInt32LE(0x30d0a4),174);
  for (const offset of [0x1ec712,0x1eca96,0x21f356,0x21f6da])
    assert.equal(custom.blocks[1].toString('utf16le',offset,offset+14),'TEST 01');
  custom.blocks[1][0] ^= 1;
  assert.equal(blockProfile(custom.blocks),undefined);
  await assert.rejects(readBuiltFirmware(baseFile,a.proof),/does not reproduce/);
  await assert.rejects(readBuiltFirmware(a.image,{...a.proof,ops:a.proof.ops.slice(1)}),/does not reproduce/);
});

test('a fresh 2.6 guest opens the Picture Mode menu using the compiled Fn default without a RAM override',{
  skip:!baseFile || !OM3_TOOLCHAIN || !OM3_EMU,
},async t => {
  const {image,proof} = await fixture(t)();
  const fw = await readBuiltFirmware(image,proof);
  const camera = await applicationProbe({...fw,core:await loadCore(),keyInput:'late',usb:'detached',
    divResult:0,batteryAdc:900,limit:40_500_000});
  const gui = camera.guiQueue;
  assert.equal(gui.fnAssignment,undefined);
  assert.equal(gui.events[0].binding,174);
  assert.equal(gui.pictureMode.open,true);
  assert.equal(gui.pictureMode.value,2);
});
