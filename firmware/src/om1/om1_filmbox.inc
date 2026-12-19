/* Walk-up Film Box UI + Key/Clock/Touch hooks for OM SYSTEM OM-1 (E143 v1.9).
 * Renders onto the private 8-bit OSD1 surface (FB_PAGES) with transparent live-view
 * aperture (298,94,574x430). Open/close via Delete (0x01000026) in live view 0x0801. */

.section .hook_fb_key,"ax"
 jmp fb_dispatch                     /* stock 0x6109f60d (5 B): mov a0,(4,sp); mov 0,a3; mov a3,a2 */

.section .hook_fb_clock,"ax"
 jmp fb_gui_clock                    /* stock 0x610e3a53 (5 B): mov (396,sp),d0; cmp d3,d0 */

.section .hook_fb_touch,"ax"
 jmp fb_touch_entry                  /* stock 0x6117c2ab (7 B): mov a1,a2; mov fb_touch_d0,d0 */
 nop
 nop

.section .fb_runtime,"ax"

fb_dispatch:
 mov a0,(4,sp)
 mov d0,d2
 mov d1,d3
 mov a1,a2
 mov mdr,d0
 mov d0,a3
 mov d2,d0
 mov (40,sp),a0
 call fb_event,[d2,d3,a2,a3],28
 mov a3,d1
 mov d1,mdr
 cmp 0,d0
 bne fb_handled
 mov d2,d0
 mov d3,d1
 mov a2,a1
 mov (4,sp),a0
 mov 0,a3
 mov a3,a2
 jmp dl_walk
fb_handled:
 mov (40,sp),a0
 mov (204,a0),d0
 cmp 1,d0
 mov 1,d0
 bne 1f
 mov d0,(200,a0)
 bra 2f
1:
 mov d0,(192,a0)
2:
 mov d0,(32,a0)
 ret [d2,d3,a2,a3],36

fb_gui_clock:
 mov (396,sp),d0
 mov (SEC_READY),d1
 and 32,d1
 beq 2f
 cmp 1,d0
 bne 2f
 mov (OM1_LG_TID),d0
 cmp 0,d0
 bne 1f
 mov (SECBITS),d0
 and 0x3ff,d0
 cmp 0x3ff,d0
 bne 1f
 mov (MS_A),d0; cmp 61440,d0; beq 10f
 mov (MS_B),d0; cmp 61440,d0; beq 10f
 mov (MS_C),d0; cmp 61440,d0; bne 1f
10:
 call lg_mkw,[d2,d3,a2,a3],32
1:
 mov (FB_SLOT),d0
 cmp 0,d0
 beq 19f
 /* Check 1.5s held OK toggle */
 mov (FB_OK_START),d0
 cmp 0,d0
 beq 11f
 mov (FB_OK_HELD),d1
 cmp 0,d1
 bne 11f
 mov (USCLK),d1
 sub d1,d0                           /* E143 USCLK counts DOWN: elapsed = start - now */
 and 0x7fffffff,d0
 mov d0,d1
 mov 1500000,d0
 cmp d0,d1
 bcs 11f
 call fb_toggle_off,[d2,d3,a2,a3],20
11:
 /* Ensure OSD1 remains cleanly refreshed & closed if user left live view */
 movhu (LG_GUI),d0
 cmp 0x0801,d0
 beq 19f
 call fb_close,[d2,d3,a2,a3],24
19:
2:
 mov (396,sp),d0
 cmp d3,d0
 jmp fb_gui_resume

fb_touch_entry:
 mov (SEC_READY),d0
 and 32,d0
 beq 9f
 mov (FB_SLOT),d0
 mov (A53_PROG_UC),d1
 or d1,d0
 cmp 0,d0
 beq 9f
 mov (a1),d0
 cmp 0x0400001e,d0
 beq 1f
 cmp 0x0400001f,d0
 beq 1f
 cmp 0x04000020,d0
 bne 9f
1:
 mov 999,d0
 mov d0,(12,a1)
 mov d0,(16,a1)
9:
 mov a1,a2                           /* displaced 7 B at 0x6117c2ab */
 mov fb_touch_d0,d0
 jmp fb_touch_stock

.section .om1_ext,"ax"

