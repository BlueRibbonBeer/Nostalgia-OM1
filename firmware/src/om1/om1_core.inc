/* Core runtime state, CRC-32, file I/O wrappers, card loaders & shutter hook
 * for OM SYSTEM OM-1 (E143 v1.9). */

.section .hook_shutter,"ax"
 jmp pr_hook                         /* stock 0x6040b3cb (5 B): call trig,[d2,d3,a2,a3],36 */

.section .fb_runtime,"ax"
 .balign 4
om1_state_block:
om1_cur_slot:    .long 1             /* +0  active roll 1..20 */
fb_slot:         .long 0             /* +4  0=Film Box closed, 1..20=open */
fb_off:          .long 0             /* +8  0=filter ON, nonzero=filter OFF */
a53_date_on:     .long 0             /* +12 0=date back OFF, 1=ON */
fb_open_gui:     .long 0             /* +16 GUI when opened */
fb_release:      .long 0             /* +20 swallow release edge of open key */
fb_ok_start:     .long 0             /* +24 OK hold timestamp (USCLK) */
fb_ok_held:      .long 0             /* +28 1 if OK held > 1.5s already fired */
fb_direction:    .long 1             /* +32 +1 or -1 last scroll step */
fb_date_held:    .long 0             /* +36 debounce for INFO key */
om1_card_loaded: .long 0             /* +40 1 once om1_load_card attempted */
om1_looks_ok:    .long 0             /* +44 1 if LOOKS.BIN valid */
om1_bundles_ok:  .long 0             /* +48 1 if BUNDLES.BIN valid */
om1_curves_ok:   .long 0             /* +52 1 if CURVES.BIN valid */
om1_phys_ok:     .long 0             /* +56 1 if PHYS.BIN valid */
om1_a53_ready:   .long 0             /* +60 1 if PHYS.BIN + A53BENCH.DAT present */
om1_y33_slot:    .long -1            /* +64 0..19 loaded P{jj}.Y33, or -1 */
om1_ph_scanned:  .long 0             /* +68 1 once quick scan completed */
om1_ph_scanning: .long 0             /* +72 lock guard */
om1_lg_tid:      .long 0             /* +76 worker task id (0=none, -1=failed) */
 .set OM1_CUR_SLOT,    om1_state_block+0x40000000
 .set FB_SLOT,         OM1_CUR_SLOT+4
 .set FB_OFF,          OM1_CUR_SLOT+8
 .set A53_DATE_ON,     OM1_CUR_SLOT+12
 .set FB_OPEN_GUI,     OM1_CUR_SLOT+16
 .set FB_RELEASE,      OM1_CUR_SLOT+20
 .set FB_OK_START,     OM1_CUR_SLOT+24
 .set FB_OK_HELD,      OM1_CUR_SLOT+28
 .set FB_DIRECTION,    OM1_CUR_SLOT+32
 .set FB_DATE_HELD,    OM1_CUR_SLOT+36
 .set OM1_CARD_LOADED, OM1_CUR_SLOT+40
 .set OM1_LOOKS_OK,    OM1_CUR_SLOT+44
 .set OM1_BUNDLES_OK,  OM1_CUR_SLOT+48
 .set OM1_CURVES_OK,   OM1_CUR_SLOT+52
 .set OM1_PHYS_OK,     OM1_CUR_SLOT+56
 .set OM1_A53_READY,   OM1_CUR_SLOT+60
 .set OM1_Y33_SLOT,    OM1_CUR_SLOT+64
 .set OM1_PH_SCANNED,  OM1_CUR_SLOT+68
 .set OM1_PH_SCANNING, OM1_CUR_SLOT+72
 .set OM1_LG_TID,      OM1_CUR_SLOT+76

ph_has_phf: .space 20
 .set PH_HAS_PHF, ph_has_phf+0x40000000
 .balign 4
om1_hook_hits: .space 32             /* 0:shutter 4:color 8:tone 12:mx 16:wb 20:ex 24:bayer 28:fv */
 .set OM1_HOOK_HITS, om1_hook_hits+0x40000000

pr_hook:
 call trig,[d2,d3,a2,a3],36          /* displaced 0x6040b3cb */
 mov (OM1_HOOK_HITS),d0
 inc d0
 mov d0,(OM1_HOOK_HITS)
 mov (SEC_READY),d0
 and 32,d0
 beq 1f
 call om1_shutter_lazy,[d2,d3,a2,a3],36
1:
 jmp trig_resume

/* Thin I/O wrappers matching OM-3 OS_F* / fwrite calling conventions */
fopen:
 jmp OS_FOPEN
