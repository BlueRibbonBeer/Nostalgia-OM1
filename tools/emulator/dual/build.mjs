// The preview uses the same build command and artifacts as the developer CLI.
// Only paths from the command line and local environment enter the build.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const builder = fileURLToPath(new URL('../../../firmware/build.py',import.meta.url));

function compile(model,stock,out,recipe,env) {
  const ep = model==='E068';
  // Keep the E147 preview aligned with tools/release-build.sh. In particular
  // the experimental Sunlit table does not fit alongside the current HUD.
  const options = ep ? (recipe ? ['--v26-recipe',recipe] : []) :
    ['--without-sunlit','--is-center-shift-test','--a53-bench'];
  let command = [env.PYTHON || 'python3',builder,'--model',model,'--stock',stock,
    '--toolchain',env.OM3_TOOLCHAIN,'--out',out,...options];
  mkdirSync(dirname(out),{recursive:true});
  if (!ep && env.OM3_BUILD_IMAGE) {
    // The local Ubuntu 24 image supplies the same font metrics as the release.
    const bind = (src,dst) => ['--mount','type=bind,src='+resolve(src)+',dst='+dst+',readonly'];
    command = ['docker','run','--rm','--pull=never','--network','none',
      ...bind(resolve(dirname(builder),'..'),'/repo'),...bind(env.OM3_TOOLCHAIN,'/tc'),
      ...bind(stock,'/stock.bin'),'--mount','type=bind,src='+dirname(out)+',dst=/out',
      '-w','/repo',env.OM3_BUILD_IMAGE,'python3','-B','firmware/build.py','--model',model,
      '--stock','/stock.bin','--toolchain','/tc','--out','/out/'+model,...options];
  }
  const r = spawnSync(command[0],command.slice(1),{env,encoding:'utf8',maxBuffer:8<<20});
  if (r.error) throw r.error;
  const log = join(dirname(out),model+'.log');
  writeFileSync(log,r.stdout+r.stderr,{flag:'wx'});
  if (r.status!==0) throw Error(model+' build failed ('+log+')\n'+(r.stderr||r.stdout).slice(-800));
}

export function buildTargets(jobs,dir,{recipe,env=process.env}={}) {
  if (!env.OM3_TOOLCHAIN) throw Error('Set OM3_TOOLCHAIN to the MN10300 binutils build directory');
  const targets = new Map();
  for (const job of jobs) {
    const stock = job.model==='E068' ? job.image : env.OM3_STOCK;
    if (!stock) throw Error(job.model==='E147' ? 'Provide OM3_STOCK for the OM-3 build' :
      recipe ? 'Provide EP1_STOCK or --ep1 for the E-P1 1.4 input' : 'Provide EP1_V26 or --ep1 for the E-P1 2.6 input');
    if (targets.has(job.model) && targets.get(job.model)!==stock)
      throw Error('Use a single base image per Nostalgia-OM build target');
    targets.set(job.model,stock);
  }
  for (const [model,stock] of targets) {
    const out = resolve(dir,'build',model);
    const ep = model==='E068';
    console.log('Building Nostalgia-OM',model);
    compile(model,stock,out,recipe,env);
    const meta = JSON.parse(readFileSync(join(out,'build.json'),'utf8'));
    const {version,source_sha256,package_sha256,baseHash,base,patches,changedBlocks} = meta;
    if (meta.model!==model || !version || !source_sha256 || !package_sha256)
      throw Error('Unexpected build.json for '+model);
    // The browser receives metadata only. The worker replays the E068 edits
    // against the verified base before it can use the 2.6 address map.
    const image = join(out,ep?'E068-development.bin':'main.bin');
    const build = {model,version,source_sha256,package_sha256};
    if (ep) Object.assign(build,{base,patches,changedBlocks,chineseMenus:!!meta.chineseMenus,
      filmBox:!!meta.filmBox,focusZoom:!!meta.focusZoom,softPeaking:!!meta.softPeaking,omCard:!!meta.omCard});
    const proof = ep ? {
      baseFile:recipe ? join(out,'base-2.6.bin') : resolve(stock),
      baseHash,ops:meta.ops,outputHash:package_sha256,
    } : undefined;
    for (const job of jobs) if (job.model===model) Object.assign(job,{image,build,proof});
    console.log(model,version,out,package_sha256);
  }
}
