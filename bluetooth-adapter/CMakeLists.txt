# The Bluetooth sound adapter: a plain ESP-IDF project for the original ESP32 (the only one with classic Bluetooth).
cmake_minimum_required(VERSION 3.22)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(MINIMAL_BUILD ON)
project(makerblocks_bluetooth)
