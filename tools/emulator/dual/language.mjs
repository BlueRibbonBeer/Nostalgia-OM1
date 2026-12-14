// Mirror the active OE1 bank in isolated menu and display fixtures. Boot
// probes instead exercise the camera's own loader and verify the readback.
const origin = 0xafe5f100;
const ids = new Map([['ja',0],['en',1],['zh-CN',5],['zh-TW',6]]);
const locales = ['JPN','ENU',null,null,null,'CHS','CHT'];

export function loadUiLanguage(mem,oe1,language='en') {
  const id = ids.get(language);
  if (id===undefined) throw Error('Unsupported E068 menu language');
  const row=(id+2)*16;
  const start=oe1.readUInt32LE(row)-0x40700020, length=oe1.readUInt32LE(row+4);
  if (start<0 || length<32 || start+length>oe1.length || oe1.readUInt32LE(start)!==id ||
      oe1.toString('ascii',start+4,start+7)!==locales[id]) throw Error('Invalid OE1 language bank');
  if (id!==1) mem.dbgWrite(origin,oe1.subarray(start,start+length));
  mem.st32(0x6018bf14,origin);
  if ((mem.ld32(origin+16)>>>0)!==oe1.readUInt32LE(start+16))
    throw Error('E068 language table was not loaded');
  return id;
}

export function activeLabel(mem,index) {
  const table=mem.ld32(origin+16)>>>0;
  let ptr=mem.ld32(table+16*index)>>>0;
  if(index>=58 && index<=63 && mem.ld8(0x6f52c010)===0xdc){
    const p=0xaf1b4210+40*[1,5,2,0,3,4][index-58];
    const header=mem.ld32(p)>>>0;
    if(header>=0x10001 && header<=0x1000f)ptr=p;
  }
  let name='';
  for (let i=0;i<12;i++) {
    const n=mem.ld16(ptr);
    if (!n && name) return name;
    if (!n || n>32 || n+name.length>48) break;
    const style=mem.ld16(ptr+2);
    if (style===70) throw Error('Unexpected inline icon in Picture Mode label');
    name+=String.fromCharCode(...Array.from({length:n},(_,j)=>mem.ld16(ptr+4+2*j)));
    ptr+=4+n*2;
  }
  throw Error('Invalid E068 Picture Mode record '+index);
}
