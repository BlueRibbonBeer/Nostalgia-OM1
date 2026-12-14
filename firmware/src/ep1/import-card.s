/* BODY 2.6 SD hook. The caller has built a LOOKS/ARTn.LUT request.
   An explicit LUT always owns its slot, even if the validator rejects it.
   No file is written. Feed synthesized bytes back through the same validator. */
.text
.global import_card
import_card:
    mov a0,a2
    /* Clear this slot even when a native file supersedes a previous roll. */
    mov (a3),d2
    add -0x6f1b3810,d2
    lsr 4,d2
    cmp 5,d2
    bhi 1f
    asl 12,d2
    mov params,d3
    add d2,d3
    mov d3,a0
    clr d2
    mov d2,(a0)
    mov a2,a0
1:
    call sd_read,[d2,d3,a2,a3],76
    exthu d0
    cmp 0,d0
    bne missing
    /* A native LUT reserves this slot, including a rejected file. */
    mov 1,d1
    movbu d1,(state+11)
    ret [d2,d3,a2,a3],20
missing:
    /* a3 points at the stock 44-byte descriptor, with file names 16 apart. */
    mov (a3),d2
    add -0x6f1b3810,d2
    lsr 4,d2
    cmp 5,d2
    bhi absent
    movbu (state),d0
    cmp 255,d0
    bne ready
    call open_bank,[d2,d3,a2,a3],20
ready:
    movbu (state),d0
    cmp 1,d0
    bne absent
    mov slots,a0
    movbu (d2,a0),d3
    cmp 19,d3
    bhi absent
build_slot:
    /* The native scratch area is reused across slots. Clear all fields,
       including the hue half of a wheel and any shorter name's padding. */
    mov lut,a0
    clr d0
    mov 181,d1
zero:
    mov d0,(a0)
    inc4 a0
    add -1,d1
    bne zero
    /* Copy the name only after checking all 16 bytes of the bounded field.
       A blank/unassigned OM slot leaves the original ART mode alone. */
    mov names,a0
    mov d3,d0
    asl 4,d0
    add d0,a0
    mov lut+706,a1
    clr d1
copy_name:
    movbu (d1,a0),d0
    movbu d0,(d1,a1)
    cmp 0,d0
    beq name_end
    cmp 32,d0
    bcs absent
    cmp 126,d0
    bhi absent
    inc d1
    cmp 16,d1
    bne copy_name
absent:
    mov 1,d0
    ret [d2,d3,a2,a3],20
name_end:
    cmp 0,d1
    beq absent
    mov 0x3154554c,d0
    mov d0,(lut)
    mov 0x00200001,d0
    mov d0,(lut+4)
    mov d3,d0
    asl 6,d0
    mov profiles+32,a3
    add d0,a3
    movbu (state+1),d1
    cmp 0,d1
    beq ordinary
    mov phys+32,a1
    add d0,a1
    movbu (4,a1),d0
    cmp 0,d0
    beq ordinary
    cmp 1,d0
    bne absent
    mov a3,a0
    mov 64,d1
    call crc32,[d2,d3],16
    mov (a1),d1
    cmp d1,d0
    bne absent
    mov a1,a3
    mov d3,d0
    asl 4,d0
    mov y_files,a0
    add d0,a0
    mov y33,a1
    mov 20416,d1
    call read_om,[d2,d3,a2,a3],68
    cmp 20416,d0
    bne fail
    mov (y33+20),d0
    cmp 0x48344d4f,d0
    bne fail
    mov y33,a0
    mov 20416,d1
    call crc32,[d2,d3],16
    mov (40,a3),d1
    cmp d1,d0
    bne fail
    mov y33,a1
    mov 0,a0
    bra convert
ordinary:
    mov a3,a0
    mov 0,a1
convert:
    call build_tone,[d2,d3,a2,a3],20
    cmp 0,d0
    bne fail
    /* Do not disable the last good texture on a failed hot swap. */
    mov d2,d0
    asl 12,d0
    mov params,a0
    add d0,a0
    clr d1
    mov d1,(a0)
    /* Only a CRC-checked physical entry can opt into buffered stills. */
    movbu (state+1),d0
    cmp 1,d0
    bne 1f
    mov d3,d0
    asl 6,d0
    mov phys+36,a0
    movbu (d0,a0),d0
    cmp 1,d0
    bne 1f
    mov d2,d0
    mov y33,a0
    call setup,[d2,d3,a2,a3],20
