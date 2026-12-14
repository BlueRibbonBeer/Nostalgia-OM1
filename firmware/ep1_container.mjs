// E068 container verification shared by the firmware builder and OM-Emu.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

export const STOCK = '5d132d8482714294a8157f3dc857a93550fdd9a3c3e2cb42714daf4c2dcbe654';
export const V21 = 'c8ee55ba59f0870ed62bd644162b7c6e83dd6b7a34f8ef1c0d4f3e604fd9520e';
export const V26 = '772f95cddabbc1875fbc87313cdcab21aec2bb925c0035cdca3d0bbe8a7e1f1d';
export const sha256 = data => createHash('sha256').update(data).digest('hex');

// The worker verifies the entire container. Standalone routine tests also
// identify both decoded blocks before using any version-specific address.
const profiles = [
  ['1.4', STOCK, 'e9530ead9854f41c959952d2ea9a849adbad5d21ad5014b898f86378bbc0d63d',
    '0724b98be4e7a0c7462ea46c4d2c47fae9ff989521601cf8fb7ae13a0999c3f1'],
  ['2.1', V21, '39c91ddd20f868ede6466be346404a3ff98b5851b62a927e7019bc86a671a4ad',
    'ce925097cd27b2fbecdee83c87a4e20b3999bef04ee03f474671b98b4ecbc130'],
  ['2.6', V26, '5efc7369eb6462e9b0b8d89000136f80108734b98dc0dcde82ad7a5f10d46e37',
    '72a289386d16b525999a4ba806814e491ba19c68262ea07059dd6c14472a9410'],
];

// Only a replay of an explicit local development build can inherit the
// address map of its base. A file name, version field or sidecar cannot.
const development = new WeakMap();

export function blockProfile(blocks) {
  if (!(blocks?.[0] instanceof Uint8Array && blocks[1] instanceof Uint8Array)) return;
  const code = sha256(blocks[0]), text = sha256(blocks[1]);
  const dev = development.get(blocks);
  if (dev) return dev.code === code && dev.text === text ? dev.profile : undefined;
  return profiles.find(p => p[2] === code && p[3] === text)?.[0];
}

export async function readBuiltFirmware(file, proof) {
  const base = readFirmware(proof.baseFile);
  if (base.hash !== V26 || proof.baseHash !== V26)
    throw Error('E068 development builds require the verified 2.6 base');
  const {applyOps,encodeFirmware} = await import('./ep1_patch.mjs');
  const blocks = applyOps(base.blocks, proof.ops);
  const expected = sha256(encodeFirmware({...base,blocks}));
  const fw = readFirmware(file);
  if (expected !== proof.outputHash || fw.hash !== expected ||
      !fw.blocks.every((b,i) => b.equals(blocks[i])))
    throw Error('E068 development build does not reproduce from the base and edits');
  development.set(fw.blocks, {code:sha256(blocks[0]), text:sha256(blocks[1]), profile:base.version});
  return {...fw,version:base.version};
}

// OE layout as documented by Ilia/pen-ep-mods and cfu288/EPM2Mod. These are
// container addresses, not the CPU's run-time addresses.
const layout = [
  ['OE', 0x40060000, 5373888, 0x1402, 0x100],
  ['OE', 0x40700000, 14680000, 0x1000, 0x101],
  ['OE', 0x41500000, 2490304, 0x100, 0x106],
  ['OE', 0x40580000, 1572800, 0x100, 0x102],
  ['OM', 0, 65536, 1, 0x100],
];
export const order = Object.freeze([1,3,0,2,6,4,7,5,11,10,9,8,13,14,12,15]);
const size = layout.reduce((n, [, , len]) => n + len + 64, 0);

export function readFirmware(file) {
  if (!file) throw Error('Specify the local E-P1 firmware image');
  const stat = statSync(file);
  if (!stat.isFile() || stat.size !== size) throw Error('Expected an E068 firmware image (' + size + ' bytes)');
  const raw = readFileSync(file);
  if (raw.length !== size) throw Error('Firmware size changed while reading');
  const headers = [], trailers = [];
  let pos = 0;
  const blocks = layout.map(([tag, address, length, build, kind], index) => {
    const header = raw.subarray(pos, pos + 32);
    const start = pos + 32, end = start + length;
    const footer = raw.subarray(end, end + 32);
    if (header.toString('ascii', 0, 2) !== tag || header.readUInt16BE(2) !== 0x0680 ||
        header.readUInt32LE(8) !== address || header.readUInt32LE(12) !== length ||
        header.readUInt16LE(16) !== build || header.readUInt16LE(20) !== kind ||
        !header.subarray(0, 28).equals(footer.subarray(0, 28))) {
      throw Error('E068 block ' + index + ' header, build or trailer mismatch');
    }
    headers.push(header);
    trailers.push(footer);
    const code = Buffer.allocUnsafe(length);
    for (let i = 0; i < length; i += 16) {
      for (let j = 0; j < 16; j++) code[i + j] = raw[start + i + order[j]] ^ 255;
    }
    let sum = 0;
    for (let i = 0; i < 32; i += 4) sum += header.readUInt32LE(i) + footer.readUInt32LE(i);
    for (let i = 0; i < length; i += 4) sum = (sum + code.readUInt32LE(i)) >>> 0;
    if (sum !== 0) throw Error('E068 block ' + index + ' checksum mismatch');
    pos = end + 32;
    return code;
  });
  const hash = sha256(raw);
  const version = profiles.find(p => p[1] === hash)?.[0] ?? 'unknown';
  return { blocks, headers, trailers, hash, version };
}
