import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { basename, resolve } from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { PIN } from './firmware.mjs';
import { scenarios, menuControls } from './scenarios.mjs';

const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url));
export const controls = {
  E147: ['menu','ok','up','down','left','right','info','s1','main+1','main-1'],
  E068: ['fn','ok','left','right','menu','main+1','main-1'],
};

export function matrix({model, mode, images, main, card, keys, looksDir, limit, trace, timeout, scenario}) {
  const jobs = [];
  if (scenario !== undefined && (mode !== 'app' || !Object.hasOwn(scenarios,scenario))) {
    throw Error('Use --scenario with --mode app and one of ' + Object.keys(scenarios).join(', '));
  }
  const add = (model, mode, image, ordinal) => {
    jobs.push({model,mode,image,card,looksDir,limit,trace,timeout,keys,scenario,
      id:[model,ordinal,mode].filter(Boolean).join('-')});
  };
  if (model !== 'E147') {
    for (const [i, image] of (images.length ? images : [undefined]).entries()) {
      for (const task of ['boot','app','ui','exif']) {
        if (mode === 'all' || mode === task) add('E068',task,image,i+1);
      }
    }
  }
  if (model !== 'E068' && ['all','ui'].includes(mode)) add('E147','ui',main);
  if (!jobs.length) throw Error('Unsupported model / mode combination');
  if (keys && (mode !== 'ui' || model === 'all' || !keys.length || keys.length > 64 ||
      keys.some(k => !controls[model].includes(k)))) throw Error('Use --keys with one model, --mode ui and 1–64 supported inputs');
  return jobs;
}

export function session(job) {
  const env = {...process.env, OM_EMU_MODEL:job.model};
  const child = fork(worker, [], {env, serialization:'advanced', execArgv:[], silent:true});
  let stderr = '', closed = false, pending, started = false;
  child.stdout.resume();
  child.stderr.on('data', b => {stderr = (stderr + b).slice(-1800)});
  function close() {
    if (closed) return;
    closed = true;
    child.kill('SIGKILL');
  }
  function finish(result) {
    const p = pending;
    if (!p) return;
    pending = undefined;
    clearTimeout(p.timer);
    if (!['passed','failed','blocked'].includes(result?.status)) result = {status:'failed',reason:'No valid emulator verdict'};
    if (result.status === 'failed') close();
    p.resolve(result);
  }
  child.on('message', finish);
  child.on('error', e => {close(); finish({status:'failed',reason:e.message})});
  child.on('exit', (code, signal) => {
    closed=true;
    finish({status:'failed',reason:stderr || 'Worker stopped (' + (signal || code) + ')'});
  });
  return {
    close,
    get closed(){return closed},
    step(key='start') {
      if (closed || pending) throw Error('Emulator session is closed or busy');
      if (started === (key === 'start')) throw Error('Expected a single start before input');
      const inputs = job.physical ? menuControls :
        job.mode === 'ui' ? controls[job.model] : job.mode === 'app' ? Object.keys(scenarios) : [];
      if (key !== 'start' && !inputs.includes(key)) throw Error('Invalid key');
      started = true;
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          close();
          finish({status:'blocked', reason:'Wall-clock limit exceeded for ' + job.id});
        }, job.timeout ?? 90000);
        pending = {timer,resolve};
        child.send({job:key==='start'?job:undefined,key}, err => {if (err) finish({status:'failed',reason:err.message})});
      });
    },
  };
}

export function verdict(records) {
  if (!records.length || records.some(r => !['passed','blocked'].includes(r.status))) return 'failed';
  return records.some(r => r.status === 'blocked') ? 'blocked' : 'passed';
}

