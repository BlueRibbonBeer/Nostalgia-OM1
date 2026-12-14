// Native E068 type-1 bitmap. Four local colors per job, each remapped
// independently into the GUI's existing 16-entry YCbCr palette.
export function encode(w,h,pixels) {
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||w>4096||h<1||h>256||
    !(pixels instanceof Uint8Array)||w*h!==pixels.length||pixels.some(p=>p>3))
    throw Error('Invalid E068 type-1 bitmap');
  const bytes=[h-1,(w-1)<<4,(w-1)>>4,1];
  let high=false;
  // E068 discards the tail of a run at the right edge. The next row
  // starts at the next nibble, even if it shares the same byte.
  for(let i=0;i<pixels.length;) {
    const color=pixels[i++];
    let run=0;
    while(run<3 && i%w!==0 && pixels[i]===color){run++;i++}
    const token=color*4+run;
    if(high) bytes[bytes.length-1]|=token<<4;
    else bytes.push(token);
    high=!high;
  }
  return Buffer.from(bytes);
}
