# makerblocks_codal: the CODAL-shaped runtime for MakeCode extension modules on the ESP32 boards (README.md,
# "MakeCode C++ on the ESP32 boards"): the function table and its relocation ops (patch 0007), the `makerblocks_abi`
# module, CODAL's API over ESP-IDF and machine (makerblocks_codal.c) and MakeCode's runtime helpers (pxt_esp.cpp,
# compiled against MakeCode's own pxt.h, and makerblocks_pxtmp.c). Pulled in by each board's mpconfigboard.cmake via
# USER_C_MODULES; the board's mpconfigboard.h sets MAKERBLOCKS_ESP_ABI and the relocation and soft-reset hooks.
set(MAKERBLOCKS_CODAL_DIR ${CMAKE_CURRENT_LIST_DIR})
# The compatibility layer shared with the micro:bit (board-firmware/compat): headers both families compile, and the
# ESP32 back end's headers and firmware sources (CODAL's radio API).
get_filename_component(MAKERBLOCKS_COMPAT_DIR ${CMAKE_CURRENT_LIST_DIR}/../../compat ABSOLUTE)
# MakeCode's pxt.h and the headers it includes, downloaded at pinned commits by `make pxt-headers`.
get_filename_component(MAKERBLOCKS_PXT_HEADERS ${CMAKE_CURRENT_LIST_DIR}/../../../.tools/pxt-headers ABSOLUTE)
if(NOT EXISTS ${MAKERBLOCKS_PXT_HEADERS}/pxt.h)
    message(FATAL_ERROR "makerblocks_codal: ${MAKERBLOCKS_PXT_HEADERS}/pxt.h is missing: run `make pxt-headers` in board-firmware")
endif()

# The function table: function-table.txt -> makerblocks_table.{h,c}. Written at configure time, so the files exist when
# the sources are scanned for qstrs, and again by the build when the list changes. (Not a configure dependency: a
# reconfigure empties the LVGL binding's generated lv_mp.c, which then links without the lvgl module.)
set(MAKERBLOCKS_TABLE_DIR ${CMAKE_BINARY_DIR}/makerblocks_codal)
set(MAKERBLOCKS_TABLE_TOOL ${CMAKE_CURRENT_LIST_DIR}/../../../tools/makecode-import/firmware/function-table.py)
file(MAKE_DIRECTORY ${MAKERBLOCKS_TABLE_DIR})
find_program(MAKERBLOCKS_PYTHON NAMES python3 python REQUIRED)
set(MAKERBLOCKS_TABLE_GEN ${MAKERBLOCKS_PYTHON} -I ${MAKERBLOCKS_TABLE_TOOL} gen ${MAKERBLOCKS_CODAL_DIR}/function-table.txt
    ${MAKERBLOCKS_TABLE_DIR})
execute_process(COMMAND ${MAKERBLOCKS_TABLE_GEN} RESULT_VARIABLE MAKERBLOCKS_TABLE_RESULT)
if(NOT MAKERBLOCKS_TABLE_RESULT EQUAL 0)
    message(FATAL_ERROR "makerblocks_codal: function-table.py gen failed")
endif()
add_custom_command(
    OUTPUT ${MAKERBLOCKS_TABLE_DIR}/makerblocks_table.c ${MAKERBLOCKS_TABLE_DIR}/makerblocks_table.h
    COMMAND ${MAKERBLOCKS_TABLE_GEN}
    DEPENDS ${MAKERBLOCKS_CODAL_DIR}/function-table.txt ${MAKERBLOCKS_TABLE_TOOL}
    VERBATIM)

add_library(usermod_makerblocks_codal INTERFACE)
target_sources(usermod_makerblocks_codal INTERFACE
    ${MAKERBLOCKS_CODAL_DIR}/makerblocks_abi.c
    ${MAKERBLOCKS_CODAL_DIR}/makerblocks_codal.c
    ${MAKERBLOCKS_CODAL_DIR}/makerblocks_display.cpp
    ${MAKERBLOCKS_CODAL_DIR}/makerblocks_buttons.c
    ${MAKERBLOCKS_CODAL_DIR}/makerblocks_pxtmp.c
    ${MAKERBLOCKS_CODAL_DIR}/pxt_esp.cpp
    ${MAKERBLOCKS_TABLE_DIR}/makerblocks_table.c
    ${MAKERBLOCKS_COMPAT_DIR}/backends/esp32/makerblocks_radio.c
    ${MAKERBLOCKS_COMPAT_DIR}/backends/esp32/makerblocks_radio_objects.cpp
    ${MAKERBLOCKS_COMPAT_DIR}/backends/esp32/makerblocks_ble.c
)
target_include_directories(usermod_makerblocks_codal INTERFACE
    ${MAKERBLOCKS_CODAL_DIR}
    ${MAKERBLOCKS_TABLE_DIR}
    ${MAKERBLOCKS_CODAL_DIR}/include
    ${MAKERBLOCKS_COMPAT_DIR}/backends/esp32/include
    ${MAKERBLOCKS_COMPAT_DIR}/include
    ${MAKERBLOCKS_PXT_HEADERS}
)
target_link_libraries(usermod INTERFACE usermod_makerblocks_codal)
