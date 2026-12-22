# makerblocks_image: the blocks' picture type. Pulled in by a board's mpconfigboard.cmake via USER_C_MODULES.
add_library(usermod_makerblocks_image INTERFACE)
target_sources(usermod_makerblocks_image INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_image.c)
target_include_directories(usermod_makerblocks_image INTERFACE ${CMAKE_CURRENT_LIST_DIR})
target_link_libraries(usermod INTERFACE usermod_makerblocks_image)
