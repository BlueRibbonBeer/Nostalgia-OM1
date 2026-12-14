/* E068 BODY 2.6. The SD loader calls with d0=ART index, a0=verified
   OM4H. Nothing in the still pass reads the card or the loader scratch. */
.text
.global film_setup
film_setup:
    /* No extra buffered pass for an effect-free pack or a monochrome
       slot with native grain and no diffusion. Caller cleared the marker. */
    movbu (42,a0),d1
    cmp 0,d1
    bne 1f
    cmp 4,d0
    beq 2f
    movhu (18,a0),d1
    cmp 0,d1
    bne 1f
2:
    ret [d2,d3,a2,a3],20
1:
    mov d0,d3
    asl 12,d0
    mov params,a3
    add d0,a3
    asl2 d0
    mov tiles,a2
    add d0,a2
    movbu (43,a0),d0
    mov d0,(4,a3)
    clr d0
    mov d0,(8,a3)
    mov a0,a1
    add 1984,a1
    movhu (18,a0),d0
    cmp 4,d3
    bne 1f
    clr d0
1:
    cmp 0,d0
    bne textured
    mov 4096,d1
    mov 0x10001000,d0
flat:
    mov d0,(a2)
    inc4 a2
    add -1,d1
    bne flat
    bra diffusion
textured:
    /* gY0 and gY1 are bytes 0 and 3, *not* 0 and 2, in an OM4H tile.
       Bias and cap each signed sample once, while loading the roll. */
    mov 4096,d1
    mov grain_table,d2
grain_pair:
    movbu (a1),d0
    add d0,d0
    add d2,d0
    mov d0,a0
    movhu (a0),d0
    movhu d0,(a2)
    movbu (3,a1),d0
    add d0,d0
    add d2,d0
    mov d0,a0
    movhu (a0),d0
    movhu d0,(2,a2)
    inc4 a1
    inc4 a2
    add -1,d1
    bne grain_pair
    mov a1,a0
    add -18368,a0
diffusion:
    /* The standard Gold and Portra 800 files share the same tint.
       Double Gold's blue suppression, retaining the file's sign and
       zero settings. Match the full name, independent of ART slot. */
    mov roll_name,a1
    mov gold_name,a2
    clr d0
name_loop:
    movbu (d0,a1),d1
    movbu (d0,a2),d2
    cmp d1,d2
    bne other_roll
    inc d0
    cmp 9,d0
    bne name_loop
    mov 1,a1
    bra make_ramps
other_roll:
    mov 0,a1
make_ramps:
    mov a3,a2
    add 16,a2
    clr d2
ramp:
    /* Near reflection + broad diffusion. The two maxima sum to 32,
       so adding the biased grain sample (0..31) stays in the 64-row LUT. */
    movbu (42,a0),d1
    cmp 32,d1
    ble 1f
    mov 32,d1
1:
    mul d2,d1
    add 128,d1
    lsr 8,d1
    cmp 20,d1
    ble 1f
    mov 20,d1
1:
    movbu d1,(1024,a2)
    cmp 12,d1
    ble 1f
    mov 12,d1
1:
    movhu d1,(a2)
    cmp 4,d3
    beq mono
    movbu (42,a0),d1
    cmp 0,d1
    beq mono
    .macro tint src,dst,limit
    movbu (\src,a0),d0
    extb d0
    .if \src == 45
    cmp 0,a1
    beq 1f
    add d0,d0
1:
    .endif
    cmp -\limit,d0
    bge 1f
    mov -\limit,d0
1:
    cmp \limit,d0
    ble 1f
    mov \limit,d0
1:
    mul d2,d0
    add 64,d0
    asr 7,d0
    cmp -15,d0
    bge 1f
    mov -15,d0
1:
    cmp 15,d0
    ble 2f
    mov 15,d0
2:
    add 16,d0
    movbu d0,(\dst,a2)
    .endm
    tint 45,2,12
    tint 44,3,24
    bra next_light
mono:
    mov 0x1010,d1
    movhu d1,(2,a2)
next_light:
    inc4 a2
    inc d2
    cmp 256,d2
    beq ramp_ready
    jmp ramp
gold_name:
    .asciz "Gold 200"
ramp_ready:
    /* Request BODY's buffered path using a neutral Q10 map. Its original
       application remains valid even when the spatial pass is bypassed. */
    mov 0xaf1b463e,a0
    mov 64,d1
    mov 1024,d0
