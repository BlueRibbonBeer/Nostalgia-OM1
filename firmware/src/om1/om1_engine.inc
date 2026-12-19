/* Imaging pipeline hooks for OM SYSTEM OM-1 (E143 v1.9):
 * Color (.hook_color), Tone (.hook_tone), Matrix (.hook_mx),
 * WB (wb_get), NR/Sharp (.hook_nr1/nr2/sh/cl), EXIF (.hook_ex). */

.section .hook_color,"ax"
 jmp hl_pp                           /* stock 0x60515d1a (5 B): call color_builder,[d2,d3,a2,a3],96 */

.section .hook_tone,"ax"
 call tn_g,[d2,d3,a2,a3],56          /* stock 0x60516df3 (7 B): mov d3,a0; call tone_next,[d2,d3,a2,a3],56 */

.section .hook_mx,"ax"
 jmp mx_g                            /* stock 0x605120fc (5 B): call mx_row,[d2,d3,a2,a3],20 */

.section .hook_nr1,"ax"
 call s_nr,[d2,d3],12                /* stock 0x603be814 (7 B) */

.section .hook_nr2,"ax"
 call s_nr,[d2,d3],12                /* stock 0x603dccd6 (7 B) */

.section .hook_sh,"ax"
 call s_nr,[d2,d3],12                /* stock 0x603dcac4 (7 B) */

.section .hook_cl,"ax"
 call s_cl,[d2,a2],12                /* stock 0x60495206 (7 B) */

.section .hook_ex,"ax"
 jmp ex_hook                         /* stock 0x6044d2f5 (8 B): mov (8,sp),a0; movhu (38014,a0),d0 */
 nop
 nop
 nop

/* ---- Section 1 cold-boot-safe entry stubs & LUTs ---- */
.section .fb_runtime,"ax"

 .balign 4
om1_mx_lv_hits: .long 0
 .set OM1_MX_LV_HITS, om1_mx_lv_hits+0x40000000

 .balign 2
hl_lut:                              /* +0: hue raw[v+5]; +22: light raw[v+5]; +44: perm[12] */
 .hword 5000,4000,3000,2000,1000,0,-1000,-2000,-3000,-4000,-5000
 .hword -250,-200,-150,-100,-50,0,50,100,150,200,250
 .byte 0,2,4,6,8,10,1,3,5,7,9,11
 .balign 4

/* hl_pp: intercepts color_builder (0x60515aa1) output at (12,a2)+836, stride 24 */
hl_pp:
 call color_builder,[d2,d3,a2,a3],96
 mov (SEC_READY),d0
 and 32,d0
 beq hl_out
 mov (OM1_HOOK_HITS+4),d0
 inc d0
 mov d0,(OM1_HOOK_HITS+4)
 call om1_color_apply,[d2,d3,a2,a3],20
hl_out:
 jmp color_resume

/* tn_g: cold-boot gate for .hook_tone */
tn_g:
 mov (SEC_READY),d0
 and 32,d0
 beq 1f
 jmp om1_tone_apply
1:
 mov d3,a0
 jmp tone_next

/* mx_g: cold-boot gate for .hook_mx */
mx_g:
 mov (SEC_READY),d0
 and 32,d0
 beq 1f
 jmp om1_mx_go
1:
 call mx_row,[d2,d3,a2,a3],20
 jmp MX_BACK

/* s_nr: pass through or apply sharpness/NR from active look */
s_nr:
 mov (SEC_READY),d2
 and 32,d2
 beq 1f
 jmp om1_snr_go
1:
 jmp getter

/* s_cl: stock selector */
s_cl:
 jmp SEL

/* wb_get: intercepts WB/AWB getter calls */
wb_get:
 mov (SEC_READY),d2
 and 32,d2
 beq 1f
 jmp om1_wb_go
1:
 jmp getter

/* ex_hook: intercepts EXIF fill (0x6044d2f5) */
ex_hook:
 movm [d2,d3,a2,a3],(sp)
 add -20,sp
 mov mdr,d0
 mov d0,(4,sp)
 mov d1,(8,sp)
 mov a1,(12,sp)
 mov (SEC_READY),d0
 and 32,d0
 beq 1f
 mov (44,sp),a0                      /* caller's (8,sp) = ex_blk */
 mov a0,(16,sp)
 call om1_ex_fill,[d2,d3,a2,a3],20
1:
 mov (4,sp),d0
 mov d0,mdr
 mov (8,sp),d1
 mov (12,sp),a1
 add 20,sp
 movm (sp),[d2,d3,a2,a3]
 mov (8,sp),a0                       /* displaced 8 bytes at 0x6044d2f5 */
 movhu (38014,a0),d0
 jmp ex_back

