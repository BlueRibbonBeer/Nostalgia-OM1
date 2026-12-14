// Run with OM3_EMU and EP1_STOCK / EP1_V26 pointing to local, unmodified input files.
// The native cases are reported as skipped when the corresponding image is absent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { exif } from './exif.mjs';

test('refuses missing, unknown or invalid EXIF inputs before starting the CPU', async () => {
  const blocks = [new Uint8Array(12), new Uint8Array(24)];
  for (const input of [{}, { blocks }, { blocks, limit: 0 }, { blocks, limit: NaN }]) {
    const result = await exif(input);
    assert.equal(result.status, 'blocked');
    assert.equal(result.insns, 0);
    assert.equal(result.passed, 0);
    assert.equal(result.skipped, 63);
  }
});

const digest = blocks => blocks.slice(0, 2).map(b => createHash('sha256').update(b).digest('hex'));
for (const [env, version, patched] of [['EP1_STOCK', '1.4', false], ['EP1_V21', '2.1', false], ['EP1_V26', '2.6', true]]) {
  test(`E068 ${version} EXIF execution`, {
    skip: !process.env[env] && `Set ${env} for the native regression`,
  }, async () => {
    const { readFirmware, loadCore } = await import('./firmware.mjs');
    const { blocks } = readFirmware(process.env[env]);
    const before = digest(blocks), core = await loadCore();
    const limited = await exif({ blocks, core, limit: 1 });
    assert.equal(limited.status, 'blocked');
    assert.equal(limited.insns, 1);
    assert.match(limited.reason, /instruction limit/);
    assert.equal(limited.passed, 0);
    assert.equal(limited.skipped, 63);

    if (patched) {
      // Negative control. Alter the synthetic card record only, leaving all
      // firmware bytes untouched. One mismatch per JPEG/ORF path must surface.
      const card = Buffer.from('KODAK 200\0', 'utf16le');
      const mem = Object.create(core.mem);
      Object.defineProperty(mem, 'dbgWrite', { value(address, bytes) {
        core.mem.dbgWrite(address, card.equals(bytes) ? Buffer.from('WRONG 200\0', 'utf16le') : bytes);
      } });
      const altered = await exif({ blocks, core: { ...core, mem } });
      assert.equal(altered.status, 'failed');
      assert.equal(altered.failed, 3);
      assert.equal(altered.description.passed, 26);
      assert.match(altered.reason, /WRONG 200/);
    }

    const result = await exif({ blocks, core });
    assert.equal(result.status, 'passed', result.reason);
    assert.equal(result.firmware, version);
    assert.equal(result.serialiser.passed, 37);
    assert.equal(result.description.passed, patched ? 26 : 0);
    if (!patched) assert.match(result.description.skipReason, /no 2\.6 film-name routine/);
    assert.equal(result.passed, patched ? 63 : 37);
    assert.equal(result.skipped, patched ? 0 : 26);
    assert.equal(result.failed, 0);
    assert.ok(result.insns > 0);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
    assert.deepEqual(digest(blocks), before);
  });
}
