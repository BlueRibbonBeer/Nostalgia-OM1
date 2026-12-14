import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationProbe, boot } from './boot.mjs';
import { DIV_VALUES, resumeDiv } from './div.mjs';
import { loadCore, readFirmware, sha256 } from './firmware.mjs';

test('DIV experiment is opt-in and incompatible with early calibration', async () => {
  for (const divResult of [1, false, null, '0', NaN]) {
    assert.equal(resumeDiv({}, divResult), undefined);
    assert.match((await applicationProbe({divResult})).reason, /DIV/);
  }
  assert.equal(resumeDiv({}), undefined);
  assert.match((await applicationProbe({calibration:'firmware', divResult:0})).reason, /DIV/);
  assert.match((await boot({divResult:0})).reason, /DIV/);
});

// Use the real interpreter fault and flag implementation, including its
// separate mask for undefined flags. No copied firmware fixture is needed.
const {OM3_EMU, EP1_STOCK, EP1_V21, EP1_V26} = process.env;
const anyImage = EP1_STOCK || EP1_V21 || EP1_V26;
test('E068 DIV handles only the verified 0/0 and advances one instruction',
  {skip:!OM3_EMU || !anyImage}, async () => {
    const core = await loadCore();
    const strict = await applicationProbe({...readFirmware(anyImage), core});
    assert.equal(strict.status,'blocked');
    assert.equal(strict.pc,'0x6f207817');
    assert.equal(strict.division,undefined);
    // The two PRM inputs to record 22 do exist by this point. The guest's
    // builder at 0x6f20809c would multiply each pair and shift by eight.
    // Observe that the destination is still empty before and after resume.
    const {ld16,ld32} = core.mem;
    const record = () => Array.from({length:4},(_,i)=>ld16(0x601f7118+8*22+2*i));
    const [a,b] = [0,2].map(k=>ld32(0x60192118+8*(ld16(0x6f30487a+4*22+k)>>>4)));
    assert.deepEqual(record(),[0,0,0,0]);
    assert.deepEqual([0,2,4,6].map(k=>ld16(a+k)*ld16(b+k)>>>8),[177,195,128,128]);
    const {R,S,PC,D0,MDR,PSW,FAULT,UNDEF,C,V,N,Z} = core.cpu;
    const initial = R.slice(), fault = S.fault;
    for (const index of [PC,FAULT,D0,D0+1,MDR]) {
      R[index]++;
      const before = R.slice();
      assert.equal(resumeDiv(core,0),undefined);
      assert.deepEqual(R,before);
      assert.equal(S.fault,fault);
      R.set(initial);
    }
    assert.equal(resumeDiv({...core,mem:{ld8:()=>0}},0),undefined);
    const report = resumeDiv(core,-1);
    assert.equal(report.instruction,strict.instructions);
    assert.equal(S.insns,strict.instructions);
    assert.equal(S.fault,null);
    const expected = initial.slice();
    expected[FAULT] = 0;
    expected[PC] += 2;
    expected[D0] = expected[MDR] = -1;
    expected[PSW] |= V;
    expected[UNDEF] = (expected[UNDEF] & ~V) | C | N | Z;
    assert.deepEqual(R,expected);
    assert.deepEqual(record(),[0,0,0,0]);
    assert.equal(resumeDiv(core,0),undefined);
  });

for (const [version,path] of [['1.4',EP1_STOCK],['2.1',EP1_V21],['2.6',EP1_V26]]) {
  test(version+' DIV alternatives reach the same display without early calibration',
    {skip:!OM3_EMU || !path}, async () => {
      const core = await loadCore();
      const fw = readFirmware(path);
      assert.equal(fw.version,version);
      const images = new Set();
      for (const divResult of DIV_VALUES) {
        const run = await applicationProbe({...fw,core,divResult});
        assert.equal(run.status,'blocked');
        assert.equal(run.calibration.applied,false);
        assert.equal(run.division.pc,'0x6f207817');
        assert.equal(run.division.assumedQuotient,divResult);
        assert.equal(run.division.assumedRemainder,divResult);
        assert.ok(run.division.instruction < run.instructions);
        assert.equal(run.guiQueue.events.length,2);
        assert.ok(run.guiQueue.events.every(e=>e.sent === 12 && e.received === 12));
        assert.ok(run.display.glyphs > 0,run.reason);
        images.add(sha256(run.overlay.rgba));
      }
      assert.equal(images.size,1);
    });
}