fclose:
 jmp OS_FCLOSE
fseek:
 jmp OS_FSEEK
ftell:
 jmp OS_FTELL
fread:
 jmp OS_FREAD

/* ub_cpy: copy d1 bytes (4-aligned) from a1 to a0. Clobbers d0, d1, a0, a1. */
ub_cpy:
 cmp 4,d1
 bcs 2f
1:
 mov (a1),d0
 mov d0,(a0)
 inc4 a1
 inc4 a0
 add -4,d1
 cmp 4,d1
 bcc 1b
2:
 cmp 0,d1
 beq 3f
 movbu (a1),d0
 movbu d0,(a0)
 inc a1
 inc a0
 add -1,d1
 bra 2b
3:
 ret [],0

/* CRC-32 (reflected 0xedb88320): d0 = init (pass -1), a0 = buf, d1 = len -> d0 */
sd_crc:
 add -4,sp
 mov a1,(sp)
 mov sd_nib,a1
 cmp 0,d1
 beq 2f
1:
 movbu (a0),d2
 xor d2,d0
 mov d0,d2
 and 15,d2
 asl2 d2
 mov (d2,a1),d2
 lsr 4,d0
 xor d2,d0
 mov d0,d2
 and 15,d2
 asl2 d2
 mov (d2,a1),d2
 lsr 4,d0
 xor d2,d0
 inc a0
 add -1,d1
 bne 1b
2:
 mov (sp),a1
 add 4,sp
 ret [d2,d3],12

 .balign 4
sd_nib:
 .long 0x00000000,0x1db71064,0x3b6e20c8,0x26d930ac,0x76dc4190,0x6b6b51f4,0x4db26158,0x5005713c
 .long 0xedb88320,0xf00f9344,0xd6d6a3e8,0xcb61b38c,0x9b64c2b0,0x86d3d2d4,0xa00ae278,0xbdbdf21c
 .include "data4.inc"

.section .om1_ext,"ax"
om1_shutter_lazy:
 mov (SECBITS),d0
 and 0x3ff,d0
 cmp 0x3ff,d0
 bne 9f
 mov (MS_A),d0
 cmp 61440,d0
 beq 1f
 mov (MS_B),d0
 cmp 61440,d0
 beq 1f
 mov (MS_C),d0
 cmp 61440,d0
 bne 9f
1:
 call om1_load_card,[d2,d3,a2,a3],32
 call a53_bench_check,[d2,d3,a2,a3],32
 mov (OM1_CUR_SLOT),d0
 add -1,d0
 cmp 20,d0
 bcc 9f
 call om1_ensure_y33,[d2,d3,a2,a3],32
9:
 ret [d2,d3,a2,a3],36

/* om1_load_card: read LOOKS.BIN, BUNDLES.BIN, CURVES.BIN, PHYS.BIN from C:\OM3MOD\ once. */
om1_load_card:
 mov (OM1_CARD_LOADED),d0
 cmp 0,d0
 bne 9f
 mov 1,d0
 mov d0,(OM1_CARD_LOADED)

 /* 1. LOOKS.BIN (1,632 B, 'OM3P', CRC at +8 over 12..1631) */
 mov om1_looks_path,a0
 mov OM1_LOOKS_UC,a1
 mov 1632,d0
 call om1_read_exact,[d2,d3,a2,a3],24
 cmp 1632,d0
 bne 1f
 mov OM1_LOOKS_UC,a2
 mov (a2),d0
 cmp 0x50334d4f,d0                   /* "OM3P" */
 bne 1f
 mov (4,a2),d0
 cmp 1632,d0
 bne 1f
 mov -1,d0
 mov a2,a0
 add 12,a0
 mov 1620,d1
 call sd_crc,[d2,d3],12
 not d0
 mov (8,a2),d1
 cmp d1,d0
 bne 1f
 mov 1,d0
 mov d0,(OM1_LOOKS_OK)
1:

 /* 2. BUNDLES.BIN (544 B, 'OM3B', CRC at +16 over 0..15 + 20..543) */
 mov om1_bundles_path,a0
 mov OM1_BUNDLES_UC,a1
 mov 544,d0
 call om1_read_exact,[d2,d3,a2,a3],24
 cmp 544,d0
 bne 2f
 mov OM1_BUNDLES_UC,a2
 mov (a2),d0
 cmp 0x42334d4f,d0                   /* "OM3B" */
 bne 2f
 mov -1,d0
 mov a2,a0
 mov 16,d1
 call sd_crc,[d2,d3],12
 mov a2,a0
 add 20,a0
 mov 524,d1
 call sd_crc,[d2,d3],12
 not d0
 mov (16,a2),d1
 cmp d1,d0
 bne 2f
 mov 1,d0
 mov d0,(OM1_BUNDLES_OK)
