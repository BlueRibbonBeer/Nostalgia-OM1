#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { availableParallelism } from 'node:os';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { PIN } from './firmware.mjs';
import { buildTargets } from './build.mjs';
import { html, matrix, runJob, verdict } from './lab.mjs';
import { serve } from './server.mjs';

const help = `Nostalgia-OM / OM-Emu (Node 24+)
  node tools/emulator/dual/run.mjs [--model E068|E147|all] [--mode boot|app|ui|exif|all]
    [--ep1 FILE ...] [--main FILE] [--card FILE.omsd] [--looks DIR] [--keys fn,right,ok]
    [--build | --build-only] [--v26-recipe RECIPE.json]
    [--language zh-CN|zh-TW|en|ja]  (E068 menu and application only)
    [--scenario start|splash|camera|key|fn174|film|right|confirm|pc|reset|assisted|low|scpu]  (with --mode app)
    [--limit INSTRUCTIONS] [--timeout MS] [--trace] [--out PARENT] [--serve] [--port PORT]

Defaults: OM3_EMU from research/setup.sh, OM3_MAIN, EP1_BIN or EP1_STOCK, EP1_V21 and EP1_V26.
Use --ep1 once per image. --looks points at the virtual card's LOOKS directory.
--build runs firmware/build.py for each selected target using OM3_TOOLCHAIN, OM3_STOCK
and EP1_V26 (or EP1_STOCK with --v26-recipe). --build-only skips emulation.
E147 uses its Player and display checks. Boot, application startup and EXIF only apply to E068.
Exit 0: selected checks passed, 1: failed, 2: blocked or incomplete.`;

function integer(value, name, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) throw Error('Invalid --' + name);
  return parsed;
}

async function main() {
  const str = {type:'string'}, flag = {type:'boolean'};
  const {values:v} = parseArgs({ options: {
    model:str, mode:str, scenario:str, ep1:{type:'string',multiple:true}, main:str, card:str, keys:str,
    looks:str, limit:str, trace:flag, timeout:str, out:str, serve:flag, port:str, help:flag,
    build:flag, 'v26-recipe':str, 'build-only':flag, language:str,
  }});
  if (v.help) {console.log(help); return}
  const model = v.model ?? 'all', mode = v.mode ?? 'all';
  if (!['all','E068','E147'].includes(model) || !['all','ui','boot','app','exif'].includes(mode)) throw Error(help);
  const port = integer(v.port,'port',65535) ?? 0;
  if (v.port && !v.serve) throw Error('--port requires --serve');
  const building = v.build || v['build-only'];
  if (v.language!==undefined && (!['zh-CN','zh-TW','en','ja'].includes(v.language) ||
      model==='E147' || !['app','ui','all'].includes(mode) || v['build-only']))
    throw Error('--language applies to E068 app or ui. Choose zh-CN, zh-TW, en or ja.');
  if (v['v26-recipe'] && (!building || model==='E147')) throw Error('--v26-recipe requires an E068 build');
  if (v.build && v['build-only']) throw Error('Choose --build or --build-only');
  if (v['build-only'] && v.serve) throw Error('--build-only does not launch a server');
  if (building && (v.main || v.ep1?.length>1 || (v.ep1 && model==='E147')))
    throw Error('Builds use OM3_STOCK and a single E068 base. Omit --main to build from source.');
  const env = process.env;
  const images = building ? [v.ep1?.[0] ?? (v['v26-recipe'] ? env.EP1_STOCK : env.EP1_V26) ?? env.EP1_BIN] :
    v.ep1 ?? (env.EP1_BIN ? [env.EP1_BIN] : [env.EP1_STOCK,env.EP1_V21,env.EP1_V26].filter(Boolean));
  const jobs = matrix({model,mode,scenario:v.scenario,images, main:v.main || env.OM3_MAIN, card:v.card,
    looksDir:v.looks, keys:v.keys?.split(','), limit:integer(v.limit,'limit',1e9),
    trace:v.trace, timeout:integer(v.timeout,'timeout',3600000)});
  const parent = resolve(v.out || 'out-local/dual/runs');
  mkdirSync(parent, {recursive:true});
  const dir = mkdtempSync(join(parent,'run-'));
  console.log('Output:',dir);
  if (building) {
    buildTargets(jobs,dir,{recipe:v['v26-recipe']});
    if (v['build-only']) return;
  }
  for (const job of jobs) {
    if (job.model==='E068' && ['app','ui'].includes(job.mode))
      job.language=v.language ?? (job.build?.chineseMenus ? 'zh-CN' : undefined);
  }
  // App probes and Player startup dominate launch time. Keep the public
  // report in matrix order even when independent workers finish out of order.
  const records = new Array(jobs.length);
  const weight = job => Number(job.model === 'E147' || job.mode === 'app');
  const queue = jobs.map((job,index)=>({job,index})).sort((a,b)=>weight(b.job)-weight(a.job));
  const parallel = Math.max(1,Math.min(4,jobs.length,availableParallelism(),
    Math.floor(process.availableMemory() / 1073741824)));
  async function consume() {
    while (queue.length) {
      const {job,index} = queue.shift();
      const record = await runJob(job,dir);
      records[index] = record;
      console.log(record.id, record.version ?? '?', record.status, record.reason);
    }
  }
  await Promise.all(Array.from({length:parallel},consume));
  const report = {schema:1, pin:PIN, status:verdict(records), records};
  writeFileSync(join(dir,'report.json'), JSON.stringify(report,null,2), {flag:'wx'});
  writeFileSync(join(dir,'index.html'), html(report), {flag:'wx'});
  process.exitCode = {passed:0,failed:1,blocked:2}[report.status];
  if (v.serve) {
    const server = await serve(report,jobs,dir,port);
    console.log('Nostalgia-OM  http://127.0.0.1:' + server.address().port + '/');
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => {
      server.close();
      server.closeAllConnections();
    });
  }
}
main().catch(error => {console.error(error.message); process.exitCode = 1});
