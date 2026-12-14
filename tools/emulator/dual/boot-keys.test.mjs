import assert from 'node:assert/strict';
import test from 'node:test';
import { createSwitch } from './boot-keys.mjs';

function fixture(key) {
  const report = {guiQueue: {key, polls: 27}, interrupts: {65: 100}};
  const regs = new Map();
  const device = createSwitch(report, regs);
  return {device, regs, report};
}

test('OK waits for the GPIO mask and changes polarity for release', () => {
  const {device, regs, report} = fixture('ok');
  const port = 0x9ce004c8, mask = port + 12, status = port + 16;
  assert.equal(device.read(port, 1), 0x11);
  regs.set(mask, 16);
  assert.equal(device.interrupt(1), 0);
  report.guiQueue.polls++;
  regs.set(mask, 1);
  assert.equal(device.interrupt(2), 0);
  assert.equal(report.guiQueue.switch, undefined);
  regs.set(mask, 16);
  regs.set(status, 1);
  assert.equal(device.interrupt(3), 51);
  assert.equal(regs.get(status), 17);
  assert.equal(device.write(status, 16), 1);
  assert.equal(device.read(port, 0x11), 1);
  assert.equal(device.read(0x9980004c, 0), 900);
  report.interrupts[65] += 10;
  assert.equal(device.interrupt(4), 0);
  regs.set(mask, 1);
  regs.set(status, 0);
  assert.equal(device.interrupt(5), 51);
  assert.equal(regs.get(status), 1);
  assert.equal(device.read(port, 0), 16);
  assert.deepEqual(report.guiQueue.switch, {irq: 51, pressAt: 3, releaseAt: 5});
  regs.set(mask, 16);
  assert.equal(device.interrupt(6), 0);
});

test('Fn holds the ADC sample for ten timer ticks and releases without a second IRQ', () => {
  const {device, regs, report} = fixture('fn');
  const adc = 0x9980004c, mask = 0x9ce00640, status = mask + 4;
  report.guiQueue.polls++;
  assert.equal(device.interrupt(1), 0);
  assert.equal(device.read(adc, 0), 900);
  regs.set(mask, 1);
  assert.equal(device.interrupt(2), 58);
  assert.equal(device.write(status, 1), 0);
  assert.equal(device.read(adc, 900), 12);
  assert.equal(device.read(0x9ce004c8, 0), 16);
  report.interrupts[65] += 9;
  assert.equal(device.interrupt(3), 0);
  assert.equal(device.read(adc, 900), 12);
  report.interrupts[65]++;
  assert.equal(device.interrupt(4), 0);
  assert.equal(device.read(adc, 0), 900);
  assert.equal(device.interrupt(5), 0);
  assert.deepEqual(report.guiQueue.switch, {irq: 58, pressAt: 2, releaseAt: 4});
  assert.equal(device.read(0x99800044, 750), 750);
  assert.equal(device.write(mask, 16), 16);
});

test('late mode waits for the live event loop even when the GPIO and queue are ready', () => {
  const {device, regs, report} = fixture('fn');
  assert.equal(device.read(0x99c0005c, 42), 42);
  report.guiQueue.input = 'late';
  assert.equal(device.read(0x99c0005c, 42), 0x8000002a);
  report.guiQueue.polls = 8000;
  regs.set(0x9ce00640, 1);
  assert.equal(device.interrupt(24100), 0);
  assert.equal(report.guiQueue.switch, undefined);
  report.guiQueue.liveAt = 24300;
  assert.equal(device.interrupt(24301), 58);
  assert.equal(report.guiQueue.switch.pressAt, 24301);
});

test('menu ladder keys wait for the picker and each previous release', () => {
  const {device,regs,report} = fixture('fn');
  const gui = report.guiQueue;
  Object.assign(gui, {polls:28, menuKeys:['right','left'], menuSwitches:[], menuEvents:[]});
  regs.set(0x9ce00640,1);
  assert.equal(device.interrupt(1),58);
  report.interrupts[65] += 10;
  assert.equal(device.interrupt(2),0);
  assert.equal(device.interrupt(3),0);
  gui.pictureMode = {open:true};
  assert.equal(device.interrupt(4),58);
  assert.equal(device.read(0x9980004c,0),355);
  report.interrupts[65] += 10;
  assert.equal(device.interrupt(5),0);
  assert.equal(device.read(0x9980004c,0),900);
  gui.menuEvents.push({menuLoop:'0x6f3911bd'}, {received:12});
  assert.equal(device.interrupt(6),0);
  gui.menuEvents[1].menuLoop = '0x6f3911bd';
  assert.equal(device.interrupt(7),58);
  assert.equal(device.read(0x9980004c,0),450);
  assert.deepEqual(gui.menuSwitches.map(e=>e.key),['right','left']);
  assert.deepEqual(gui.switch,{irq:58,pressAt:1,releaseAt:2});
});
