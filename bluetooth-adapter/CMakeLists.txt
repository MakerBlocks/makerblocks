# The Bluetooth sound adapter: a plain ESP-IDF project for the original ESP32 (the only one with classic Bluetooth).
cmake_minimum_required(VERSION 3.22)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(MINIMAL_BUILD ON)
# the image's own version is the one in main.c, not a label made from the state of this repository
file(STRINGS main/main.c version REGEX "^#define VERSION ")
string(REGEX REPLACE ".*\"(.*)\".*" "\\1" PROJECT_VER "${version}")
project(makerblocks_bluetooth)
