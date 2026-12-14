import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchMessages, observeStartup } from './queues.mjs';
import { applicationProbe } from './boot.mjs';
import { readFirmware, loadCore } from './firmware.mjs';

test('match only a delivered reply with the right client, task and token',()=>{
  const client=0x221816d4, task=0x201816d4;
  const request={queue:0x22660ea5,task,bytes:16,words:[client,0xf0010000,49],send:true,at:20};
  const receive={...request,task:0x2064b062,send:false,at:30};
  const reply={queue:client,task,bytes:12,words:[0x1301,0xf0010000,0x600c1160],send:false,at:40};
  const events=[receive,request,{...reply,at:10},{...reply,task:0x40000002},
    {...reply,send:true},{...reply,queue:0x23459870},{...reply,words:[0,0xf0020000,0]}];
  const [open]=matchMessages(events);
  assert.equal(open.sentAt,20);
  assert.equal(open.acceptedAt,30);
  assert.equal(open.repliedAt,undefined);
  const [closed,next]=matchMessages([...events,reply,{...request,at:50}]);
  assert.equal(closed.repliedAt,40);
  assert.equal(closed.replyWord,'0x00001301');
  assert.equal(next.repliedAt,undefined);
});

test('queue observations leave USB startup, task and interrupt timing untouched', {
  skip:!process.env.EP1_STOCK || !process.env.OM3_EMU,
},async()=>{
  const input={...readFirmware(process.env.EP1_STOCK),core:await loadCore(),
    usb:'attached',batteryAdc:900,divResult:0,trace:true};
  const plain=await applicationProbe(input);
  const {ipc,...traced}=await observeStartup(applicationProbe,input);
  assert.deepEqual(traced,plain);
  assert.equal(ipc.truncated,false);
  assert.ok(ipc.requests.some(r=>r.queue==='0x22660ea5'&&r.command==='0x00000031'));
  assert.ok(ipc.requests.every(r=>r.sentAt<r.acceptedAt&&r.acceptedAt<r.repliedAt));
});
