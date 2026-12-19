/* Linker script for OM SYSTEM OM-1 (E143 v1.9) Nostalgia-OM port.
 * All addresses verified against OLY_E_143_1900_0000_0000.BIN (base 0x60021020)
 * in e143_verified.json. Only two 0xFF caves are used:
 *   - .fb_runtime: 0x602f5000..0x6034d000 (Section 1 tail, loader word 0x60045e3a)
 *   - .om1_ext:    0x60f29000..0x6102b000 (Section 6 tail, loader word 0x60045e52)
 */

/* Core OS / Heap / Sync / File I/O */
getter          = 0x600627fa;
sget            = 0x6040f3df;
aget            = 0x603e5bc8;
fb_setting      = 0x603e59cb;
facade          = 0x60b6f410;
get_tid         = 0x6003193e;
malloc          = 0x6002407e;
free            = 0x600240b0;
LOCK            = 0x60074ede;
UNLOCK          = 0x60074f27;
WINMAP          = 0x6006f859;
FLUSH           = 0x6006f6aa;
OS_FOPEN        = 0x608b63e9;
OS_FCLOSE       = 0x608b63f2;
OS_FSEEK        = 0x608b6678;
OS_FTELL        = 0x608b660e;
OS_FREAD        = 0x608b657e;
fwrite          = 0x608b6470;
os_fopen_ex     = 0x608b77a5;
irs_rename      = 0x608b6d8a;
dcf_regist_file = 0x60897aa5;
dcffnode_count  = 0x6089633e;
dcffnode_get    = 0x60895be9;
dcfnum_exec     = 0x60898ec8;
sdl_task_create = 0x6004da3f;
sdl_task_start  = 0x60030899;
sdl_dly_tsk     = 0x60031581;
sdl_queue_send  = 0x6004d171;
sdl_ext_tsk     = 0x60031808;
sdl_drive_status = 0x608c9347;
sdl_heap_alloc  = 0x60dbca70;
sdl_heap_tag    = 0x60dcca35;
NOTIFY_MGR      = 0x60b9c5e3;
NOTIFY_BEGIN    = 0x60b9ef91;
NOTIFY_END      = 0x60b9efb1;

/* Verified E143 RAM Globals */
SEC_READY       = 0xa32df1f4;
SECBITS         = 0xa32df1f8;
EYE_WORD        = 0xa32c1f44;
USCLK           = 0x98900284;
LG_GUI          = 0x62c8f970;
HLS_TID         = 0x62afc744;
STATE           = 0x62afc746;
MS_A            = 0x60360bdc;
MS_B            = 0x60360be4;
MS_C            = 0x60360bec;
POOL            = 0xa2852000;
HMAX            = 0xae81;
VSC_DMA_MASK    = 0xa32ddd40;
FB_MM_BANK_3200 = 0xa31f6870;
A53_WARM_FLAG   = 0xa32a8749;

/* Imaging Pipeline */
color_builder   = 0x60515aa1;
color_resume    = 0x60515d1f;
trig            = 0x6040b4f8;
trig_resume     = 0x6040b3d0;
tone_next       = 0x60516626;
MX_BACK         = 0x60512101;
MX_RET          = 0x60516d17;
mx_mul          = 0x60511b3e;
mx_row          = 0x60511d9d;
SEL             = 0x6052a55b;
ex_back         = 0x6044d2fd;

/* Film Box UI / VSC / FW Version */
fb_gui_message  = 0x610e3d37;
fb_gui_resume   = 0x610e3a58;
fb_mm_alloc     = 0x60555a5d;
fb_mm_free      = 0x60555bdd;
fb_mm_address   = 0x60555df1;
fb_gui_send     = 0x6117c2a6;
fb_touch_stock  = 0x6117c2b2;
fb_touch_d0     = 0x614b73ec;
fb_stock_dma    = 0x60200b16;
vsc_dma_back    = 0x60200b1e;
vsc_osd_adr_back = 0x6020338f;
vsc_osd_adr_skip = 0x60203426;
fb_dial_delta   = 0x6106dda5;
dl_walk         = 0x6109f612;
dl_hit          = 0x6109f64c;
dl_none         = 0x6109f686;
str_lang        = 0x610dc0b0;
str_back        = 0x610dc09f;
fv_lab          = 0x611a92cd;
fv_back         = 0x611e95d7;
fv_lbl_id       = 0x614f0000;

