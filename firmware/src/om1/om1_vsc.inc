/* Dual-channel VSC OSD1 & DMA gate + private OSD1 buffer manager for OM-1 (E143 v1.9).
 * Hardware registers identical to E147: ch=1 EVF (0x9bb88000), ch=2 TFT (0x9bb90000).
 * Differences verified on E143: VSC_DMA_MASK = 0xa32ddd40, FB_MM_BANK_3200 = 0xa31f6870,
 * fb_mm_address takes [d2,d3,a2,a3],44. */

.section .hook_vsc_osd_adr,"ax"
 jmp vsc_osd_adr_entry               /* stock 0x6020338a (5 B): mov (4,sp),a0; add 24,a0; mov (a0),d2 */

.section .hook_vsc_dma,"ax"
 jmp vsc_dma_entry                   /* stock 0x60200b16 (8 B): mov d0,d3; asl2 d3; mov VSC_DMA_MASK,a0 */
 nop
 nop
 nop

.section .fb_runtime,"ax"
 .balign 4
fb_osd_channel: .long 0
fb_osd_bits:    .long 0
fb_rim_dma:     .long 0
fb_rim_base:    .long 0
fb_rim_ch:      .long 0
fb_handle:      .long 0
fb_pages:       .long 0
fb_retire:      .long 0
 .set FB_OSD_CHANNEL, fb_osd_channel+0x40000000
 .set FB_OSD_BITS,    fb_osd_bits+0x40000000
 .set RIM_DMA,        fb_rim_dma+0x40000000
 .set RIM_BASE,       fb_rim_base+0x40000000
 .set RIM_CH,         fb_rim_ch+0x40000000
 .set FB_HANDLE,      fb_handle+0x40000000
 .set FB_PAGES,       fb_pages+0x40000000
 .set FB_RETIRE,      fb_retire+0x40000000

 .set FB_RIM_BYTES,   1664*600+128   /* 998,528 B max aligned 8-bit OSD1 surface */

fb_vsc_ch_safe:
 cmp 2,d0
 beq 2f
 cmp 1,d0
 bne 0f
 mov (0x9bb88060),d1
 btst 0x20,d1
 bne 1f
 btst 4,d1
 beq 0f
 movbu (EYE_WORD),d0
 cmp 1,d0
 beq 0f
 bra 1f
2:
 mov (0x9bb90060),d1
 btst 0x20,d1
 bne 1f
 btst 4,d1
 beq 0f
 movbu (EYE_WORD),d0
 cmp 2,d0
 beq 0f
1:
 mov 1,d0
 ret [],0
0:
 clr d0
 ret [],0

vsc_osd_adr_entry:
 mov (4,sp),a0
 add 24,a0
 mov (a0),d2                         /* displaced 5 B */
 mov (FB_OSD_CHANNEL),d0
 cmp 0,d0
 beq 9f
 mov (8,sp),d3
 cmp d3,d0
 bne 9f
 movhu (LG_GUI),d3
 cmp 0x0801,d3
 bne 9f
 cmp 0,d1
 bne 11f
 mov (4,a0),d0
 or d2,d0
 mov (8,a0),d3
 or d3,d0
 cmp 0,d0
 beq 9f
11:
 cmp 0,d2
 beq 1f
 mov d2,d0
 lsr 4,d0
 mov (RIM_DMA),d3
 cmp d3,d0
 beq 1f
 mov (RIM_CH),d3
 cmp 0,d3
 beq 10f
 mov (8,sp),a1
 cmp a1,d3
 bne 1f
10:
 mov d0,(RIM_BASE)
1:
 mov (RIM_DMA),d2
 cmp 0,d2
 beq 2f
 mov (RIM_CH),d0
 mov (8,sp),d3
 cmp d3,d0
 bne 2f
 mov 0x9bb8039c,a1
 mov a2,d0
 mov d2,(d0,a1)
 or 4,d1
 jmp vsc_osd_adr_skip
2:
 mov (FB_SLOT),d0
 mov (A53_PROG_UC),d3
 or d3,d0
 cmp 0,d0
 beq 90f
 jmp vsc_osd_adr_skip
90:
 mov (a0),d2
9:
 jmp vsc_osd_adr_back

