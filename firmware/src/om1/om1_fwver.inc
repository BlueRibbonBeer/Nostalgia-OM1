/* Firmware Version screen badge ("Nostalgia-OM : <version>") for OM-1 (E143 v1.9). */

.section .hook_fv,"ax"
 jmp fv_add                        /* stock 0x611e95d1 (6 B): mov (20,sp),a0; mov a3,d0; movbu d0,(a0) */
 nop

.section .hook_str,"ax"
 jmp st_get                        /* stock 0x610dc099 (6 B): mov d0,d2; call str_lang,[],0 */
 nop

.section .om1_ext,"ax"
 .set FV_LMAX, 4
 .set FV_REC, 108
 .set FV_VAL, 456
 .set FV_VEND, 504

fv_add:
 mov mdr,d3
 mov (OM1_HOOK_HITS+28),d0
 inc d0
 mov d0,(OM1_HOOK_HITS+28)
 mov a3,d2
 exthu d2
 cmp 1,d2
 blt 9f
 cmp FV_LMAX,d2
 bge 9f
 mov (20,sp),a2                    /* block at viewer + 2460 */
 mov d2,d0
 mov 10,d1
 mul d1,d0
 mov FV_VEND - FV_VAL - 2,d1
 sub d0,d1
 mov fv_ver,a0
1:
 movhu (a0),d0
 cmp 0,d0
 beq 2f
 add -2,d1
 blt 9f
 add 2,a0
 bra 1b
2:
 mov d2,d0
 mov FV_REC,d1
 mul d1,d0
 add 4,d0
 add a2,d0
 mov (28,sp),a0
 mov fv_lbl,a1
 call fv_lab,[d2,a2,a3],20
 mov d2,d0
 mov 10,d1
 mul d1,d0
 add FV_VAL,d0
 add a2,d0
 mov d0,a0
 mov fv_ver,a1
3:
 movhu (a1),d0
 movhu d0,(a0)
 add 2,a0
 add 2,a1
 cmp 0,d0
 bne 3b
 inc d2
 mov d2,a3
9:
 mov d3,mdr
 mov (20,sp),a0                    /* displaced 6 bytes */
 mov a3,d0
 movbu d0,(a0)
 jmp fv_back

st_get:
 cmp ST_FWV,d0
 bne 1f
 mov fv_str,a0
 ret [d2],8
1:
 mov d0,d2                         /* displaced 6 bytes */
 call str_lang,[],0
 jmp str_back

 .balign 4
fv_lbl:
 .short 4, ST_FWV
 .long 0
 .balign 2
fv_str:
 .short 'N','o','s','t','a','l','g','i','a','-','O','M',0
 .include "fvver.inc"
 .balign 4
