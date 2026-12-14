// Run the assembled E147 display hooks at the boundaries between GUI and DISPLAY.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [emu, build, symbols] = process.argv.slice(2);
const {DisplayLab} = await import(emu + '/src/lab/display.mjs');
const {labEnv} = await import(emu + '/checks/lib/env.mjs');
const {expandImage} = await import(emu + '/src/fw/expand.mjs');
const {IMAGE_BASE} = await import(emu + '/src/fw/model.mjs');
const sy = JSON.parse(readFileSync(symbols));
// A full 900 x 600 panel unpack needs more instructions than a single widget.
class PanelLab extends DisplayLab { static INSN_LIMIT = 100000000; }
const lab = new PanelLab(labEnv({rom: expandImage(readFileSync(build + '/main.bin'))}));
const pc = addr => addr - IMAGE_BASE + 0x50000000;
const put = (name, value) => lab.sim.word(sy[name], value);
const mode = value => lab.sim.write(sy.UI_PSW, Uint8Array.of(value));
// Use the stock setter so the device model observes the clock transition.
const vsc = (ch, offset, value) => lab.call(pc(0x60211e1c), {d0: ch, d1: offset / 4, a0: value}, null, [0x80, 4]);
const stop = (...names) => new Set(names.map(name => sy[name]));
function check(name, test) {
  try {
    test();
    console.log('PASS', name);
  } catch (e) {
    console.error(name, e.message.split('\n')[0], e.code === 'ERR_ASSERTION' ? [e.actual, e.expected] : '');
    process.exitCode = 1;
  }
}