vsc_dma_entry:
 cmp 0,d1
 bne 12f
 mov (FB_OSD_CHANNEL),d2
 mov (RIM_CH),d3
 cmp d2,d0
 beq 11f
 cmp d3,d0
 bne vsc_dma_stock_cont
11:
 cmp d2,d0
 bne 110f
 mov d1,(FB_OSD_CHANNEL)
110:
 cmp d3,d0
 bne 111f
 mov d1,(RIM_DMA)
 mov d1,(RIM_CH)
111:
 mov RIM_INKS,a1
 cmp 1,d0
 beq 112f
 cmp 2,d0
 bne vsc_dma_stock_cont
 add 272,a1
112:
 mov d1,(0,a1)
 mov d1,(136,a1)
 bra vsc_dma_stock_cont
12:
 mov (FB_OSD_CHANNEL),d2
 cmp 0,d2
 beq vsc_dma_stock_cont
 cmp d2,d0
 bne vsc_dma_stock_cont
 movhu (LG_GUI),d3
 cmp 0x0801,d3
 beq 13f
 clr d2
 mov d2,(FB_OSD_CHANNEL)
 bra vsc_dma_stock_cont
13:
 jmp fb_rim_mask
vsc_dma_stock_cont:
 mov d0,d3
 asl2 d3
 mov VSC_DMA_MASK,a0
 jmp vsc_dma_back

.section .om1_ext,"ax"
 .balign 4
fb_rim_inks_state: .space 4*136
 .set RIM_INKS, fb_rim_inks_state+0x40000000

fb_rim_mask:
 mov d1,d3
 mov d0,d2
 call fb_rim_bind,[d2,d3,a2,a3],24
 cmp 0,d0
 beq 0f
 and -16,d3
 or 4,d3
 bra 2f
0:
 mov (FB_OSD_CHANNEL),d1
 cmp d2,d1
 bne 2f
 mov (FB_SLOT),d0
 mov (A53_PROG_UC),d1
 or d1,d0
 cmp 0,d0
 beq fb_rm_clear
 mov d3,d0
 and -16,d0
 cmp 0,d0
 beq 2f
 mov d0,d3
 bra 2f
fb_rm_clear:
 clr d0
 mov d0,(FB_OSD_CHANNEL)
2:
 mov d3,d1
 mov d2,d0
 jmp vsc_dma_stock_cont

fb_rim_refresh:
 mov d0,d2
 call fb_rim_bind,[d2,d3,a2,a3],24
 mov d0,d3
 mov d2,d0
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq 3f
 mov d2,d1
 asl 15,d1
 add 0x9bb80060,d1
 mov d1,a0
 mov (a0),d1
 cmp 0,d3
 beq 0f
 and -16,d1
 or 4,d1
 bra 2f
0:
 mov (FB_OSD_CHANNEL),d3
 cmp d2,d3
 bne 3f
 mov d1,d0
 and -16,d0
 cmp 0,d0
 beq 3f
 mov d0,d1
2:
 mov d1,(a0)
3:
 ret [d2,d3],12

fb_rim_bind:
 mov d0,(4,sp)
 cmp 2,d0
 bne fb_rb_fail
 mov (FB_SLOT),d1
 cmp 0,d1
 beq fb_rb_fail
 mov (FB_PAGES),a2
 cmp 0,a2
 beq fb_rb_fail
 mov d0,d1
 asl 15,d1
 add 0x9bb80000,d1
 mov d1,a3
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq fb_rb_fail
 mov (0x40c,a3),d1
 and 15,d1
 cmp 1,d1
 bne fb_rb_fail
 mov (0x62c,a3),d1
 cmp 0,d1
 beq fb_rb_fail
 mov (0x420,a3),d1
 exthu d1
 cmp 900,d1
 bne fb_rb_fail
 mov (-4,a2),d1
 mov (0x3b4,a3),d2
 cmp d2,d1
 bne fb_rb_fail
 mov (4,sp),d0
 call fb_rim_inks,[d2,d3,a2,a3],32
 mov a2,d2
 lsr 4,d2
 mov (0x39c,a3),d0
 cmp d2,d0
 beq 71f
 mov d0,(RIM_BASE)
 mov d2,(0x39c,a3)
