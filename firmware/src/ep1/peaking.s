/* E068 2.6 live-view overlay. Keep the existing 160 x 120 work grid,
   RGB palette and LCD service. Each iteration emits two 16-bit rows of
   the 320 x 240 index plane. a2 is the zebra offset, a3 the negative
   contrast threshold (-511 when disabled, -64, -40 or -24). */
.text
.global outline
outline:
row:
    mov -160,d1
cell:
    movbu (a0),d0
    mov a2,d3
    add d0,d3
    lsr 8,d3
    bne zebra

    /* Cross the boundary between adjacent tiles so a straight edge
       isn't lost simply because it falls on an even column or row.
       Clip the final tile to the actual image, including the final row.
       The Y0 Y1 Cb Cr source advances 12 bytes per pair, 3840 per row. */
    cmp -1,d1
    beq right_edge
    cmp 0xaee32980,a1
    bcc bottom_edge
    movbu (7692,a0),d2
    sub d0,d2
    movbu (7680,a0),d3
    movbu (12,a0),d0
    sub d0,d3
    jmp direction
bottom_edge:
    movbu (3852,a0),d2
    mov d2,(sp)
    sub d0,d2
    movbu (3840,a0),d3
    movbu (12,a0),d0
    sub d0,d3
    jmp direction
zebra:
    mov 0x303,d2
    mov d2,d3
store:
    movhu d2,(a1)
    movhu d3,(320,a1)
    add 12,a0
    add 2,a1
    inc d1
    bne cell
    add 5760,a0
    add 320,a1
    cmp 0xaee32c00,a1
    bcs row
    jmp present

/* The original LCD enable and return at 0x6f1b6115 stay in place.
   Continue in the unused tail of the same 2.6 overlay allocation. */
.org 0x8b
direction:
    /* Signed contrasts D-A and C-B run across the two diagonals.
       Reverse both when necessary to make D-A nonpositive. */
    cmp 0,d2
    ble normalized
    clr d0
    sub d2,d0
    mov d0,d2
    clr d0
    sub d3,d0
    mov d0,d3
normalized:
    mov a3,d0
    cmp d0,d2
    ble primary
    cmp d0,d3
    ble falling
    add d3,d0
    bge falling
clear:
    clr d2
    clr d3
    jmp store
primary:
    cmp d0,d3
    ble horizontal
    add d3,d0
    bge vertical
    /* A diagonal crosses two neighbouring tiles. Assign it to the
       tile with a significant transition before the centre, so that
       the adjacent tile doesn't mark the same edge a second time. */
    movbu (a0),d2
    mov 2,d3
    bra diagonal
falling:
    movbu (5,a0),d2
    cmp -1,d1
    beq clipped
    movbu (12,a0),d2
clipped:
    mov 0x200,d3
diagonal:
    movbu (3845,a0),d0
    sub d0,d2
    mov d2,d0
    asr 31,d0
    xor d0,d2
    sub d0,d2
    add a3,d2
    blt clear
    mov d3,d2
    xor 0x202,d2
    jmp store
horizontal:
    mov 0x202,d3
    bra locate
vertical:
    mov 2,d3
locate:
    /* Pick which half contains the transition using the middle sample.
       This preserves single-pixel shifts between adjacent scanlines. */
    movbu (a0),d2
    movbu (3845,a0),d0
    sub d0,d2
    mov d2,d0
    asr 31,d0
    xor d0,d2
    sub d0,d2
    add a3,d2
    blt far_half
    mov d3,d2
    cmp 2,d3
    beq emit
    clr d3
    jmp store
far_half:
    /* A smooth ramp can exceed the threshold across two sample steps
       without having a single sharp step. Suppress those broad areas. */
    /* At either border the clipped D sample is already in the spare
       outgoing-call slot at (sp). No extra call frame or buffer. */
    mov (sp),d2
    cmp -1,d1
    beq check_far
    cmp 0xaee32980,a1
    bcc check_far
    movbu (7692,a0),d2
check_far:
    movbu (3845,a0),d0
    sub d0,d2
    mov d2,d0
    asr 31,d0
    xor d0,d2
    sub d0,d2
    add a3,d2
    blt clear
    clr d2
    cmp 2,d3
    bne emit
    mov 0x200,d2
    mov d2,d3
emit:
    jmp store
right_edge:
    cmp 0xaee32980,a1
    bcc corner
    movbu (7685,a0),d2
    movbu (7680,a0),d3
    bra right
corner:
    movbu (3845,a0),d2
    movbu (3840,a0),d3
right:
    mov d2,(sp)
    sub d0,d2
    movbu (5,a0),d0
    sub d0,d3
    jmp direction
