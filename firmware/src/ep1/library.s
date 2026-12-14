/* E068 2.6 Fn picker. Keep the 20-roll cursor private. Camera PRM 9481
   always contains a normal 1..12 value, including while browsing. */
.text
.set state,0xaf1b7f00
.set slots,state+4
.set active,state+12
.set before,state+24
.set current,state+28
.set ready,state+0xd0
.set last,state+0xe4
.set delta,state+0xe8
.set saved,0x601da7f4
.set identity,0xaf634008
.set name_table,0xaf634520
.set prototype,0x6f33444c+6*104
.set tag,0x38424c46
.set one,0x534c4f54

/* The surrounding Fn body owns a 40-byte frame. The original calls
   instruction returns 0 on OK, nonzero on cancellation. */
    mov a0,a2
    call begin,[d2,d3,a2,a3],20
    mov a2,a0
    calls menu
    mov d0,d3
    call finish,[d2,d3,a2,a3],20
    mov d3,d0
    jmp menu_return

/* The stock multi-value setter takes a pointer, not a scalar. */
.org 0x80
    call movement,[d2,d3,a2,a3],24
    jmp move_return
movement:
    cmp 174,d0
    bne delegate
    mov (active),d1
    cmp tag,d1
    bne delegate
    mov (0x6f477c54),d1
    cmp 2,d1
    bne delegate
    movhu (0x60244c16),d1
    cmp 174,d1
    bne delegate
    mov a0,a2
    mov (a0),d0
    call navigate,[d2,d3,a2,a3],20
    mov d0,(a2)
    mov a2,a0
    mov 174,d0
delegate:
    jmp set_multi

/* The stock loader counts 0..6 accepted files. A private invocation
   uses a tagged frame to terminate after exactly one validation. */
.org 0x100
    mov (52,sp),d0
    cmp one+1,d0
    beq accepted
    cmp one,d0
    beq rejected
    add 44,a3
    cmp 0x6f1b4208,a3
    jmp loop_test
accepted:
    call flush,[],4
    clr d0
    bra complete
rejected:
    mov 1,d0
complete:
    add 60,sp
    ret [d2,d3,a2,a3],20

.org 0x140
begin:
    clr d0
    mov d0,(active)
    mov d0,(delta)
    mov d0,(gui)
    movbu (state),d1
    cmp 1,d1
    bne plain
    /* A user-specified SLOTS.TXT or native LUT keeps the fixed menu. */
    movhu (state+10),d1
    cmp 65535,d1
    bne plain
    movhu (0x602090cc),d1
    cmp 0,d1
    beq plain
    mov 174,d0
    call get_info,[d2,d3],12
    add -1,d0
    cmp 11,d0
    bhi plain
    inc d0
    mov d0,(before)
    cmp 7,d0
    bcc start_roll
    /* From a standard mode open the most recently installed roll.
       Back restores the exact standard mode from the entry snapshot. */
    movbu (last),d0
    cmp 19,d0
    bls 1f
    clr d0
1:
    and 3,d0
    mov color_modes,a0
    movbu (d0,a0),d2
    call apply_mode,[d2,d3,a2,a3],20
    mov d2,d0
start_roll:
    mov d0,(current)
    add -7,d0
    mov slots,a0
    movbu (d0,a0),d0
    cmp 19,d0
    bhi plain
    mov d0,(cursor)
    mov tag,d1
    mov d1,(active)
    call present,[d2,d3,a2,a3],20
plain:
    ret [d2,d3,a2,a3],20

/* Use the actual event. A reopened GUI can propose a value relative
   to the previous screen's highlight instead of the saved PRM value. */
navigate:
    mov d0,d3
    add -1,d0
    cmp 11,d0
    bhi unchanged
    mov (current),d2
    cmp 7,d2
    bcc rolling
    cmp 7,d3
    bcs regular
    clr d0
    cmp 7,d3
    beq select
    mov 19,d0
    bra select
rolling:
    mov (delta),d1
    clr d0
    mov d0,(delta)
    cmp 0,d1
    bne advance
    mov d3,d1
    sub d2,d1
    cmp 6,d1
    ble 1f
    add -12,d1
