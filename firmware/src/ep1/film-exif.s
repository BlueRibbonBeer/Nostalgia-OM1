/* Reference assembly for film-exif.mjs. The offsets are relative to the
   BODY 2.6 FL-08 routine at 0x6f33a000. Only the two ranges marked below
   are installed. The .org gaps represent existing code, never new bytes. */
.text
.org 0x1f
    bra check_table
resume:                         /* 0x21, original second pointer read */
.org 0x5f
fallback:                       /* original exit to the serialiser */
.org 0x67
check_table:
    mov (0xafe5f110),d3         /* loaded language header, text table */
    cmp 0xafe8f234,d3           /* only ENU has FL-08's fixed slots */
    bne fallback
    mov (a2),a2                 /* replay the displaced first read */
    bra resume
