// Every application scenario starts with fresh guest memory at the OE0
// entry point. The controls retain the earlier high/low power observations.
const detached = {batteryAdc:900,usb:'detached',keyInput:'gpio'};
const camera = {...detached,divResult:0,limit:38_000_000};
const key = {...camera,keyInput:'late',limit:40_500_000};
const fn174 = {...key,fnAssignment:174};
export const menuControls = ['left','right','ok'];
export const menuLimit = 16;

export function physicalMenu(keys) {
  if (!Array.isArray(keys) || keys.length > menuLimit || keys.some((k,i) =>
      !menuControls.includes(k) || (k === 'ok' && i !== keys.length-1)))
    throw Error('Invalid physical menu inputs');
  return {...fn174, menuKeys:keys.slice(), limit:fn174.limit + keys.length*3_000_000};
}
export const scenarios = {
  start:    {...detached},
  splash:   {...camera,limit:23_800_000},
  camera,
  key,
  fn174,
  film:     physicalMenu(['left','left']),
  right:    {...fn174,menuKeys:['right']},
  confirm:  {...fn174,menuKeys:['right','ok'],limit:49_000_000},
  zoom:     {...key,zoom:{assign:true,ratio:7,keys:['left']},limit:42_000_000},
  zoom10:   {...key,zoom:{assign:true,ratio:10,keys:['left']},limit:42_000_000},
  zoomExit: {...key,zoom:{assign:true,ratio:7,keys:['left','right','left','ok']},limit:58_000_000},
  pc:       {batteryAdc:900,usb:'attached',divResult:0},
  reset:    {batteryAdc:900,usb:'reset',divResult:0},
  assisted: {batteryAdc:900,usb:'attached',calibration:'firmware'},
  low:      {batteryAdc:0,usb:'attached',calibration:'firmware'},
  scpu:     {...camera,scpu:'tx'},
};