fb_event:
 mov d0,d2                           /* event id */
 mov (SEC_READY),d1
 and 32,d1
 beq fb_pass
 movhu (LG_GUI),d1
 cmp 0x0801,d1
 beq 1f
 mov (FB_SLOT),d0
 cmp 0,d0
 beq fb_pass
 call fb_close,[d2,d3,a2,a3],24
 bra fb_pass
1:
 /* During active A53 darkroom development, absorb shutter/OK/touch */
 mov (A53_PROG_UC),d0
 cmp 0,d0
 beq 2f
 mov d2,d0
 add -0x01000000,d0
 cmp 7,d0
 bls fb_take
 mov d2,d0
 add -0x03000070,d0
 cmp 15,d0
 bls fb_take
 bra fb_pass
2:
 /* Absorb spurious release edge of key that opened Film Box */
 mov (FB_RELEASE),d1
 cmp 0,d1
 beq 3f
 mov d2,d0
 sub d1,d0
 cmp 3,d0
 bhi 3f
 clr d0
 mov d0,(FB_RELEASE)
 bra fb_take
3:
 mov (FB_SLOT),d0
 cmp 0,d0
 bne fb_open_events
 /* Closed: open Film Box on Delete/Trash key press (0x01000026) */
 cmp 0x01000026,d2
 bne fb_pass
 mov 0x01000026,d0
 mov d0,(FB_RELEASE)
 call fb_open,[d2,d3,a2,a3],24
 bra fb_take

fb_open_events:
 /* Ignore Live View touch while Film Box open */
 mov d2,d0
 add -0x03000070,d0
 cmp 15,d0
 bls fb_take
 /* Delete (0x01000026), MENU (0x0100001e), or S1 (0x01000002): commit current & close */
 cmp 0x01000026,d2; beq fb_do_close
 cmp 0x0100001e,d2; beq fb_do_close
 cmp 0x01000002,d2; beq fb_do_close
 /* INFO (0x0100002e/2f): toggle Date Back on physical rolls */
 cmp 0x0100002e,d2; beq fb_date_down
 cmp 0x0100002f,d2; beq fb_date_up
 /* OK press (0x0100001a) starts 1.5s hold timer; release (0x0100001b) confirms & closes unless held */
 cmp 0x0100001a,d2; beq fb_ok_down
 cmp 0x0100001b,d2; beq fb_ok_up
 /* Arrows: Up (0x0a), Down (0x0e), Left (0x12), Right (0x16) and their releases */
 mov d2,d1
 add -0x0100000a,d1
 cmp 15,d1
 bhi 5f
 mov d1,d0
 and 3,d0
 bne fb_take
 btst 4,d1
 mov -1,d2
 beq 4f
 mov 1,d2
4:
 call fb_step_slot,[d2,d3,a2,a3],24
 bra fb_take
5:
 /* Dials: 0x01010002 / 0x01010003 / 0x01010005 */
 cmp 0x01010002,d2; beq 6f
 cmp 0x01010003,d2; beq 6f
 cmp 0x01010005,d2; beq 6f
 bra fb_pass
6:
 mov d2,d0
 call fb_dial_delta,[d2,a2],16
 cmp 0,d0
 beq fb_take
 mov 1,d2
 cmp 0,d0
 bgt 4b
 mov -1,d2
 bra 4b

fb_date_down:
 mov (FB_DATE_HELD),d0
 cmp 0,d0
 bne fb_take
 mov 1,d0
 mov d0,(FB_DATE_HELD)
 mov (FB_SLOT),d0
 add -1,d0
 cmp 20,d0
 bcc fb_take
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d0
 cmp 1,d0
 bne fb_take
 mov (A53_DATE_ON),d0
 xor 1,d0
 mov d0,(A53_DATE_ON)
 call fb_paint_and_bind,[d2,d3,a2,a3],24
 bra fb_take
fb_date_up:
 clr d0
 mov d0,(FB_DATE_HELD)
 bra fb_take

fb_ok_down:
 mov (FB_OK_START),d0
 cmp 0,d0
 bne fb_take
 mov (USCLK),d0
 cmp 0,d0
 bne 1f
 mov 1,d0
1:
 mov d0,(FB_OK_START)
 clr d0
 mov d0,(FB_OK_HELD)
 bra fb_take

fb_ok_up:
 clr d0
 mov d0,(FB_OK_START)
 mov (FB_OK_HELD),d0
 cmp 0,d0
 beq fb_do_close
 clr d0
 mov d0,(FB_OK_HELD)
 bra fb_take

