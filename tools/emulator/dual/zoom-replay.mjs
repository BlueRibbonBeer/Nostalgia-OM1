// E068 live-view sequences. The simulated camera has no persistent settings.
// Select the shortcut and ratio in its PRM copy at the first live poll.
// All key decoding, zoom transitions and drawing are guest operations.
const events={info:0x83,left:7,right:8,ok:4,fn:13};
export function zoomKeys({keys,assign,ratio,assist=false}) {
  if(!Array.isArray(keys)||keys.length<1||keys.length>6||
    !Array.from(keys).every(k=>typeof k==='string'&&Object.hasOwn(events,k))||
    ![false,true,'busy'].includes(assist) ||
    (assist && (!assign || keys[0]!=='left' || !keys.includes('ok'))) ||
    typeof assign!=='boolean'||![7,10].includes(ratio))return null;
  return keys.flatMap(k=>[0x02000000|events[k],0x02010000|events[k]]);
}

export function prepareZoom(mem,report) {
  const z=report.guiQueue.zoom,u32=a=>mem.ld32(a)>>>0;
  function param(id,key,index,expected) {
    const addr=u32(0x60192118+8*(key>>>4))+2*index;
    if(u32(0x6f3e4850+4*id)!==key+(index<<16)||addr!==expected)
      throw Error('Unexpected zoom parameter '+id);
    return addr;
  }
  const mag=param(245,0x9812,1,0x601dc22e),left=param(79,0x8692,0,0x601da910);
  if(mem.ld16(mag)!==700||mem.ld16(left)!==424)throw Error('Unexpected live-view defaults');
  if(z.assign) {
    if(mem.ld16(0x6f4a4834)!==14 || u32(0x6f4a482c)!==0x6f331300 ||
       mem.ld16(0x6f33130c)!==252 || u32(0x6f4b1a60)!==0x6f331100)
      throw Error('No supported Left zoom assignment');
    mem.st16(left,252);
    report.standIns.push('temporary Left zoom assignment in simulated RAM (Info 79)');
  }
  if(z.ratio===10) {
    mem.st16(mag,1000);
    report.standIns.push('temporary 10x setting in simulated RAM (Info 245)');
  }
  z.binding=mem.ld16(left);
  const view=param(40,0x8321,0,0x601d5a16),zoom=param(252,0x98d1,0,0x601dc23b);
  const info36=param(36,0xc021,0,0x601dc2d5),info115=param(115,0x8de1,0,0x601dc134);
  const sample=()=>{
    const a=mem.ld8(view),b=mem.ld8(zoom),last=z.views.at(-1);
    if(!last || last[0]!==a || last[1]!==b)z.views.push([a,b]);
  };
  sample();
  // Optional handoff from Left zoom to the MF-assist tables. The stock
  // 0x6f3ba35a chooses the table itself. 0x6f3c93dd reads the saved
  // display-page ID at 0x60243f58 when the assist session closes.
  let pulse=false;
  return {
    sample,
    beforeOK(insns){
      if(!z.assist || z.assistAt || mem.ld8(zoom)!==1 || mem.ld8(view)!==8)return;
      const busy=z.assist==='busy';
      z.assistAt=insns;
      mem.st16(0x6023ecb0,1);
      mem.st16(0x60243f58,11);
      mem.st8(info36,busy?0:1);
      report.standIns.push('MF assist in simulated RAM before zoom OK (0x6023ecb0=1, saved green frame 0x60243f58=11, Info 36='+(busy?0:1)+')');
      if(busy){
        // Sensor status #16 (0x6f211923) contributes bit 1 to the
        // result of 0x6f3900d8. Pulse it for this dispatch only.
        mem.st8(info115,1);
        pulse=!(u32(0x601f7a4c)&0x10000);
        mem.st32(0x601f7a4c,u32(0x601f7a4c)|0x10000);
        report.standIns.push('Info 115=1 and temporary busy input 0x601f7a4c bit 16 for MF-assist table selection');
      }
    },
    dispatched(){
      if(pulse)mem.st32(0x601f7a4c,u32(0x601f7a4c)&~0x10000);
      pulse=false;
    },
  };
}
