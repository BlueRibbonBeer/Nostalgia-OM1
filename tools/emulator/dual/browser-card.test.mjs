import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {buildEp1} from '../../../firmware/ep1.mjs';
import {browserOmCard,omCardLimits,maxInputBytes} from './card.mjs';
import {sha256} from './firmware.mjs';
import {serve} from './server.mjs';
import {matrix,html} from './lab.mjs';

const {EP1_V26:stock,OM3_EMU,OM3_TOOLCHAIN}=process.env;
const slots='20 02 02 15 04 06';
const b64=s=>Buffer.from(s).toString('base64');
// Standard roll 15 uses the OM3P profile without a physical Y33 file.
const bank=()=>Object.fromEntries(Object.keys(omCardLimits).filter(k=>k!=='P14.Y33').map(name=>[
  name,name==='SLOTS.TXT'?b64(slots+'\r\n'):readFileSync(new URL('../../../card/standard/'+name,import.meta.url)).toString('base64'),
]));

test('fixed OM card sizes, exact Base64 and six 1-based roll numbers',()=>{
  assert.equal(browserOmCard(undefined),undefined);
  assert.equal(browserOmCard({}),undefined);
  assert.equal(Object.keys(omCardLimits).length,23);
  for(const ending of ['','\n','\r\n']) {
    const data=browserOmCard({'SLOTS.TXT':b64(slots+ending)});
    assert.equal(data['SLOTS.TXT'].toString(),slots+ending);
  }
  for(const s of ['00 01 02 03 04 05','01 02 03 04 05 21','1 02 03 04 05 06',slots+'\r',slots+'\n\n'])
    assert.throws(()=>browserOmCard({'SLOTS.TXT':b64(s)}));
  for(const name of ['../LOOKS.BIN','CURVES.BIN','P00.PHF','P20.Y33','constructor','__proto__'])
    assert.throws(()=>browserOmCard({[name]:b64('x')}));
  for(const value of [null,[],false,{'LOOKS.BIN':''},{'P19.Y33':'AA=='+' '},{'LOOKS.BIN':'AB=='}])
    assert.throws(()=>browserOmCard(value));
  const omCard={};
  for(const [name,size] of Object.entries(omCardLimits)) {
    assert.throws(()=>browserOmCard({[name]:b64(Buffer.alloc(size+1))}));
    omCard[name]=name==='SLOTS.TXT'?b64(slots+'\r\n'):b64(Buffer.alloc(size));
  }
  assert.equal(Object.keys(browserOmCard(omCard)).length,23);
  const full={slots:Array(6).fill(b64(Buffer.alloc(1024))),luma:b64(Buffer.alloc(76800)),omCard};
  assert.ok(JSON.stringify(full).length<=maxInputBytes);
});