neutral:
    movhu d0,(a0)
    add 2,a0
    add -1,d1
    bne neutral
    movhu (0xaf1b4406),d0
    or 8,d0
    movhu d0,(0xaf1b4406)
    mov 0x354d4c46,d0
    mov d0,(a3)
    ret [d2,d3,a2,a3],20

/* Body Pin Hole branch after successful development. Frame is sp+8,
   d2 is the shooting context. Replay the original call on other looks. */
.org 0x200
buffered:
    mov d2,a0
    mov (28,sp),a1
    movhu (16,sp),d0
    movhu (18,sp),d1
    call spatial,[d2,d3,a2,a3],80
    cmp 3,d0
    beq original
    jmp apply_return
original:
    mov d3,a0
    call make_map,[d2,d3,a2,a3],80
    jmp map_return

/* Soft Focus and Grainy Film always develop into the full-size buffer.
   These are the two original preview calls, after their blends. */
    .macro full_frame target
    mov (4,a2),a1
    mov (76,a2),a0
    mov 4032,d0
    mov 3024,d1
    call spatial,[d2,d3,a2,a3],80
    cmp 2,d0
    beq 1f
    mov a2,a0
    call preview,[d2,d3,a2,a3],60
1:
    jmp \target
    .endm
.org 0x280
    full_frame soft_return
.org 0x300
    full_frame grain_return

/* width, height, ctx, cancel. 0=done, 2=cancelled, 3=native path.
   64 local bytes. Validate geometry before calculating any addresses.
   All still buffers are tightly packed, with Y in lanes 0 and 2. */
.org 0x400
spatial:
    mov d0,(0,sp)
    mov d1,(4,sp)
    mov a1,(8,sp)
    cmp 16,d0
    bcs skip
    cmp 4032,d0
    bhi skip
    btst 3,d0
    bne skip
    cmp 16,d1
    bcs skip
    cmp 3024,d1
    bhi skip
    btst 1,d1
    bne skip
    movhu (28216,a0),d0
    add -69,d0
    cmp 9,d0
    bcs 1f
    add -9,d0
1:
    cmp 5,d0
    bhi skip
    mov art_slots,a0
    movbu (d0,a0),d0
    cmp 5,d0
    bhi skip
    asl 12,d0
    mov params,a3
    add d0,a3
    mov (a3),d1
    cmp 0x354d4c46,d1
    beq loaded
skip:
    mov 3,d0
    ret [d2,d3,a2,a3],80
loaded:
    mov a3,(12,sp)
    asl2 d0
    add tiles,d0
    mov d0,(16,sp)
    mov (8,a3),d0
    add 1760,d0
    and 16352,d0
    mov d0,(8,a3)
    mov d0,(48,sp)
    .macro nodes dim,dst
    mov (\dim,sp),d0
    add 15,d0
    lsr 4,d0
    inc d0
    mov d0,(\dst,sp)
    .endm
    nodes 0,20
    nodes 4,24
    /* One guard node each side. At most 255 x 192 bytes.
       Integrate 16 samples above the roll's threshold per 16x16 cell. */
    mov raw_grid,a2
    mov -16,d0
    mov d0,(32,sp)
    mov (4,a3),d3
grid_row:
    mov (8,sp),a0
    mov (a0),d0
    cmp 0,d0
    beq 1f
cancel:
    mov 2,d0
    ret [d2,d3,a2,a3],80
1:
    mov -16,d0
    mov d0,(36,sp)
grid_node:
    clr d2
    mov -6,d0
    mov d0,(40,sp)
sample_row:
    mov (32,sp),d0
    mov (40,sp),d1
    add d1,d0
    .macro bound dim
    mov (\dim,sp),d1
    cmp 0,d0
    bge 1f
    clr d0
1:
    cmp d1,d0
    bcs 2f
    mov d1,d0
    add -1,d0
2:
    .endm
    bound 4
    mov (0,sp),d1
    mul d1,d0
    add d0,d0
    mov image,a0
    add d0,a0
    mov -6,a1
sample_x:
    mov (36,sp),d0
    mov a1,d1
    add d1,d0
    bound 0
    add d0,d0
    movbu (d0,a0),d0
    sub d3,d0
    ble 1f
    cmp 64,d0
    ble 2f
    mov 64,d0