/* ---- Section 6 imaging logic ---- */
.section .om1_ext,"ax"

/* om1_get_active_rec: returns d0 = 0-based slot (0..19) and a1 = LOOKS 64B rec, or d0 = -1 */
om1_get_active_rec:
 mov (OM1_LOOKS_OK),d0
 cmp 1,d0
 bne 8f
 mov (FB_OFF),d0
 cmp 0,d0
 bne 8f
 mov (OM1_CUR_SLOT),d0
 add -1,d0
 cmp 20,d0
 bcc 8f
 mov d0,d1
 asl 6,d1
 mov OM1_LOOKS_UC+32,a1
 add d1,a1
 ret [],0
8:
 mov -1,d0
 ret [],0

/* om1_color_apply: apply 12-band Hue & Lightness from LOOKS record (+0..23) onto (12,a2)+854 */
om1_color_apply:
 call om1_get_active_rec,[],0
 cmp 0,d0
 blt 9f
 clr d1
 clr d2
1:
 movbu (d1,a1),d0
 or d0,d2
 extb d0
 add 5,d0
 cmp 10,d0
 bhi 9f                              /* out of -5..+5 range */
 inc d1
 cmp 24,d1
 bne 1b
 cmp 0,d2
 beq 9f                              /* all zeros -> keep stock */
 mov (12,a2),a0
 add 854,a0                          /* output record 0 hue (+18) */
 mov hl_lut,a3
 clr d2
2:
 mov d2,d3
 add 44,d3
 movbu (d3,a3),d0                    /* perm[r] */
 movbu (d0,a1),d1
 extb d1
 add 5,d1
 add d1,d1
 movhu (d1,a3),d1
 movhu d1,(a0)                       /* hue */
 add 12,d0
 movbu (d0,a1),d1
 extb d1
 add 5,d1
 add d1,d1
 add 22,d1
 movhu (d1,a3),d1
 movhu d1,(4,a0)                     /* lightness */
 add 24,a0
 inc d2
 cmp 12,d2
 bne 2b
9:
 ret [d2,d3,a2,a3],20

/* om1_tone_apply: entered from tn_g (`call tn_g,[d2,d3,a2,a3],56`); d3 = C */
om1_tone_apply:
 add -52,sp
 mov d0,(48,sp)
 mov d1,(4,sp)
 mov d2,(8,sp)
 mov d3,(12,sp)
 mov a1,(16,sp)
 mov a2,(20,sp)
 mov a3,(24,sp)
 mov mdr,d0
 mov d0,(28,sp)
 mov (OM1_HOOK_HITS+8),d0
 inc d0
 mov d0,(OM1_HOOK_HITS+8)
 mov d3,a2                           /* C */
 mov (12,a2),a3                      /* O */
 call om1_get_active_rec,[],0        /* d0 = slot 0..19, a1 = rec */
 cmp 0,d0
 blt 89f
 /* If physical roll P{jj}.Y33 is loaded for this slot, write 12-bit hardware RGB gamma into O+1252/1892/2532.
  * Still (0x1000): copy full +2.0 EV curves (paired w/ -2.0 EV matrix). Live View: resample 0.0 EV curves! */
 mov (OM1_Y33_SLOT),d1
 cmp d0,d1
 bne 10f
 mov a3,d1
 add 1252,d1
 mov (3172,a3),d0
 cmp d1,d0
 bne 10f
 add 640,d1
 mov (3176,a3),d0
 cmp d1,d0
 bne 10f
 add 640,d1
 mov (3180,a3),d0
 cmp d1,d0
 bne 10f
 mov a1,(32,sp)
 mov a3,a1
 add 1252,a1                         /* O+1252 (640B R + 640B G + 640B B = 1920B) */
 mov OM1_Y33_UC+64,a0
 mov (4,a2),d0
 cmp 0,d0
 beq 2f
 mov d0,a2
 movhu (14,a2),d0
 cmp 0x1000,d0
 bne 2f
 mov 480,d2                          /* 1920 / 4 words */
1:
 mov (a0),d0
 mov d0,(a1)
 inc4 a0
 inc4 a1
 add -1,d2
 bne 1b
 bra 3f
2:
 call om1_y33_lv_copy,[d2,d3,a2,a3],48
3:
 mov d3,a2                           /* restore a2 = C */
 mov (32,sp),a1                      /* restore a1 = rec */
