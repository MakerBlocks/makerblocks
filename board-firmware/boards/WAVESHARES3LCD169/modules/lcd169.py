# lcd169.py - the 1.69" 240 x 280 screen of the Waveshare ESP32-S3-Touch-LCD-1.69 (ST7789V2; the glass shows the controller's rows
# 20 to 299), upright with the buttons on the right and the USB socket on the left. The commands are those of Waveshare's own ESP-IDF example.
import makerblocks_st7789

WIDTH = 240
HEIGHT = 280
BACKLIGHT_PIN = 15

_instance = None


def get(**kw):
    """The board's single display instance (created on first use)."""
    global _instance
    if _instance is None:
        _instance = makerblocks_st7789.ST7789(WIDTH, HEIGHT, (6, 7, 5, 4, 8), BACKLIGHT_PIN, y_gap=20, **kw)
    return _instance