71:
 mov d2,(RIM_DMA)
 mov (4,sp),d0
 mov d0,(RIM_CH)
 mov 4,d0
 ret [d2,d3,a2,a3],24
fb_rb_fail:
 mov (RIM_CH),d0
 mov (4,sp),d1
 cmp d0,d1
 bne 9f
 call fb_rim_release,[d2,d3,a2,a3],20
9:
 clr d0
 ret [d2,d3,a2,a3],24

fb_rim_release:
 mov (RIM_DMA),d2
 cmp 0,d2
 beq 25f
 mov (RIM_CH),d0
 cmp 1,d0
 bcs 2f
 cmp 2,d0
 bhi 2f
 mov d0,d3
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq 2f
 mov d3,d0
 asl 15,d0
 add 0x9bb80000,d0
 mov d0,a3
 mov (0x39c,a3),d0
 cmp d2,d0
 bne 2f
 mov (0x60,a3),d0
 mov d0,d1
 and -5,d1
 cmp d1,d0
 beq 21f
 cmp 0,d1
 beq 21f
 mov d1,(0x60,a3)
21:
 mov (RIM_BASE),d1
 mov d1,(0x39c,a3)
 btst 4,d0
 beq 2f
 mov (0x60,a3),d0
 or 4,d0
 mov d0,(0x60,a3)
2:
 clr d0
 mov d0,(RIM_DMA)
 mov d0,(RIM_CH)
25:
 call fb_rim_inks_release,[d2,d3,a2,a3],24
 ret [d2,d3,a2,a3],20

fb_rim_inks:
 mov d0,(4,sp)
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq 5f
 mov fb_rim_palette_film,a0
 mov a0,(8,sp)
 mov (4,sp),d0
 mov 0,d1
 mov (8,sp),a0
 call fb_rim_inks_bank,[d2,d3,a2,a3],24
 mov (4,sp),d0
 mov 1,d1
 mov (8,sp),a0
 call fb_rim_inks_bank,[d2,d3,a2,a3],24
5:
 ret [d2,d3,a2,a3],32

fb_rim_inks_bank:
 mov a0,(4,sp)
 mov d0,d2
 add -1,d2
 mov 272,d3
 mulu d3,d2
 mov RIM_INKS,a2
 add d2,a2
 mov d0,d3
 asl 15,d3
 add 0x9bb844c0,d3
 cmp 0,d1
 beq 1f
 add 136,a2
 add 0x400,d3
1:
 mov d3,a3
 mov (a2),d3
 cmp 0,d3
 beq 2f
 mov (132,a2),d0
 mov (4,sp),a0
 cmp a0,d0
 bne 25f
 mov (a3),d0
 mov (a0),d1
 cmp d1,d0
 bne 25f
 mov (124,a3),d0
 mov (124,a0),d1
 cmp d1,d0
 beq 5f
 bra 25f
2:
 mov 1,d0
 mov d0,(a2)
 mov a2,a1
 add 4,a1
 mov a3,a0
 mov 32,d2
21:
 mov (a0),d0
 mov d0,(a1)
 inc4 a0
 inc4 a1
 add -1,d2
 bne 21b
25:
 mov (4,sp),a0
 mov a0,(132,a2)
 mov 32,d2
3:
 mov (a0),d1
 mov d1,(a3)
 inc4 a3
 inc4 a0
 add -1,d2
 bne 3b
5:
 ret [d2,d3,a2,a3],24

fb_rim_inks_release:
 mov RIM_INKS,a2
 clr d3
1:
 mov (a2),d0
 cmp 0,d0
 beq 4f
 clr d0
 mov d0,(a2)
 mov 1,d0
 cmp 2,d3
 bcs 15f
 mov 2,d0
15:
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq 4f
 mov 0x9bb8c4c0,a0
 cmp 0,d3
 beq 2f
 mov 0x9bb8c8c0,a0
 cmp 1,d3
 beq 2f
 mov 0x9bb944c0,a0
 cmp 2,d3
 beq 2f
 mov 0x9bb948c0,a0
2:
 mov a2,a1
 add 4,a1
 mov (132,a2),a3
 mov 32,d2
3:
 mov (a0),d0
 cmp 0,a3
 beq 31f
 mov (a3),d1
 inc4 a3
 cmp d1,d0
 bne 32f
