// Downsample the same built-in covers as LookLab to its 48 x 48 card
// format. Reduce the palette once here, not every time the camera boots.
import {readFileSync} from 'node:fs';
import {rollTile} from './film-art.mjs';

const stock=JSON.parse(readFileSync(new URL('../../../webapp/src/data/camera-labels.json',import.meta.url),'utf8'));
// Measured/approximated non-transparent E068 GUI colors. Keep the global CLUT intact.
const colors=[null,0x000000,0xfefefe,0xff4b00,0x00ff00,0x0002f8,null,null,
  0x7c8389,0x282e2c,0x181e1c,0xfdfba4,0xf8f000,0x968f00,null,0x8f90ad];
const entries=colors.flatMap((rgb,index)=>{
  if(rgb===null)return [];
  const r=rgb>>>16,g=(rgb>>>8)&255,b=rgb&255,y=.299*r+.587*g+.114*b;
  return [{index,y,u:128+(b-y)*.564,v:128+(r-y)*.713}];
});
const dist=(a,b)=>(a.y-b.y)**2+(a.u-b.u)**2+(a.v-b.v)**2;
function nearest(list,c) {
  return list.reduce((p,q)=>dist(c,q)<dist(c,p)?q:p);
}
export function colorTable(){
  return Buffer.from(Array.from({length:4096},(_,i)=>nearest(entries,{
    y:(i>>8)*16+8,u:(i&240)+8,v:(i&15)*16+8,
  }).index));
}

function builtIn({pixels,palette}){
  const src=Buffer.from(pixels,'base64'), pal=Buffer.from(palette,'base64');
  const bits=src.length/800;
  if(![2,4].includes(bits) || pal.length!==64)throw Error('Invalid OM cover');
  const samples=Array.from({length:16},(_,i)=>({y:pal[4*i],u:pal[4*i+1],v:pal[4*i+3],n:0}));
  const tile=Array.from({length:48*48},(_,i)=>{
    const sample=x=>Math.floor((x+.5)*80/48);
    const j=sample(i%48)+80*sample(Math.floor(i/48));
    const bit=j*bits;
    const c=samples[(src[bit>>3]>>(8-bits-bit%8))&((1<<bits)-1)];
    c.n++;
    return c;
  });
  // Choose the four GUI entries with the lowest total YCbCr error.
  let error=Infinity,best;
  for(const a of entries)for(const b of entries)if(b.index>a.index)
    for(const c of entries)if(c.index>b.index)for(const d of entries)if(d.index>c.index){
      const p=[a,b,c,d];
      const e=samples.reduce((s,v)=>s+v.n*dist(v,nearest(p,v)),0);
      if(e<error){error=e;best=p}
    }
  return {pixels:tile.map(c=>best.indexOf(nearest(best,c))),map:best.map(v=>v.index)};
}

export function bakedLabels(){
  const rows=[];
  function add(name,{pixels,map}){
    const row=Buffer.alloc(608);
    if(name.length>15 || pixels.length!==2304 || pixels.some(v=>v>3))throw Error('Invalid OM tile');
    row.write(name,0,'ascii');
    map.forEach((id,i)=>{
      const {y,u,v}=entries.find(e=>e.index===id);
      row.set([y,u,y,v].map(Math.round),16+4*i);
    });
    pixels.forEach((p,i)=>row[32+(i>>2)]|=p<<(6-(i%4)*2));
    rows.push(row);
  }
  for(const [name,label] of Object.entries(stock)){
    if(name)add(name,builtIn(label));
  }
  for(const [name,top,bottom,map] of [
    ['Ultramax 400','ULTRA','400',[12,5,3,2]],['Reala Ace','REALA','ACE',[15,1,4,2]],
    ['Eterna','ETERNA','500',[1,2,4,1]],['Instax Mini','INSTAX','MINI',[2,1,3,12]],
  ])add(name,{pixels:rollTile(top,bottom),map});
  const listed=Buffer.concat([...rows,Buffer.alloc(16)]);
  rows.length=0;
  add('',{pixels:rollTile('OM','FILM'),map:[11,1,3,2]});
  const generic=rows.pop();
  for(let i=1;i<=6;i++)add('',{pixels:rollTile('OM','0'+i),map:[11,1,[3,5,4,13,8,12][i-1],2]});
  return {listed,generic,unnamed:Buffer.concat(rows)};
}
