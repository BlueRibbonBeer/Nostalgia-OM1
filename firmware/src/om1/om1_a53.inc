/* Cortex-A53 81-Band Physical Film Darkroom & Date Back for OM SYSTEM OM-1 (E143 v1.9).
 * Key E143 ABI differences already applied:
 *   - .hook_s2_bayer (0x60570d7a) is 7 bytes: jmp a53_bayer_tramp + 2 nops -> calls s2_cic_run (0x60563427),
 *     runs a53_bayer_hook, resumes at s2_bayer_resume (0x60570d81).
 *   - s2_dma_copy (0x604afe59) is 32-bit DMA: a0=dst, a1=src, d0=len, [d2,d3,a2,a3],56.
 *   - s2_pool_free (0x6056c108) takes [d2,d3,a2,a3],32 (NOT 36).
 *   - s2_wb_tap_reg (0x605965c1) uses 0xa3345438.
 *   - a53_pwr_qid = 0x600435a6, a53_pwr_sync = 0x6004f3bd, A53_WARM_FLAG = 0xa32a8749.
 */

.section .hook_s2_bayer,"ax"
 jmp a53_bayer_tramp                 /* stock 0x60570d7a (7 B): call s2_cic_run,[d2,a2,a3],24 */
 nop
 nop

.section .hook_s2_wb_tap,"ax"
 jmp s2_wb_tap_entry                 /* stock 0x605965c1 (7 B): mov d1,d3; mov (s2_wb_tap_reg),d1 */
 nop
 nop

.section .hook_a53_sget,"ax"
 jmp a53_sget_entry                  /* stock 0x6040f3e0 (5 B): call a53_sget_inner,[d2,d3,a2],20 */

.section .hook_a53_rv,"ax"
 jmp a53_rv_entry                    /* stock 0x60bfbf25 (7 B): mov (416,a0),d0; retf [],0 */
 nop
 nop

.section .fb_runtime,"ax"
 .balign 4
a53_prog_val:      .long 0
a53_no_rv_val:     .long 0
a53_armed_val:     .long 0
a53_job_ready_val: .long 0
a53_bg_delay_val:  .long 0
a53_cap_raw_val:   .long 0
a53_cap_slot_val:  .long -1
a53_film_loaded_v: .long 0
a53_fmt_pitch_val: .long 0
a53_act_wh_val:    .long 0
a53_pw_state:      .long 0
a53_pw_cnt:        .long 0
a53_pool_id_val:     .long 10
 .set A53_PROG_UC,       a53_prog_val+0x40000000
 .set A53_NO_RV_UC,      a53_no_rv_val+0x40000000
 .set A53_ARMED_UC,      a53_armed_val+0x40000000
 .set A53_JOB_READY_UC,  a53_job_ready_val+0x40000000
 .set A53_BG_DELAY_UC,   a53_bg_delay_val+0x40000000
 .set A53_CAP_RAW_UC,    a53_cap_raw_val+0x40000000
 .set A53_CAP_SLOT_UC,   a53_cap_slot_val+0x40000000
 .set A53_FILM_LOADED_UC,a53_film_loaded_v+0x40000000
 .set A53_PW_STATE_UC,   a53_pw_state+0x40000000
 .set A53_PW_CNT_UC,     a53_pw_cnt+0x40000000
 .set A53_POOL_ID_UC,    a53_pool_id_val+0x40000000

a53_sget_entry:
 cmp 19,d0
 bne 1f
 mov (SEC_READY),d1
 and 32,d1
 beq 1f
 mov (A53_NO_RV_UC),d1
 cmp 0,d1
 beq 1f
 clr d0
 jmp a53_sget_ret
1:
 call a53_sget_inner,[d2,d3,a2],20
 jmp a53_sget_ret

a53_rv_entry:
 mov (SEC_READY),d0
 and 32,d0
 beq 1f
 mov (A53_NO_RV_UC),d0
 cmp 0,d0
 beq 1f
 clr d0
 retf [],0
1:
 mov (416,a0),d0
 retf [],0

s2_wb_tap_entry:
 mov d1,d3
 mov (s2_wb_tap_reg),d1
 jmp s2_wb_tap_resume

/* Trampoline from .hook_s2_bayer (0x60570d7a):
 * Calls stock s2_cic_run first so CIC/sensor DMA into BAYER12 completes, runs a53_bayer_hook, resumes at 0x60570d81. */
a53_bayer_tramp:
 call s2_cic_run,[d2,a2,a3],24
 mov (OM1_HOOK_HITS+24),d1
 inc d1
 mov d1,(OM1_HOOK_HITS+24)
 mov d0,d1
 exthu d1
 cmp 0,d1
 bne 1f
 mov (SEC_READY),d1
 and 32,d1
 beq 1f
 mov a3,a0
 call a53_bayer_hook,[d2,d3,a2,a3],80
1:
 jmp s2_bayer_resume

.section .om1_ext,"ax"
 .set A53_UU_MAX,      98304
 .set A53_POOL3_SZ,    0x02c00000    /* 44 MiB */
 .set A53_XFER_CHUNK,  65536         /* 64 KiB DMA slice for JPEG fwrite */
 .set A53_CTRL_OFF,    0x01fff000
 .set A53_JPG_OFF,     0x02000000
 .set A53_JPG_MAX,     0x00b40000
 .set A53_PACK_OFF,    0x02b40000
 .set A53_PACK_LEN,    226304        /* PHF v2 (with pre-baked 33^3 LUT) */
 .set A53_PACK_V1_LEN, 10240         /* PHF v1 legacy */
 .set A53_PACK_MAGIC,  0x46485041    /* "APHF" */
 .set A53_CMD_OFF,     0x02bd0000
 .set A53_DAT_OFF,     0x02be0000
 .set A53_REP_MAX,     512
 .set A53_RAW_ROWS,    3912
 .set A53_DMA_ROWS,    128           /* 128 rows * 8576 = 1,097,728 B/chunk */
 .set A53_RAW_STRIDE,  8576

a53_bench_check:
 mov (OM1_PHYS_OK),d0
 cmp 1,d0
 bne 8f
 mov a53_uu_path,a0
 mov om1_mode_r,a1
 call fopen,[],4
 cmp 0,a0
 beq 8f
 call fclose,[d2,a2,a3],16
 mov 1,d0
 mov d0,(OM1_A53_READY)
 mov (A53_JOB_READY_UC),d1
 mov (A53_PROG_UC),d2
 or d2,d1
 cmp 0,d1
 bne 6f
 mov d0,(A53_ARMED_UC)
