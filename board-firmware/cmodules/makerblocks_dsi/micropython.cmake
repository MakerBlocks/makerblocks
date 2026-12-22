# makerblocks_dsi: the ESP32-P4's MIPI DSI display connector with Waveshare's 7-DSI-TOUCH-A and 10.1-DSI-TOUCH-A
# panels, over ESP-IDF's esp_lcd. Pulled in by boards/WAVESHAREP4WIFI6/mpconfigboard.cmake via USER_C_MODULES.
add_library(usermod_makerblocks_dsi INTERFACE)
target_sources(usermod_makerblocks_dsi INTERFACE ${CMAKE_CURRENT_LIST_DIR}/makerblocks_dsi.c)
target_include_directories(usermod_makerblocks_dsi INTERFACE ${CMAKE_CURRENT_LIST_DIR})

# The main component does not require esp_lcd: name the include folders its headers need, where they exist.
if(DEFINED IDF_PATH)
    set(_makerblocks_idf ${IDF_PATH})
else()
    set(_makerblocks_idf $ENV{IDF_PATH})
endif()
foreach(_d esp_lcd/include esp_lcd/interface esp_lcd/dsi/include esp_hal_lcd/include esp_driver_parlio/include
        esp_hal_parlio/include esp_hal_gpio/include esp_driver_dma/include esp_hal_dma/include esp_mm/include
        esp_hw_support/ldo/include)
    if(EXISTS ${_makerblocks_idf}/components/${_d})
        target_include_directories(usermod_makerblocks_dsi INTERFACE ${_makerblocks_idf}/components/${_d})
    endif()
endforeach()
target_link_libraries(usermod INTERFACE usermod_makerblocks_dsi)
