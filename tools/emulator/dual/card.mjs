// Read-only import into six E068 virtual card slots. Never use the guest's
// filenames to access the host. The camera code decides whether to use a LUT.
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readLooks(directory) {
  if (directory && !lstatSync(directory).isDirectory()) throw Error('Expected a local LOOKS directory');
  return Array.from({length: 6}, (_, i) => {
    if (!directory) return null;
    const file = join(directory, 'ART' + (i + 1) + '.LUT');
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.size > 1024) throw Error('Not a regular LUT1 file of at most 1024 bytes: ' + file);
    return readFileSync(file);
  });
}

// Fixed slots only. Values are never paths and never reach the filesystem.
export function browserSlots(value) {
  if (!Array.isArray(value) || value.length !== 6) throw Error('Expected six slots');
  return value.map(item => {
    if (item === null) return null;
    if (typeof item !== 'string' || item.length > 1368) throw Error('Invalid encoded slot');
    const bytes = Buffer.from(item,'base64');
    if (!bytes.length || bytes.length > 1024 || bytes.toString('base64') !== item) throw Error('Invalid LUT size or encoding');
    return bytes;
  });
}

// Only basenames in the firmware's 8.3 request table cross the session
// boundary. These bounds cap transport, while the guest checks OM headers,
// payload lengths and checksums. A native ARTn.LUT remains a separate input.
export const omCardLimits=Object.freeze({
  'LOOKS.BIN':22128, 'PHYS.BIN':1312, 'SLOTS.TXT':19,
  ...Object.fromEntries(Array.from({length:20},(_,i)=>['P'+String(i).padStart(2,'0')+'.Y33',20416])),
});
export const maxInputBytes=112000+Object.entries(omCardLimits)
  .reduce((n,[name,limit])=>n+name.length+8+4*Math.ceil(limit/3),0);

export function browserOmCard(value) {
  if(value===undefined)return;
  if(!value || typeof value!=='object' || Array.isArray(value))throw Error('Expected a virtual OM card');
  const card={};
  for(const [name,encoded] of Object.entries(value)) {
    if(!Object.hasOwn(omCardLimits,name))throw Error('Unknown virtual card file');
    const limit=omCardLimits[name];
    if(typeof encoded!=='string' || !encoded.length || encoded.length>4*Math.ceil(limit/3))
      throw Error('Invalid card file size');
    const bytes=Buffer.from(encoded,'base64');
    if(!bytes.length || bytes.length>limit || bytes.toString('base64')!==encoded)
      throw Error('Invalid card file encoding');
    if(name==='SLOTS.TXT' && !/^(?:(?:0[1-9]|1[0-9]|20) ){5}(?:0[1-9]|1[0-9]|20)(?:\r?\n)?$/.test(bytes.toString('latin1')))
      throw Error('Expected six roll numbers from 01 to 20');
    card[name]=bytes;
  }
  return Object.keys(card).length?card:undefined;
}