6:
 /* Sync A53_NO_RV_UC with whether active slot is a physical roll */
 clr d0
 mov (FB_OFF),d1
 cmp 0,d1
 bne 7f
 mov (OM1_CUR_SLOT),d1
 add -1,d1
 cmp 20,d1
 bcc 7f
 mov PH_HAS_PHF,a0
 movbu (d1,a0),d0
7:
 mov d0,(A53_NO_RV_UC)
 ret [d2,d3,a2,a3],32
8:
 clr d0
 mov d0,(A53_ARMED_UC)
 mov d0,(A53_NO_RV_UC)
 mov d0,(OM1_A53_READY)
 ret [d2,d3,a2,a3],32

/* a53_dma_raw(a0=dst, a1=src): chunked 32-bit E143 DMA copy (3912 x 8576 B in 128-row slices)
 * Returns d0 = 0 on success, or non-zero dma_rc immediately on error. */
a53_dma_raw:
 mov a1,(8,sp)                       /* cur_src */
 mov a0,(12,sp)                      /* cur_dst */
 mov A53_RAW_ROWS,d2
 mov d2,(16,sp)                      /* rows_left */
.Ldr_loop:
 mov (16,sp),d2
 cmp 0,d2
 beq .Ldr_ok
 mov A53_DMA_ROWS,d3
 cmp d3,d2
 bcc 1f
 mov d2,d3
1:
 mov d3,(24,sp)                      /* chunk_rows */
 mov A53_RAW_STRIDE,d0
 mulu d3,d0
 mov d0,(20,sp)                      /* chunk_bytes */
 mov (12,sp),a0                      /* dst */
 mov (8,sp),a1                       /* src */
 call s2_dma_copy,[d2,d3,a2,a3],56
 exthu d0
 cmp 0,d0
 bne .Ldr_ret
 mov (20,sp),d0
 mov (8,sp),d1
 add d0,d1
 mov d1,(8,sp)
 mov (12,sp),d1
 add d0,d1
 mov d1,(12,sp)
 mov (16,sp),d2
 mov (24,sp),d3
 sub d3,d2
 mov d2,(16,sp)
 bra .Ldr_loop
.Ldr_ok:
 clr d0
.Ldr_ret:
 ret [d2,d3,a2,a3],48

/* a53_init_ctrl(d0=raw_ptr): zeroes & initializes 160 B Control Page in A53_CTRL_STAGE_UC and DMAs 256 B to raw_ptr + A53_CTRL_OFF */
a53_init_ctrl:
 mov d0,a2                           /* save raw_ptr across FLUSH */
 mov A53_CTRL_STAGE_UC,a0
 mov a0,a1
 clr d1
 mov 40,d2                           /* clear 160 B so no stale tags/strings remain */
2:
 mov d1,(a1)
 inc4 a1
 add -1,d2
 bne 2b
 mov 0x52415731,d1                   /* "RAW1" */
 mov d1,(0,a0)
 mov 0xcafebabe,d1
 mov d1,(4,a0)
 mov (a53_fmt_pitch_val+0x40000000),d1
 mov d1,(8,a0)
 mov (a53_act_wh_val+0x40000000),d1
 mov d1,(12,a0)
 mov (A53_CAP_SLOT_UC),d1
 mov d1,(60,a0)
 mov 1,d1
 mov d1,(64,a0)                      /* ctrl[16]: default Orientation=1, no DT until EXIF ready */
 call FLUSH,[d2,d3],16
 mov a2,a0
 add A53_CTRL_OFF,a0
 mov A53_CTRL_STAGE_UC,a1
 mov 256,d0
 call s2_dma_copy,[d2,d3,a2,a3],56
 ret [d2,a2],16

/* a53_bayer_hook(a0=cic_obj, d0=cic_ret): captures 12-bit BAYER12 via E143 chunked s2_dma_copy */
a53_bayer_hook:
 mov d0,(36,sp)
 mov a0,a2
 mov (FB_OFF),d0
 cmp 0,d0
 bne .Lbh_ret
 mov (OM1_CUR_SLOT),d0
 add -1,d0
 cmp 20,d0
 bcc .Lbh_ret
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d1
 cmp 1,d1
 bne .Lbh_ret
 mov (A53_ARMED_UC),d1
 cmp 1,d1
 beq .Lbh_armed
 mov (A53_PROG_UC),d1
 cmp 0,d1
 bne .Lbh_ret
 mov A53_DIAG_UC,a3
 mov 0xe0000001,d1
 mov d1,(0,a3)
 mov 1,d1
 mov d1,(A53_DIAG_DIRTY_UC)
 bra .Lbh_ret
.Lbh_armed:
 mov d0,(A53_CAP_SLOT_UC)
 clr d0
 mov d0,(A53_ARMED_UC)               /* disarm until background darkroom finishes */
 mov A53_DIAG_UC,a3
 clr d1
 mov 12,d2
.Lbh_clr_diag:
 mov d1,(0,a3)
 inc4 a3
 add -1,d2
 bne .Lbh_clr_diag
 mov A53_DIAG_UC,a3
 mov 2,d1
 mov d1,(0,a3)                       /* D0 = 2: armed + phf ok */
 mov (36,a2),d0
 mov d0,(4,a3)                       /* D1 = cic_handle */
 cmp 0,d0
 beq .Lbh_err_dirty
 mov 3,d1
 mov d1,(0,a3)                       /* D0 = 3: cic_h != 0 */
 call s2_cic_param,[],0
 cmp 0,a0
 beq .Lbh_err_dirty
 mov 4,d1
 mov d1,(0,a3)                       /* D0 = 4: cic_param != 0 */
 mov (0,a0),d0                       /* bayer_lo */
 mov d0,(8,a3)                       /* D2 = bayer_lo */
 cmp 0,d0
 beq .Lbh_err_dirty
 mov 5,d1
 mov d1,(0,a3)                       /* D0 = 5: bayer_lo != 0 */
 mov d0,(12,sp)                      /* cur_src */
 mov (8,a0),d0
 mov d0,(a53_fmt_pitch_val+0x40000000)
 mov (16,a0),d0
 mov d0,(a53_act_wh_val+0x40000000)

 /* Allocate 44 MiB from upper DDR pid=10 (813 MiB, d1=0), fallback pid=9 (719 MiB, d1=0) */
 mov 10,d0
 mov d0,(A53_POOL_ID_UC)
 mov 1,d0
 mov d0,(4,sp)
 mov 1433,d0
 mov d0,(8,sp)
 mov A53_POOL3_SZ,d0
 clr d1
 mov a53_pool_name,a0
 mov 10,a1
 call s2_pool_alloc,[d2,d3,a2,a3],52
 mov d0,(48,sp)                      /* raw_hi */
 cmp 0,d0
 bne .Lbh_pool_ok
 mov 9,d0
 mov d0,(A53_POOL_ID_UC)
 mov 1,d0
 mov d0,(4,sp)
 mov 1433,d0
 mov d0,(8,sp)
 mov A53_POOL3_SZ,d0
 clr d1
 mov a53_pool_name,a0
 mov 9,a1
 call s2_pool_alloc,[d2,d3,a2,a3],52
 mov d0,(48,sp)