test('player ignores unneeded files, honors manual mapping and clears the virtual card',async()=>{
  // Exercise the shipped script with an in-memory document and File objects.
  const controls=new Map();
  const element=()=>({value:'',dataset:{},append(){},setAttribute(){},replaceChildren(){},setCustomValidity(){}});
  const node=id=>{
    if(!controls.has(id))controls.set(id,element());
    return controls.get(id);
  };
  const document={createElement:element,getElementById:node,querySelectorAll:()=>[],addEventListener(){}};
  const status='blocked';
  const record={id:'E068-1-ui',mode:'ui',model:'E068',build:{version:'test',omCard:true,
    changedBlocks:[0],package_sha256:'a'.repeat(64)},version:'2.6',status,steps:[{status}]};
  const source=html({pin:'a',omCardLimits,status,records:[record]},true).match(/<script>([\s\S]+)<\/script>/)[1];
  const body=runInNewContext(source+'\ncardBody',{document,location:{hash:''},btoa,atob});
  assert.equal(node('omImport').hidden,false);
  assert.equal(await body(),undefined);
  const files=node('omFiles');
  files.files=[new File(['x'],'CURVES.BIN'),new File(['x'],'P00.PHF'),new File([],'LOOKS.BIN')];
  files.onchange({target:files});
  assert.equal(await body(),undefined);
  files.files=[new File(['bank'],'looks.bin'),new File(['y33'],'P19.Y33'),new File(['x'],'P20.Y33')];
  files.onchange({target:files});
  files.files=[new File([slots+'\n'],'slots.txt')];
  files.onchange({target:files});
  assert.deepEqual(JSON.parse(await body()),{omCard:{
    'LOOKS.BIN':b64('bank'),'P19.Y33':b64('y33'),'SLOTS.TXT':b64(slots+'\n'),
  }});
  files.files=[new File(['physical'],'PHYS.BIN')];
  files.onchange({target:files});
  assert.equal(JSON.parse(await body()).omCard['PHYS.BIN'],b64('physical'));
  files.files=[new File(['replacement'],'LOOKS.BIN'),new File(['new'],'P00.Y33')];
  files.onchange({target:files});
  assert.deepEqual(JSON.parse(await body()),{omCard:{
    'LOOKS.BIN':b64('replacement'),'P00.Y33':b64('new'),
  }});
  node('rolls').value='01 02 03 04 05 06';
  assert.equal(JSON.parse(await body()).omCard['SLOTS.TXT'],b64(node('rolls').value));
  node('rolls').value='21 20';
  await assert.rejects(body(),/卷号/);
  node('clear').onclick();
  assert.equal(await body(),undefined);
});

test('local HTTP session loads OM3MOD into E068, replays Fn, and drops the card on restart',{
  skip:!stock||!OM3_EMU||!OM3_TOOLCHAIN,
},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'e068-browser-card-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const patches=join(dir,'patches.json');
  const config=JSON.stringify({base:'2.6',omCard:true,filmBox:true,softPeaking:true,ops:[]});
  writeFileSync(patches,config);
  const {image,proof,build}=await buildEp1({stock,patches,out:join(dir,'image'),version:'test',sourceHash:sha256(config)});
  const [base]=matrix({model:'E068',mode:'ui',images:[image]});
  const job={...base,proof,build};
  const app=await serve({pin:'test',records:[{id:job.id,version:'2.6',steps:[]}]},[job],dir,0);
  t.after(()=>app.close());
  const origin='http://127.0.0.1:'+app.address().port;
  const post=(key,input)=>fetch(origin+'/step/'+job.id+'/'+key,{
    method:'POST',headers:{Origin:origin,'x-om-lab':'1'},body:input&&JSON.stringify(input),
  });
  const step=async(key,input)=>{
    const response=await post(key,input);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.partial?.status,'passed',data.reason);
    return data;
  };
  assert.equal((await post('start',{omCard:{'P20.Y33':b64('a')}})).status,400);
  const omCard=bank(),luma=Buffer.alloc(76800,127);
  const first=await step('start',{omCard,luma:b64(luma)});
  assert.equal(first.omFiles.length,22);
  assert.equal(first.inputLuma,sha256(luma));
  assert.deepEqual(first.sd.map(s=>s.roll),[20,2,2,15,4,6]);
  assert.ok(first.sd.every(s=>s.loaded));
  assert.equal(first.sd[0].name,'Natura 1600');
  assert.equal(first.tone.slots[0].origin,'SD');
  assert.equal(first.tone.slots[0].name,first.sd[0].name);
  const menu=await step('fn');
  assert.equal(menu.lcd.name,first.sd[0].name);
  assert.match(menu.frame.src,/^data:image\/png;base64,/);
  assert.deepEqual(menu.omFiles,first.omFiles);
  const reset=await step('start');
  assert.equal(reset.omFiles,undefined);
  assert.ok(reset.sd.every(s=>!s.loaded));
  assert.ok(reset.tone.slots.every(s=>s.origin==='ROM'));
});
