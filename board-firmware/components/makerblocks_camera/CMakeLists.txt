idf_component_register(
    SRCS "makerblocks_camera.c"
    INCLUDE_DIRS "include"
    PRIV_REQUIRES esp_video esp_cam_sensor esp_cam_sensor_imx esp_driver_i2c
)