.Lbh_pool_ok:
 mov A53_DIAG_UC,a3
 mov d0,(12,a3)                      /* D3 = pool3_raw */
 cmp 0,d0
 beq .Lbh_err_dirty
 mov 6,d1
 mov d1,(0,a3)                       /* D0 = 6: pool3 ok */

 /* Chunked 32-bit E143 DMA copy: 3912 x 8576 B = 33,549,312 B in 128-row slices */
 mov (48,sp),a0                      /* dst = stage_raw */
 mov (12,sp),a1                      /* src = bayer_lo */
 call a53_dma_raw,[d2,d3,a2,a3],48
 mov A53_DIAG_UC,a3
 mov d0,(16,a3)                      /* D4 = dma_rc */
 cmp 0,d0
 bne .Lbh_dma_err
 bra .Lbh_done

.Lbh_dma_err:
 mov 1,d0
 mov d0,(4,sp)
 mov 1454,d0
 mov d0,(8,sp)
 mov (48,sp),d0
 clr d1
 mov a53_pool_name,a0
 mov (A53_POOL_ID_UC),a1
 call s2_pool_free,[d2,d3,a2,a3],32
.Lbh_err_dirty:
 mov 1,d0
 mov d0,(A53_DIAG_DIRTY_UC)
.Lbh_rearm:
 mov 1,d0
 mov d0,(A53_ARMED_UC)
 bra .Lbh_ret

.Lbh_done:
 mov A53_DIAG_UC,a3
 mov 7,d1
 mov d1,(0,a3)                       /* D0 = 7: dma ok */
 /* Zero & initialize Control Page at uncached Pool-3 + A53_CTRL_OFF */
 mov (48,sp),d0
 mov d0,(A53_CAP_RAW_UC)
 call a53_init_ctrl,[d2,a2],16
 mov 5,d0
 mov d0,(A53_BG_DELAY_UC)            /* ~500ms settle for ex_hook to populate EXIF */
 mov d0,(A53_PROG_UC)
 mov 1,d0
 mov d0,(A53_JOB_READY_UC)
 mov A53_DIAG_UC,a3
 mov 8,d1
 mov d1,(0,a3)                       /* D0 = 8: ctrl ok + job queued */
.Lbh_ret:
 mov (36,sp),d0
 ret [d2,d3,a2,a3],80

/* a53_bg_poll: executed every 100ms from background worker om1_wk */
a53_bg_poll:
 /* Keep native RecView suppression synced with current slot + Filter ON/OFF */
 clr d0
 mov (FB_OFF),d1
 cmp 0,d1
 bne 10f
 mov (OM1_CUR_SLOT),d1
 add -1,d1
 cmp 20,d1
 bcc 10f
 mov PH_HAS_PHF,a0
 movbu (d1,a0),d0
10:
 mov d0,(A53_NO_RV_UC)

 mov (A53_JOB_READY_UC),d0
 cmp 1,d0
 beq 105f
 mov (A53_DIAG_DIRTY_UC),d0
 cmp 1,d0
 bne 101f
 clr d0
 mov d0,(A53_DIAG_DIRTY_UC)
 call a53_write_diag,[d2,d3,a2,a3],48
 bra 9f
101:
 /* OM-3-style A53 auto pre-warm & keep-warm: arm after first half-press + 2.0s idle on a .PHF roll;
  * power off automatically when Film Box is OFF or user switches to a non-.PHF slot. */
 mov (OM1_HOOK_HITS),d0
 cmp 0,d0
 beq .Lpw_off
 mov (OM1_PHYS_OK),d0
 cmp 1,d0
 bne .Lpw_off
 mov (OM1_A53_READY),d0
 cmp 1,d0
 bne .Lpw_off
 mov (FB_OFF),d0
 cmp 0,d0
 bne .Lpw_off
 mov (OM1_CUR_SLOT),d0
 add -1,d0
 cmp 20,d0
 bcc .Lpw_off
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d1
 cmp 1,d1
 bne .Lpw_off
 movbu (A53_WARM_FLAG),d0
 cmp 0,d0
 beq .Lpw_wait
 mov 1,d0
 mov d0,(A53_PW_STATE_UC)
 bra 9f
.Lpw_wait:
 mov (A53_PW_CNT_UC),d0
 inc d0
 mov d0,(A53_PW_CNT_UC)
 cmp 20,d0
 bcs 9f
 clr d0
 mov d0,(A53_FILM_LOADED_UC)
 movhu (a53_pwr_qid),d0
 exth d0
 mov 1,d1
 mov 0,a0
 call a53_pwr_sync,[d2,d3,a2,a3],72
 mov 1,d0
 mov d0,(A53_PW_STATE_UC)
 bra 9f
.Lpw_off:
 clr d0
 mov d0,(A53_PW_CNT_UC)
 mov (A53_PW_STATE_UC),d0
 cmp 1,d0
 bne 9f
 clr d0
 mov d0,(A53_PW_STATE_UC)
 mov d0,(A53_FILM_LOADED_UC)
 movbu (A53_WARM_FLAG),d0
 cmp 0,d0
 beq 9f
 movhu (a53_pwr_qid),d0
 exth d0
 clr d1
 mov 0,a0
 call a53_pwr_sync,[d2,d3,a2,a3],72
 bra 9f
105:
 mov (A53_BG_DELAY_UC),d0
 cmp 0,d0
 ble 11f
 add -1,d0
 mov d0,(A53_BG_DELAY_UC)
 bra 9f
