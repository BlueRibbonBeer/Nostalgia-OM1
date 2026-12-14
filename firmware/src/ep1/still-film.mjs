// E068 BODY 2.6. Reuse the existing per-shot buffered JPEG path. The
// live feed, RAW data, SD files and the Pin Hole map stay independent.
import {sha256} from '../../ep1_container.mjs';
// The loader skips OE0 from 0x6f5cc82c to 0x6f625200. Keep the
// program and every constant in the first read [6f1a0000,6f34a000).
const base=0x6f191420, entry=0x6f1b6800;
const hex=x=>'0x'+x.toString(16);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const still={tiles:0x6f4c0000,params:0x6f4d8000,setup:entry};

export function stillFilmOps(blocks,compile){
  const ops=[],rom=blocks[0];
  function free(at,size){
    const old=rom.subarray(at-base,at-base+size);
    if(old.length!==size || !old.every(v=>v===255))throw Error('E068 still area occupied at '+hex(at));
    return old;
  }
  function install(at,bytes,note){
    const old=free(at,bytes.length);
    ops.push({block:0,offset:hex(at-base),expect_sha256:sha256(old),new:bytes.toString('hex'),note});
  }
  // 6 * 16 KiB grain tiles, 6 * 4 KiB profiles, three 256x192 grids.
  // Cached OE0 scratch. These buffers are never handed to the ISP or DMA.
  free(still.tiles,0x44000);
  const symbols={...still,raw_grid:0x6f4e0000,blur_grid:0x6f4ec000,
    wide_grid:0x6f4f8000,roll_name:0xaf1b4400+706,
    y_table:0x6f347000,y_high:0x6f33a400,grain_table:0x6f33b400,c_table:0x6f33b600,
    image:0xa1c0d260,art_slots:0x6f1b3980,
    make_map:0x6f1ed58f,map_return:0x6f56f9e0,apply_return:0x6f56f9f7,
    preview:0x6f56f682,soft_return:0x6f56f89f,grain_return:0x6f56fb1a};
  const program=compile(hex(entry-base),Object.entries(symbols)
    .map(([k,v])=>k+' = '+hex(v)+';').join('\n    '));
  if(program.length<=0x400 || program.length>0xa00)throw Error('E068 still program size');
  install(entry,program,'OM4H still image grain and highlight diffusion');
  // Store the 64 luma rows in two resident runs. Chroma is clamp(x+i-16)
  // so its overlapping rows share one ramp, indexed by x+i (0..286).
  const lut=Buffer.alloc(0x4000),grain=Buffer.alloc(512),chroma=Buffer.alloc(287);
  for(let i=0;i<chroma.length;i++)chroma[i]=clamp(i-16,0,255);
  for(let y=0;y<256;y++){
    // Roll off near black/white. Keep a nonzero toe for reflected light.
    const env=Math.min(1,(y+20)/72,(255-y)/50);
    for(let i=0;i<64;i++)lut[i*256+y]=clamp(y+Math.round((i-16)*env),0,255);
    grain.writeUInt16LE((clamp((y<<24)>>24,-16,15)+16)<<8,2*y);
  }
  install(symbols.y_table,lut.subarray(0,0x3000),'Still luma rows 0-47');
  install(symbols.y_high,lut.subarray(0x3000),'Still luma rows 48-63');
  install(symbols.grain_table,grain,'Still signed grain to luma row');
  install(symbols.c_table,chroma,'Still bounded chroma ramp');
  function hook(at,old,to,note){
    const bytes=Buffer.alloc(old.length/2,0xcb);
    if(!rom.subarray(at-base,at-base+bytes.length).equals(Buffer.from(old,'hex')))
      throw Error('E068 still site mismatch at '+hex(at));
    bytes[0]=0xdc;
    bytes.writeInt32LE(entry+to-at,1);
    ops.push({block:0,offset:hex(at-base),expect:old,new:bytes.toString('hex'),note});
  }
  hook(0x6f56f9d7,'f1ecddb6dbc7fff050',0x200,'Branch before the BODY 2.6 vignette map');
  hook(0x6f56f89a,'cde8fdf03c',0x280,'Process Soft Focus after diffusion');
  hook(0x6f56fb15,'cd6dfbf03c',0x300,'Keep native Grainy Film monochrome');
  return ops;
}