10:
 /* Live-View-only 12-bit RGB gamma tint & shadow split-tone for .PHF rolls (never on Still 0x1000 or Y33) */
 mov (4,a2),d2
 cmp 0,d2
 beq 101f
 mov d2,a0
 movhu (14,a0),d2
 cmp 0x1000,d2
 beq 101f
 mov (OM1_PHYS_OK),d2
 cmp 1,d2
 bne 101f
 mov (OM1_CUR_SLOT),d2
 add -1,d2
 cmp 20,d2
 bcc 101f
 mov (OM1_Y33_SLOT),d0
 cmp d2,d0
 beq 101f
 mov PH_HAS_PHF,a0
 movbu (d2,a0),d0
 cmp 1,d0
 bne 101f
 asl 4,d2
 mov om1_lv_prev_tbl,a0
 add d2,a0
 movbu (14,a0),d0
 cmp 1,d0
 bne 101f
 mov a3,d1
 add 1252,d1
 mov (3172,a3),d0
 cmp d1,d0
 bne 101f
 add 640,d1
 mov (3176,a3),d0
 cmp d1,d0
 bne 101f
 add 640,d1
 mov (3180,a3),d0
 cmp d1,d0
 bne 101f
 mov a1,(32,sp)
 mov a0,a1
 mov a3,a0
 add 1252,a0
 call om1_lv_rgb_apply,[d2,d3,a2,a3],64
 mov d3,a2
 mov (32,sp),a1
101:
 mov (3828,a3),d0
 cmp 0,d0
 beq 89f
 /* Idempotent O+3832 guard (E143): skip if O+3828 == O+3832 unless stock rebuilt it this pass */
 mov a3,d1
 add 3832,d1
 cmp d1,d0
 bne 105f
 mov (4,a2),a0
 cmp 0,a0
 beq 89f
 mov (1308,a0),d1
 cmp 0,d1
 bne 105f
 mov (56,a2),d1
 and 0x4134063e,d1
 beq 89f
105:
 /* Blacks (+39) & Whites (+40), s8 -5..+5 */
 movbu (39,a1),d0
 extb d0
 add 5,d0
 cmp 11,d0
 bcs 11f
 clr d0
 bra 12f
11:
 add -5,d0
12:
 movbu (40,a1),d1
 extb d1
 add 5,d1
 cmp 11,d1
 bcs 13f
 clr d1
 bra 14f
13:
 add -5,d1
14:
 mov d0,d2
 or d1,d2
 bne 15f
 /* Live-View-only fallback for the 19 .PHF rolls (zero impact on Still 0x1000 or stock LOOKS) */
 mov (4,a2),d2
 cmp 0,d2
 beq 89f
 mov d2,a0
 movhu (14,a0),d2
 cmp 0x1000,d2
 beq 89f
 mov (OM1_PHYS_OK),d2
 cmp 1,d2
 bne 89f
 mov (OM1_CUR_SLOT),d2
 add -1,d2
 cmp 20,d2
 bcc 89f
 mov PH_HAS_PHF,a0
 movbu (d2,a0),d0
 cmp 1,d0
 bne 89f
 asl 4,d2
 mov om1_lv_prev_tbl,a0
 add d2,a0
 movbu (14,a0),d0
 cmp 1,d0
 bne 89f
 movbu (12,a0),d0
 extb d0
 movbu (13,a0),d1
 extb d1
 mov d0,d2
 or d1,d2
 beq 89f
15:
 clr d2                              /* lo = 8B (B > 0) */
 clr d3                              /* cB = -12B (B < 0) */
 cmp 0,d0
 blt 21f
 mov d0,d2
 asl 3,d2
 bra 22f
21:
 mov -12,d3
 mul d0,d3
22:
 mov d2,(32,sp)
 mov d3,(36,sp)
 mov 1023,d3                         /* hi = 1023 + 10W (W < 0) */
 clr d2                              /* cW = 12W (W > 0) */
 cmp 0,d1
 blt 23f
 mov 12,d2
 mul d1,d2
 bra 24f
23:
 mov 10,d0
 mul d1,d0
 add d0,d3
24:
 mov d2,(40,sp)
 mov (32,sp),d0
 sub d0,d3
 mov 1025,d0
 mul d0,d3
 mov d3,(44,sp)
 mov a3,a0
 add 3832,a0
 mov (3828,a3),a1
 cmp a0,a1
 beq 25f
 clr d1
26:
 movhu (d1,a1),d0
 movhu d0,(d1,a0)
 add 2,d1
 cmp 512,d1
 bne 26b
 mov a0,(3828,a3)
25:
 mov (a3),d0
 and -65537,d0
 mov d0,(a3)
 mov a0,a1
 add 512,a1
 clr d3
30:
 movhu (a0),d0
 cmp 1023,d0
 bls 31f
 mov 1023,d0
31:
 mov 1023,d1
 sub d0,d1
 mov d1,d2
 mul d1,d2
 lsr 10,d2
 mul d1,d2
 lsr 10,d2
 mov (36,sp),d1
 mul d1,d2
 lsr 10,d2
 sub d2,d0
 bge 32f
 clr d0