11:
 clr d0
 mov d0,(A53_JOB_READY_UC)
 mov A53_DIAG_UC,a3
 mov 1,d0
 mov d0,(20,a3)                      /* D5 = 1: bg_poll entered */
 mov (A53_CAP_RAW_UC),d2
 cmp 0,d2
 beq 8f
 mov d2,(20,sp)                      /* save raw_hi */
 mov a53_cmd_stage,d0
 mov d0,(a53_cmd_buf+0x40000000)
 mov A53_XFER_UC,d0
 mov d0,(a53_dat_uc+0x40000000)
 mov A53_CTRL_STAGE_UC,a0
 mov a0,(24,sp)                      /* ctrl_stage_uc */
 /* Copy live EXIF parameters if ex_blk was captured */
 mov (OM1_EX_BLK_UC),a1
 cmp 0x60000000,a1
 bcs 2f
 cmp 0xc0000000,a1
 bcc 2f
 movhu (0x18b6,a1),d0
 movhu (0x18b8,a1),d1; asl 16,d1; or d1,d0; mov d0,(16,a0)
 movhu (0x18ba,a1),d0
 movhu (0x18bc,a1),d1; asl 16,d1; or d1,d0; mov d0,(20,a0)
 movhu (0x19a6,a1),d0
 movhu (0x19a8,a1),d1; asl 16,d1; or d1,d0; mov d0,(24,a0)
 movhu (0x19aa,a1),d0
 movhu (0x19ac,a1),d1; asl 16,d1; or d1,d0; mov d0,(28,a0)
 movhu (0x0012,a1),d0
 mov (A53_DATE_ON),d1
 cmp 1,d1
 bne 15f
 or 0x44540000,d0                    /* "DT" Date Back flag */
15:
 mov d0,(64,a0)
 mov (0x1038,a1),d0; mov d0,(68,a0)
 mov (0x103c,a1),d0; mov d0,(72,a0)
 mov (0x1060,a1),d0; mov d0,(76,a0)
 mov (0x1064,a1),d0; mov d0,(80,a0)
 mov (0x1058,a1),d0; mov d0,(84,a0)
 mov (0x105c,a1),d0; mov d0,(88,a0)
 movhu (0x106a,a1),d0; mov d0,(92,a0)
 /* DateTimeOriginal (20 B at ex_blk+0x0ff9 -> ctrl+96, byte-copied for odd alignment) */
 mov a1,a2; add 0x0ff9,a2
 mov a0,a3; add 96,a3
 mov 20,d2
16:
 movbu (a2),d0; movbu d0,(a3)
 inc a2; inc a3; add -1,d2; bne 16b
 /* LensModel (32 B at ex_blk+0x10d8 -> ctrl+116) */
 mov a1,a2; add 0x10d8,a2
 mov a0,a3; add 116,a3
 mov 32,d2
17:
 movbu (a2),d0; movbu d0,(a3)
 inc a2; inc a3; add -1,d2; bne 17b
 mov A53_DIAG_UC,a3
 mov 2,d0
 mov d0,(20,a3)                      /* D5 = 2: EXIF copied */
2:
 /* Load active P{jj}.PHF FIRST (before A53BENCH.DAT shares a53_xfer_buf!) and DMA-push to raw_hi + A53_PACK_OFF */
 mov (A53_CAP_SLOT_UC),d2
 cmp 20,d2
 bcc 47f
 mov d2,d0
 clr d1
41:
 cmp 10,d0; bcs 42f; add -10,d0; inc d1; bra 41b
42:
 add '0',d1; add '0',d0
 mov a53_phf_path,a0
 movbu d1,(11,a0); movbu d0,(12,a0)
 mov om1_mode_r,a1
 call OS_FOPEN,[],4
 cmp 0,a0
 beq 47f
 mov a0,a2                           /* fp */
 clr d3                              /* total_read */
43:
 mov A53_PACK_LEN + 1,d1
 sub d3,d1
 cmp 0,d1
 ble 45f
 cmp 32768,d1
 bls 44f
 mov 32768,d1
44:
 mov a53_xfer_buf,a0
 mov 1,d0
 mov a2,a1
 call fread,[d2,d3,a2,a3],24
 cmp 0,d0
 ble 45f
 mov d0,(28,sp)                      /* got */
 call FLUSH,[d2,d3],16
 mov (20,sp),a0
 add A53_PACK_OFF,a0
 add d3,a0                           /* dst = raw_hi + A53_PACK_OFF + total_read */
 mov A53_XFER_UC,a1                  /* src = uncached staging */
 mov (28,sp),d0
 add 63,d0
 and 0xffffffc0,d0                   /* round dma_len up to 64 B */
 call s2_dma_copy,[d2,d3,a2,a3],56
 mov (28,sp),d0
 add d0,d3
 bra 43b
45:
 mov a2,a0
 call OS_FCLOSE,[d2,a2,a3],16
 cmp A53_PACK_LEN,d3
 beq 46f
 cmp A53_PACK_V1_LEN,d3
 bne 47f
46:
 mov (24,sp),a0                      /* ctrl_stage_uc */
 mov A53_PACK_MAGIC,d0
 mov d0,(56,a0)                      /* ctrl[14] = "APHF" */
 mov (A53_CAP_SLOT_UC),d0
 mov d0,(60,a0)                      /* ctrl[15] = active slot */
 mov A53_DIAG_UC,a3
 mov 3,d0
 mov d0,(20,a3)                      /* D5 = 3: PHF ok */
47:
 /* Push finalized Control Page (EXIF + DT + APHF) from A53_CTRL_STAGE_UC to upper DDR */
 call FLUSH,[d2,d3],16
 mov (20,sp),a0
 add A53_CTRL_OFF,a0
 mov A53_CTRL_STAGE_UC,a1
 mov 256,d0
 call s2_dma_copy,[d2,d3,a2,a3],56

 /* Load A53BENCH.DAT SECOND into a53_xfer_buf if A53 cold or unloaded */
 movbu (A53_WARM_FLAG),d0
 cmp 0,d0
 beq 31f
 mov (A53_FILM_LOADED_UC),d0
 cmp 1,d0
 beq 5f
31:
 mov a53_uu_path,a0
 mov a53_xfer_buf,a1
 mov A53_UU_MAX,d0
 call om1_read_exact,[d2,d3,a2,a3],24
 cmp 0,d0
 ble 7f
 mov d0,(a53_uu_len+0x40000000)
 call FLUSH,[d2,d3],16
 mov A53_DIAG_UC,a3
 mov 4,d0
 mov d0,(20,a3)                      /* D5 = 4: A53BENCH.DAT + ctrl DMA ok */
