# makerblocks_pdm: sampled sound on one pin through the I2S PDM transmitter (TODO 64, decision 8 in
# docs/design-engines-and-packs.md). Uses the ESP-IDF i2s driver directly, so it does not need
# MICROPY_PY_MACHINE_I2S. Pulled in by each board's mpconfigboard.cmake via USER_C_MODULES.
add_library(usermod_makerblocks_pdm INTERFACE)
target_sources(usermod_makerblocks_pdm INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_pdm.c)
target_include_directories(usermod_makerblocks_pdm INTERFACE ${CMAKE_CURRENT_LIST_DIR})
target_link_libraries(usermod INTERFACE usermod_makerblocks_pdm)