32:
 mov d0,d2
 mul d0,d2
 lsr 10,d2
 mul d0,d2
 lsr 10,d2
 mov (40,sp),d1
 mul d1,d2
 lsr 10,d2
 add d2,d0
 cmp 1023,d0
 bls 33f
 mov 1023,d0
33:
 mov (44,sp),d1
 mul d1,d0
 add 1048575,d0
 lsr 20,d0
 mov (32,sp),d1
 add d1,d0
 cmp d3,d0
 bcc 34f
 mov d3,d0
34:
 mov d0,d3
 movhu d0,(a0)
 add 2,a0
 cmp a1,a0
 bne 30b
89:
 mov (28,sp),d0
 mov d0,mdr
 mov (48,sp),d0
 mov (4,sp),d1
 mov (8,sp),d2
 mov (12,sp),d3
 mov (16,sp),a1
 mov (20,sp),a2
 mov (24,sp),a3
 add 52,sp
 mov d3,a0
 jmp tone_next

/* om1_mx_go: intercepts mx_row (0x605120fc) */
 .set MXF, 48
om1_mx_go:
 movm [d2,d3,a2,a3],(sp)
 add -32,sp
 clr d0
 movhu d0,(22,sp)
 mov a2,(24,sp)
 mov (OM1_HOOK_HITS+12),d0
 inc d0
 mov d0,(OM1_HOOK_HITS+12)
 mov (84 + MXF,sp),d0
 cmp MX_RET,d0
 bne 80f
 /* Live View dirty-bit trigger: force TruePic X rebuild of O+1252 when roll/filter/Y33 changes */
 mov (108 + MXF,sp),a0
 cmp 0,a0
 beq 1f
 add -12,a0
 mov (96 + MXF,sp),a1
 call om1_lv_ref,[d2,d3,a2,a3],16
1:
 call om1_get_active_rec,[],0        /* d0 = 0..19 */
 cmp 0,d0
 blt 80f
 mov (OM1_Y33_SLOT),d1
 cmp d0,d1
 bne 20f
 /* P{jj}.Y33 hw_mat[9] (i16 row-sum 256) at OM1_Y33_UC + 0 */
 mov OM1_Y33_UC,a0
 mov sp,a1
 add 4,a1
 mov 9,d1
1:
 movhu (a0),d0
 movhu d0,(a1)
 add 2,a0
 add 2,a1
 add -1,d1
 bne 1b
 /* Enable -2.0 EV post-mx_row attenuation ONLY on Still (0x1000); Live View uses 0.0 EV! */
 mov (96 + MXF,sp),a0
 cmp 0,a0
 beq 30f
 movhu (14,a0),d1
 cmp 0x1000,d1
 bne 30f
 mov 0x5048,d0
 movhu d0,(22,sp)
 bra 30f
20:
 /* Live-View-only 0.0 EV preview for .PHF rolls (all Picture Modes; never runs on Still 0x1000) */
 mov (96 + MXF,sp),a0
 cmp 0,a0
 beq 21f
 movhu (14,a0),d1
 cmp 0x1000,d1
 beq 21f
 mov (OM1_PHYS_OK),d1
 cmp 1,d1
 bne 21f
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d1
 cmp 1,d1
 bne 21f
 mov d0,d1
 asl 4,d1
 mov om1_lv_prev_tbl,a1
 add d1,a1
 movbu (14,a1),d1
 cmp 1,d1
 bne 21f
 mov (OM1_MX_LV_HITS),d1
 inc d1
 mov d1,(OM1_MX_LV_HITS)
 bra 22f
21:
 /* Else check CURVES.BIN 6-value colour mix at OM1_CURVES_UC + 32 + 20*j + 12..17 */
 mov (OM1_CURVES_OK),d1
 cmp 1,d1
 bne 80f
 mov 20,d1
 mulu d1,d0
 mov OM1_CURVES_UC+44,a1             /* +32 + 12 = +44 (mix[6]) */
 add d0,a1
22:
 clr d0
 mov a1,a0
 mov 6,d1
