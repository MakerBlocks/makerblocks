# makerblocks_camera: MicroPython's side of components/makerblocks_camera, which the board adds with
# EXTRA_COMPONENT_DIRS (boards/WAVESHAREP4WIFI6/mpconfigboard.cmake).
add_library(usermod_makerblocks_camera INTERFACE)
target_sources(usermod_makerblocks_camera INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_camera_mod.c)
target_include_directories(usermod_makerblocks_camera INTERFACE
    ${CMAKE_CURRENT_LIST_DIR}/../../components/makerblocks_camera/include)
idf_component_get_property(_mb_camera_lib makerblocks_camera COMPONENT_LIB)
target_link_libraries(usermod_makerblocks_camera INTERFACE ${_mb_camera_lib})
target_link_libraries(usermod INTERFACE usermod_makerblocks_camera)
