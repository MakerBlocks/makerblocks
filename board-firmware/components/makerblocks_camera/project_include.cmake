# The exposure and colour tuning of the Camera Module 2 and 3. esp_ipa reads this list while it is configured, which is
# too late to add to from an ordinary component file; Espressif's own sensors (the Camera Module 1) add theirs the
# same way. Without it the picture has no automatic exposure or white balance, and nothing says so: hence the check.
idf_component_get_property(_mb_imx_dir mushbraindave__esp_cam_sensor_imx COMPONENT_DIR)
foreach(_mb_sensor imx219 imx708)
    set(_mb_json "${_mb_imx_dir}/sensors/${_mb_sensor}/cfg/${_mb_sensor}_default.json")
    if(NOT EXISTS "${_mb_json}")
        message(FATAL_ERROR "makerblocks_camera: ${_mb_json} is missing")
    endif()
    idf_build_set_property(ESP_IPA_JSON_CONFIG_FILE_PATH "${_mb_json}" APPEND)
endforeach()