fb_toggle_off:
 mov 1,d0
 mov d0,(FB_OK_HELD)
 mov (FB_OFF),d0
 xor 1,d0
 mov d0,(FB_OFF)
 call fb_paint_and_bind,[d2,d3,a2,a3],24
 ret [d2,d3,a2,a3],20

fb_do_close:
 call fb_close,[d2,d3,a2,a3],24
fb_take:
 mov 1,d0
 ret [d2,d3,a2,a3],28
fb_pass:
 clr d0
 ret [d2,d3,a2,a3],28

fb_open:
 call om1_quick_scan_phys,[d2,d3,a2,a3],24
 call om1_load_card,[d2,d3,a2,a3],32
 call fb_pages_init,[d2,d3,a2,a3],24
 cmp 0,d0
 beq 9f
 mov (OM1_CUR_SLOT),d0
 cmp 1,d0
 bcs 1f
 cmp NF,d0
 bls 2f
1:
 mov 1,d0
 mov d0,(OM1_CUR_SLOT)
2:
 mov d0,(FB_SLOT)
 clr d0
 mov d0,(FB_OK_START)
 mov d0,(FB_OK_HELD)
 mov d0,(FB_DATE_HELD)
 call fb_paint_and_bind,[d2,d3,a2,a3],24
9:
 ret [d2,d3,a2,a3],24

fb_step_slot:                         /* d2 = +1 or -1 */
 mov d2,(FB_DIRECTION)
 mov (FB_SLOT),d0
 add d2,d0
 cmp 1,d0
 bge 1f
 mov NF,d0
1:
 cmp NF,d0
 ble 2f
 mov 1,d0
2:
 mov d0,(FB_SLOT)
 mov d0,(OM1_CUR_SLOT)
 clr d0
 mov d0,(FB_OFF)
 call fb_paint_and_bind,[d2,d3,a2,a3],24
 ret [d2,d3,a2,a3],24

fb_close:
 clr d0
 mov d0,(FB_SLOT)
 mov d0,(FB_OK_START)
 mov d0,(FB_OK_HELD)
 call fb_osd_restore,[d2,d3],12
 call fb_retire_pages,[d2,d3,a2,a3],20
 ret [d2,d3,a2,a3],24

fb_paint_and_bind:
 mov (FB_PAGES),a2
 cmp 0,a2
 beq 9f
 call fb_rim_paint,[d2,d3,a2,a3],40
 mov 2,d0
 call fb_osd_hide,[d2,d3],12
9:
 ret [d2,d3,a2,a3],24

/* ---- Film Box OSD1 Renderer ----
 * Paints 900x600 8-bit surface at FB_PAGES using TFT pitch (0x9bb903b4). */
fb_rim_paint:
 mov (FB_PAGES),a2
 cmp 0,a2
 beq 9f
 /* Determine live VSC stride word (default 104 = 1664 B) */
 mov (0x9bb90060),d2
 btst 0x24,d2
 beq 1f
 mov (0x9bb903b4),d2
 cmp 64,d2
 bcs 1f
 cmp 128,d2
 bhi 1f
 btst 7,d2
 beq 2f
1:
 mov 104,d2
2:
 mov d2,(-4,a2)
 asl 4,d2
 mov d2,(4,sp)                      /* row_bytes */
 /* 1. Unpack right-side Film Gate RLE (includes transparent aperture at 298..873 x 94..523) */
 mov a2,a0
 mov (4,sp),d2
 add -1024,d2                        /* 256 words = 1024 B unpacked per row */
 mov 256,d3
 mov fb_rim_runs,a1
 mov fb_rim_words,a3
3:
 movbu (a1),d0
 cmp 0,d0
 beq 5f
 sub d0,d3
 movbu (1,a1),d1
 add 2,a1
 asl2 d1
 mov (d1,a3),d1
4:
 mov d1,(a0)
 inc4 a0
 add -1,d0
 bne 4b
 cmp 0,d3
 bne 3b
 add d2,a0
 mov 256,d3
 bra 3b
5:
 /* 2. Fill left panel x=0..269 (270 bytes/row) dark background FB_RIM_BG + right divider x=270 (idx 77) */
 mov (FB_PAGES),a2
 mov FB_RIM_BG,d0
 mov d0,d1; asl 8,d1; or d1,d0
 mov d0,d1; asl 16,d1; or d1,d0       /* 4x FB_RIM_BG */
 mov 600,d3
