// E068 RTOS evidence, collected at the original send/receive wrappers.
// A task can sleep across a call, and a receiver can return before the
// sender resumes. Pair by task, order requests by entry, and count replies
// only on the client's successful receive, never on a matching GUI poll.
const SEND = 0x6f1a04c5, SENT = 0x6f1a04cd;
const RECEIVE = 0x6f1a04ba, RECEIVED = 0x6f1a04c2;
const GUI = 0x221816d4, BOOT = 0x23459870;
const hooks = [SEND,SENT,RECEIVE,RECEIVED];
const hex = value => '0x'+(value>>>0).toString(16).padStart(8,'0');
const dram = p => !(p&3) && ((p>>>28)===6 || (p>>>28)===10) && (p&0xfffffff) <= 0xffffff0;

export function matchMessages(events) {
  const requests = [];
  for (const event of [...events].sort((a,b)=>a.at-b.at)) {
    const {queue,task,at,bytes,send,words:[client,token,command]}=event;
    if (bytes===16) {
      // GUI boot commands, the startup coordinator and its nested operation.
      // Exclude unrelated clients of the shared synchronous response queue.
      if (!(client===GUI && token>>>24===0xf0 || client===BOOT ||
          client===0x40000014 && queue===0x233a08b8)) continue;
      if(send){
        requests.push({queue:hex(queue),client:hex(client),task:hex(task),token:hex(token),
          command:hex(command),sentAt:at});
      }else{
        const r=requests.find(r=>!r.acceptedAt && r.queue===hex(queue) &&
          r.client===hex(client)&&r.token===hex(token)&&r.command===hex(command));
        if(r){r.acceptedAt=at;r.receiver=hex(task)}
      }
    }else if(!send && bytes===12){
      const r=requests.find(r=>r.acceptedAt && !r.repliedAt &&
        r.client===hex(queue) && r.task===hex(task) && r.token===hex(token));
      if(r){r.repliedAt=at;r.replyWord=hex(client)}
    }
  }
  return requests;
}

export async function observeStartup(run, input) {
  const {core}=input;
  const {cpu:{S,R,A0},mem,it}=core;
  const pending=new Map(), events=[];
  const word=addr=>mem.ld32(addr)>>>0;
  const read=p=>[word(p),word(p+4),word(p+8)];
  const maxEvents=4096;
  function probe(pc) {
    if(!hooks.includes(pc)||events.length>=maxEvents)return;
    const t=word(0x60028e70);
    if(!dram(t))return;
    const task=word(t);
    if(pc===SEND||pc===RECEIVE){
      const a=R[A0]>>>0;
      pending.delete(task);
      if(!dram(a))return;
      const buffer=word(a), bytes=word(a+4), send=pc===SEND;
      if(!dram(buffer)||!([12,16].includes(bytes)))return;
      if(send&&bytes!==16)return;
      pending.set(task,{task,queue:R[0]>>>0,send,bytes,buffer,
        at:S.insns,words:send?read(buffer):undefined});
    }else{
      const e=pending.get(task);
      pending.delete(task);
      if(!e||e.send!==(pc===SENT)||R[0]!==e.bytes)return;
      if(!e.send){e.at=S.insns;e.words=read(e.buffer)}
      events.push(e);
    }
  }
  // Compose with the existing probe callback. The real interpreter retains
  // all breakpoints and receives its usual reset when the session closes.
  const observed={...it,setProbes(list,fn){
    if(!fn)return it.setProbes(list,fn);
    return it.setProbes([...list,...hooks],pc=>{probe(pc);fn(pc)});
  }};
  const result=await run({...input,core:{...core,it:observed}});
  result.ipc={requests:matchMessages(events),truncated:events.length===maxEvents};
  return result;
}
