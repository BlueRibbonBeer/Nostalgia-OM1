// E068 2.6, Left button assignment (Info 79). Keep all original choices.
// E-P1 already owns the actual 7x / 10x crop, live-view input and panning.
import {loupe} from './loupe.mjs';
import {sha256} from '../../ep1_container.mjs';

const base=0x6f191420, common=0xafc84320, entry=0x6f331100;
const offset=x=>'0x'+x.toString(16);
const symbols=[
  'stock_left = 0x6f3b7c38;', 'dispatch = 0x6f3d8069;',
  'select_keys = 0x6f3ba35a;', 'post_event = 0x6f34abfa;',
  'info = 0x6f34ca1e;', 'busy = 0x6f3900d8;',
  'temporary_view = 0x6f395316;',
  'set_view = 0x6f39524f;', 'change = 0x6f3c65ae;',
  'prepare = 0x6f3b8dd4;', 'refresh = 0x6f39a485;',
  'blocked = 0x6f3c85f8;', 'current_item = 0x6f38cd78;',
].join('\n    ');
const u16=(...xs)=>{
  const b=Buffer.alloc(xs.length*2);
  xs.forEach((x,i)=>b.writeUInt16LE(x,2*i));
  return b;
};
const u32=(...xs)=>{
  const b=Buffer.alloc(xs.length*4);
  xs.forEach((x,i)=>b.writeUInt32LE(x,4*i));
  return b;
};
function check(v,msg){if(!v)throw Error('E068 zoom: '+msg)}

export function focusZoomOps(blocks,compile){
  const [rom,oe1]=blocks,ops=[];
  function patch(addr,old,bytes,note,block=0){
    const at=block?addr:addr-base;
    check(bytes.length===old.length && blocks[block].subarray(at,at+old.length).equals(old),
      'unexpected '+note+' at '+offset(addr));
    const guard=old.length>64?{expect_sha256:sha256(old)}:{expect:old.toString('hex')};
    ops.push({block,offset:offset(at),...guard,new:bytes.toString('hex'),note:'Focus zoom: '+note});
  }
  const read=(addr,n)=>rom.subarray(addr-base,addr-base+n);
  const spare=(addr,data,note)=>patch(addr,Buffer.alloc(data.length,255),data,note);
  const code=compile(offset(entry-base),symbols);
  check(code.length>0x160 && code.length<=0x200,'unexpected code size');
  spare(entry,code,'left on release and restore INFO when the native crop closes');
  patch(0x6f4b1a60,u32(0x6f3b7c38),u32(entry),'normal shooting left release');
  // BODY selects different live event tables for normal, magnified and
  // MF-assisted operation. Keep the handler and press/release timing of each.
  const hook=0x6f3ba2c3,call=Buffer.from('dd00000000f014','hex');
  call.writeInt32LE(entry+0x100-hook,1);
  patch(hook,Buffer.from('dda6dd0100f014','hex'),call,'live-view dispatch and green-frame recovery');

  // Two mutually exclusive AF choices precede metering, flash, LCD and IS.
  // Extend the option list and its conditional translations as a unit.
  const values=[424,426,2,24,418,429], table=entry+0x200;
  check(read(0x6f49fa9a,12).equals(u16(...values)),'unknown assignment list');
  spare(table,u16(...values,252),'append magnification to Left choices');
  patch(0x6f4a482c,u32(0x6f49fa9a),u32(table),'Info 79 value list');
  patch(0x6f4a4834,u16(12),u16(14),'Info 79 value bytes');
  const rules=table+16;
  for(const [i,to] of [2000,122,252,252].entries()){
    const map=read(0x6f48e7a0+24*i,24);
    check(values.every((x,j)=>map.readUInt16LE(j*4)===x),'unexpected conditional mapping');
    spare(rules+i*28,Buffer.concat([map,u16(252,to)]),'conditional Left values '+i);
  }
  for(const [i,j] of [0,0,1,2,3].entries()){
    patch(0x6f48e808+i*16,u32(0x6f48e7a0+24*j,6),u32(rules+28*j,7),'Left rule '+i);
  }
  // The assignment dialog has three unreachable Face Detect entries.
  // Only the separate Fn list offers Face Detect. Use the original
  // localized ZOOM label and draw a matching icon and range in the picker.
  for(const [at,id] of [[0x6f42a304,1594],[0x6f42a330,1592],[0x6f42a360,1593]])
    patch(at,u16(362,id),u16(252,id),'Left selection element '+id);
  const current=table+128;
  spare(current,Buffer.concat([read(0x6f3fc500,24),u16(252,494)]),'Left summary items');
  patch(0x6f3fc554,u16(6),u16(7),'Left summary count');
  patch(0x6f3fc55c,u32(0x6f3fc500),u32(current),'Left summary pointer');
  patch(0x6f3fc5b0,u16(730),u16(545),'summary zoom label');
  patch(0x6f42a7fa,u16(551,154),u16(545,178),'localized zoom name');

  // Preserve every existing bitmap by sharing the identical large-font
  // multiplication signs. Use the freed bytes for two 16x20 cells in the
  // zoom readout font. Neither pointer is used by the language banks.
  const source=0x23135,other=0x1fe76;
  const old=oe1.subarray(source,source+184);
  check(old.length===184 && old.equals(oe1.subarray(other,other+184)) &&
    oe1.indexOf(u32(common+source))===0x234c8 && oe1.lastIndexOf(u32(common+source))===0x234c8,
    'expected a duplicate large-font glyph');
  patch(0x234c8,u32(common+source),u32(common+other),'share duplicate bitmap',1);
  const [first,last]=loupe(), gap=(first.length+3)&~3;
  const art=Buffer.alloc(184);
  check(3+gap+last.length<=art.length,'loupe overflow');
  first.copy(art,3);
  last.copy(art,3+gap);
  patch(source,old,art,'two-cell loupe',1);
  const glyph=common+source+3;
  patch(0x18220,u32(0xafc9b0bc,0xafc9b0bc),u32(glyph,glyph+gap),'font 65 blank cells 125 and 126',1);
  const text=table+160;
  spare(text,Buffer.from('}~10*\0}~7*\0}~5*\0}~\0'+'7* / 10*\0','ascii'),'magnifier and native zoom ratios');
  const ascii=(x,y,addr)=>Buffer.concat([u16(4,65,x,y,0,0,0,0,0x01ff,0x020c),u32(addr)]);
  patch(0x6f42a918,Buffer.from('0300da023a0047000000000022000000ffffff0700000000','hex'),
    ascii(44,58,text+16),'Left magnifier icon');
  patch(0x6f42a588,Buffer.from('02001f002c006c000000000000000000ff07ffff00000000','hex'),
    ascii(44,108,text+19),'Left magnification hint');
  for(const [a,n] of [[0x6f40dae0,0],[0x6f40db14,6],[0x6f40db48,11]]){
    const original=Buffer.concat([u16(4,65,3,211,0,0,0,0,0x01ff,0x04ff),u32(a-4)]);
    patch(a,original,ascii(3,211,text+n),'live magnification readout');
  }
  return ops;
}