5:
 /* Power on A53 Compute-Only if cold */
 mov A53_DIAG_UC,a3
 movbu (A53_WARM_FLAG),d0
 cmp 0,d0
 bne 55f
 clr d0
 mov d0,(A53_FILM_LOADED_UC)
 movhu (a53_pwr_qid),d0
 exth d0
 mov 1,d1
 mov 0,a0
 call a53_pwr_sync,[d2,d3,a2,a3],72
 mov A53_DIAG_UC,a3
 movbu (A53_WARM_FLAG),d1
 asl 24,d1
 and 0xffffff,d0
 or d1,d0
 mov d0,(24,a3)                      /* D6 = (warm<<24) | pwr_rc */
 cmp 0,d1
 beq 7f
 mov 5,d0
 mov d0,(20,a3)                      /* D5 = 5: A53 power on ok */
55:
 clr d0
 mov d0,(a53_c1_done+0x40000000)
 clr d0
 mov d0,(A53_REP_UC)
 call FLUSH,[d2,d3],16
 mov 1,d0
 mov a53_cpu1_worker,a0
 mov 0,a1
 call a53_cpu_rpc,[d2,d3,a2,a3],56
 mov A53_DIAG_UC,a3
 mov d0,(28,a3)                      /* D7 = rpc_rc */
 cmp 0,d0
 bne 7f
 mov 6,d0
 mov d0,(20,a3)                      /* D5 = 6: rpc ok */
 mov 2250,d2                         /* up to 45s (2250 x 20ms) */
6:
 mov (a53_c1_done+0x40000000),d0
 cmp 0,d0
 bne 65f
 mov 20,d0
 call sdl_dly_tsk,[d2,a2,a3],16
 add -1,d2
 bne 6b
65:
 /* Pull finalized 256 B Control Page from upper DDR into A53_CTRL_STAGE_UC */
 mov A53_CTRL_STAGE_UC,a0
 mov (20,sp),a1
 add A53_CTRL_OFF,a1
 mov 256,d0
 call s2_dma_copy,[d2,d3,a2,a3],56
 mov A53_DIAG_UC,a3
 mov 7,d0
 mov d0,(20,a3)                      /* D5 = 7: c1 done */
 /* If ctrl[8] == "JPG1" & 0 < ctrl[9] <= A53_JPG_MAX -> save DCF JPEG */
 mov (24,sp),a2
 mov (32,a2),d0
 mov d0,(36,a3)                      /* D9 = ctrl[8] */
 mov (36,a2),d1
 mov d1,(40,a3)                      /* D10 = jpg_len */
 cmp 0x4a504731,d0                   /* "JPG1" */
 beq 66f
 cmp 0x36344f4b,d0                   /* fallback "64OK" */
 bne 7f
66:
 mov (36,a2),d0                      /* jpg_len */
 cmp 0,d0
 beq 7f
 cmp A53_JPG_MAX,d0
 bhi 7f
 mov 1,d1
 mov d1,(A53_FILM_LOADED_UC)         /* only latch warm-mode after a verified A53 film JPEG */
 mov 8,d1
 mov d1,(20,a3)                      /* D5 = 8: ctrl8+len ok */
 call a53_save_dcf_jpg,[d2,d3,a2,a3],64
7:
 /* Free upper DDR pool (d1=0 matches stock pid=10), keep A53 warm so subsequent shots finish in ~3-4s */
 mov 1,d0
 mov d0,(4,sp)
 mov 1455,d0
 mov d0,(8,sp)
 mov (20,sp),d0
 clr d1
 mov a53_pool_name,a0
 mov (A53_POOL_ID_UC),a1
 call s2_pool_free,[d2,d3,a2,a3],32
 movbu (A53_WARM_FLAG),d0
 cmp 0,d0
 beq 8f
 mov 1,d0
 mov d0,(A53_PW_STATE_UC)
8:
 mov 1,d0
 mov d0,(A53_DIAG_DIRTY_UC)
 clr d0
 mov d0,(A53_PROG_UC)
 mov (OM1_A53_READY),d0
 cmp 1,d0
 bne 9f
 mov d0,(A53_ARMED_UC)               /* re-arm for next physical shot */
9:
 ret [d2,d3,a2,a3],64

/* a53_save_dcf_jpg(d0 = jpg_len): native E143 incremental DCF save & PlayDB registration */
a53_save_dcf_jpg:
 mov d0,(24,sp)
 call FLUSH,[d2,d3],16

 /* 1. Query live PlayDB newest folder & fnode (fallback 299OMSYS / seq) */
 mov (a53_dcf_seq+0x40000000),d3
 mov 299,d0
 mov d0,(28,sp)
 clr d0
 mov d0,(32,sp)                      /* inc_mode = 0 */
 call dcffnode_count,[d2,d3,a2],24   /* E143 expects d0=0 (clr d0) */
 cmp 0,d0
 beq 42f
 mov d0,d1
 clr d0
 call dcffnode_get,[d2,d3,a2,a3],36
 cmp 0,a0
 beq 42f
 mov a0,a2                           /* a2 = last_fnode */
 mov (8,a2),a1                       /* last_dnode */
 cmp 0,a1
 beq 415f
 movhu (22,a1),d0
 cmp 100,d0
 bcs 415f
 cmp 1000,d0
 bcc 415f
 mov d0,(28,sp)
415:
 movhu (38,a2),d0
 cmp 1,d0
 bcs 416f
 cmp 9999,d0
 bcc 416f
 mov d0,d3
416:
 /* 1B. Incremental DCF allocation via dcfnum_exec(cmd=1, DCFNUM_RECNUM) */
 mov (8,a2),a1
 cmp 0,a1
 beq 42f
 mov a53_dcf_req,a0
 clr d0
 mov 16,d1
417:
 mov d0,(0,a0)
 add 4,a0
 add -1,d1
 bne 417b
 mov a53_dcf_req,a0
 mov 1,d0
 movhu d0,(0,a0)                    /* req.cmd = 1 */
 mov (52,a2),d0
 mov d0,(16,a0)
 mov (56,a2),d0
 mov d0,(20,a0)
 add 7,a0
 add 11,a1
 mov 8,d1
418:
 movbu (a1),d0
 movbu d0,(a0)
 inc a1
 inc a0
 add -1,d1
 bne 418b
 mov a53_dcf_req,a0
 call dcfnum_exec,[d2,d3,a2,a3],36
 exthu d0
 cmp 0,d0
 bne 42f
 mov a53_dcf_req,a0
 mov (24,a0),a2                      /* allocated fnode* */
 cmp 0,a2
 beq 42f
 mov (8,a2),a1                       /* fnode->dnode */
 cmp 0,a1
 beq 42f
 movhu (22,a1),d0
 cmp 100,d0
 bcs 42f
 cmp 1000,d0
 bcc 42f
 mov d0,(28,sp)
 /* Format a53_dcf_path: C:\DCIM\{dir3}{dnode+11[0..4]}\{fnode+12..19}.JPG */
 mov a53_dcf_path,a0
 mov 100,d1; ext d0; div d1,d0; mov mdr,d2; add 48,d0
 movbu d0,(8,a0)
 mov d2,d0
 mov 10,d1; ext d0; div d1,d0; mov mdr,d2; add 48,d0
 movbu d0,(9,a0)
 add 48,d2
 movbu d2,(10,a0)
 mov a53_dcf_path,a0
 add 11,a0
 add 11,a1
 mov 5,d1