6:
 mov a2,a0
 mov 67,d2                           /* 67*4 = 268 B */
7:
 mov d0,(a0)
 inc4 a0
 add -1,d2
 bne 7b
 movbu d0,(a0)
 movbu d0,(1,a0)
 mov 77,d1
 movbu d1,(2,a0)                     /* vertical separator at x=270 */
 mov (4,sp),d1
 add d1,a2
 add -1,d3
 bne 6b

 /* 3. Draw header strip ("NN / 20" at x=24, y=14) + rule y=48 */
 mov (FB_PAGES),a0
 mov (4,sp),d0
 mov 48,d1
 mulu d1,d0
 add d0,a0
 mov 77,d1
 mov 246,d2
 add 12,a0
8:
 movbu d1,(a0)
 inc a0
 add -1,d2
 bne 8b

 mov (FB_SLOT),d0
 clr d1
 mov '0',d2
90:
 cmp 10,d0
 bcs 91f
 add -10,d0
 inc d2
 bra 90b
91:
 add '0',d0
 mov sp,a0; add 12,a0
 movbu d2,(a0); movbu d0,(1,a0)
 mov ' ',d1; movbu d1,(2,a0)
 mov '/',d1; movbu d1,(3,a0)
 movbu d1,(4,a0)
 mov ' ',d1; movbu d1,(4,a0)
 mov '2',d1; movbu d1,(5,a0)
 mov '0',d1; movbu d1,(6,a0)
 clr d1; movbu d1,(7,a0)
 mov (FB_PAGES),a1
 mov (4,sp),d0
 mov 10,d1
 mulu d1,d0
 add d0,a1
 add 24,a1
 mov (4,sp),d0
 mov 78,d1
 call fb_osd_text,[d2,d3,a2,a3],32

 /* 4. Draw 5 film rows around FB_SLOT (offsets -2, -1, 0, +1, +2) at y=60 + 82*k */
 clr d3                              /* k = 0..4 */
fb_rows_loop:
 mov d3,(8,sp)
 mov (FB_SLOT),d0
 add -2,d0
 add d3,d0
 cmp 1,d0
 bge 10f
 add NF,d0
10:
 cmp NF,d0
 ble 11f
 add -NF,d0
11:
 mov d0,(12,sp)                      /* row_slot 1..20 */
 mov 82,d1
 mulu d3,d1
 add 60,d1                           /* y_row = 60 + 82*k */
 mov (4,sp),d0
 mulu d1,d0
 mov (FB_PAGES),a2
 add d0,a2
 add 14,a2                           /* top-left (14, y_row), box w=244, h=74 */
 mov (8,sp),d3
 cmp 2,d3
 bne 12f
 /* Active row highlight border (idx 79) + bright slot bar */
 mov a2,a0
 mov 244,d2
 mov 79,d1
13:
 movbu d1,(a0)
 mov (4,sp),d0; asl 2,d0; mov d0,a1; add a0,a1
 inc a0
 add -1,d2
 bne 13b
 /* Bottom border + left/right 2px vertical accents */
 mov 74,d2
 mov a2,a0
14:
 mov 79,d1
 movbu d1,(a0)
 movbu d1,(1,a0)
 movbu d1,(242,a0)
 movbu d1,(243,a0)
 mov (4,sp),d0
 add d0,a0
 add -1,d2
 bne 14b
 mov a0,a1
 mov 244,d2
 mov 79,d1
15:
 movbu d1,(a1)
 inc a1
 add -1,d2
 bne 15b
12:
 /* Resolve row name pointer into a0: LOOKS_UC+1312+16*(slot-1) or fb_names+16*... */
 mov (12,sp),d0
 add -1,d0
 asl 4,d0
 mov OM1_LOOKS_OK,a1
 mov (a1),d1
 cmp 1,d1
 bne 16f
 mov OM1_LOOKS_UC+1312,a0
 add d0,a0
 movbu (a0),d1
 cmp 0,d1
 bne 17f
16:
 mov fb_names,a0
 add d0,a0
17:
 mov (8,sp),d3
 mov 82,d1
 mulu d3,d1
 add 74,d1
 mov (4,sp),d0
 mulu d1,d0
 mov (FB_PAGES),a1
 add d0,a1
 add 26,a1
 mov (4,sp),d0
 mov 78,d1
 mov (8,sp),d3
 cmp 2,d3
 beq 18f
 mov 77,d1
