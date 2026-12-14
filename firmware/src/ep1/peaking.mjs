// E068 2.6. Replace the raster loop only. The guest continues to choose
// the live buffer, thresholds, palette, cadence and LCD plane state.
import {sha256} from '../../ep1_container.mjs';

const base=0x6f191420, start=0x6f1b5f00, loop=0x6f1b60a9, present=0x6f1b6115;
const tail=0x6f1b6134, end=0x6f1b6200;
const offset=addr=>'0x'+(addr-base).toString(16);
const routineHash='9606c8afc8a71db117c9e8987869ef926fede6c3bcfce80f6a8e04a0c2ff67d3';

export function peakingOps([rom],compile) {
  const read=(a,b)=>rom.subarray(a-base,b-base);
  if(sha256(read(start,tail))!==routineHash)
    throw Error('E068 peaking: expected the 2.6 overlay routine');
  const code=compile(offset(loop),'present = 0x'+present.toString(16)+';');
  if(!Buffer.isBuffer(code) || code.length<=tail-loop || code.length>end-loop ||
      code.subarray(present-loop,tail-loop).some(v=>v!==0))
    throw Error('E068 peaking: code outside the overlay allocation');
  if(!read(tail,loop+code.length).every(v=>v===0xff))
    throw Error('E068 peaking: overlay tail is in use');
  const patch=(a,b,note)=>({
    block:0,offset:offset(a),expect_sha256:sha256(read(a,b)),
    new:code.subarray(a-loop,b-loop).toString('hex'),note:'Focus peaking: '+note,
  });
  return [
    patch(loop,present,'bounded live samples and unchanged zebra priority'),
    patch(tail,loop+code.length,'directional single-pixel contours'),
  ];
}
