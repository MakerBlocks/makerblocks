// machine.bootloader() on the ESP32-C6: the flag that makes the ROM wait for esptool after the restart is in the LP_AON
// registers here (RTC_CNTL_OPTION1_REG on the C3 and S3).
#include "esp_system.h"
#include "soc/lp_aon_reg.h"

void __attribute__((noreturn)) makerblocks_board_bootloader(void) {
    REG_SET_BIT(LP_AON_SYS_CFG_REG, LP_AON_FORCE_DOWNLOAD_BOOT);
    esp_restart();
}
