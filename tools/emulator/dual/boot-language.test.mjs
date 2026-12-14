import assert from 'node:assert/strict';
import test from 'node:test';
import {applicationProbe, boot} from './boot.mjs';
import {loadCore, readFirmware, sha256} from './firmware.mjs';

const {EP1_V26, OM3_EMU} = process.env;
const native = {skip:!EP1_V26 || !OM3_EMU};

test('language is optional and applies only to application startup', async () => {
  for (const language of [null, '', 5, 'zh', 'CHS', 'toString', ['zh-CN']]) {
    const r = await applicationProbe({language});
    assert.match(r.reason, /Unsupported language/);
    assert.equal(r.instructions, 0);
  }
  assert.match((await boot({language:'ja'})).reason, /Unsupported language/);
});

test('language guards the PRM slot and distinguishes a request from a completed load', native, async () => {
  const fw = readFirmware(EP1_V26), core = await loadCore();
  const input = {...fw, core, batteryAdc:900, usb:'detached', divResult:0, language:'zh-CN'};
  const strict = await applicationProbe({...input, divResult:undefined});
  assert.equal(strict.pc, '0x6f207817');
  assert.equal(strict.language.applied, false);
  const pending = await applicationProbe({...input, limit:7_000_000});
  assert.equal(pending.language.applied, true);
  assert.equal(pending.language.loaded, false);
  assert.equal(core.mem.ld32(0xafe5f100), 0);

  // Corrupt only the host fixture's view of the RAM pointer.
  const mem = {...core.mem, ld32:a => a === 0x60196408 ? 0x601da8fd : core.mem.ld32(a)};
  const guarded = await applicationProbe({...input, core:{...core, mem}});
  assert.match(guarded.reason, /language parameter/);
  assert.equal(guarded.language.applied, false);
  assert.equal(core.mem.ld8(0x601da8fc), 0);
});

test('two physical left presses select ART 6 in each guest language', native, async () => {
  const fw = readFirmware(EP1_V26), core = await loadCore();
  const before = fw.blocks.map(sha256);
  const input = {...fw, core, usb:'detached', batteryAdc:900, divResult:0, limit:40_500_000,
    keyInput:'late', fnAssignment:174, menuKeys:['left','left']};
  for (const [language, id, code, table, text, hash] of [
    ['ja', 0, 'JPN', 0xaff0a5f0, 'トイフォト', '197d5a4bfbcc5f335e9059e56eeefe48525f7906d3f92ba72296f6e7d9a6cc72'],
    ['en', 1, 'ENU', 0xafe8f234, 'CINE 800', '552eff7f362346bbff2b7a86c678ad83d40e60079138a743da1c85afaa957568'],
    ['zh-CN', 5, 'CHS', 0xaff46274, '针孔相机效果', '32e44f00932e2866eaefb5439bed23ce21b6ccd6e7eac6ac7bb9b65e0afa1eda'],
    ['zh-TW', 6, 'CHT', 0xaff4df60, '針孔相機效果', 'e754700333ce4b425b342faa758a4dbdb16b0f62fa7806d436f2a39506644698'],
  ]) {
    const r = await applicationProbe({...input, language});
    assert.equal(r.reason, 'Instruction limit');
    const s = r.language;
    assert.deepEqual([s.requested, s.id, s.code, s.applied, s.loaded], [language, id, code, true, true]);
    assert.deepEqual([s.prm, s.address, s.previous], ['0x85e1','0x601da8fc',0]);
    assert.equal(r.standIns.some(x => x.includes('0x85e1')), id !== 0);
    assert.ok(s.instruction < s.loadedAt && s.loadedAt < r.guiQueue.liveAt);
    assert.ok(r.flashReads.some(x => x.source === s.source && x.destination === '0xafe5f100' && x.backed === s.length));
    assert.equal(core.mem.ld8(0x601da8fc), id);
    assert.equal(core.mem.ld32(0xafe5f100), id);
    assert.equal(Number(s.table), table);
    assert.equal(core.mem.ld32(0xafe5f110) >>> 0, table);
    const record = core.mem.ld32(table + 59 * 16) >>> 0;
    const bytes = core.mem.dbgRead(record + 4, core.mem.ld16(record) * 2);
    assert.equal(Buffer.from(bytes).toString('utf16le'), text);
    assert.equal(r.guiQueue.pictureMode.open, true);
    assert.deepEqual(r.guiQueue.pictureMode.writes.map(w => w.value), [1,12]);
    assert.equal(sha256(r.overlay.rgba), hash);
  }
  const reset = await applicationProbe({...input, limit:9_000_000});
  assert.equal('language' in reset, false);
  assert.equal(core.mem.ld8(0x601da8fc), 0);
  assert.equal(core.mem.ld32(0xafe5f110) >>> 0, 0xaff0a5f0);
  assert.deepEqual(fw.blocks.map(sha256), before);
});
