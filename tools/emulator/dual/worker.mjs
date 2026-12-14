// One machine per child. OM-Emu registers, translated blocks and memory are module singletons.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { PIN, checkPin, loadCore, readFirmware, readBuiltFirmware, sha256 } from './firmware.mjs';
import { frame } from './frame.mjs';
import { readLooks } from './card.mjs';
import { scenarios, physicalMenu } from './scenarios.mjs';
import { observeStartup } from './queues.mjs';

let machine, identity;
async function open({model, mode, image, card, looksDir, overrides, omCard, luma, limit, trace, scenario, physical, proof,language}) {
  const emu = process.env.OM3_EMU;
  if (model === 'E147') {
    checkPin(emu);
    execFileSync(process.env.PYTHON || 'python3', [
      fileURLToPath(new URL('../camera_fidelity.py', import.meta.url)), resolve(emu, '..'),
    ], {encoding:'utf8'});
    const { createOm3 } = await import('./om3.mjs');
    const player = await createOm3({image, card});
    identity = {version:player.version, hash:player.hash};
    return async key => {
      const {rgba, width, height, ...info} = await player.step(key);
      return {...info, status:'passed', reason:'E147 Player', frame:frame({width,height,rgba})};
    };
  }
  const fw = proof ? await readBuiltFirmware(image,proof) : readFirmware(image);
  identity = {hash:fw.hash, version:fw.version};
  if (fw.version === 'unknown') return () => ({status:'blocked',reason:'Unrecognised E068 firmware hash. No verified address map.'});
  const context = {...fw, core:await loadCore(emu), limit, trace,language};
  if (mode === 'boot' || mode === 'app') {
    const {boot,applicationProbe} = await import('./boot.mjs');
    if (mode === 'boot') return () => boot(context);
    const keys = [];
    return async key => {
      // Each input resets the CPU. Never turn an assisted frame into a
      // successful boot verdict for the unassisted run.
      if (physical && key !== 'start') keys.push(key);
      const settings = physical ? physicalMenu(keys) : scenarios[scenario ?? key];
      const input = {...context, ...settings};
      if (limit !== undefined) input.limit = limit;
      const result = await observeStartup(applicationProbe,input);
      if (physical) {
        const gui = result.guiQueue, mode = gui?.pictureMode;
        const complete = !!(result.overlay && mode?.openedAt && result.reason === 'Instruction limit' &&
          keys.every((k,i)=>gui.menuEvents[2*i]?.key===k && gui.menuEvents[2*i]?.menuLoop &&
            gui.menuEvents[2*i+1]?.received===12) &&
          (key === 'ok' ? !mode.open && mode.result===0 : mode.open));
        result.physical = {keys:keys.slice(),complete};
      }
      if (result.overlay?.rgba) {
        result.frame = frame(result.overlay);
        delete result.overlay.rgba;
      }
      return result;
    };
  }
  if (mode === 'exif') {
    const {exif} = await import('./exif.mjs');
    return () => exif(context);
  }
  const {ui} = await import('./ui.mjs');
  const {tone} = await import('./tone.mjs');
  const looks = readLooks(looksDir);
  overrides?.forEach((value,i) => { if (value) looks[i] = value });
  identity.slots = looks.map(bytes => bytes && sha256(bytes));
  if (omCard) identity.omFiles = Object.keys(omCard).sort();
  const keys = [];
  return async key => {
    if (key !== 'start') keys.push(key);
    const data = await ui({...context, keys:[...keys], looks, luma, omCard});
    if (data.partial?.status === 'passed') {
      data.tone = tone({blocks:fw.blocks, looks, omCard, core:context.core, sd:data.sd,language});
    }
    if (luma) data.inputLuma = sha256(luma);
    if (fw.version === '2.6' && data.partial?.status === 'passed' && data.state?.screen === 'live') {
      const {selectedExif} = await import('./exif.mjs');
      data.selectedExif = selectedExif(context.core, data.state, data.artCode, limit);
      if (data.selectedExif.status !== 'passed') {
        data.partial.status = data.selectedExif.status;
        data.reason = data.selectedExif.reason;
      }
    }
    if (data.state?.screen === 'pictureMode' && data.partial?.status === 'passed') {
      const {lcd} = await import('./lcd.mjs');
      const display = await lcd({...context, luma, looks, omCard, options:data.options, state:data.state, fn:data.entry?.fnPostedOK});
      if (display.rgba) {
        data.frame = frame(display);
        delete display.rgba;
      } else {
        data.partial.status = data.status = 'failed';
        data.reason = display.reason;
      }
      data.lcd = display;
    } else if (data.overlay?.rgba) {
      data.frame = frame(data.overlay);
    }
    if (data.overlay) delete data.overlay.rgba;
    return data;
  };
}

process.on('message', async ({job, key}) => {
  try {
    if (!machine) machine = await open(job);
    const outcome = await machine(key);
    process.send({...outcome, ...identity, pin:PIN});
  } catch (error) {
    process.send({status:'failed', reason:String(error.message), ...identity, pin:PIN});
  }
});
