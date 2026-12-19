# makerblocks_stdin: strips masked Ctrl-C bytes out of the port's stdin ring buffer for the LVGL guard
# (modules-common/makerblocks_draw.py). Pulled in by each board's mpconfigboard.cmake via USER_C_MODULES;
# the host tests use tests/fakes/makerblocks_stdin.py instead.
add_library(usermod_makerblocks_stdin INTERFACE)
target_sources(usermod_makerblocks_stdin INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_stdin.c)
target_include_directories(usermod_makerblocks_stdin INTERFACE ${CMAKE_CURRENT_LIST_DIR})
target_link_libraries(usermod INTERFACE usermod_makerblocks_stdin)
