// Panasonic 13250-040E, MN1030/MN103S Instruction Manual, DIV, p. 54
// https://www.bitsavers.org/components/panasonic/panaXseries/13250-040E_MN1030_MN103S_Series_Instruction_Manual.pdf#page=68
// Zero division sets V. The remaining flags, quotient and remainder are
// undefined. The pinned OM-Emu core conservatively raises Fault(6) here.
// Keeping D0 and MDR at zero is one experiment. The other values probe the
// sensitivity of the startup path to that choice. None is a hardware reading.
export const DIV_VALUES = Object.freeze([0, -1, 128]);

const PC_DIV = 0x6f207817;

// Call only after RUN_FAULT during a verified E068 application boot. Leave
// strict runs and every other fault untouched. The core already counted the
// instruction. Resume at its successor without touching guest memory or SP.
export function resumeDiv({cpu,mem}, value) {
  if (!DIV_VALUES.includes(value)) return;
  const {R,S,PC,D0,MDR,FAULT,V,C,N,Z} = cpu;
  if (R[PC] !== PC_DIV || S.fault?.code !== 6 || S.fault.addr !== PC_DIV ||
      R[FAULT] !== 6 || R[D0] !== 0 || R[D0+1] !== 0 || R[MDR] !== 0 ||
      mem.ld8(PC_DIV) !== 0xf2 || mem.ld8(PC_DIV+1) !== 0x64) return;

  cpu.pswFlags(V,V,C|N|Z);
  R[D0] = R[MDR] = value;
  R[FAULT] = 0;
  S.fault = null;
  R[PC] += 2;
  return {
    pc:'0x6f207817', instruction:S.insns, operation:'div d1,d0', dividend:0, divisor:0,
    overflow:true, undefinedFlags:['C','N','Z'], assumedQuotient:value, assumedRemainder:value,
  };
}