2:

 /* 3. CURVES.BIN (432 B, 'OM3K', CRC at +8 over 12..431) */
 mov om1_curves_path,a0
 mov OM1_CURVES_UC,a1
 mov 432,d0
 call om1_read_exact,[d2,d3,a2,a3],24
 cmp 432,d0
 bne 3f
 mov OM1_CURVES_UC,a2
 mov (a2),d0
 cmp 0x4b334d4f,d0                   /* "OM3K" */
 bne 3f
 mov -1,d0
 mov a2,a0
 add 12,a0
 mov 420,d1
 call sd_crc,[d2,d3],12
 not d0
 mov (8,a2),d1
 cmp d1,d0
 bne 3f
 mov 1,d0
 mov d0,(OM1_CURVES_OK)
3:

 /* 4. PHYS.BIN (1,312 B, 'OM3F', CRC at +8 over 12..1311) */
 call om1_quick_scan_phys,[d2,d3,a2,a3],24
9:
 ret [d2,d3,a2,a3],32

/* om1_read_exact(a0=path, a1=buf, d0=max_bytes) -> d0=bytes_read or -1 */
om1_read_exact:
 mov a1,(4,sp)
 mov d0,(8,sp)
 mov om1_mode_r,a1
 call fopen,[],4
 cmp 0,a0
 beq 8f
 mov a0,a3
 mov (4,sp),a0
 mov 1,d0
 mov (8,sp),d1
 mov a3,a1
 call fread,[d2,d3,a2,a3],24
 mov d0,d2
 mov a3,a0
 call fclose,[d2,a2,a3],16
 mov d2,d0
 ret [d2,d3,a2,a3],24
8:
 mov -1,d0
 ret [d2,d3,a2,a3],24

/* om1_quick_scan_phys: zero-malloc scan of C:\OM3MOD\PHYS.BIN -> PH_HAS_PHF[0..19] */
om1_quick_scan_phys:
 mov (OM1_PH_SCANNED),d0
 cmp 0,d0
 bne 9f
 mov (SECBITS),d0
 and 0x3ff,d0
 cmp 0x3ff,d0
 bne 9f
 mov (MS_A),d0
 cmp 61440,d0
 beq 1f
 mov (MS_B),d0
 cmp 61440,d0
 beq 1f
 mov (MS_C),d0
 cmp 61440,d0
 bne 9f
1:
 clr d0
 call LOCK,[d2],8
 mov d0,a2
 mov (OM1_PH_SCANNED),d0
 mov (OM1_PH_SCANNING),d1
 or d1,d0
 cmp 0,d0
 bne 2f
 mov 1,d1
 mov d1,(OM1_PH_SCANNING)
2:
 mov d0,d2
 mov a2,d0
 call UNLOCK,[d2],8
 cmp 0,d2
 bne 9f
 mov om1_phys_path,a0
 mov OM1_PHYS_UC,a1
 mov 1312,d0
 call om1_read_exact,[d2,d3,a2,a3],24
 cmp 1312,d0
 bne 8f
 mov OM1_PHYS_UC,a2
 mov (a2),d0
 cmp 0x46334d4f,d0                   /* "OM3F" */
 bne 8f
 mov -1,d0
 mov a2,a0
 add 12,a0
 mov 1300,d1
 call sd_crc,[d2,d3],12
 not d0
 mov (8,a2),d1
 cmp d1,d0
 bne 8f
 mov 1,d0
 mov d0,(OM1_PHYS_OK)
 add 32,a2
 mov PH_HAS_PHF,a1
 clr d2
3:
 movbu (4,a2),d0                     /* PHYS entry +4 = flags (nonzero if active PHF) */
 cmp 0,d0
 beq 4f
 mov 1,d0
4:
 movbu d0,(a1)
 add 64,a2
 inc a1
 inc d2
 cmp 20,d2
 bne 3b
8:
 clr d0
 mov d0,(OM1_PH_SCANNING)
 mov 1,d0
 mov d0,(OM1_PH_SCANNED)
9:
 ret [d2,d3,a2,a3],24

