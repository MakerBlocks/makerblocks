# makerblocks_c6: the ESP32-P4 board's Wi-Fi and Bluetooth chip (an ESP32-C6 with Espressif's esp_hosted firmware).
# Pulled in by the board's mpconfigboard.cmake via USER_C_MODULES; the host tests use tests/fakes/makerblocks_c6.py.
add_library(usermod_makerblocks_c6 INTERFACE)
target_sources(usermod_makerblocks_c6 INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_c6.c)
target_include_directories(usermod_makerblocks_c6 INTERFACE ${CMAKE_CURRENT_LIST_DIR})
target_link_libraries(usermod INTERFACE usermod_makerblocks_c6)