4191:
 movbu (a1),d0
 movbu d0,(a0)
 inc a1
 inc a0
 add -1,d1
 bne 4191b
 mov a53_dcf_path,a0
 add 17,a0
 mov a2,a1
 add 12,a1
 mov 8,d1
4192:
 movbu (a1),d0
 movbu d0,(a0)
 inc a1
 inc a0
 add -1,d1
 bne 4192b
 movhu (38,a2),d3
 mov d3,(a53_dcf_seq+0x40000000)
 mov 1,d0
 mov d0,(32,sp)                      /* inc_mode = 1 */
 bra 4225f

42:
 /* Fallback slot scan > d3 in existing dir_num */
 mov a53_dcf_path,a1
 mov (28,sp),d0
 mov 100,d1; ext d0; div d1,d0; mov mdr,d2; add 48,d0
 movbu d0,(8,a1); movbu d0,(18,a1)
 mov d2,d0
 mov 10,d1; ext d0; div d1,d0; mov mdr,d2; add 48,d0
 movbu d0,(9,a1); movbu d0,(19,a1)
 add 48,d2
 movbu d2,(10,a1); movbu d2,(20,a1)
 inc d3
 cmp 9999,d3
 bls 421f
 mov 9999,d3
421:
 mov a53_dcf_path,a1
 mov d3,d0
 mov 1000,d1; ext d0; div d1,d0; mov mdr,d2; add 48,d0; movbu d0,(21,a1)
 mov d2,d0
 mov 100,d1;  ext d0; div d1,d0; mov mdr,d2; add 48,d0; movbu d0,(22,a1)
 mov d2,d0
 mov 10,d1;   ext d0; div d1,d0; mov mdr,d2; add 48,d0; movbu d0,(23,a1)
 add 48,d2; movbu d2,(24,a1)
 mov a53_dcf_path,a0
 mov om1_mode_r,a1
 call OS_FOPEN,[],4
 cmp 0,a0
 beq 422f
 call OS_FCLOSE,[d2,a2,a3],16
 cmp 9999,d3
 bcs 42b
422:
 mov d3,(a53_dcf_seq+0x40000000)

4225:
 mov A53_DIAG_UC,a3
 mov 1,d0
 mov d0,(44,a3)                      /* D11 = 1: path allocated */
 /* 2. Open with "wd", fallback "w", write JPEG from uncached pool3 + A53_JPG_OFF */
 mov a53_dcf_path,a0
 mov a53_mwd,a1
 call OS_FOPEN,[],4
 cmp 0,a0
 bne 423f
 mov a53_dcf_path,a0
 mov a53_mw,a1
 call OS_FOPEN,[],4
 cmp 0,a0
 bne 423f
 mov A53_DIAG_UC,a3
 mov -1,d0
 mov d0,(44,a3)                      /* D11 = -1: fopen failed */
 bra 44f
423:
 mov A53_DIAG_UC,a3
 mov 2,d0
 mov d0,(44,a3)                      /* D11 = 2: fopen ok */
 mov a0,a2                           /* FILE* */
 mov (A53_CAP_RAW_UC),d0
 add A53_JPG_OFF,d0
 mov d0,(16,sp)                      /* cur_src in upper DDR */
.Ljpg_wr:
 mov (24,sp),d3                      /* rem */
 cmp 0,d3
 beq .Ljpg_wr_done
 cmp A53_XFER_CHUNK,d3
 bls 424f
 mov A53_XFER_CHUNK,d3
424:
 mov d3,(20,sp)                      /* unrounded chunk size */
 mov d3,d0
 add 63,d0
 and 0xffffffc0,d0                   /* round dma_len up to 64 B */
 mov A53_XFER_UC,a0
 mov (16,sp),a1
 call s2_dma_copy,[d2,d3,a2,a3],56
 mov A53_XFER_UC,a0
 mov 1,d0
 mov (20,sp),d1
 mov a2,a1
 call fwrite,[d2,d3,a2,a3],24
 mov (20,sp),d0
 mov (16,sp),d1
 add d0,d1
 mov d1,(16,sp)
 mov (24,sp),d1
 sub d0,d1
 mov d1,(24,sp)
 bra .Ljpg_wr
.Ljpg_wr_done:

 /* 3. Register in live PlayDB */
 mov (32,sp),d0
 cmp 1,d0
 bne 430f
 mov a53_dcf_req,a0
 mov (24,a0),a1
 mov 1,d0
 movbu d0,(88,a1)                    /* fnode+88 = 1 (JPEG) */
 mov 2,d0
 movhu d0,(0,a0)                     /* req.cmd = 2 (DCFNUM_RECNODE) */
 call dcfnum_exec,[d2,d3,a2,a3],36
 exthu d0
 cmp 0,d0
 bne 430f
 mov a2,a0
 call dcf_regist_file,[d2,a2,a3],16
 mov a2,a0
 call OS_FCLOSE,[d2,a2,a3],16
 mov A53_DIAG_UC,a3
 mov 3,d0
 mov d0,(44,a3)                      /* D11 = 3: inc DCF saved */
 mov 9,d0
 mov d0,(20,a3)                      /* D5 = 9: dcf saved */
 bra 44f

430:
 mov a2,a0
 call OS_FCLOSE,[d2,a2,a3],16
 mov a53_dcf_req,a0
 clr d0
 mov 16,d1
431:
 mov d0,(0,a0)
 add 4,a0
 add -1,d1
 bne 431b
 mov a53_dcf_req,a0
 call dcfnum_exec,[d2,d3,a2,a3],36
 mov A53_DIAG_UC,a3
 mov 4,d0
 mov d0,(44,a3)                      /* D11 = 4: fallback DCF saved */
 mov 9,d0
 mov d0,(20,a3)                      /* D5 = 9: dcf saved */
44:
 ret [d2,d3,a2,a3],64

/* CPU 1 RPC Worker: 10x Port 32 Heartbeat, uploads A53BENCH.DAT, runs /tmp/r4/a53raw64 over Port 14 */
a53_cpu1_worker:
 movm [d2,d3,a2,a3],(sp)
 add -48,sp

 /* 10x Port 32 Heartbeat */
 mov 10,d3
 clr d2
