// E068 2.6 Fn binding. The caller has verified both block hashes and reached
// the first live-view poll. Use only the active RAM copy of the user setting.
// The guest still owns key scanning, press/release dispatch and menu entry.
const INFO = 71;
const DEFAULT = 362;
const PICTURE_MODE = 174;
const PRM = 0x8612;
const SLOT = 0x60192114 + 8 * (PRM >>> 4);
const ADDRESS = 0x601da900;
const LIST = 0x6f330f60;
const OPTION = LIST + 2 * 9;

export function applyFnAssignment({mem, profile, report, keyInput, fnAssignment}) {
  const gui = report.guiQueue;
  if (profile !== '2.6' || keyInput !== 'late' || fnAssignment !== PICTURE_MODE ||
      gui.key !== 'fn' || !gui.liveAt || gui.switch || gui.fnAssignment) {
    throw Error('Fn assignment requires the first live poll before the E068 2.6 Fn switch');
  }
  const u32 = a => mem.ld32(a) >>> 0;
  const initial = u32(0x6f49e4c4);
  // The Fn key maps to Info 71. In pen-ep-mods builds/e-p1-v26.json
  // the 11-entry list adds PICTURE MODE immediately before OFF (2000).
  if (u32(0x6f3e9470) !== 13 || u32(0x6f3e9474) !== INFO ||
      ![DEFAULT, PICTURE_MODE].includes(initial) || mem.ld16(0x6f4a4800) !== INFO ||
      u32(0x6f4a4804) !== LIST || mem.ld16(0x6f4a480c) !== 22 ||
      mem.ld16(0x6f4a480e) !== 2 || mem.ld16(LIST) !== DEFAULT ||
      mem.ld16(OPTION) !== PICTURE_MODE || mem.ld16(OPTION + 2) !== 2000) {
    throw Error('Unexpected E068 Fn assignment table');
  }
  const address = u32(SLOT + 4);
  if (u32(SLOT) !== (1 << 16 | PRM) || address !== ADDRESS)
    throw Error('Unexpected E068 Fn parameter mapping');
  const previous = mem.ld16(address);
  if (previous !== initial) throw Error('Unexpected initial E068 Fn assignment');
  // A development build can provide this default in its ROM. In that
  // case the guest must have populated the setting itself.
  if (previous !== PICTURE_MODE) mem.st16(address, PICTURE_MODE);
  if (mem.ld16(address) !== PICTURE_MODE) throw Error('E068 Fn assignment readback failed');
  gui.fnAssignment = {
    instruction: gui.liveAt, info: INFO, prm: '0x8612',
    address: '0x' + address.toString(16), option: '0x' + OPTION.toString(16),
    previous, value: PICTURE_MODE, source:previous === PICTURE_MODE ? 'firmware' : 'fixture',
  };
  if (previous !== PICTURE_MODE)
    report.standIns.push('temporary 2.6 Fn assignment in simulated RAM (Info 71, 362 to 174)');
}
