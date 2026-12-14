import {encode} from './osd.mjs';

// Font 65 copies the first 12 columns of a 16x20 cell, advancing 10.
// The two outer transparent columns let the neighboring cells overlap.
// Palette 2 is the index mark and handle tip, 3 is the white ring.
export function loupe() {
  const image=new Uint8Array(20*20);
  for(let y=0;y<20;y++)for(let x=0;x<20;x++) {
    const dx=x-8,dy=y-8,r=dx*dx+dy*dy;
    const shank=x+y>=25 && x+y<=35 && Math.abs(x-y)<=2;
    if(shank)image[y*20+x]=x+y>=32?2:3;
    if(r>=30 && r<=53)image[y*20+x]=(dy<0 && Math.abs(dx)<=1)?2:3;
  }
  // A one-pixel keyline keeps the rim legible against a bright live image.
  return [0,10].map(left=>{
    const pixels=new Uint8Array(16*20);
    for(let y=0;y<20;y++)for(let x=left;x<left+10;x++){
      const i=20*y+x;
      pixels[y*16+x-left]=image[i] ||
        ((x && image[i-1]) || (x<19 && image[i+1]) || image[i-20] || image[i+20] ? 1 : 0);
    }
    return encode(16,20,pixels);
  });
}
