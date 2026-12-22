# makerblocks_vision: MicroPython's side of components/makerblocks_vision, which the board adds with
# EXTRA_COMPONENT_DIRS (boards/WAVESHAREP4WIFI6/mpconfigboard.cmake).
add_library(usermod_makerblocks_vision INTERFACE)
target_sources(usermod_makerblocks_vision INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_vision_mod.c)
target_include_directories(usermod_makerblocks_vision INTERFACE
    ${CMAKE_CURRENT_LIST_DIR}/../../components/makerblocks_vision/include)
idf_component_get_property(_mb_vision_lib makerblocks_vision COMPONENT_LIB)
target_link_libraries(usermod_makerblocks_vision INTERFACE ${_mb_vision_lib})
target_link_libraries(usermod INTERFACE usermod_makerblocks_vision)
