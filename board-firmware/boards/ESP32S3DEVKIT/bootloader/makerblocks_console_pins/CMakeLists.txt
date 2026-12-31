idf_component_register(SRCS "console_pins.c" REQUIRES bootloader_support esp_rom soc spi_flash)
# the hook is a weak symbol in the bootloader: without this the linker would leave the file out
target_link_libraries(${COMPONENT_LIB} INTERFACE "-u bootloader_hooks_include")