2:
 movbu (a0),d2
 or d2,d0
 inc a0
 add -1,d1
 bne 2b
 cmp 0,d0
 beq 80f
 /* Build 3x3 matrix at (4,sp) */
 movbu (0,a1),d0; extb d0; movbu (1,a1),d1; extb d1
 mov d0,d2; sub d1,d2; asl 3,d2; movhu d2,(10,sp)
 mov d0,d2; add d1,d2; not d2; inc d2; asl 3,d2; movhu d2,(16,sp)
 movbu (2,a1),d0; extb d0; movbu (3,a1),d1; extb d1
 mov d0,d2; sub d1,d2; asl 3,d2; movhu d2,(18,sp)
 mov d0,d2; add d1,d2; not d2; inc d2; asl 3,d2; movhu d2,(6,sp)
 movbu (4,a1),d0; extb d0; movbu (5,a1),d1; extb d1
 mov d0,d2; sub d1,d2; asl 3,d2; movhu d2,(8,sp)
 mov d0,d2; add d1,d2; not d2; inc d2; asl 3,d2; movhu d2,(14,sp)
 movhu (6,sp),d0; exth d0; movhu (8,sp),d1; exth d1; add d1,d0; mov 256,d2; sub d0,d2; movhu d2,(4,sp)
 movhu (10,sp),d0; exth d0; movhu (14,sp),d1; exth d1; add d1,d0; mov 256,d2; sub d0,d2; movhu d2,(12,sp)
 movhu (16,sp),d0; exth d0; movhu (18,sp),d1; exth d1; add d1,d0; mov 256,d2; sub d0,d2; movhu d2,(20,sp)
30:
 mov sp,a0
 mov a0,d0
 add MXF + 8,d0
 mov (24,sp),d1
 cmp d0,d1
 bne 31f
 add 20,d0
31:
 mov d0,(28,sp)
 mov d0,a0
 mov sp,a1
 add 4,a1
 mov (24,sp),d0
 call mx_mul,[d2,d3,a2,a3],116
 mov (28,sp),d0
 mov d0,(24,sp)
80:
 mov sp,a0
 add MXF + 48,a0
 mov (24,sp),a1
 call mx_row,[d2,d3,a2,a3],20
 /* Physical Film v8 (-2.0 EV linear highlight headroom): divide all 3 rows of F+48 by 4 (>>2 = 0.25x)
  * with exact diagonal remainder adjustment so each row sums to EXACTLY (row_sum >> 2). */
 movhu (22,sp),d0
 cmp 0x5048,d0
 bne 82f
 mov sp,a0
 add MXF + 48,a0
 clr d3
83:
 movhu (0,a0),d0
 exth d0
 movhu (2,a0),d1
 exth d1
 movhu (4,a0),d2
 exth d2
 mov d0,a1
 add d1,d0
 add d2,d0
 asr 2,d0
 mov d0,a2
 mov a1,d0
 add 2,d0
 asr 2,d0
 add 2,d1
 asr 2,d1
 add 2,d2
 asr 2,d2
 movhu d0,(0,a0)
 movhu d1,(2,a0)
 movhu d2,(4,a0)
 add d1,d0
 add d2,d0
 mov a2,d1
 sub d0,d1
 mov d3,d0
 add d0,d0
 movhu (d0,a0),d2
 exth d2
 add d1,d2
 movhu d2,(d0,a0)
 add 6,a0
 inc d3
 cmp 3,d3
 bne 83b
82:
 add 32,sp
 movm (sp),[d2,d3,a2,a3]
 jmp MX_BACK

/* om1_snr_go: pass through getter, optionally overriding sharpness/NR from active look */
om1_snr_go:
 mov d0,d3
 call getter,[d2,d3],12
 mov d0,d2
 call om1_get_active_rec,[],0
 cmp 0,d0
 blt 9f
 mov 0x8119,d0                       /* Sharpness key */
 cmp d0,d3
 beq 1f
 mov d2,d0
 ret [d2,d3],12
1:
 movbu (52,a1),d0                    /* sharp22 (-5..+2; 0 if unset) */
 cmp 0,d0
 bne 2f
 movbu (42,a1),d0                    /* legacy sharp (-2..+2) */
2:
 extb d0
 cmp 0,d0
 beq 9f
 add d0,d2
 mov d2,d0
 ret [d2,d3],12
9:
 mov d2,d0
 ret [d2,d3],12

/* om1_wb_go: entered via getter frame (`call wb_get,[d2,d3],12`) */
om1_wb_go:
 mov d0,d3                           /* save key across getter */
 call getter,[d2,d3],12
 mov d0,d2
 mov (OM1_HOOK_HITS+16),d0
 inc d0
 mov d0,(OM1_HOOK_HITS+16)
 call om1_get_active_rec,[],0
 cmp 0,d0
 blt 9f
 movbu (36,a1),d0                    /* wb on? */
 cmp 1,d0
 bne 9f
 /* Check A-B keys (34041, 7401, 7433) vs G-M keys (38521, 7417, 7449) */
 mov 34041,d0; cmp d0,d3; beq 1f
 mov 7401,d0;  cmp d0,d3; beq 1f
 mov 7433,d0;  cmp d0,d3; beq 1f
 mov 38521,d0; cmp d0,d3; beq 2f
 mov 7417,d0;  cmp d0,d3; beq 2f
 mov 7449,d0;  cmp d0,d3; beq 2f
 bra 9f
