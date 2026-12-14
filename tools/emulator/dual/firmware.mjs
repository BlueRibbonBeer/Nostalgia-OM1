import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export { STOCK,V21,V26,sha256,blockProfile,readBuiltFirmware,readFirmware } from '../../../firmware/ep1_container.mjs';
export const PIN = readFileSync(new URL('../om-emu.pin', import.meta.url), 'utf8').trim().split(/\s+/)[0];

export function checkPin(emu = process.env.OM3_EMU) {
  if (!emu) throw Error('Set OM3_EMU to the emu directory from research/setup.sh');
  const git = (...args) => execFileSync('git', ['-C', emu, ...args], {encoding:'utf8'}).trim();
  if (git('rev-parse', 'HEAD') !== PIN) throw Error('OM-Emu revision mismatch, expected ' + PIN);
  if (git('diff', '--name-only', 'HEAD', '--', 'src/core')) throw Error('OM-Emu CPU core differs from pin');
}

export async function loadCore(emu = process.env.OM3_EMU) {
  checkPin(emu);
  const load = name => import(pathToFileURL(resolve(emu, 'src/core', name + '.mjs')));
  const [mem, cpu, it] = await Promise.all(['mem','cpu','interp'].map(load));
  return { mem, cpu, it };
}
