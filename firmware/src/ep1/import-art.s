/* E068 2.6, call with [d2,d3,a2,a3],20. d0 = ART index 0..5 or Fn preview 256..275.
   a0 = validated 592-byte label (four Y/Cb/Y/Cr entries, then 48x48
   pixels, two bits per pixel, high pair first). Return 0 on success.
   Only publish GPU addresses after both complete images are in RAM. */
.text
import_art:
    cmp 5,d0
    bls 1f
    cmp 256,d0
    bcs invalid
    cmp 275,d0
    bhi invalid
1:
    cmp 0,a0
    beq invalid
    mov (0x6f334400),d1
    cmp 0x42315045,d1             /* EP1B */
    bne invalid
    mov (0x6f334404),d1
    cmp 0x3130584f,d1             /* OX01 */
    beq convert
invalid:
    mov 1,d0
    ret [d2,d3,a2,a3],20

convert:
    add -12,sp
    mov d0,d2
    mov sp,a1
    inc4 a1
    mov 0x6f340000,a3
    mov 4,d3
palette:
    movbu (a0),d0
    and 0xf0,d0
    asl 4,d0
    movbu (1,a0),d1
    and 0xf0,d1
    or d1,d0
    movbu (3,a0),d1
    lsr 4,d1
    or d1,d0
    movbu (d0,a3),d0
    movhu d0,(a1)
    add 2,a1
    inc4 a0
    add -1,d3
    bne palette

    mov a0,a2
    mov d2,d3
    cmp 256,d2
    bcs 1f
    add -256,d3
    asl 12,d3
    add 0xaf5d0000,d3
    bra 2f
1:
    asl 12,d3
    add 0xaf63f000,d3
2:
    mov d3,a1
    mov big_samples,d0
    call tile,[d2,d3,a2,a3],24
    mov a2,a0
    mov d3,a1
    add 2048,a1
    mov small_samples,d0
    call tile,[d2,d3,a2,a3],24

    cmp 256,d2
    bcs 1f
    /* Independent stationary images for the library, never overwrite
       an image the display queue may still be consuming. */
    mov d3,a0
    mov (4,sp),d0
    mov d0,(4080,a0)
    mov (8,sp),d0
    mov d0,(4084,a0)
    add 12,sp
    clr d0
    ret [d2,d3,a2,a3],20
1:
    /* One mode row every 104 bytes. The preceding row shows this
       cover in next and the following row shows it in previous.
       ART6's successor is the very first standard picture mode. */
    mov 104,d0
    mulu d2,d0
    add first_current,d0
    mov d0,a0
    mov (4,sp),d1
    mov (8,sp),d2
    mov d1,(12,a0)
    mov d2,(16,a0)
    mov d3,(4,a0)
    add 2048,d3
    add -84,a0
    mov d1,(12,a0)
    mov d2,(16,a0)
    mov d3,(4,a0)
    add 168,a0
    cmp wrap_previous,a0
    bne last
    add -1248,a0
last:
    mov d1,(12,a0)
    mov d2,(16,a0)
    mov d3,(4,a0)
    add 12,sp
    clr d0
    ret [d2,d3,a2,a3],20

/* Source a0, uncached destination a1, sampling table d0. Each output
   byte contains two length-one runs, the left pixel in the low nibble.
   The last byte in a row always ends at the right edge. */
tile:
    mov a0,a2
    mov d0,a3
    mov (a3),d0
    mov d0,(a1)
    inc4 a1
    mov (4,a3),d3
    add 8,a3
    mov a3,(4,sp)
row:
    mov d3,a0
    movhu (a0),d0
    cmp 0xffff,d0
    beq finish
    add 2,d3
    add a2,d0
    mov d0,a0
    mov (4,sp),a3
pair:
    movbu (a3),d1
    cmp 255,d1
    beq row
    movbu (d1,a0),d0
    movbu (1,a3),d1
    lsr d1,d0
    and 3,d0
    asl2 d0
    mov d0,d2
    movbu (2,a3),d1
    movbu (d1,a0),d0
    movbu (3,a3),d1
    lsr d1,d0
    asl 6,d0
    or d2,d0
    movbu d0,(a1)
    inc a1
    inc4 a3
    bra pair
finish:
    ret [d2,d3,a2,a3],24
