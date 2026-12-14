import {library} from './library.mjs';
import {still} from './still-film.mjs';
import {sha256} from '../../ep1_container.mjs';
import {bakedLabels,colorTable} from './baked-labels.mjs';

const base=0x6f191420,hook=0x6f1b3076,entry=0x6f1b6200,files=0x6f1b7900;
const crc=0x6f1b7b00,flags=0x6f1b7f00,art=0x6f33c000;
const hex=n=>'0x'+n.toString(16);

function crcTable(){
  const table=Buffer.alloc(1024);
  for(let i=0;i<256;i++){
    let v=i;
    for(let j=0;j<8;j++)v=(v>>>1)^((v&1)?0xedb88320:0);
    table.writeUInt32LE(v>>>0,i*4);
  }
  return table;
}

export function importCardOps(blocks,compile,filmBox){
  const free=(a,end)=>{
    const space=blocks[0].subarray(a-base,end-base);
    if(space.length!==end-a || !space.every(v=>v===255))
      throw Error('E068 OM card region occupied at '+hex(a));
  };
  free(entry,0x6f1b8000);
  // Scratch only. No executable code or persistent data in these OE0 gaps.
  free(0x6f634000,0x6f63f000);
  const symbols={
    ...still,recall_roll:library.entry+0x600,sd_read:0x6f1bc9e7,build_tone:0x6f1b8000,draw_art:0x6f1b5000,has_box:filmBox?1:0,
    lut:0xaf1b4400,profiles:0xaf634000,names:0xaf634000+1312,labels:0xaf634000+1632,
    phys:0xaf639800,y33:0xaf63a000,map_buf:0xaf639e00,
    state:flags+0x40000000,slots:flags+0x40000004,y_files:files,crc_table:crc,
    covers:art,unlisted:art+0x3c00,unnamed:art+0x5000,
  };
  const ops=[];
  function add(a,end,data,note){
    if(!data.length || data.length>end-a)throw Error('E068 OM card overflow: '+note);
    ops.push({block:0,offset:hex(a-base),expect_sha256:sha256(Buffer.alloc(data.length,255)),
      new:data.toString('hex'),note});
  }
  const program=compile(hex(entry-base),Object.entries(symbols).map(([k,v])=>k+' = '+hex(v)+';').join('\n    '));
  add(entry,still.setup,program,'Read OM3MOD after a missing native ART file');
  const paths=Buffer.alloc(20*16);
  for(let i=0;i<20;i++)paths.write('P'+String(i).padStart(2,'0')+'     Y33',16*i,'ascii');
  add(files,crc,paths,'Fixed OM3MOD 8.3 physical roll filenames');
  add(crc,flags,crcTable(),'OM3P, OM3L, OM3F and OM4H checksum table');
  add(flags+4,flags+10,Buffer.from([0,1,2,3,4,5]),'Default ART to OM roll selection');
  if(filmBox){
    free(art,0x6f342000);
    const {listed,generic,unnamed}=bakedLabels();
    add(art,art+0x3c00,listed,'LookLab built-in roll tiles in OM3L format');
    add(art+0x3c00,art+0x4000,generic,'Unnumbered Fn cover for an unfamiliar film');
    add(art+0x4000,art+0x5000,colorTable(),'OM3L YCbCr to E068 GUI color map');
    add(art+0x5000,art+0x6000,unnamed,'Numbered covers for unfamiliar film names');
  }
  const call=Buffer.from('dd00000000f014','hex');
  call.writeInt32LE(entry-hook,1);
  ops.push({block:0,offset:hex(hook-base),expect:'dd71990000f04c',new:call.toString('hex'),
    note:'Read native LUT1 or a matching OM3MOD roll, then use BODY 2.6 validation'});
  return ops;
}