1:
 movbu (37,a1),d0                    /* A-B offset */
 extb d0
 bra 3f
2:
 movbu (38,a1),d0                    /* G-M offset */
 extb d0
3:
 extb d2
 add d0,d2
 cmp -7,d2
 bge 4f
 mov -7,d2
4:
 cmp 7,d2
 ble 9f
 mov 7,d2
9:
 mov d2,d0
 ret [d2,d3],12

/* om1_ex_fill: a0 = EXIF block; writes ImageDescription (+0x5a8) & UserComment (+3972) */
om1_ex_fill:
 mov a0,(OM1_EX_BLK_UC)
 mov (OM1_HOOK_HITS+20),d0
 inc d0
 mov d0,(OM1_HOOK_HITS+20)
 movbu (OM1_EX_SOK_UC),d0
 cmp 0,d0
 bne 1f
 mov a0,a1
 add 0x5a8,a1
 mov om1_ex_snap+0x40000000,a2
 mov 32,d1
2:
 movbu (a1),d0
 movbu d0,(a2)
 inc a1
 inc a2
 add -1,d1
 bne 2b
 mov 1,d0
 movbu d0,(OM1_EX_SOK_UC)
1:
 call om1_get_active_rec,[],0
 cmp 0,d0
 blt 80f
 mov d0,d3                           /* 0-based slot j */
 /* Build "FILM <n> <Name>" into ImageDescription (+0x5a8, 32 B) */
 mov (OM1_EX_BLK_UC),a2
 add 0x5a8,a2
 mov om1_ex_film,a0
 clr d2                              /* char count */
3:
 movbu (a0),d0
 cmp 0,d0
 beq 4f
 movbu d0,(a2)
 inc a0
 inc a2
 inc d2
 bra 3b
4:
 mov d3,d0
 inc d0                              /* 1..20 */
 cmp 10,d0
 bcs 5f
 mov '1',d1
 cmp 20,d0
 bcs 6f
 mov '2',d1
 add -20,d0
 bra 7f
6:
 add -10,d0
7:
 movbu d1,(a2)
 inc a2
 inc d2
5:
 add '0',d0
 movbu d0,(a2)
 inc a2
 inc d2
 mov ' ',d0
 movbu d0,(a2)
 inc a2
 inc d2
 mov OM1_LOOKS_UC+1312,a0
 mov d3,d0
 asl 4,d0
 add d0,a0
8:
 cmp 31,d2
 bcc 9f
 movbu (a0),d0
 cmp 0,d0
 beq 9f
 movbu d0,(a2)
 inc a0
 inc a2
 inc d2
 bra 8b
9:
 clr d0
 movbu d0,(a2)
 /* UserComment (+3972, 117 B space-padded): "Nostalgia-OM OM-1: FILM <n> <Name>" */
 mov (OM1_EX_BLK_UC),a2
 add 3972,a2
 clr d2
 mov om1_ex_pfx,a0
10:
 movbu (a0),d0
 cmp 0,d0
 beq 11f
 movbu d0,(a2)
 inc a0
 inc a2
 inc d2
 bra 10b
11:
 mov (OM1_EX_BLK_UC),a0
 add 0x5a8,a0
12:
 cmp 117,d2
 bcc 13f
 movbu (a0),d0
 cmp 0,d0
 beq 13f
 movbu d0,(a2)
 inc a0
 inc a2
 inc d2
 bra 12b
13:
 mov ' ',d0
14:
 cmp 117,d2
 bcc 99f
 movbu d0,(a2)
 inc a2
 inc d2
 bra 14b
80:
 /* Stock / Filter OFF: restore snapshot ImageDescription & space-fill UserComment */
 mov (OM1_EX_BLK_UC),a2
 add 0x5a8,a2
 mov om1_ex_snap+0x40000000,a0
 mov 32,d1
81:
 movbu (a0),d0
 movbu d0,(a2)
 inc a0
 inc a2
 add -1,d1
 bne 81b
 mov (OM1_EX_BLK_UC),a2
 add 3972,a2
 mov ' ',d0
 mov 117,d1
82:
 movbu d0,(a2)
 inc a2
 add -1,d1
 bne 82b
99:
 ret [d2,d3,a2,a3],20

/* om1_y33_lv_copy(a0=src_OM1_Y33_UC+64, a1=dst_O+1252): resample +2.0 EV Y33 gamma -> 0.0 EV Live View
 * For each of R/G/B (640 B = 256 main u16 + 64 fine u16): dst[i] = lerp(src[i>>2], src[(i>>2)+1], i&3). */