10:
 clr d0
 mov d0,(4,sp)
 mov 4,d0
 mov 32,d1
 mov 0,a0
 mov 0,a1
 call a53_isc_send,[d2],12
 cmp 0,d0
 blt 91f
 mov 32,d0
 mov 0,a0
 clr d1
 call a53_isc_recv,[],4
 cmp 0,d0
 blt 92f
 add -1,d3
 bne 10b

 mov (A53_FILM_LOADED_UC),d0
 cmp 1,d0
 beq 3f
 mov (a53_uu_len+0x40000000),d0
 cmp 0,d0
 beq 93f
 mov d0,(16,sp)
 clr d0
 mov d0,(12,sp)
1:
 mov (16,sp),d3
 cmp 3072,d3
 bls 2f
 mov 3072,d3
2:
 mov (a53_cmd_buf+0x40000000),a1
 mov a53_hdr_echo,a0
 call a53_put_str,[],0
 mov (a53_dat_uc+0x40000000),a0
 mov (12,sp),d0
 add d0,a0
 mov d3,d2
22:
 movbu (0,a0),d0; movbu d0,(0,a1)
 inc a0; inc a1; add -1,d2; bne 22b
 mov (12,sp),d0
 cmp 0,d0
 bne 23f
 mov a53_ftr_first,a0
 bra 24f
23:
 mov a53_ftr_app,a0
24:
 call a53_put_str,[],0
 clr d0; movbu d0,(0,a1)
 mov a1,d0
 mov (a53_cmd_buf+0x40000000),a0
 sub a0,d0
 call a53_c1_run_cmd,[d2,d3,a2,a3],64
 cmp 0,d0
 blt 93f
 mov (12,sp),d0; add d3,d0; mov d0,(12,sp)
 mov (16,sp),d0; sub d3,d0; mov d0,(16,sp)
 cmp 0,d0
 bne 1b
3:
 mov (a53_cmd_buf+0x40000000),a1
 mov (A53_FILM_LOADED_UC),d0
 cmp 1,d0
 beq 31f
 mov a53_exec_pre,a0
 bra 32f
31:
 mov a53_exec_warm,a0
32:
 call a53_put_str,[],0
 mov (A53_CAP_RAW_UC),d0
 call a53_put_hex8,[d2,d3],16
 mov a53_exec_post,a0
 call a53_put_str,[],0
 clr d0; movbu d0,(0,a1)
 mov a1,d0
 mov (a53_cmd_buf+0x40000000),a0
 sub a0,d0
 call a53_c1_run_cmd,[d2,d3,a2,a3],64
 cmp 0,d0
 blt 94f
 mov A53_DIAG_UC,a3
 mov 1,d0
 mov d0,(32,a3)                      /* D8 = 1: exec ok */

 /* Drain Port 47 for 24B report handle sent by /tmp/r4/a53send */
 mov 25,d3
33:
 mov 47,d0
 mov sp,a0
 add 20,a0
 mov 24,d1
 call a53_isc_poll,[d2],24
 cmp 0,d0
 bge 34f
 mov 10,d0
 call sdl_dly_tsk,[d2,a2,a3],16
 add -1,d3
 bne 33b
 bra 9f
34:
 mov sp,a0
 add 20,a0
 call a53_isc_attach,[],4
 cmp 0,a0
 bge 345f
 cmp -7,a0
 bge 36f
345:
 mov a0,d0
 cmp 0x80000000,d0
 bcc 346f
 add 0x40000000,d0
346:
 mov d0,a2
 mov (0,a2),d0
 cmp 0x52333541,d0                   /* "A53R" */
 bne 35f
 mov (4,a2),d2
 cmp 460,d2
 bls 347f
 mov 460,d2
347:
 cmp 0,d2
 beq 35f
 mov a2,a0
 add 16,a0
 mov A53_REP_UC,a1
 mov d2,d3
348:
 movbu (0,a0),d0
 movbu d0,(0,a1)
 inc a0; inc a1; add -1,d3; bne 348b
 clr d0
 movbu d0,(0,a1)
35:
 mov sp,a0
 add 20,a0
 call a53_isc_detach,[],4
36:
 mov sp,a0
 add 20,a0
 call a53_isc_free,[],4
 bra 9f
91:
 mov -21,d1; mov A53_DIAG_UC,a3; mov d1,(32,a3); bra 9f
92:
 mov -22,d1; mov A53_DIAG_UC,a3; mov d1,(32,a3); bra 9f
93:
 mov -30,d1; mov A53_DIAG_UC,a3; mov d1,(32,a3); bra 9f
94:
 mov -40,d1; mov A53_DIAG_UC,a3; mov d1,(32,a3)
9:
 mov 1,d0
 mov d0,(a53_c1_done+0x40000000)
 ret [d2,d3,a2,a3],64

/* a53_c1_run_cmd(a0=cmd_buf, d0=cmd_len): proven Port 14 ISC shell protocol */
a53_c1_run_cmd:
 mov a0,(8,sp)
 mov d0,(12,sp)
 mov sp,a0
 add 16,a0
 mov 4096,d0
 call a53_isc_alloc,[],4
 cmp 0,d0
 bne 88f
 mov sp,a0
 add 16,a0
 call a53_isc_attach,[],4
 cmp 0,a0
 bge 10f
 cmp -7,a0
 blt 10f
 mov -11,d2
 bra 80f
10:
 mov a0,a1
 mov (8,sp),a2
 mov (12,sp),d3
 cmp 0,d3
 beq 12f
11:
 movbu (0,a2),d0
 movbu d0,(0,a1)
 inc a2
 inc a1
 add -1,d3
 bne 11b
12:
 clr d0
 movbu d0,(0,a1)
 call FLUSH,[d2,d3],16
 mov sp,a0
 add 16,a0
 call a53_isc_detach,[],4
 cmp 0,d0
 bge 13f
 mov -12,d2
 bra 80f
13:
 clr d0
 mov d0,(4,sp)
 mov 4,d0
 mov 14,d1
 mov sp,a0
 add 16,a0
 mov 24,a1
 call a53_isc_send,[d2],12
 cmp 0,d0
 bge 14f
 mov -13,d2
 bra 80f
14:
 mov 14,d0
 mov 0,a0
 clr d1
 call a53_isc_recv,[],4
 mov d0,d2
80:
 mov sp,a0
 add 16,a0
 call a53_isc_free,[],4
 mov d2,d0
 ret [d2,d3,a2,a3],64