18:
 call fb_osd_text,[d2,d3,a2,a3],32

 /* If active row has PH_HAS_PHF[slot-1] == 1, draw rainbow bar (idx 79) under name */
 mov (12,sp),d0
 add -1,d0
 cmp 20,d0
 bcc 19f
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d1
 cmp 1,d1
 bne 19f
 mov (8,sp),d3
 mov 82,d1
 mulu d3,d1
 add 114,d1
 mov (4,sp),d0
 mulu d1,d0
 mov (FB_PAGES),a1
 add d0,a1
 add 26,a1
 mov 120,d2
 mov 79,d1
 mov (FB_OFF),d0
 cmp 0,d0
 beq 20f
 mov 77,d1
20:
 movbu d1,(a1)
 inc a1
 add -1,d2
 bne 20b
19:
 mov (8,sp),d3
 inc d3
 cmp 5,d3
 bcs fb_rows_loop

 /* 5. Bottom Filter ON/OFF pill (y=528, x=14) & Date Back pill (y=562, x=14) */
 mov fb_hint_on,a0
 mov 78,d1
 mov (FB_OFF),d0
 cmp 0,d0
 beq 21f
 mov fb_hint_off,a0
 mov 77,d1
21:
 mov (FB_PAGES),a1
 mov (4,sp),d0
 mov 528,d2
 mulu d2,d0
 add d0,a1
 add 14,a1
 mov (4,sp),d0
 mov 240,d2
 mov 30,d3
 call fb_osd_stamp1,[d2,d3,a2,a3],32

 mov (FB_SLOT),d0
 add -1,d0
 mov fb_date_na,a0
 mov 77,d1
 cmp 20,d0
 bcc 22f
 mov PH_HAS_PHF,a2
 movbu (d0,a2),d2
 cmp 1,d2
 bne 22f
 mov fb_date_off,a0
 mov 78,d1
 mov (A53_DATE_ON),d2
 cmp 1,d2
 bne 22f
 mov fb_date_on,a0
 mov 79,d1
22:
 mov (FB_PAGES),a1
 mov (4,sp),d0
 mov 562,d2
 mulu d2,d0
 add d0,a1
 add 14,a1
 mov (4,sp),d0
 mov 240,d2
 mov 30,d3
 call fb_osd_stamp1,[d2,d3,a2,a3],32

 /* 6. Right-bottom Mode | Category | ISO metadata bar (reusing fb_rim_meta layout at y=552) */
 mov (FB_SLOT),d0
 call om1_rim_meta,[d2,d3,a2,a3],40
9:
 ret [d2,d3,a2,a3],40

/* fb_osd_text(a0=asciz, a1=osd_dst, d0=pitch_bytes, d1=ink_idx): draws up to 16 chars */
fb_osd_text:
 mov a0,a2
 mov a1,a3
 mov d0,(4,sp)
 mov d1,(8,sp)
 mov 16,d3
1:
 movbu (a2),d0
 cmp 0,d0
 beq 5f
 inc a2
 add -32,d0
 cmp 95,d0
 bcs 2f
 mov 31,d0
2:
 mov fb_advances,a0
 movbu (d0,a0),d1
 mov d1,(12,sp)
 mov 192,d1
 mulu d1,d0
 mov fb_font,a0
 add d0,a0
 /* 2-bit glyph 24x32 (6 bytes/row, 4 px/byte) onto 8-bit OSD */
 mov a3,(16,sp)
 mov 32,d2
3:
 mov (16,sp),a1
 mov 6,d1
 mov d1,(20,sp)
4:
 movbu (a0),d0
 inc a0
 mov (8,sp),d1
 btst 0xc0,d0; beq 40f; movbu d1,(0,a1)
40:
 btst 0x30,d0; beq 41f; movbu d1,(1,a1)
41:
 btst 0x0c,d0; beq 42f; movbu d1,(2,a1)
42:
 btst 0x03,d0; beq 43f; movbu d1,(3,a1)
43:
 add 4,a1
 mov (20,sp),d0
 add -1,d0
 mov d0,(20,sp)
 bne 4b
 mov (16,sp),a1
 mov (4,sp),d0
 add d0,a1
 mov a1,(16,sp)
 add -1,d2
 bne 3b
 mov (12,sp),d0
 add d0,a3
 add -1,d3
 bne 1b