om1_y33_lv_copy:
 mov 3,d0
 mov d0,(4,sp)
 mov a0,(8,sp)
 mov a1,(12,sp)
1:
 mov (8,sp),a2
 mov (12,sp),a3
 mov 256,d3
2:
 clr d2
5:
 mov d2,d0
 lsr 2,d0
 add d0,d0
 movhu (d0,a2),d1                    /* v0 */
 mov d1,(20,sp)
 add 2,d0
 movhu (d0,a2),d0                    /* v1 */
 sub d1,d0                           /* diff = v1 - v0 */
 mov d2,d1
 and 3,d1                            /* frac = 0..3 */
 cmp 0,d1
 bne 6f
 clr d0
 bra 7f
6:
 cmp 1,d1
 beq 7f
 cmp 2,d1
 bne 61f
 asl 1,d0
 bra 7f
61:
 mov d0,d1
 asl 1,d1
 add d1,d0                           /* diff * 3 */
7:
 asr 2,d0
 mov (20,sp),d1
 add d1,d0
 movhu d0,(a3)
 add 2,a3
 inc d2
 cmp d3,d2
 bne 5b
 cmp 64,d3
 beq 8f
 /* Same channel fine table: +512 B in both src and dst (a3 already at dst+512) */
 mov (8,sp),a2
 add 512,a2
 mov 64,d3
 bra 2b
8:
 mov (8,sp),a0
 add 640,a0
 mov a0,(8,sp)
 mov (12,sp),a1
 add 640,a1
 mov a1,(12,sp)
 mov (4,sp),d0
 add -1,d0
 mov d0,(4,sp)
 cmp 0,d0
 bne 1b
 ret [d2,d3,a2,a3],48

/* om1_lv_ref(a0=C, a1=R): set C+56 |= 8 (rebuild RGB gamma/tone LUT) when film/filter/Y33 changes in LV */
om1_lv_ref:
 cmp 0,a1
 beq 9f
 movhu (14,a1),d0
 cmp 0x1000,d0
 beq 9f
 mov (OM1_CUR_SLOT),d2
 and 0xff,d2
 mov (FB_OFF),d0
 cmp 0,d0
 beq 1f
 mov 0x100,d0
 or d0,d2
1:
 mov (OM1_Y33_SLOT),d0
 and 0xff,d0
 asl 16,d0
 or d0,d2
 mov (12,a0),d3                      /* O */
 mov OM1_LV_TAB_UC,a2
 mov 4,d1
2:
 mov (0,a2),d0
 cmp d3,d0
 beq 4f
 add 8,a2
 add -1,d1
 bne 2b
 mov (OM1_LV_RR_UC),d0
 mov d0,d1
 inc d1
 and 3,d1
 mov d1,(OM1_LV_RR_UC)
 asl 3,d0
 mov OM1_LV_TAB_UC,a2
 add d0,a2
 mov d3,(0,a2)
 mov d2,(4,a2)
 bra 9f
4:
 mov (4,a2),d0
 cmp d2,d0
 beq 9f
 mov d2,(4,a2)
 mov (56,a0),d0
 or 8,d0
 mov d0,(56,a0)
9:
 ret [d2,d3,a2,a3],16

/* om1_lv_rgb_apply(a0=O+1252, a1=&om1_lv_prev_tbl[slot]): idempotent 12-bit RGB gain + shadow bias in LV */
om1_lv_rgb_apply:
 clr d0
 mov d0,(4,sp)
 mov a1,(8,sp)
 mov a0,(12,sp)
.Llvrgb_ch:
 mov (4,sp),d0
 mov (8,sp),a1
 mov a1,a2
 add 6,a2
 movbu (d0,a2),d1
 mov d1,(16,sp)
 mov a1,a2
 add 9,a2
 movbu (d0,a2),d1
 extb d1
 mov d1,(20,sp)
 mov (12,sp),a2
 mov a2,a3
 add 512,a3
 mov a3,(24,sp)
 clr d3
.Llvrgb_phase:
 clr d2
.Llvrgb_px:
 movhu (a2),d0
 mov 4096,d1
 sub d0,d1
 mov d1,a1
 mov (16,sp),d1
 mul d1,d0
 add 64,d0
 asr 7,d0
 mov d0,a3
 mov a1,d0
 mov (20,sp),d1
 mul d1,d0
 asr 10,d0
 mov a3,d1
 add d1,d0
 cmp 0,d0
 bge 1f
 clr d0
1:
 cmp 4095,d0
 ble 2f
 mov 4095,d0
2:
 cmp d2,d0
 bge 3f
 mov d2,d0
 bra 4f
3:
 mov d0,d2