1:
    mov 722,d0
    mov d0,(28,a2)
    mov has_box,d0
    cmp 0,d0
    beq success
    call choose_art,[d2,d3,a2,a3],20
success:
    clr d0
    ret [d2,d3,a2,a3],20
fail:
    mov 1,d0
    ret [d2,d3,a2,a3],20

/* A LUT name selects a baked OM cover when a verified custom tile is absent.
   The final empty name in the directory is the generic numbered roll. */
choose_art:
    movbu (state+2),d0
    cmp 0,d0
    beq baked
    mov labels+16,a0
    mov d3,d0
    asl 10,d0
    add d0,a0
    movbu (a0),d0
    add -1,d0
    cmp 2,d0
    bhi baked
    add 96,a0
    mov (a0),d0
    mov (4,a0),d1
    or d1,d0
    mov (8,a0),d1
    or d1,d0
    mov (12,a0),d1
    or d1,d0
    bne show
baked:
    mov covers,a0
    mov names,a1
    mov d3,d0
    asl 4,d0
    add d0,a1
next_cover:
    movbu (a0),d0
    cmp 0,d0
    beq generic
    clr d1
letter:
    movbu (d1,a1),d0
    movbu (d1,a0),d3
    cmp d3,d0
    bne mismatch
    cmp 0,d0
    beq match
    inc d1
    cmp 16,d1
    bne letter
mismatch:
    add 608,a0
    bra next_cover
generic:
    mov unnamed,a0
    /* Six fallback records, one for each ART slot. */
    mov d2,d0
    cmp 5,d0
    bls 1f
    mov unlisted,a0
    bra match
1:
    mov 608,d1
    mul d1,d0
    add d0,a0
match:
    add 16,a0
show:
    mov d2,d0
    call draw_art,[d2,d3,a2,a3],20
    ret [d2,d3,a2,a3],20

/* Open once per boot, after the original mounted-card gate. State is FF
   in OE0. Publish a verified bank last, never after a short or bad read. */
open_bank:
    clr d0
    mov d0,(state)
    mov looks_file,a0
    mov profiles,a1
    mov 22128,d1
    call read_om,[d2,d3,a2,a3],68
    mov d0,a2
    cmp 1632,d0
    beq prefix
    cmp 22128,d0
    bne invalid
prefix:
    mov (profiles),d0
    cmp 0x50334d4f,d0
    bne invalid
    mov (profiles+4),d0
    cmp 1632,d0
    bne invalid
    mov (profiles+12),d0
    cmp 0x00140001,d0
    bne invalid
    mov profiles+12,a0
    mov 1620,d1
    call crc32,[d2,d3],16
    mov (profiles+8),d1
    cmp d1,d0
    bne invalid
    mov profiles+16,a0
    mov 4,d1
sel:
    movbu (a0),d0
    cmp 5,d0
    bhi invalid
    inc a0
    add -1,d1
    bne sel
    mov profiles+32,a0
    mov 20,d2
record:
    mov ranges,a1
    clr d1
check:
    movbu (d1,a0),d0
    extb d0
    movbu (d1,a1),d3
    add d3,d0
    add d3,d3
    cmp 36,d1
    bne span
    inc d3
span:
    cmp d3,d0
    bhi invalid
    inc d1
    cmp 64,d1
    bne check
    add 64,a0
    add -1,d2
    bne record
    bra valid
invalid:
    ret [d2,d3,a2,a3],20
valid:
    cmp 22128,a2
    bne physical
    mov (labels),d0
    cmp 0x4c334d4f,d0
    bne physical
    mov (labels+4),d0
    cmp 20496,d0
    bne physical
    mov profiles+32,a0
    mov 1600,d1
    call crc32,[d2,d3],16
    mov (labels+12),d1
    cmp d1,d0
    bne physical
    mov labels+16,a0
    mov 20480,d1
    call crc32,[d2,d3],16
    mov (labels+8),d1
    cmp d1,d0
    bne physical
    mov 1,d0
    movbu d0,(state+2)
physical:
    mov phys_file,a0
    mov phys,a1
    mov 1312,d1
    call read_om,[d2,d3,a2,a3],68
    cmp -1,d0
    beq mapping
    cmp 1312,d0
    bne invalid
    mov (phys),d0
    cmp 0x46334d4f,d0
    bne invalid
    mov (phys+4),d0
    cmp 0x05200001,d0
    bne invalid
    movhu (phys+12),d0
    cmp 20,d0
    bne invalid
    mov phys+12,a0
    mov 1300,d1
    call crc32,[d2,d3],16
    mov (phys+8),d1
    cmp d1,d0
    bne invalid
    mov 1,d0
    movbu d0,(state+1)