88:
 mov -10,d0
 ret [d2,d3,a2,a3],64

a53_put_str:
1:
 movbu (0,a0),d0
 cmp 0,d0
 beq 2f
 movbu d0,(0,a1)
 inc a0; inc a1; bra 1b
2:
 ret [],0

a53_put_hex8:
 mov 8,d2
 mov d0,d3
 mov a53_hex_tbl,a0
1:
 mov d3,d0
 lsr 28,d0
 and 15,d0
 movbu (d0,a0),d0
 movbu d0,(0,a1)
 inc a1
 asl 4,d3
 add -1,d2
 bne 1b
 ret [d2,d3],16

/* a53_write_diag: dumps A53_DIAG_UC[0..11] + hooks + EXIF/Date + path + rep to C:\OM3MOD\OM1A53.TXT */
a53_write_diag:
 mov a53_txt_buf,a1
 mov a53_d_hdr,a0; call a53_put_str,[],0
 mov (OM1_HOOK_HITS),d0; call a53_put_hex8,[d2,d3],16
 mov '/',d0; movbu d0,(a1); inc a1
 mov (OM1_HOOK_HITS+24),d0; call a53_put_hex8,[d2,d3],16
 mov '/',d0; movbu d0,(a1); inc a1
 mov (OM1_HOOK_HITS+20),d0; call a53_put_hex8,[d2,d3],16
 mov '/',d0; movbu d0,(a1); inc a1
 mov (OM1_HOOK_HITS+8),d0; call a53_put_hex8,[d2,d3],16
 mov '/',d0; movbu d0,(a1); inc a1
 mov (OM1_HOOK_HITS+12),d0; call a53_put_hex8,[d2,d3],16
 mov '/',d0; movbu d0,(a1); inc a1
 mov (OM1_MX_LV_HITS),d0; call a53_put_hex8,[d2,d3],16
 mov a53_d_pid,a0; call a53_put_str,[],0
 mov (A53_POOL_ID_UC),d0; call a53_put_hex8,[d2,d3],16
 mov a53_d_dt,a0; call a53_put_str,[],0
 mov (A53_DATE_ON),d0; call a53_put_hex8,[d2,d3],16
 mov a53_d_ex,a0; call a53_put_str,[],0
 mov (OM1_EX_BLK_UC),d0; call a53_put_hex8,[d2,d3],16
 mov a53_d_d0,a0; call a53_put_str,[],0
 mov A53_DIAG_UC,a2
 mov (0,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (4,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (8,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (12,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (16,a2),d0; call a53_put_hex8,[d2,d3],16
 mov a53_d_d5,a0; call a53_put_str,[],0
 mov (20,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (24,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (28,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (32,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (36,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (40,a2),d0; call a53_put_hex8,[d2,d3],16
 mov ' ',d0; movbu d0,(a1); inc a1
 mov (44,a2),d0; call a53_put_hex8,[d2,d3],16
 mov a53_d_path,a0; call a53_put_str,[],0
 mov a53_dcf_path,a0; call a53_put_str,[],0
 mov a53_d_rep,a0; call a53_put_str,[],0
 mov A53_REP_UC,a0; call a53_put_str,[],0
 mov a53_d_end,a0; call a53_put_str,[],0
 mov a1,d0
 mov a53_txt_buf,a0
 sub a0,d0
 mov d0,(20,sp)
 mov a53_diag_path,a0
 mov a53_mw,a1
 call OS_FOPEN,[],4
 cmp 0,a0
 beq 9f
 mov a0,a2
 mov a53_txt_buf,a0
 mov 1,d0
 mov (20,sp),d1
 mov a2,a1
 call fwrite,[d2,d3,a2,a3],24
 mov a2,a0
 call OS_FCLOSE,[d2,a2,a3],16
9:
 ret [d2,d3,a2,a3],48

 .balign 4
a53_c1_done:  .long 0
a53_uu_len:   .long 0
a53_cmd_buf:  .long 0
a53_dat_uc:   .long 0
a53_diag_dy:  .long 0
a53_dcf_seq:  .long 9000
a53_dcf_req:  .space 64
 .balign 64
a53_diag:     .space 64
a53_rep_buf:  .space 512
a53_txt_buf:  .space 896
 .set A53_DIAG_UC,       a53_diag+0x40000000
 .set A53_DIAG_DIRTY_UC, a53_diag_dy+0x40000000
 .set A53_REP_UC,        a53_rep_buf+0x40000000
a53_hex_tbl:  .ascii "0123456789abcdef"
a53_pool_name:.asciz "a53raw"
a53_mwd:      .asciz "wd"
a53_mw:       .asciz "w"
a53_uu_path:  .asciz "C:\\OM3MOD\\A53BENCH.DAT"
a53_phf_path: .asciz "C:\\OM3MOD\\P00.PHF"
a53_dcf_path: .asciz "C:\\DCIM\\299OMSYS\\P2999001.JPG"
a53_diag_path:.asciz "C:\\OM3MOD\\OM1A53.TXT"
a53_d_hdr:    .asciz "OM1A53 v5 hits="
a53_d_pid:    .asciz " pid="
a53_d_dt:     .asciz " date="
a53_d_ex:     .asciz " ex="
a53_d_d0:     .asciz "\nD0..4="
a53_d_d5:     .asciz "\nD5..11="
a53_d_path:   .asciz "\nPATH="
a53_d_rep:    .asciz "\nREP="
a53_d_end:    .asciz "\n---END---\n"
a53_hdr_echo: .asciz ":cc echo -n '"
a53_ftr_first:.asciz "' >/tmp/b.s"
a53_ftr_app:  .asciz "' >>/tmp/b.s"
a53_exec_pre: .asciz ":cc rm -rf /tmp/r4 && mkdir /tmp/r4 && tr jkvw '\\045\\047\\012\\134' </tmp/b.s >/tmp/b.uu && uudecode /tmp/b.uu && zcat /tmp/b.gz | tar -xf - -C /tmp/r4 && /tmp/r4/a53raw64 "
a53_exec_warm:.asciz ":cc /tmp/r4/a53raw64 "
a53_exec_post:.asciz " 02c00000 >/tmp/rep64.txt 2>&1; /tmp/r4/a53send /tmp/rep64.txt"
 .balign 64
a53_ctrl_stage: .space 256
a53_cmd_stage:  .space 4096
a53_xfer_buf:   .space 98304
 .set A53_CTRL_STAGE_UC, a53_ctrl_stage+0x40000000
 .set A53_XFER_UC,       a53_xfer_buf+0x40000000
 .balign 4
