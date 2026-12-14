// Local E068 development builds. Offsets address decoded payload bytes.
// Compatible with the declarative patch forms in pen-ep-mods/builds/e-p1-v26.json.
import { order, sha256 } from './ep1_container.mjs';

// The reference 1.4 and 2.6 images share byte-identical headers and OM.
const headersHash = '800d5c878dc428da3f5436ba5e91b4fd52173520139b6bd465267e54da821d6a';
const omHash = '0794b8976489b8cee6ead9b85e2d21859f01bb539564d12e555033d9cbb15a10';

function check(condition, message) {
  if (!condition) throw Error(message);
}

function offset(value) {
  if (typeof value === 'string' && /^0x[0-9a-f]+$/i.test(value)) value = Number(value);
  check(Number.isSafeInteger(value) && value >= 0, 'Invalid payload offset');
  return value;
}

function hex(text, limit) {
  // Buffer.from(hex) would silently truncate an odd length or malformed digit.
  check(typeof text === 'string' && text.length % 2 === 0 && /^[0-9a-f]+$/i.test(text),
    'Expected nonempty hex byte pairs');
  check(text.length <= 2 * limit, 'Write exceeds block bounds');
  return Buffer.from(text, 'hex');
}

function replacement(op, block, room) {
  check(Object.hasOwn(op,'new') !== Object.hasOwn(op,'parts'), 'Specify exactly one of new or parts');
  if (Object.hasOwn(op,'new')) return hex(op.new, room);
  check(Array.isArray(op.parts) && op.parts.length, 'Expected a nonempty parts list');
  // Resolve the whole replacement before writing, even when a part reads
  // from the destination. Copies stay inside this decoded OE block.
  const pieces = [];
  for (const part of op.parts) {
    check(part && typeof part === 'object' && !Array.isArray(part), 'Invalid part');
    const keys = Object.keys(part);
    let bytes;
    if (keys.length === 1 && keys[0] === 'hex') bytes = hex(part.hex, room);
    else {
      check(keys.length === 2 && keys.includes('copy') && keys.includes('length'), 'Unknown part format');
      const from = offset(part.copy), length = part.length;
      check(Number.isSafeInteger(length) && length > 0 && length <= block.length - from,
        'Copy exceeds block bounds');
      check(length <= room, 'Write exceeds block bounds');
      bytes = block.subarray(from, from + length);
    }
    room -= bytes.length;
    pieces.push(bytes);
  }
  return Buffer.concat(pieces);
}

const fields = new Set(['block','offset','expect','expect_sha256','new','parts','note']);

export function applyOps(blocks, ops) {
  check(Array.isArray(blocks) && blocks.length === 5 && Array.isArray(ops),
    'Expected five E068 blocks and a patch list');
  const result = Array.from(blocks, block => {
    check(block instanceof Uint8Array, 'Invalid decoded block');
    return Buffer.from(block);
  });
  const written = [];
  for (const [i,op] of ops.entries()) {
    try {
      check(op && typeof op === 'object' && !Array.isArray(op) &&
        Object.keys(op).every(k => fields.has(k)) &&
        (!Object.hasOwn(op,'note') || typeof op.note === 'string'), 'Invalid patch fields');
      const n = op.block;
      check(Number.isInteger(n) && n >= 0 && n <= 3, 'Only OE blocks 0 to 3 are writable');
      const block = result[n], start = offset(op.offset);
      const bytes = replacement(op, block, block.length - start);
      written[n] ??= Buffer.alloc(block.length);
      const span = written[n].subarray(start, start + bytes.length);
      check(!span.includes(1), 'Overlapping patch writes');
      check(Object.hasOwn(op,'expect') !== Object.hasOwn(op,'expect_sha256'),
        'Specify exactly one of expect or expect_sha256');
      const before = block.subarray(start, start + bytes.length);
      if (Object.hasOwn(op,'expect')) {
        const expected = hex(op.expect, block.length - start);
        check(expected.length === bytes.length, 'Patch changes length');
        check(before.equals(expected), 'Original bytes mismatch');
      } else {
        check(typeof op.expect_sha256 === 'string' && /^[0-9a-f]{64}$/i.test(op.expect_sha256),
          'Invalid expect_sha256');
        check(sha256(before) === op.expect_sha256.toLowerCase(), 'Original SHA-256 mismatch');
      }
      span.fill(1);
      bytes.copy(block, start);
    } catch (error) {
      throw Error('Patch #' + (i + 1) + ' at block ' + op?.block + ' offset ' + op?.offset + ': ' + error.message);
    }
  }
  return result;
}

export function encodeFirmware({blocks, headers, trailers}) {
  check([blocks, headers, trailers].every(a => Array.isArray(a) && a.length === 5),
    'Expected five E068 components');
  for (let i = 0; i < 5; i++) {
    const start = headers[i], end = trailers[i], data = blocks[i];
    check(Buffer.isBuffer(start) && start.length === 32 && Buffer.isBuffer(end) &&
      end.length === 32 && start.subarray(0,28).equals(end.subarray(0,28)),
      'E068 block ' + i + ' header/trailer mismatch');
    check(Buffer.isBuffer(data) && data.length === start.readUInt32LE(12),
      'E068 block ' + i + ' length mismatch');
  }
  check(sha256(Buffer.concat(headers)) === headersHash, 'Unexpected E068 headers');
  check(sha256(blocks[4]) === omHash, 'OM payload must be unchanged');
  const image = Buffer.allocUnsafe(blocks.reduce((size, block) => size + block.length + 64, 0));
  let pos = 0;
  for (const [i,data] of blocks.entries()) {
    const start = headers[i], end = trailers[i];
    start.copy(image, pos);
    pos += 32;
    // Sum the header, decoded payload and all but the checksum word.
    let sum = start.readUInt32LE(28);
    for (let j = 0; j < 28; j += 4) sum += start.readUInt32LE(j) + end.readUInt32LE(j);
    for (let j = 0; j < data.length; j += 4) sum = (sum + data.readUInt32LE(j)) >>> 0;
    for (let j = 0; j < data.length; j += 16) {
      for (let k = 0; k < 16; k++) image[pos + j + order[k]] = data[j + k] ^ 255;
    }
    pos += data.length;
    end.copy(image, pos, 0, 28);
    image.writeUInt32LE(-sum >>> 0, pos + 28);
    pos += 32;
  }
  return image;
}