5:
 ret [d2,d3,a2,a3],32

/* fb_osd_stamp1(a0=1bpp_msb, a1=osd_dst, d0=pitch_bytes, d1=ink_idx, d2=width_px, d3=rows) */
fb_osd_stamp1:
 mov d0,(4,sp)
 mov d1,(8,sp)
 lsr 3,d2                            /* bytes per bitmap row */
 mov d2,(12,sp)
1:
 mov a1,(16,sp)
 mov (12,sp),d2
2:
 movbu (a0),d0
 inc a0
 mov (8,sp),d1
 btst 128,d0; beq 30f; movbu d1,(0,a1)
30: btst 64,d0; beq 31f; movbu d1,(1,a1)
31: btst 32,d0; beq 32f; movbu d1,(2,a1)
32: btst 16,d0; beq 33f; movbu d1,(3,a1)
33: btst 8,d0;  beq 34f; movbu d1,(4,a1)
34: btst 4,d0;  beq 35f; movbu d1,(5,a1)
35: btst 2,d0;  beq 36f; movbu d1,(6,a1)
36: btst 1,d0;  beq 37f; movbu d1,(7,a1)
37:
 add 8,a1
 add -1,d2
 bne 2b
 mov (16,sp),a1
 mov (4,sp),d0
 add d0,a1
 add -1,d3
 bne 1b
 ret [d2,d3,a2,a3],32

fb_stock_cat:
 .byte 0,0,0,0,0,2,3,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,2
fb_stock_iso:
 .byte 2,4,4,6,4,7,8,3,8,9,10,6,6,6,2,1,2,2,0,4,5,4,7
 .balign 4

/* om1_rim_meta(d0=slot 1..20): stamps Mode | Category | ISO at y=552, x=344/534/724 */
om1_rim_meta:
 cmp 1,d0; bcs 9f
 cmp 20,d0; bhi 9f
 add -1,d0
 mov d0,(4,sp)
 mov (FB_PAGES),a2
 cmp 0,a2
 beq 9f
 mov (-4,a2),d0
 asl 4,d0
 mov d0,(12,sp)                      /* pitch bytes */
 /* Mode & Category */
 clr d2; mov 4,d3; mov 11,d0; mov d0,(16,sp)
 mov (4,sp),d0
 mov PH_HAS_PHF,a0
 movbu (d0,a0),d1
 cmp 1,d1
 bne 1f
 mov 1,d2; clr d3
 mov (OM1_PHYS_OK),d1
 cmp 1,d1
 bne 1f
 asl 6,d0
 mov OM1_PHYS_UC+32,a0
 add d0,a0
 movbu (5,a0),d0
 cmp 23,d0
 bcc 1f
 mov fb_stock_cat,a1; movbu (d0,a1),d3
 mov fb_stock_iso,a1; movbu (d0,a1),d0; mov d0,(16,sp)
1:
 mov d2,(4,sp)
 mov d3,(20,sp)
 mov (12,sp),d0
 mov 552,d1
 mulu d1,d0
 add d0,a2
 mov a2,(8,sp)
 /* Stamp Mode (x=344) */
 mov (4,sp),d0; mov 312,d1; mulu d1,d0
 mov fb_meta_mode,a0; add d0,a0
 mov (8,sp),a1; add 344,a1
 mov (12,sp),d0
 mov 78,d1
 mov (4,sp),d2; cmp 1,d2; bne 2f; mov 79,d1
2:
 mov 104,d2; mov 24,d3
 call fb_osd_stamp1,[d2,d3,a2,a3],32
 /* Stamp Cat (x=534) */
 mov (20,sp),d0; mov 312,d1; mulu d1,d0
 mov fb_meta_cat,a0; add d0,a0
 mov (8,sp),a1; add 534,a1
 mov (12,sp),d0; mov 78,d1; mov 104,d2; mov 24,d3
 call fb_osd_stamp1,[d2,d3,a2,a3],32
 /* Stamp ISO (x=724) */
 mov (16,sp),d0; mov 312,d1; mulu d1,d0
 mov fb_meta_iso,a0; add d0,a0
 mov (8,sp),a1; add 724,a1
 mov (12,sp),d0; mov 78,d1; mov 104,d2; mov 24,d3
 call fb_osd_stamp1,[d2,d3,a2,a3],32
9:
 ret [d2,d3,a2,a3],40