31:
 mov (a1),d0
 mov d0,(a0)
32:
 inc4 a1
 inc4 a0
 add -1,d2
 bne 3b
4:
 add 136,a2
 inc d3
 cmp 4,d3
 bcs 1b
 ret [d2,d3,a2,a3],24

fb_osd_hide:
 mov d0,d3
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq 1f
 mov d3,d0
 mov (FB_OSD_CHANNEL),d1
 cmp d0,d1
 beq fb_rim_refresh
 cmp 0,d1
 beq 10f
 call fb_osd_restore,[d2,d3],12
 mov d3,d0
10:
 mov d0,(FB_OSD_CHANNEL)
 mov d0,d1
 asl 15,d1
 add 0x9bb80060,d1
 mov d1,a0
 mov (a0),d1
 and 15,d1
 cmp 0,d1
 bne 11f
 mov 4,d1
11:
 mov d1,(FB_OSD_BITS)
 jmp fb_rim_refresh
1:
 ret [d2,d3],12

fb_osd_restore:
 call fb_rim_release,[d2,d3,a2,a3],20
 mov (FB_OSD_CHANNEL),d0
 cmp 0,d0
 beq 1f
 clr d1
 mov d1,(FB_OSD_CHANNEL)
 mov d0,d3
 call fb_vsc_ch_safe,[],0
 cmp 0,d0
 beq 1f
 mov d3,d0
 asl 15,d0
 add 0x9bb80060,d0
 mov d0,a0
 mov (a0),d1
 mov (FB_OSD_BITS),d2
 or d2,d1
 mov d1,(a0)
1:
 ret [d2,d3],12

/* fb_pages_init: allocate private 8-bit OSD1 surface via E143 mm bank 0x3200 */
fb_pages_init:
 mov (SEC_READY),d0
 and 3,d0
 cmp 3,d0
 bne 9f
 clr d0
 call LOCK,[d2],8
 mov d0,d2
 mov (FB_PAGES),d3
 mov d2,d0
 call UNLOCK,[d2],8
 cmp 0,d3
 bne 8f
 mov sp,a0
 add 4,a0
 mov 0x3200,d0
 call fb_mm_alloc,[d2,d3,a2,a3],52
 exthu d0
 cmp 0,d0
 bne 9f
 movhu (4,sp),d2
 mov d2,d0
 call fb_mm_address,[d2,d3,a2,a3],44
 mov d0,d3
 mov (FB_MM_BANK_3200+12),d1
 cmp FB_RIM_BYTES,d1
 bcs 7f
 mov d2,d0
 add -0x3201,d0
 cmp 3,d0
 bhi 7f
 mulu d1,d0
 mov (FB_MM_BANK_3200+8),d1
 add d1,d0
 cmp d0,d3
 bne 7f
 mov d3,d0
 and 127,d0
 bne 7f
 clr d0
 call LOCK,[d2],8
 mov d0,(4,sp)
 mov (FB_PAGES),d1
 cmp 0,d1
 bne 6f
 mov d2,(FB_HANDLE)
 add 128,d3
 mov d3,(FB_PAGES)
 mov (4,sp),d0
 call UNLOCK,[d2],8
8:
 mov 1,d0
 ret [d2,d3,a2,a3],24
6:
 mov (4,sp),d0
 call UNLOCK,[d2],8
 mov d2,d0
 call fb_mm_free,[],4
 bra 8b
7:
 mov d2,d0
 call fb_mm_free,[],4
9:
 clr d0
 ret [d2,d3,a2,a3],24

fb_retire_pages:
 clr d0
 call LOCK,[d2],8
 mov d0,d2
 mov (FB_PAGES),d3
 mov (FB_HANDLE),a2
 cmp 0,d3
 beq 1f
 clr d0
 mov d0,(FB_PAGES)
 mov d0,(FB_HANDLE)
 mov d2,d0
 call UNLOCK,[d2],8
 mov a2,d0
 cmp 0,d0
 beq 2f
 call fb_mm_free,[],4
2:
 ret [d2,d3,a2,a3],20
1:
 mov d2,d0
 call UNLOCK,[d2],8
 ret [d2,d3,a2,a3],20