2:
    add d0,d2
1:
    inc4 a1
    cmp 10,a1
    bne sample_x
    mov (40,sp),d0
    add 4,d0
    mov d0,(40,sp)
    cmp 10,d0
    bne sample_row
    lsr 2,d2
    cmp 255,d2
    ble 1f
    mov 255,d2
1:
    movbu d2,(a2)
    inc a2
    mov (36,sp),d0
    add 16,d0
    mov d0,(36,sp)
    mov (20,sp),d1
    asl 4,d1
    cmp d1,d0
    bgt grid_next
    jmp grid_node
grid_next:
    mov (20,sp),d0
    add 2,d0
    sub d0,a2
    add 256,a2
    mov (32,sp),d0
    add 16,d0
    mov d0,(32,sp)
    mov (24,sp),d1
    asl 4,d1
    cmp d1,d0
    bgt smooth
    jmp grid_row
smooth:
    /* Gaussian [1 2 1] in both axes. Read only the populated rectangle. */
    mov raw_grid,a0
    mov blur_grid,a1
    mov (24,sp),d3
blur_row:
    mov (20,sp),d2
blur_node:
    .macro weighted off,shift
    movbu (\off,a0),d1
    .if \shift
    asl \shift,d1
    .endif
    add d1,d0
    .endm
    mov 8,d0
    weighted 0,0
    weighted 1,1
    weighted 2,0
    weighted 256,1
    weighted 257,2
    weighted 258,1
    weighted 512,0
    weighted 513,1
    weighted 514,0
    lsr 4,d0
    movbu d0,(a1)
    inc a0
    inc a1
    add -1,d2
    bne blur_node
    mov (20,sp),d0
    add 256,a0
    add 256,a1
    sub d0,a0
    sub d0,a1
    add -1,d3
    bne blur_row

    /* The colour stays close to the edge. Scatter brightness over a
       wider radius using separable [1 2 3 4 3 2 1] / 16. The extra pass
       reuses raw_grid. Extend the nearest populated node at the border. */
    .macro spread src,dst,step,lane,inner,outer
    mov \src,a0
    mov \dst,a3
    mov (\outer,sp),d3
.Llane\@:
    mov (8,sp),a1
    mov (a1),d0
    cmp 0,d0
    beq 1f
    jmp cancel
1:
    mov (\inner,sp),d0
    add -1,d0
    .if \step == 256
    asl 8,d0
    .endif
    mov a0,a1
    add d0,a1
    mov a0,a2
.Lsample\@:
    movbu (a2),d0
    asl2 d0
    add 8,d0
    mov a2,(28,sp)
    .irp shift,-3,-2,-1,1,2,3
    mov a2,d2
    add \shift*\step,d2
    .if \shift < 0
    cmp d2,a0
    bls 1f
    mov a0,d2
    .else
    cmp d2,a1
    bcc 1f
    mov a1,d2
    .endif
1:
    mov d2,a2
    movbu (a2),d1
    mov (28,sp),a2
    add d1,d0
    .if (\shift > -3) && (\shift < 3)
    add d1,d0
    .endif
    .if (\shift > -2) && (\shift < 2)
    add d1,d0
    .endif
    .endr
    lsr 4,d0
    movbu d0,(a3)
    add \step,a3
    cmp a1,a2
    beq 1f
    add \step,a2
    jmp .Lsample\@
1:
    mov (\inner,sp),d0
    .if \step == 256
    asl 8,d0
    .endif
    sub d0,a3
    add \lane,a3
    add \lane,a0
    add -1,d3
    beq 1f
    jmp .Llane\@
1:
    .endm
    spread blur_grid,raw_grid,1,256,20,24
    spread raw_grid,wide_grid,256,1,24,20

    /* Bilinear reconstruction. Each group spans eight 4:2:2 pairs.
       a2 walks the frame, a1 walks one aligned tile segment. */
    mov image,a2
    clr d0
    mov d0,(32,sp)
line:
    mov (8,sp),a0
    mov (a0),d0
    cmp 0,d0
    beq 1f
    jmp cancel