export function acceptance(job, steps) {
  const last = steps.at(-1);
  const status = verdict(steps);
  const failure = steps.find(s => s.status === 'failed' || s.partial?.status === 'failed');
  if (status === 'failed' || failure) {
    return {status:'failed',reason:failure?.reason ?? 'Missing result'};
  }
  if (job.mode === 'ui' && status === 'passed' && steps.length !== 1 + (job.keys?.length ?? 3)) {
    return {status:'failed',reason:'Incomplete UI replay'};
  }
  if (job.mode === 'ui' && !job.keys && steps.length === 4) {
    const [start, menu, change, end] = steps;
    if (job.model === 'E147' && status === 'passed') {
      if (!menu.gui?.includes('SS_MENU/') || end.gui?.includes('SS_MENU/') ||
          !steps.every(s => s.frame?.sha256) || start.frame.sha256 === menu.frame.sha256 ||
          menu.frame.sha256 === change.frame.sha256) return {status:'failed',reason:'E147 menu transition or frame change missing'};
    }
    if (job.model === 'E068' && steps.every(s => s.partial?.status === 'passed') &&
        (menu.state?.screen !== 'pictureMode' || end.state?.screen !== 'live' ||
         (last.version === '2.6' && (!menu.entry?.fnPostedOK || end.selectedExif?.status !== 'passed')) ||
         menu.entry?.item !== 174 || menu.entry.returned || !end.entry?.returned ||
         change.entry?.writes?.at(-1) !== change.state?.cursor ||
         end.entry.dispatch?.at(-1) !== '0x2000004' ||
         !menu.lcd?.trace?.commands?.length || !change.lcd?.trace?.commands?.length ||
         !menu.frame?.sha256 || !change.frame?.sha256 || menu.frame.sha256 === change.frame.sha256 ||
         change.state?.cursor === menu.state?.cursor || end.state?.selected !== change.state?.cursor ||
         end.state?.selected === start.state?.selected)) {
      return {status:'failed',reason:'E068 Picture Mode did not commit the selection'};
    }
  }
  const blocker = steps.find(s => s.status === 'blocked' && s.partial?.status !== 'passed') ??
    steps.find(s => s.status === 'blocked');
  return {status,reason:blocker?.reason ?? last.reason};
}

// The parent owns all artifact names. No paths from a guest, a key token, or
// a label in a LUT are used as filenames.
export async function runJob(job, directory) {
  const folder = resolve(directory, job.id);
  mkdirSync(folder);
  const machine = session(job);
  const steps = [];
  try {
    const record = async key => {
      const item = await machine.step(key);
      if (item.frame) {
        const png = item.frame.png;
        delete item.frame.png;
        item.frame.file = String(steps.length).padStart(2, '0') + '.png';
        writeFileSync(resolve(folder, item.frame.file), png, {flag:'wx'});
      }
      steps.push({...item,key:job.scenario ?? key});
      return item;
    };
    const first = await record('start');
    if (job.mode === 'app' && !job.scenario && !job.limit && first.calibration) {
      for (const key of Object.keys(scenarios)) {
        if (machine.closed) break;
        if (scenarios[key].fnAssignment && first.version !== '2.6') continue;
        if (key==='film' && !job.build?.filmBox) continue;
        if (scenarios[key].zoom && !job.build?.focusZoom) continue;
        if (key !== 'start') await record(key);
      }
    }
    const keys = job.keys ?? (job.model === 'E147' ? ['menu','down','menu'] :
        [first.version === '2.6' ? 'fn' : 'ok','right','ok']);
    if (job.mode === 'ui') {
      for (const key of keys) {
        if (machine.closed || (steps.at(-1).status !== 'passed' && !steps.at(-1).state)) break;
        await record(key);
      }
    }
  } finally { machine.close() }
  const result = {id:job.id,model:job.model,mode:job.mode,input:basename(job.image || ''),
    version:steps[0].version, hash:steps[0].hash, build:job.build, language:job.language, pin:PIN, ...acceptance(job,steps),steps};
  writeFileSync(resolve(folder,'trace.json'), JSON.stringify(result,null,2), {flag:'wx'});
  return result;
}

export function html(report, live=false) {
  const body = JSON.stringify({report,live,controls}).replaceAll('<','\\u003c');
  return readFileSync(new URL('./player.html', import.meta.url),'utf8').replace('/*REPORT*/null', () => body);
}