/* Cortex-A53 & Second-Stage Darkroom */
s2_bayer_resume = 0x60570d81;
s2_cic_set      = 0x60563548;
s2_cic_run      = 0x60563427;
s2_cic_param    = 0x604b2cb8;
s2_pool_alloc   = 0x6056c069;
s2_pool_free    = 0x6056c108;
s2_dma_copy     = 0x604afe59;
s2_send_event   = 0x600460a8;
s2_post_event   = 0x6040bf5b;
s2_wb_tap_resume = 0x605965c8;
s2_wb_tap_reg   = 0xa3345438;
a53_sget_inner  = 0x6040f3e8;
a53_sget_ret    = 0x6040f3e5;
a53_pwr_sync    = 0x6004f3bd;
a53_pwr_qid     = 0x600435a6;
a53_status      = 0x6005cfa0;
a53_cpu_rpc     = 0x60057140;
a53_isc_send    = 0x6004cf61;
a53_isc_recv    = 0x6004cf6f;
a53_isc_poll    = 0x60ac4031;
a53_isc_alloc   = 0x6004cf83;
a53_isc_free    = 0x6004cf8d;
a53_isc_attach  = 0x6004cf97;
a53_isc_detach  = 0x6004cfa1;

SECTIONS {
  /* Cold-boot safe Section 1 cave (352 KiB pure 0xFF in stock E143) */
  .fb_runtime 0x602f5000 : { *(.fb_runtime) }

  /* Post-boot Section 6 cave (1033 KiB pure 0xFF in stock E143) */
  .om1_ext    0x60f29000 : { *(.om1_ext) *(.ext13) *(.ext12) *(.ext11) }

  /* Firmware Version & String table */
  .hook_fv          0x611e95d1 : { *(.hook_fv) }
  .hook_str         0x610dc099 : { *(.hook_str) }

  /* Film Box UI & VSC Hardware Gates */
  .hook_fb_key      0x6109f60d : { *(.hook_fb_key) }
  .hook_fb_clock    0x610e3a53 : { *(.hook_fb_clock) }
  .hook_fb_touch    0x6117c2ab : { *(.hook_fb_touch) }
  .hook_vsc_osd_adr 0x6020338a : { *(.hook_vsc_osd_adr) }
  .hook_vsc_dma     0x60200b16 : { *(.hook_vsc_dma) }

  /* Imaging & Card Loader */
  .hook_shutter     0x6040b3cb : { *(.hook_shutter) }
  .hook_color       0x60515d1a : { *(.hook_color) }
  .hook_tone        0x60516df3 : { *(.hook_tone) }
  .hook_mx          0x605120fc : { *(.hook_mx) }
  .hook_ex          0x6044d2f5 : { *(.hook_ex) }
  .hook_nr1         0x603be814 : { *(.hook_nr1) }
  .hook_nr2         0x603dccd6 : { *(.hook_nr2) }
  .hook_sh          0x603dcac4 : { *(.hook_sh) }
  .hook_cl          0x60495206 : { *(.hook_cl) }

  /* Cortex-A53 Physical Darkroom */
  .hook_s2_bayer    0x60570d7a : { *(.hook_s2_bayer) }
  .hook_s2_wb_tap   0x605965c1 : { *(.hook_s2_wb_tap) }
  .hook_a53_sget    0x6040f3e0 : { *(.hook_a53_sget) }
  .hook_a53_rv      0x60bfbf25 : { *(.hook_a53_rv) }
}