1:
    cmp -6,d1
    bge 1f
    add 12,d1
1:
advance:
    mov (cursor),d0
    add d1,d0
    cmp 0,d0
    bge 1f
    add 20,d0
1:
    cmp 20,d0
    bcs select
    add -20,d0
select:
    mov d0,(cursor)
    and 3,d0
    mov color_modes,a0
    movbu (d0,a0),d3
    mov d3,(current)
    call present,[d2,d3,a2,a3],20
    bra unchanged
regular:
    mov d3,(current)
unchanged:
    mov d3,d0
    ret [d2,d3,a2,a3],20
color_modes:
    .byte 7,9,10,12

finish:
    mov d0,d3
    clr d0
    mov d0,(gui)
    mov (active),d1
    mov d0,(active)
    cmp tag,d1
    bne closed
    cmp 0,d3
    bne restore
    mov (current),d2
    cmp 7,d2
    bcs closed
    movhu (0x602090cc),d0
    cmp 0,d0
    beq restore
    mov (cursor),d3
    cmp 19,d3
    bhi restore
    mov d3,d0
    and 3,d0
    mov color_modes,a0
    movbu (d0,a0),d2
    mov d2,d0
    add -7,d0
    mov d3,d1
    call install,[d2,d3,a2,a3],20
    cmp 0,d0
    bne restore
    mov d2,d0
    add -7,d0
    mov slots,a0
    movbu d3,(d0,a0)
    movbu d3,(last)
    call remember,[d2,d3,a2,a3],20
    bra update
restore:
    mov (before),d2
update:
    mov d2,(current)
apply_mode:
    add -4,sp
    mov d2,(4,sp)
    mov sp,a0
    inc4 a0
    mov a0,d1
    mov 174,d0
    call set_info,[d2,d3,a2,a3],20
    add 4,sp
closed:
    ret [d2,d3,a2,a3],20

/* Synthetic loader frame with the same descriptor, length and stack
   offsets used at 0x6f1b3085. All SD work finishes before publication. */
install:
    mov d0,d2
    add -60,sp
    mov sp,a0
    inc4 a0
    call convert,[d2,d3,a2,a3],20
    cmp 0,d0
    bne complete_local
    mov 44,d0
    mul d2,d0
    mov 0x6f1b4100,a3
    add d0,a3
    mov one,d0
    mov d0,(52,sp)
    clr d0
    mov d0,(56,sp)
    jmp validate
complete_local:
    add 60,sp
    ret [d2,d3,a2,a3],20

/* Build a private row using the stock rail, coordinates and palette.
   A nonzero GUI id publishes the completed row and the private name. */
.org 0x400
present:
    clr d0
    mov d0,(gui)
    mov prototype,a0
    mov view,a1
    mov 26,d1
1:
    mov (a0),d0
    mov d0,(a1)
    inc4 a0
    inc4 a1
    add -1,d1
    bne 1b
    mov (cursor),d2
    mov 224,d0
    mul d2,d0
    add counters+0x40000000,d0
    mov d0,(view+88)
    mov d2,d0
    asl 4,d0
    mov name_table,a0
    add d0,a0
    mov preview+4,a1
    clr d3
letter:
    movbu (a0),d0
    cmp 0,d0
    beq ending
    cmp 32,d0
    bcs blank
    cmp 126,d0
    bhi blank
    movhu d0,(a1)
    inc a0
    add 2,a1
    inc d3
    cmp 16,d3
    bne letter
blank:
    mov preview+4,a1
    mov 45,d0
    movhu d0,(a1)
    add 2,a1
    mov 1,d3
    bra terminate
ending:
    cmp 0,d3
    beq blank