mapping:
    mov map_file,a0
    mov map_buf,a1
    mov 19,d1
    call read_map,[d2,d3,a2,a3],68
    cmp -1,d0
    beq publish
    cmp 17,d0
    beq parse
    cmp 19,d0
    bhi bad_map
    cmp 18,d0
    bcs bad_map
    beq lf
    movbu (map_buf+18),d0
    cmp 10,d0
    bne bad_map
    movbu (map_buf+17),d0
    cmp 13,d0
    bne bad_map
    bra parse
lf:
    movbu (map_buf+17),d0
    cmp 10,d0
    bne bad_map
parse:
    mov 1,d0
    movbu d0,(state+10)
    mov map_buf,a0
    mov slots,a1
    mov 6,d2
number:
    movbu (a0),d0
    add -48,d0
    cmp 2,d0
    bhi bad_map
    mov 10,d1
    mul d1,d0
    movbu (1,a0),d1
    add -48,d1
    cmp 9,d1
    bhi bad_map
    add d1,d0
    add -1,d0
    cmp 19,d0
    bhi bad_map
    movbu d0,(a1)
    inc a1
    add -1,d2
    beq publish
    movbu (2,a0),d0
    cmp 32,d0
    bne bad_map
    add 3,a0
    bra number
publish:
    mov has_box,d0
    cmp 0,d0
    beq 1f
    call recall_roll,[d2,d3,a2,a3],20
1:
    mov 1,d0
    movbu d0,(state)
bad_map:
    ret [d2,d3,a2,a3],20

/* The stock service reads whole sectors (0x6f225c9d). +24 limits the
   transfer. +28 returns the actual directory length, even on overflow.
   Reserve 44, 3, 1 and 40 sectors for OM3P, OM3F, SLOTS and OM4H. */
read_map:
    mov 0x6f1b3800,d0
    bra read
read_om:
    mov om_folder,d0
read:
    mov d0,(16,sp)
    mov a0,(20,sp)
    mov a1,(24,sp)
    mov d1,(32,sp)
    clr d0
    mov d0,(4,sp)
    mov d0,(8,sp)
    mov d0,(36,sp)
    mov d0,(40,sp)
    mov d0,(44,sp)
    mov d0,(48,sp)
    mov 1,d0
    movhu d0,(8,sp)
    mov -1,d0
    mov d0,(12,sp)
    mov d1,d0
    add 511,d0
    lsr 9,d0
    mov d0,(28,sp)
    mov sp,a0
    inc4 a0
    mov 114,d1
    mov 0x22660ea5,d0
    call sd_read,[d2,d3,a2,a3],76
    exthu d0
    cmp 0,d0
    bne no_file
    mov (32,sp),d0
    ret [d2,d3,a2,a3],68
no_file:
    mov -1,d0
    ret [d2,d3,a2,a3],68

/* CRC-32/ISO-HDLC. a0 points to d1 > 0 bytes. Preserve a1. */
crc32:
    mov a1,(4,sp)
    mov crc_table,a1
    mov -1,d0
crc_byte:
    movbu (a0),d2
    xor d0,d2
    and 255,d2
    asl2 d2
    mov (d2,a1),d2
    lsr 8,d0
    xor d2,d0
    inc a0
    add -1,d1
    bne crc_byte
    not d0
    mov (4,sp),a1
    ret [d2,d3],16

.balign 4
om_folder:  .asciz "OM3MOD     "
looks_file: .asciz "LOOKS   BIN"
phys_file:  .asciz "PHYS    BIN"
map_file:   .asciz "SLOTS   TXT"
ranges:
    .rept 36
    .byte 5
    .endr
    .byte 0,7,7,7,7,2,2,5,7,7,7,5,5,5,1,5,5,12,5,12,5,5,5,5,5,5,5,0

/* Private entries for the Fn carousel. Reuse the checked card parser
   without reopening the bank or overwriting the selected slot on error. */
.org 0x580
    mov d0,d2
    mov d1,d3
    mov a0,a2
    jmp build_slot
.org 0x590
    mov d0,d3
    add 256,d0
    mov d0,d2
    jmp choose_art
