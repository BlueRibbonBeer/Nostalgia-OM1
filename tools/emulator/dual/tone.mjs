// ART dial order, not the P/A/S/M Picture Mode list. See MrJoshMurray/
// ep1-film-mod build.json (stage2_y_curve, trix400_still_pass2_curve) and
// Ilia/pen-ep-mods builds/e-p1-v26.json (SD slot records at block 0 + 0x22ce0).
// Slot 5 uses the post-grain still table. Its movie table is separate.
import { blockProfile } from './firmware.mjs';
import { B0, B1 } from './ui-core.mjs';
import { textIds,importedLuts } from './ui.mjs';
import { activeLabel } from './language.mjs';

const offsets = [0x16d154,0x16cf54,0x16d354,0x16d554,0x16d954,0x16d754];
const source = 'ART still-image tone tables only, 10-bit values scaled to 8-bit for display. No color, grain, blur or sensor simulation.';
const view = bytes => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);

// Read immediately after ui() if the virtual card contains any files. Only
// the firmware decides which LUTs are valid. Confirm the values in guest RAM
// against each accepted file so a reset or a different session cannot silently
// substitute ROM data for a loaded curve.
export function tone({blocks,looks,core,sd,language:locale}) {
  const version = blockProfile(blocks);
  if (!version) return;
  const code = view(blocks[0]), language = view(blocks[1]);
  const slots = [];
  for (const [i,offset] of offsets.entries()) {
    const entry = 0xafe8f234 + textIds[6+i]*16;
    const p = language.getUint32(entry-B1,true)-B1;
    const n = language.getUint16(p,true);
    if (!n || n > 32 || language.getUint16(p+2,true) !== 1) return;
    let name = String.fromCharCode(...Array.from({length:n},(_,j)=>language.getUint16(p+4+2*j,true)));
    if (locale && locale!=='en') name=activeLabel(core.mem,textIds[6+i]);
    let override;
    if (version === '2.6') {
      const row = 0x22ce0+44*i;
      if (code.getUint32(row+4,true) !== B0+offset || code.getUint32(row+36,true) !== entry) return;
      const status=sd?.[i], bytes=looks?.[i] ?? importedLuts.get(status);
      if (bytes != null) {
        if (!(bytes instanceof Uint8Array) || status?.slot !== i+1 || status.bytes !== bytes.length ||
            status.loaded === status.rejected) return;
        if (status.loaded) {
          if (!core?.mem || bytes.length < 528 || !status.name) return;
          override = view(bytes);
          name=activeLabel(core.mem,textIds[6+i]);
          if (name !== status.name) return;
        } else if (!status.rejected) return;
      } else if (status?.loaded) return;
    }
    const curve = [];
    let previous = -1;
    for (let j=0; j<256; j++) {
      const value = override ? core.mem.ld16(B0+offset+2*j) : code.getUint16(offset+2*j,true);
      if (value > 1023 || value < previous || (override && value !== override.getUint16(16+2*j,true))) return;
      curve.push(Math.round(value*255/1023));
      previous = value;
    }
    slots.push({name,curve,origin:override?'SD':'ROM'});
  }
  return {slots,source};
}