1:
    mov (32,sp),d0
    mov d0,d1
    and 15,d0
    mov d0,(40,sp)
    lsr 4,d1
    asl 8,d1
    add blur_grid,d1
    mov d1,(36,sp)
    mov (0,sp),d0
    add d0,d0
    mov a2,d1
    add d1,d0
    mov d0,(44,sp)
    /* Dither the phase at tile boundaries to avoid long repeated seams. */
    mov (32,sp),d0
    mov d0,d1
    asl 8,d0
    lsr 6,d1
    mov 3936,d2
    mul d2,d1
    add d1,d0
    mov (48,sp),d1
    add d1,d0
    mov d0,(52,sp)
    /* Two unsigned 16-bit lanes: near colour in the low half, broad
       luminance in the high half. Q7 interpolation peaks at 32640.
       Intermediate subtractions are paired with the baseline before
       extracting either lane. */
    .macro pair off,reg
    movbu (49152+\off,a0),\reg
    asl 16,\reg
    movbu (\off,a0),d0
    add d0,\reg
    .endm
    .macro vertical n,reg
    pair \n,\reg
    pair 256+\n,d1
    sub \reg,d1
    mov (40,sp),d0
    mul d0,d1
    asl 4,\reg
    add d1,\reg
    .endm
    mov (36,sp),a0
    vertical 0,d2
span:
    mov (36,sp),a0
    vertical 1,d3
    inc a0
    mov a0,(36,sp)
    mov d3,(60,sp)
    sub d2,d3
    asl 3,d2
    add 0x00400040,d2
    mov (52,sp),d0
    mov d0,d1
    add 32,d1
    mov d1,(52,sp)
    /* Offset every 128-pixel strip in both tile dimensions. */
    mov d0,d1
    mov (32,sp),d0
    asl 8,d0
    sub d0,d1
    lsr 8,d1
    mov 3168,d0
    mul d1,d0
    mov (52,sp),d1
    add -32,d1
    add d1,d0
    and 16352,d0
    mov (16,sp),a1
    add d0,a1
    mov a2,d0
    add 32,d0
    mov (44,sp),d1
    cmp d1,d0
    bls 1f
    mov d1,d0
1:
    mov d0,(56,sp)
    mov y_table,a3
    mov d2,d0
    and 0xff80ff80,d0
    bne lit
    mov (60,sp),d0
    cmp 0,d0
    bne lit
    .macro luma pos,lit_pixel=0
    movhu (\pos,a1),d0
    movbu (\pos,a2),d1
    add d1,d0
    .if \lit_pixel
    /* a3 already includes diffusion. The individual grain sample can
       carry this pixel into the last 16 rows, even within one pair. */
    add a3,d0
    cmp y_table+0x3000,d0
    bcs 1f
    add y_high-y_table-0x3000,d0
1:
    mov d0,a3
    movbu (a3),d0
    .else
    movbu (d0,a3),d0
    .endif
    movbu d0,(\pos,a2)
    .endm
unlit:
    luma 0
    luma 2
    inc4 a1
    inc4 a2
    mov (56,sp),d1
    cmp d1,a2
    bne unlit
    jmp end_span
lit:
    mov (12,sp),a0
    mov d2,d0
    lsr 23,d0
    asl2 d0
    add d0,a0
    movbu (1040,a0),d1
    mov d2,d0
    lsr 7,d0
    extbu d0
    asl2 d0
    mov (12,sp),a0
    add d0,a0
    movhu (16,a0),d0
    add d1,d0
    mov y_table,a3
    asl 8,d0
    add d0,a3
    .macro chroma src,pos
    movbu (\src,a0),d0
    movbu (\pos,a2),d1
    add d1,d0
    mov c_table,a3
    movbu (d0,a3),d0
    movbu d0,(\pos,a2)
    .endm
    mov a3,(28,sp)
    luma 0,1
    mov (28,sp),a3
    luma 2,1
    /* Keep clipped highlights neutral. The halo colours their edges. */
    movbu (a2),d0
    cmp 248,d0
    bcc 1f
    chroma 18,1
    chroma 19,3
1:
    inc4 a1
    inc4 a2
    add d3,d2
    mov (56,sp),d1
    cmp d1,a2
    beq end_span
    jmp lit
end_span:
    mov (60,sp),d2
    mov (44,sp),d1
    cmp d1,a2
    beq end_line
    jmp span
end_line:
    mov (32,sp),d0
    inc d0
    mov d0,(32,sp)
    mov (4,sp),d1
    cmp d1,d0
    beq done
    jmp line
done:
    clr d0
    ret [d2,d3,a2,a3],80