try {
  lab.start();
  check('early GUI message stays in stock', () => {
    put('SEC_READY', 0x1f);
    put('SECBITS', 0x3ff);
    put('MS_A', 0xf000);
    const r = lab.call(pc(sy.fb_gui_clock), {d0: 1}, null, [0xf0, 76], 10000,
      stop('lg_mkw', 'ui_hud_gui_poll', 'fb_gui_message'));
    assert.equal(r.pc, sy.fb_gui_message);
    assert.equal(r.d0, 1);
  });
  put('SEC_READY', 0x3ff);
  put('SECBITS', 0x3ff);
  put('MS_A', 0xf000);
  put('lg_tid', 1); // The background card worker is already running.
  put('LG_GUI', 0x0801);
  mode(2);
  for (const theme of [0, 1, 2]) {
    put('MF_CFG_THEME', theme);
    check('shooting GUI timer before S1, theme ' + theme, () => {
      const r = lab.call(pc(sy.fb_gui_clock), {d0: 1}, null, [0xf0, 76], 10000,
        stop('fs_arm_ready', 'fb_pages_init', 'fb_gui_message'));
      assert.equal(r.pc, sy.fb_gui_message);
      assert.equal(lab.sim.u32(sy.FS_ON), 0);
      const info = lab.call(pc(sy.ui_hud_event), {d0: 0x100002e}, null, [0xf0, 32]);
      assert.equal(info.d0, 0, 'stock INFO intercepted before the HUD was armed');
    });
  }

  put('MF_CFG_THEME', 0);
  put('FS_ON', 1);
  for (const [tft, evf, mask] of [[0x37, 0, 2], [0, 0x37, 1], [0, 0, 1], [0x37, 0x0f, 2]]) {
    vsc(2, 0x60, tft);
    vsc(1, 0x60, evf);
    check('late DISPLAY callback ' + [tft, evf, mask], () => {
      const r = lab.call(pc(sy.fs_tick), {d0: mask}, null, [0xf0, 48], 10000,
        stop('fs_tick_out', 'ui_hud_tick', 'LOCK', 'fs_diag_capture'));
      assert.equal(r.pc, sy.fs_tick_out);
    });
  }
  check('active TFT still reaches the HUD', () => {
    const r = lab.call(pc(sy.fs_tick), {d0: 1}, null, [0xf0, 48], 10000,
      stop('fs_tick_out', 'ui_hud_tick'));
    assert.equal(r.pc, sy.ui_hud_tick);
  });

  const owner = lab.alloc(new Uint8Array(120), 16);
  const desc = lab.alloc(new Uint8Array(224), 16);
  vsc(1, 0x60, 0);
  lab.sim.word(owner, 1);
  lab.sim.word(owner + 4, 1);
  check('release and refuse stopped EVF', () => {
    const overlay = a1 => lab.call(pc(sy.overlay_native), {d0: 1, a0: owner, a1}, null, [0xf0, 40]);
    assert.equal(overlay(0).d0, 2);
    assert.equal(lab.sim.u32(owner), 0);
    assert.equal(overlay(desc).d0, 1);
    assert.equal(lab.sim.u32(0x9bb88060), 0);
  });

  // The first stock commit can precede the GUI poll that detaches the old HUD.
  vsc(2, 0x420, 900);
  put('HUD_ACTIVE_MODE', 1);
  put('HUD_PAINTED_CH', 2);
  put('RIM_CH', 2);
  put('RIM_DMA', 0x0a100000);
  lab.sim.word(desc + 24, 0xa2000000);
  const commits = [[0x0103, 2, true], [0x0105, 2, true], [0x0801, 1, true], [0x0801, 2, false]];
  if (sy.A53_PROG) {
    // Only the matching RecView may keep an active darkroom overlay.
    commits.push([0x0401, 2, false, 0x0402], [0x0103, 2, true, 0x0402]);
  }
  for (const [gui, sw, stock, review = 0] of commits) {
    put('FB_OSD_CHANNEL', 2);
    if (sy.A53_PROG) put('A53_PROG', Number(review !== 0));
    put('CC_REVIEW', review);
    put('LG_GUI', gui);
    mode(sw);
    check('OSD commit ' + [gui, sw, review], () => {
      const adr = lab.call(pc(0x60210f94), {d0: 2, a0: desc}, null, [0xf0, 28], 10000,
        stop('vsc_osd_adr_back', 'vsc_osd_adr_skip'));
      assert.equal(adr.pc, stock ? sy.vsc_osd_adr_back : sy.vsc_osd_adr_skip);
      if (stock) assert.equal(adr.d2, 0xa2000000);
    });
    check('DMA enable ' + [gui, sw, review], () => {
      const dma = lab.call(pc(0x6020e7ff), {d0: 2, d1: 0x37}, null, [0xc0, 12], 10000,
        stop('vsc_dma_stock_cont', 'fb_rim_mask'));
      assert.equal(dma.pc, stock ? sy.vsc_dma_stock_cont : sy.fb_rim_mask);
      assert.equal(dma.d1, 0x37);
      assert.equal(lab.sim.u32(sy.FB_OSD_CHANNEL), stock ? 0 : 2);
    });
  }
  if (sy.A53_PROG) put('A53_PROG', 0);
  put('CC_REVIEW', 0);

  // Run the complete commit and later GUI poll, in both possible orders.
  // The shooting overlay saved four plane bits. MENU wants just OSD1.
  const prepareMenu = () => {
    mode(2);
    put('LG_GUI', 0x0103);
    put('HUD_ACTIVE_MODE', 1);
    put('FB_OSD_CHANNEL', 2);
    put('FB_OSD_BITS', 0x0f);
    put('RIM_CH', 2);
    put('RIM_BASE', 0x0a000000);
    put('RIM_DMA', 0x0a100000);
    vsc(2, 0x39c, 0x0a100000);
    vsc(2, 0x450, 900);
    vsc(2, 0x60, 0x34);
  };
  const frame = () => [lab.sim.u32(0x9bb9039c), lab.sim.u32(0x9bb90060)];
  const menuCommit = () => lab.call(pc(0x60210f94), {d0: 2, a0: desc}, null, [0xf0, 28]);
  const guiPoll = () => lab.call(pc(sy.ui_hud_gui_poll), {}, null, [0xf0, 28]);
  check('menu first, delayed HUD cleanup keeps stock address and planes', () => {
    prepareMenu();
    menuCommit();
    assert.deepEqual(frame(), [0x0a200000, 4]);
    guiPoll();
    assert.deepEqual(frame(), [0x0a200000, 4]);
    assert.equal(lab.sim.u32(sy.RIM_CH), 0);
  });
  check('HUD cleanup first, restore until the menu takes over', () => {
    prepareMenu();
    guiPoll();
    assert.deepEqual(frame(), [0x0a000000, 0x3f]);
    menuCommit();
    assert.deepEqual(frame(), [0x0a200000, 4]);
  });
  check('stock turns OSD1 off before cleanup of a yielded HUD', () => {
    prepareMenu();
    put('HUD_ACTIVE_MODE', 0);
    lab.call(pc(0x6020e7ff), {d0: 2, d1: 0x20}, null, [0xc0, 12]);
    guiPoll();
    assert.deepEqual(frame(), [0x0a000000, 0x20]);
    assert.equal(lab.sim.u32(sy.RIM_CH), 0);
  });
  put('LG_GUI', 0x0801);

  check('keep pages until HUD painting finishes', () => {
    put('FB_RETIRE', 1);
    put('HUD_BUSY', 1);
    const r = lab.call(pc(sy.fb_retire_pages), {}, null, [0xf0, 20], 10000, stop('fs_address_in_use'));
    assert.notEqual(r.pc, sy.fs_address_in_use);
    assert.equal(lab.sim.u32(sy.FB_RETIRE), 1);
  });
  put('HUD_BUSY', 0);
  put('FB_RETIRE', 0);

  // DisplayLab checks sp and all four callee-saved registers on return.
  const dst = lab.alloc(new Uint8Array(1664 * 32), 16);
  const msg = lab.alloc(Buffer.from('M\0'), 16);
  put('HUD_RIM_PITCH', 1664);
  check('HUD glyph preserves caller', () => {
    lab.call(pc(sy.hud_draw_str), {a0: dst, a1: msg, d0: 32, d1: 0x4544}, null, [0xf0, 64], 100000);
    assert.ok(lab.sim.read(dst, 1664 * 32).some(v => v !== 0));
  });
  check('HUD line preserves caller', () => {
    lab.call(pc(sy.hud_draw_line), {a0: dst, a1: 56, d0: 0x10001, d1: 0x60008}, null, [0xf0, 48], 100000);
    assert.equal(lab.sim.read(dst + 1665, 1)[0], 56);
  });

  const pitch = 1664, size = pitch * 600;
  const rim = lab.alloc(new Uint8Array(size + 256), 128) + 128;
  put('FB_PAGES', rim - sy.FB_RIM_OFFSET);
  for (const theme of [1, 2]) {
    put('MF_CFG_THEME', theme);
    for (const view of ['lv', 'evf', 'mat']) {
      const name = 'hud_paint_s' + (view === 'mat' ? 1 : theme) + '_' + view;
      check(name + ' theme ' + theme, () => {
        put('HUD_NEED_BASE', 1);
        lab.sim.write(rim - 128, Buffer.alloc(size + 256, 0xaa));
        lab.call(pc(sy[name]), {a0: rim}, null, [0xf0, view === 'mat' ? 56 : 48], 40000000);
        assert.ok(lab.sim.read(rim - 128, 128).every(v => v === 0xaa), 'write before canvas');
        assert.ok(lab.sim.read(rim + size, 128).every(v => v === 0xaa), 'write past canvas');
        assert.ok(lab.sim.read(rim, 900).some(v => v !== 0xaa), 'empty canvas');
      });
    }
  }
} finally {
  lab.close();
}
