import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkPin, sha256 } from './firmware.mjs';
import { checkTft, createOm3 } from './om3.mjs';

test('E147 rejects an invalid main image before loading a Player', async () => {
  await assert.rejects(createOm3({ image: new URL('./om3.test.mjs', import.meta.url) }), /decoded E147/);
});

test('unsupported layers and incomplete composites cannot pass as TFT captures', () => {
  const comp = {
    header: { width: 1, height: 1 }, status: 'NONE', raw: new Uint8Array(4),
    errors: [{ name: 'PAL_UNWRITTEN' }], error_total: 1,
    planes: { OSD1: { result: 'drawn' }, OSD2: { result: 'not drawn (PLANC 0)' } },
  };
  checkTft(comp);
  assert.throws(() => checkTft({ ...comp, planes: { IMG1: { result: 'SPOS_UNMODELLED' } } }), /IMG1=SPOS_UNMODELLED/);
  assert.throws(() => checkTft({ ...comp, status: 'NOT_RUNNING' }), /NOT_RUNNING/);
  assert.throws(() => checkTft({ ...comp, errors: [{ name: 'ORDER' }] }), /ORDER/);
  assert.throws(() => checkTft({ ...comp, error_total: 2 }), /unavailable/);
  assert.throws(() => checkTft({ ...comp, raw: new Uint8Array(3) }), /Invalid/);
});

test('resident E147 Player changes the menu and reverses one dial step', {
  skip: !process.env.OM3_MAIN && 'Set OM3_MAIN and OM3_EMU for the native regression',
}, async () => {
  checkPin();
  const card = process.env.OM3_TEST_CARD;
  const original = card && sha256(readFileSync(card));
  const player = await createOm3({ card });
  assert.equal(player.hash, sha256(readFileSync(process.env.OM3_MAIN)));
  assert.throws(() => player.step('unsupported'), /Unsupported E147/);
  const frames = [];
  for (const key of ['start', 'menu', 'down', 'right', 'ok', 'main+1', 'main-1']) {
    const frame = player.step(key);
    assert.equal(frame.display, 'tft');
    assert.equal(frame.scene, 'synthetic');
    assert.equal(frame.width, 900);
    assert.equal(frame.height, 600);
    assert.equal(frame.rgba.length, 900 * 600 * 4);
    assert.ok(frame.rgba.every((channel, i) => (i & 3) !== 3 || channel === 255));
    assert.ok(Object.values(frame.planes).some(p => p.result === 'drawn'));
    if (key !== 'start') assert.match(frame.gui, /SS_MENU/);
    const digest = sha256(frame.rgba);
    assert.notEqual(digest, frames.at(-1), key + ' produced a stale frame');
    frames.push(digest);
  }
  assert.equal(frames[4], frames[6], 'dial reversal should restore the selection');
  if (card) assert.equal(sha256(readFileSync(card)), original);
});