4:
 movhu d0,(a2)
 add 2,a2
 mov (24,sp),a0
 cmp a0,a2
 bne .Llvrgb_px
 cmp 0,d3
 bne .Llvrgb_next_ch
 mov 1,d3
 mov (12,sp),a0
 add 640,a0
 mov a0,(24,sp)
 bra .Llvrgb_phase
.Llvrgb_next_ch:
 mov (12,sp),a0
 add 640,a0
 mov a0,(12,sp)
 mov (4,sp),d0
 inc d0
 mov d0,(4,sp)
 cmp 3,d0
 bne .Llvrgb_ch
 ret [d2,d3,a2,a3],64

 .balign 4
/* 20 x 16B 0.0 EV Live-View-only preview table for .PHF rolls:
 *   s8 mix[6], u8 rgb_gain[3] (Q7), s8 sh_bias[3], s8 blacks, s8 whites, u8 flags, u8 pad */
om1_lv_prev_tbl:
 .byte  0, 0,-1,-1,-1, 0, 135,129,120,  22, 18, 12,  1, 0, 1, 0  /* 1  Portra 400 */
 .byte  0, 0, 0,-1, 0, 0, 132,128,123,  16, 15, 14,  1, 0, 1, 0  /* 2  Portra 160 */
 .byte  0, 0,-1, 0, 0, 0, 139,127,117,  20, 14, 10,  1,-1, 1, 0  /* 3  Portra 800 */
 .byte  0, 0, 0,-2, 0, 1, 144,132,110,  26, 18,  4,  1,-1, 1, 0  /* 4  Gold 200 */
 .byte  0, 1, 0, 1, 0, 0, 130,128,132,   6, 10, 20,  1, 0, 1, 0  /* 5  Ultramax 400 */
 .byte  0, 2, 1, 1, 0,-1, 138,125,122,  -8,-12, -6, -1, 0, 1, 0  /* 6  Ektar 100 */
 .byte -1, 0, 6, 0, 1,-1, 118,128,142, -10,  2, 20, -1, 0, 1, 0  /* 7  Ektachrome E100 */
 .byte  0, 0, 1,-1, 0, 0, 140,126,115,  -6,-10,-16, -1, 0, 1, 0  /* 8  Kodachrome 64 */
 .byte  1,-1, 0,-2, 0, 1, 108,131,148, -14, 16, 30, -1, 0, 1, 0  /* 9  CineStill 800T */
 .byte  1, 1, 7, 0, 2,-1, 139,124,132, -20,-24,-14, -2, 1, 1, 0  /* 10 Velvia 50 */
 .byte  0, 0, 2,-1, 1, 0, 122,129,136,  -6,  0, 10,  0, 0, 1, 0  /* 11 Provia 100F */
 .byte  1, 1, 0,-1, 0, 1, 120,134,135,  16, 26, 24,  1, 0, 1, 0  /* 12 Pro 400H */
 .byte  0, 0,-2,-2, 1, 0, 131,132,122,  18, 20, 12,  1, 0, 1, 0  /* 13 Pro 160S */
 .byte  0, 1, 0,-1, 0, 0, 128,131,126,   4,  8,  4,  0, 0, 1, 0  /* 14 Reala Ace */
 .byte  0, 0, 0, 0, 0, 0, 128,128,128,   0,  0,  0,  0, 0, 0, 0  /* 15 NHG II 800 (ISP native) */
 .byte  0, 0, 0,-2, 0, 0, 128,136,118,   8, 22,  6,  1, 0, 1, 0  /* 16 Superia 400 */
 .byte  0, 0,-1,-2, 0, 1, 134,134,115,   6, 14, -4, -1,-1, 1, 0  /* 17 Fuji C200 */
 .byte  0,-2, 0,-2, 0,-1, 118,133,134,  28, 34, 30,  2,-1, 1, 0  /* 18 Eterna */
 .byte  0,-1, 1,-1, 0,-1, 119,130,141,  26, 30, 38,  2, 0, 1, 0  /* 19 Instax Mini */
 .byte  0, 0, 0,-1, 0,-1, 136,130,118,  18, 14,  8,  1, 0, 1, 0  /* 20 Natura 1600 */
 .balign 4
om1_ex_film:  .asciz "FILM "
om1_ex_pfx:   .asciz "Nostalgia-OM OM-1: "
om1_ex_sok:   .byte 0
 .balign 4
om1_ex_blk:   .long 0
om1_ex_snap:  .space 32
om1_lv_rr:    .long 0
om1_lv_tab:   .space 32
 .set OM1_EX_BLK_UC, om1_ex_blk+0x40000000
 .set OM1_EX_SOK_UC, om1_ex_sok+0x40000000
 .set OM1_LV_RR_UC,  om1_lv_rr+0x40000000
 .set OM1_LV_TAB_UC, om1_lv_tab+0x40000000
