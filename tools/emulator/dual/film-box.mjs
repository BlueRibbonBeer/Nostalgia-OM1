// Read the private OE0 graphics directory, never synthesize a draw. Only
// declared glyphs inside this development build's loaded area are eligible.
import {library} from '../../../firmware/src/ep1/library.mjs';
const gpu=0xaf334400, offset=gpu-0xaf191420;

export function filmAtlas(oe0,mem){
  if(oe0.toString('ascii',offset,offset+8)!=='EP1BOX01')return null;
  const length=oe0.readUInt32LE(offset+8), start=oe0.readUInt32LE(offset+12);
  if(start!==1324 || length<=start || length>0xaf33a000-gpu)throw Error('Invalid Film Box bounds');
  const desc=[];
  for(let i=0;i<3;i++)desc.push(16+20*i);
  for(let row=0;row<12;row++)for(let j=0;j<5;j++)desc.push(80+104*row+20*j);
  const entries=new Map(),imports=[];
  for(const [i,pos] of desc.entries()){
    const a=offset+pos,pointer=oe0.readUInt32LE(a+4);
    const w=oe0.readUInt16LE(a+8),h=oe0.readUInt16LE(a+10);
    const x=oe0.readUInt16LE(a),y=oe0.readUInt16LE(a+2);
    const colors=Array.from({length:4},(_,j)=>oe0.readUInt16LE(a+12+2*j));
    if(!w || !h || x+w>270 || y+h>204 || pointer<gpu+start || pointer+4>=gpu+length || pointer%4 ||
       oe0.readUInt32LE(offset+pointer-gpu)!==((1<<24)|((w-1)<<12)|(h-1)) ||
       colors.some(c=>c!==255 && c>15)) throw Error('Invalid Film Box descriptor');
    const role=i<3?'title':['rail','previous','current','next','count'][(i-3)%5];
    const mode=i>=3 && ['current','count'].includes(role)?1+Math.floor((i-3)/5):undefined;
    if(mem && (mem.ld32(gpu+pos+4)>>>0)!==pointer){
      const delta={previous:-1,current:0,next:1}[role];
      const slot=(Math.floor((i-3)/5)+delta+12)%12-6;
      const address=0xaf63f000+slot*4096+(delta===0?0:2048);
      const map=colors.map((_,j)=>mem.ld16(gpu+pos+12+2*j));
      if(!Number.isInteger(slot) || slot<0 || slot>=6 || (mem.ld32(gpu+pos+4)>>>0)!==address ||
         mem.ld32(address)!==((1<<24)|((w-1)<<12)|(h-1)) || map.some(c=>c<1 || c>15))
        throw Error('Unexpected imported Film Box descriptor');
      imports.push({address,item:{x,y,w,h,colors:map,role,mode,end:address+4+w*h/2}});
    }
    const list=entries.get(pointer)??[];
    list.push({x,y,w,h,colors,role,mode});
    entries.set(pointer,list);
  }
  const keys=[...entries.keys()].sort((a,b)=>a-b);
  keys.forEach((pointer,i)=>{
    for(const item of entries.get(pointer))item.end=keys[i+1]??gpu+length;
  });
  for(const {address,item} of imports){
    if(!entries.has(address))entries.set(address,[]);
    entries.get(address).push(item);
  }
  if(mem && (mem.ld32(library.gui)>>>0)>=114 && (mem.ld32(library.gui)>>>0)<=119){
    const n=mem.ld32(library.cursor)>>>0, mode=mem.ld32(0xaf1b7f1c)>>>0;
    if(n>=20 || mode<7 || mode>12)throw Error('Invalid Fn library index');
    for(const [j,role] of ['previous','current','next','count'].entries()){
      const pos=library.view+24+20*j;
      const p=mem.ld32(pos+4)>>>0;
      const target=j===3?library.counters+0x40000000+n*224:
        library.tiles+((n+j+19)%20)*4096+(j===1?0:2048);
      const [x,y,w,h]=[[17,34,44,44],[11,88,56,56],[17,154,44,44],[208,6,58,24]][j];
      const colors=Array.from({length:4},(_,k)=>mem.ld16(pos+12+2*k));
      if(p!==target || mem.ld32(p)!==((1<<24)|((w-1)<<12)|(h-1)) ||
        colors.some(c=>c!==255 && (c<1 || c>15)))throw Error('Invalid Fn library bitmap');
      entries.set(p,[{x,y,w,h,colors,role,mode,end:p+(j===3?224:4+w*h/2)}]);
    }
  }
  return entries;
}

export function filmJob(atlas,mem,a){
  const pointer=mem.ld32(a+20)>>>0;
  const matches=atlas?.get(pointer);
  if(!matches)return;
  const item=matches.find(v=>v.x===mem.ld16(a+14) && v.y===mem.ld16(a+16) &&
    v.w===mem.ld16(a+34) && v.h===mem.ld16(a+36) && v.colors.every((c,i)=>mem.ld16(a+44+i*2)===c));
  if(!item || mem.ld16(a)!==1 || mem.ld32(a+8)!==960 || mem.ld16(a+12)!==2 ||
    mem.ld32(a+24)!==item.w || mem.ld16(a+28)!==1 || mem.ld16(a+30) || mem.ld16(a+32) ||
    mem.ld32(a+40)!==4 || ![0xaf03fc00,0xaf094200].includes(mem.ld32(a+4)>>>0))
    throw Error('Unexpected Film Box graphics job');
  return {...item,pointer};
}

export function boundedBitmap(job,read){
  return addr=>{
    if(addr<job.pointer || addr>=job.end)throw Error('Film Box bitmap overflow');
    return read(addr);
  };
}
