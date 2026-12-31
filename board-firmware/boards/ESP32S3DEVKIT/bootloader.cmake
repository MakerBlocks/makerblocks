# The bootloader reads which board this is and frees the console's pins (bootloader/makerblocks_console_pins). Included from
# mpconfigboard.cmake as CMAKE_PROJECT_INCLUDE, so that it runs once ESP-IDF's functions exist and before it sets up the
# bootloader's own project.
get_filename_component(MAKERBLOCKS_BOOTLOADER_DIR ${CMAKE_CURRENT_LIST_DIR}/bootloader REALPATH)
idf_build_set_property(BOOTLOADER_EXTRA_COMPONENT_DIRS "${MAKERBLOCKS_BOOTLOADER_DIR}" APPEND)
