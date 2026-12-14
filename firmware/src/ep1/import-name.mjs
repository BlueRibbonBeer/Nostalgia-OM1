import {sha256} from '../../ep1_container.mjs';

const base=0x6f191420, entry=0x6f1b4b60;
const offset=addr=>'0x'+(addr-base).toString(16);
const symbols='loaded = 0x6f1b340e; text_return = 0x6f52c01a;';
const original='f8272471f80728a4c92cf82b20fcdcc2461baf04f040a000c80cf872042202200144caf200f87204f82b20f0768001f87202f019';

function jump(from,to){
  const bytes=Buffer.alloc(5,0xdc);
  bytes.writeInt32LE(to-from,1);
  return bytes;
}

export function importNameOps(blocks,compile){
  const rom=blocks[0];
  const read=(addr,n)=>rom.subarray(addr-base,addr-base+n);
  const expect=(ok,part)=>{if(!ok)throw Error('E068 imported names: unexpected '+part)};
  const copy=0x6f1b33da, lookup=0x6f52c010;
  const loader=Buffer.from(original,'hex');
  expect(read(copy,loader.length).equals(loader),'LUT1 name copy');
  expect(read(lookup,13).toString('hex')==='5804f82010f8c004f160df8010','GUI lookup');
  const room=read(entry,0x120);
  expect(room.length===0x120 && room.every(v=>v===255),'OE0 reservation');
  const code=compile(offset(entry),symbols);
  expect(code.length===room.length,'program size');
  for(const [slot,id] of [61,58,60,62,63,59].entries()){
    const row=read(0x6f1b4100+slot*44,44);
    const ptr=0xaf1b4210+40*slot;
    expect(row.readUInt32LE(32)===ptr && row.readUInt32LE(36)===0xafe8f234+16*id &&
      code.readUInt32LE(0xc0+16*(id-58))===ptr,'ART slot '+(slot+1));
  }
  // Skip the old ENU-only condition. The displaced pointer check now
  // runs after the stock copy loop, just before publishing to ENU.
  loader.writeUInt16LE(0x0aca,0); // bra 0x6f1b33e4
  jump(0x6f1b3409,entry).copy(loader,0x6f1b3409-copy);
  return [
    {block:0,offset:offset(copy),expect:original,new:loader.toString('hex'),
      note:'Keep validated ART names across language changes and retain English EXIF'},
    {block:0,offset:offset(lookup),expect:'5804f82010',new:jump(lookup,entry+0x40).toString('hex'),
      note:'Resolve imported ART names for native OSD measurement and drawing'},
    {block:0,offset:offset(entry),expect_sha256:sha256(room),new:code.toString('hex'),
      note:'Native ART name publication and private text descriptors'},
  ];
}
