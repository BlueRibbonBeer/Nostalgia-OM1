// E068 BODY 2.6 one-row Fn picker. This entire OE0 interval is read at
// startup. Its end is the first byte of the upstream FL-08 EXIF routine.
import {readFileSync} from 'node:fs';
import {sha256} from '../../ep1_container.mjs';
import {cover,standard} from './film-art.mjs';
import {encode} from './osd.mjs';

const base=0x6f191420, entry=0x6f334200, assets=entry+512, end=0x6f33a000;
const gpu=assets+0x40000000, hook=0x6f373d11;
const symbols = [
  'draw_label = 0x6f37e7c9;', 'resolve_page = 0x6f200057;',
  'clear_job = 0x6f529de5;', 'submit_job = 0x6f529c93;',
].join('\n    ');

function requireBox(value,why) {
  if (!value) throw Error('E068 Film Box: '+why);
}

function rail() {
  const w=74,h=172, pixels=new Uint8Array(w*h);
  const fill=(x,y,width,height,v)=>{
    for(let j=y;j<y+height;j++)pixels.fill(v,j*w+x,j*w+x+width);
  };
  fill(0,0,w,h,1);
  fill(8,0,58,h,0);
  for(let y=3;y<h-5;y+=10)for(const x of [2,68])fill(x,y,4,6,2);
  fill(5,54,64,64,3);
  fill(7,56,60,60,0);
  return {w,h,pixels,map:[1,10,8,12]};
}

// Neighboring modes stay in their actual navigation order, including
// mode 6 next to ART1 and mode 1 after ART6. Never force a mode on entry.
function face(i,w,label) {
  const pixels=i<6 ? standard(i,w,label) : cover(i-6,w);
  const colors=[0,1,2,12,1,2,3,5,3,13,3,13,11,13,4,5];
  if(i===9) {colors[13]=3;colors[3]=2;colors[7]=4}
  const map=[];
  for(let j=0;j<pixels.length;j++){
    const c=colors[pixels[j]];
    requireBox(c>0,'unknown or transparent face color');
    if(!map.includes(c))map.push(c);
    pixels[j]=map.indexOf(c);
  }
  requireBox(map.length<=4,'too many colors');
  if(w===44)for(let j=0;j<map.length;j++){
    if(map[j]===2 || map[j]===11)map[j]=15;
  }
  return {w,h:w,pixels,map};
}

function title(rows){
  const w=rows[0].length+14,h=24;
  requireBox(h===rows.length+6 && w<=106 && rows.every(row=>/^[01]+$/.test(row)&&row.length===w-14),
    'invalid title artwork');
  const pixels=new Uint8Array(w*h);
  rows.forEach((row,y)=>{
    pixels.fill(2,(y+3)*w+1,(y+3)*w+4);
    for(let x=0;x<row.length;x++)if(row[x]==='1')pixels[(y+3)*w+9+x]=1;
  });
  return {w,h,pixels,map:[14,2,12]};
}

const digits=['75557','26227','71747','71717','55711','74717','74757','71111','75757','75717','11244'];
export function count(n,total=12){
  const w=58,h=24,pixels=new Uint8Array(w*h);
  const line=[Math.floor(n/10),n%10,10,Math.floor(total/10),total%10];
  for(const [j,d] of line.entries())for(let y=0;y<5;y++)for(let x=0;x<3;x++){
    if(!(Number(digits[d][y])&(4>>x)))continue;
    const at=(5+y*3)*w+6+j*10+x*2;
    for(let r=0;r<3;r++)pixels.fill(j<2?2:1,at+w*r,at+w*r+2);
  }
  return {w,h,pixels,map:[14,2,12]};
}

export function filmBoxArt(label='NATURAL') {
  const data=Buffer.alloc(end-assets);
  data.write('EP1BOX01');
  const titles=JSON.parse(readFileSync(new URL('box-title.json',import.meta.url),'utf8'));
  const shared=rail(), big=[],small=[];
  for(let i=0;i<12;i++){
    big.push(face(i,56,label));
    small.push(face(i,44,label));
  }
  // 16-byte header, three title descriptors, twelve rows of
  // {GUI id, reserved, five descriptors}. Each descriptor is 20 bytes.
  let at=16, next=16+3*20+12*104;
  const locations=new Map();
  function item(bitmap,x,y){
    const {w,h,pixels,map}=bitmap;
    requireBox(x>=0 && y>=0 && x+w<=270 && y+h<=204,'outside menu area');
    if(!locations.has(bitmap)){
      const bytes=encode(w,h,pixels);
      requireBox(next+bytes.length<=data.length,'atlas exceeds OE0 reservation');
      locations.set(bitmap,next);
      bytes.copy(data,next);
      next=(next+bytes.length+3)&~3;
    }
    data.writeUInt16LE(x,at);
    data.writeUInt16LE(y,at+2);
    data.writeUInt32LE(gpu+locations.get(bitmap),at+4);
    data.writeUInt16LE(w,at+8);
    data.writeUInt16LE(h,at+10);
    for(let j=0;j<4;j++)data.writeUInt16LE(map[j]??255,at+12+j*2);
    at+=20;
  }
  for(const lang of ['zh-CN','zh-TW','en'])item(title(titles[lang]),83,6);
  // The stock 2.6 lookup table stores Monotone before Portrait. The
  // on-screen 1..12 picker uses Portrait at 4 and Monotone at 5.
  const gui=[692,693,463,694,512,513,117,114,116,118,119,115];
  gui.forEach((id,i)=>{
    data.writeUInt16LE(id,at);
    at+=4;
    item(shared,2,30);
    item(small[(i+11)%12],17,34);
    item(big[i],11,88);
    item(small[(i+1)%12],17,154);
    item(count(i+1),208,6);
  });
  requireBox(at===1324 && next<=data.length,'bad atlas layout');
  data.writeUInt32LE(next,8);
  data.writeUInt32LE(at,12);
  return data.subarray(0,next);
}

export function filmBoxOps(oe0,label,compile){
  const offset=addr=>'0x'+(addr-base).toString(16);
  const room=oe0.subarray(entry-base,end-base);
  requireBox(room.length===end-entry && room.every(v=>v===255),'OE0 region already in use');
  const ids=oe0.subarray(0x6f332810-base,0x6f332840-base);
  const art=filmBoxArt(label);
  for(const [i,j] of [0,1,2,4,3,5,6,7,8,9,10,11].entries())
    requireBox(ids.readUInt16LE(4*j+2)===art.readUInt16LE(76+104*i),'Fn resource table changed');
  const program=compile(offset(entry),symbols);
  requireBox(program.length>0&&program.length<=assets-entry,'code exceeds reservation');
  const call=Buffer.from('dd00000000f018','hex');
  call.writeInt32LE(entry-hook,1);
  const unused=(addr,data,note)=>({block:0,offset:offset(addr),
    expect_sha256:sha256(Buffer.alloc(data.length,255)),new:data.toString('hex'),note});
  return [
    {block:0,offset:offset(hook),expect:'ddb8aa0000f018',new:call.toString('hex'),
      note:'Preserve value-label call and add the guarded Fn Film Box'},
    {block:0,offset:offset(0x6f332a3c),expect:'9c00bb00',new:'aa00bb00',
      note:'Center the Fn label between the film strip and the right column'},
    unused(entry,program,'Film Box MN10300 GUI routine'),
    unused(assets,art,'Film Box native OSD rail, titles, counter and twelve faces'),
  ];
}
