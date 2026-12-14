// E068 switch fixture. GPIO descriptors at 0x6f32ac04 and 0x6f32ac74
// supply the port and interrupt number. The guest's ISR at 0x6f29c7bd
// acknowledges pending bits and calls the installed switch/ADC callback.
const OK = {port: 0x9ce004c8, irq: 51};
const LADDER = {port: 0x9ce00634, irq: 58};
const ADC = 0x9980004c;
const HOLD_TICKS = 10;
// Thresholds at 0x6f2dc494 and codes at 0x6f2dc40c. The guest maps
// [0,33) to Fn, [314,401) to Right, and [401,500) to Left.
const samples = {fn:12, info:60, right:355, left:450};

// Only drive electrical inputs. The guest handles debouncing, key codes,
// queue delivery and deciding whether the UI can use the key during boot.
export function createSwitch(report, regs) {
  const gui = report.guiQueue;
  let down = false, releaseTick = 0, name, active;
  return {
    read(a, v) {
      // 0x6f2984cb samples bit 31 into bit 1 of the first switch group.
      // Table entry 0x6f2dc300 assigns active-low key 0x100. A held
      // switch makes the live loop post 0x02000100 and dismiss the menu.
      if (a === 0x99c0005c && gui.input === 'late') return (v | 0x80000000) >>> 0;
      if (a === OK.port) return down && name === 'ok' ? v & ~0x10 : v | 0x10;
      // 900 is beyond the last threshold (745), the idle ladder value.
      if (a === ADC) return down && name !== 'ok' ? samples[name] : 900;
      return v;
    },
    write(a, v) {
      if (a === OK.port + 16 || a === LADDER.port + 16) return (regs.get(a) ?? 0) & ~v;
      return v;
    },
    interrupt(insns) {
      if (gui.polls < 28) return 0;
      // The camera can read and discard keys during startup. This option
      // waits for the guest's live event loop at 0x6f3ba22a instead.
      if (gui.input === 'late' && gui.liveAt === undefined) return 0;
      if (!down) {
        if (gui.zoom) {
          // Leave time for the physical key release and view change.
          const {keys,switches}=gui.zoom;
          if (switches.length && insns-switches.at(-1).pressAt<6_500_000) return 0;
          name=keys[switches.length];
        } else if (!gui.switch) name = gui.key;
        else {
          // Wait until the firmware actually enters Picture Mode and
          // consumes the previous release before starting another key.
          if (!gui.pictureMode?.open) return 0;
          const i = gui.menuSwitches.length;
          if (i && !gui.menuEvents[2*i - 1]?.menuLoop) return 0;
          name = gui.menuKeys[i];
        }
      }
      if (name !== 'ok' && !Object.hasOwn(samples, name)) return 0;
      const key = name === 'ok' ? OK : LADDER;
      const tick = report.interrupts[65];
      if (down && tick < releaseTick) return 0;

      // Each ADC key needs only an initial interrupt. Firmware samples the held
      // ladder periodically and detects its return to idle on its own.
      const edge = key === OK ? (down ? 1 : 16) : (down ? 0 : 1);
      if (edge && !(regs.get(key.port + 12) & edge)) return 0;
      down = !down;
      if (down) {
        active = {irq: key.irq, pressAt: insns};
        if (gui.zoom) {
          active.key=name;
          gui.zoom.switches.push(active);
        } else if (!gui.switch) gui.switch = active;
        else {
          active.key = name;
          if (key === LADDER) active.adc = samples[name];
          gui.menuSwitches.push(active);
        }
        releaseTick = tick + HOLD_TICKS;
      } else active.releaseAt = insns;
      if (!edge) return 0;
      const status = key.port + 16;
      regs.set(status, (regs.get(status) ?? 0) | edge);
      return key.irq;
    },
  };
}