terminate:
    clr d0
    movhu d0,(a1)
    movhu d0,(2,a1)
    add 65536,d3
    mov d3,(preview)
    mov preview,d0
    mov d0,(preview-16)
    mov d2,d0
    add -1,d0
    mov view+24,a0
    call picture,[d2,d3,a2,a3],20
    mov d2,d0
    mov view+44,a0
    call picture,[d2,d3,a2,a3],20
    mov d2,d0
    inc d0
    mov view+64,a0
    call picture,[d2,d3,a2,a3],20
    mov (current),d0
    add -7,d0
    mov 104,d1
    mul d1,d0
    mov prototype,a0
    movhu (d0,a0),d0
    mov d0,(gui)
    ret [d2,d3,a2,a3],20

picture:
    mov a0,a2
    cmp -1,d0
    bne 1f
    mov 19,d0
1:
    cmp 20,d0
    bne 1f
    clr d0
1:
    mov d0,d2
    mov ready,a1
    movbu (d2,a1),d1
    cmp 1,d1
    beq cached
    call render,[d2,d3,a2,a3],20
    mov ready,a1
    mov 1,d1
    movbu d1,(d2,a1)
cached:
    asl 12,d2
    mov tiles,a0
    add d2,a0
    mov (4080,a0),d0
    mov d0,(12,a2)
    mov (4084,a0),d0
    mov d0,(16,a2)
    cmp view+44,a2
    beq 1f
    add 2048,a0
1:
    mov a0,(4,a2)
    ret [d2,d3,a2,a3],20

/* MODE 85D4 is a 5000-word record. BODY's five two-bank slots occupy
   0..4309. Use only words 4934/4935 just before the reserved PL-10 tail.
   Never request a flash write. Let the normal settings save persist RAM.
   Refuse an unknown descriptor, non-owned contents, or an invalid pair. */
.org 0x600
recall:
    movhu (state+10),d0
    cmp 65535,d0
    bne skip
    call get_saved,[d2,d3,a2,a3],20
    cmp 19,d0
    bhi skip
    mov (saved+4),d1
    mov (identity),d2
    cmp d1,d2
    bne skip
    movbu d0,(last)
    mov d0,d1
    and 3,d1
    mov color_modes,a0
    movbu (d1,a0),d1
    add -7,d1
    mov slots,a0
    movbu d0,(d1,a0)
skip:
    ret [d2,d3,a2,a3],20

remember:
    call get_saved,[d2,d3,a2,a3],20
    cmp -1,d0
    beq skip
    mov d3,d0
    asl 5,d0
    mov 31,d1
    sub d3,d1
    or d1,d0
    or 0x4e530800,d0
    mov (identity),d1
    mov d1,(saved+4)
    mov d0,(saved)
    ret [d2,d3,a2,a3],20

get_saved:
    mov (0x601963fc),d0
    cmp 0x138885d4,d0
    bne foreign
    mov (0x60196400),d0
    cmp 0x601d5adc,d0
    bne foreign
    mov (saved),d0
    cmp 0,d0
    bne check_saved
    mov (saved+4),d1
    cmp 0,d1
    bne foreign
    mov 20,d0
    ret [d2,d3,a2,a3],20
check_saved:
    mov d0,d1
    and 0xfffffc00,d1
    cmp 0x4e530800,d1
    bne foreign
    mov d0,d1
    and 31,d1
    lsr 5,d0
    and 31,d0
    cmp 19,d0
    bhi foreign
    add d0,d1
    cmp 31,d1
    bne foreign
    ret [d2,d3,a2,a3],20
foreign:
    mov -1,d0
    ret [d2,d3,a2,a3],20

.org 0x800
    mov d0,d3
    mov (active),d0
    cmp tag,d0
    bne replay
    clr d0
    mov d0,(delta)
    cmp 0x02000007,d3
    beq left
    cmp 0x02000008,d3
    beq right
    cmp 0x02030041,d3
    bne replay
    movhu (0x601e59ac),d0
    cmp 0,d0
    beq positive
    cmp 19,d0
    bhi left
    not d0
    inc d0
    bra save_delta
positive:
    movhu (0x601e59ae),d0
    cmp 19,d0
    bls save_delta
right:
    mov 1,d0
    bra save_delta
left:
    mov -1,d0
save_delta:
    mov d0,(delta)
replay:
    clr d0
    movbu d0,(0x60240fe4)
    jmp event_return
