import {sha256} from '../../ep1_container.mjs';

// BODY 2.6 FL-08 owns 0x6f33a000..0x6f33a097, including the padding before
// its six fixed ENU pointers. In other language banks these slots can contain
// glyph data. Check the active table *before* following either pointer.
const offset = 0x1a8be0;
const original = '4c3a8b2e9bb046b865510dd358a2aabd78dff049595560378f658ab9f9c270bf';

export function filmExifOps(blocks) {
  const routine = blocks?.[0]?.subarray(offset,offset+0x98);
  if (!routine || sha256(routine)!==original)
    throw Error('Expected the unmodified E-P1 BODY 2.6 FL-08 EXIF routine');
  // Assembled from film-exif.s. Keep all original lengths and table entries.
  return [
    {block:0,offset:'0x1a8bff',expect:'f00a',new:'ca48',
      note:'FL-08 branch to the language check before looking up a film name'},
    {block:0,offset:'0x1a8c47',expect:'ff'.repeat(18),new:'fca710f1e5affccb34f2e8afc9ecf00acaaa',
      note:'Use the live ENU slot or leave the existing ImageDescription untouched'},
  ];
}