/* om1_ensure_y33(d0 = 0-based slot j): lazily load C:\OM3MOD\P{jj}.Y33 (20,416 B "OM4H") */
om1_ensure_y33:
 mov d0,(4,sp)
 cmp 20,d0
 bcc 8f
 mov (OM1_Y33_SLOT),d1
 cmp d0,d1
 beq 9f
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d1
 cmp 1,d1
 bne 8f
 /* Align 1:1 with OM-3 physfile.inc:252: A53 .PHF rolls skip .Y33 so LV & stock JPG stay at native contrast/brightness */
 mov (OM1_A53_READY),d1
 cmp 1,d1
 bne 0f
 mov -1,d0
 mov d0,(OM1_Y33_SLOT)
 bra 8f
0:
 /* Build C:\OM3MOD\P{jj}.Y33 */
 mov (4,sp),d0
 clr d1
1:
 cmp 10,d0
 bcs 2f
 add -10,d0
 inc d1
 bra 1b
2:
 add '0',d1
 add '0',d0
 mov -1,d2
 mov d2,(OM1_Y33_SLOT)
 mov om1_y33_path,a0
 movbu d1,(11,a0)
 movbu d0,(12,a0)
 mov OM1_Y33_UC,a1
 mov 20416,d0
 call om1_read_exact,[d2,d3,a2,a3],24
 cmp 20416,d0
 bne 8f
 mov OM1_Y33_UC,a0
 mov (20,a0),d0
 cmp 0x48344d4f,d0                   /* "OM4H" */
 bne 8f
 mov (4,sp),d0
 mov d0,(OM1_Y33_SLOT)
9:
 mov 1,d0
 ret [d2,d3,a2,a3],32
8:
 clr d0
 ret [d2,d3,a2,a3],32

/* Background worker task (priority 56, 4096 B stack): created once post-boot + card mounted */
lg_mkw:
 clr d0
 call LOCK,[d2],8
 mov d0,a2
 mov (OM1_LG_TID),d0
 cmp 0,d0
 bne 8f
 mov -1,d1
 mov d1,(OM1_LG_TID)
8:
 mov d0,d2
 mov a2,d0
 call UNLOCK,[d2],8
 cmp 0,d2
 bne 9f
 mov 4096,d0
 call malloc,[],4
 cmp 0,a0
 beq 88f
 mov 56,d0
 mov d0,(4,sp)
 mov 4096,d0
 mov d0,(8,sp)
 mov a0,(12,sp)
 mov om1_wkn,a0
 clr d0
 mov d0,d1
 mov om1_wk,a1
 call sdl_task_create,[d2,d3,a2,a3],56
 cmp 0,d0
 ble 89f
 exth d0
 mov d0,d2
 mov d2,(OM1_LG_TID)
 call sdl_task_start,[d2,d3,a2],16
 bra 9f
88:
 mov -2,d0
 mov d0,(OM1_LG_TID)
 bra 9f
89:
 cmp 0,d0
 bne 90f
 mov -3,d0
90:
 mov d0,(OM1_LG_TID)
9:
 ret [d2,d3,a2,a3],32

om1_wk:
 call om1_quick_scan_phys,[d2,d3,a2,a3],24
 call om1_load_card,[d2,d3,a2,a3],32
 call a53_bench_check,[d2,d3,a2,a3],32
1:
 call a53_bg_poll,[d2,d3,a2,a3],64
 mov 100,d0
 call sdl_dly_tsk,[d2,a2,a3],16
 bra 1b

 .balign 4
om1_wkn:          .asciz "om1wk"
om1_mode_r:       .asciz "r"
om1_looks_path:   .asciz "C:\\OM3MOD\\LOOKS.BIN"
om1_bundles_path: .asciz "C:\\OM3MOD\\BUNDLES.BIN"
om1_curves_path:  .asciz "C:\\OM3MOD\\CURVES.BIN"
om1_phys_path:    .asciz "C:\\OM3MOD\\PHYS.BIN"
om1_y33_path:     .asciz "C:\\OM3MOD\\P00.Y33"
 .balign 64
om1_looks_buf:    .space 1632
om1_bundles_buf:  .space 544
om1_curves_buf:   .space 432
om1_phys_buf:     .space 1312
 .balign 64
om1_y33_buf:      .space 20416

 .set OM1_LOOKS_UC,   om1_looks_buf+0x40000000
 .set OM1_BUNDLES_UC, om1_bundles_buf+0x40000000
 .set OM1_CURVES_UC,  om1_curves_buf+0x40000000
 .set OM1_PHYS_UC,    om1_phys_buf+0x40000000
 .set OM1_Y33_UC,     om1_y33_buf+0x40000000
