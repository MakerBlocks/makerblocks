idf_component_register(SRCS main.c bluetooth.c sound.c stream.c wire.c
    PRIV_REQUIRES bt nvs_flash esp_driver_uart esp_driver_gpio esp_driver_i2s esp_timer)
target_compile_options(${COMPONENT_LIB} PRIVATE -Wall -Wextra -Wno-unused-parameter)
