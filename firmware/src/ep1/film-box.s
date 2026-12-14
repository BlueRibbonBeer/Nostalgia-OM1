/* E068 BODY 2.6. The value-label call in the GUI is shared. The 2.6
   one-row Fn descriptor is private to the temporary screen-39 swap.
   Never change Info 174, the language bank, the palette or the live overlay. */
.text
.global film_box
film_box:
    mov d0,d3
    mov a2,a3
    mov d1,d2
    call draw_label,[d2,d3,a2,a3],24   /* original label, including SD overrides */
    mov a3,d0
    cmp 0x6f332a38,d0
    bne done
    movhu (0x60244c16),d0
    cmp 174,d0
    bne done
    mov (0x6f477c54),d0
    cmp 2,d0
    bne done
    cmp 0x1201,d3
    beq find
    cmp 0x1202,d3
    bne done
find:
    /* Match the resource the GUI just drew. This also works while an
       arrow or dial preview is still being committed to the PRM. */
    mov 0x6f33444c,a2
    mov 12,d1
    exthu d2
search:
    movhu (a2),d0
    cmp d2,d0
    beq found
    add 104,a2
    add -1,d1
    cmp 0,d1
    bne search
    bra done
found:
    /* Published only during a live Fn preview, keyed by the exact label. */
    mov (0xaf1b7f10),d0
    cmp d2,d0
    bne 1f
    mov 0xaf1b7f20,a2
1:
    mov d3,d0
    call resolve_page,[d2,d3],20       /* resolve page just like OSD command 23 */
    cmp 0xaf03fc00,d0
    beq draw
    cmp 0xaf094200,d0
    bne done
draw:
    mov a2,a0
    call draw_strip,[d2,d3,a2,a3],144
done:
    clr d0
    ret [d2,d3,a2,a3],24

/* One private 120-byte graphics job. 0x6f529c93 consumes the descriptor
   synchronously into the stock command queue. The accelerator's source
   bytes, in contrast, must remain available through the next frame. */
draw_strip:
    mov d0,d2
    mov a0,a3
    inc4 a3
    mov sp,a2
    inc4 a2
    mov a2,a0
    call clear_job,[],4
    mov 1,d0
    movhu d0,(a2)
    mov d2,(4,a2)
    mov 960,d0
    mov d0,(8,a2)
    mov 2,d0
    movbu d0,(12,a2)
    mov 1,d0
    movbu d0,(28,a2)
    mov 4,d0
    mov d0,(40,a2)

    /* Three title records followed by the twelve mode lists. */
    mov 0x6f334410,a0
    mov (0xafe5f100),d0
    cmp 5,d0
    beq title
    add 20,a0
    cmp 6,d0
    beq title
    add 20,a0
title:
    mov 6,d3
item:
    movhu (a0),d0
    movhu d0,(14,a2)
    movhu (2,a0),d0
    movhu d0,(16,a2)
    mov (4,a0),d0
    mov d0,(20,a2)
    movhu (8,a0),d0
    mov d0,(24,a2)
    movhu d0,(34,a2)
    movhu (10,a0),d0
    movhu d0,(36,a2)
    mov (12,a0),d0
    mov d0,(44,a2)
    mov (16,a0),d0
    mov d0,(48,a2)
    mov a2,a0
    call submit_job,[],4
    cmp 0,d0
    bne exit
    mov a3,a0
    add 20,a3
    add -1,d3
    cmp 0,d3
    bne item
exit:
    ret [d2,d3,a2,a3],144
