# twatch_lcd.py - the 1.54" 240 x 240 screen of the LilyGO T-Watch 2020 V3 (ST7789V), upright with the crown on the right. Turned by
# 180 degrees as in LilyGO's library, so the glass shows the controller's rows 80 to 319.
import makerblocks_st7789

WIDTH = 240
HEIGHT = 240
BACKLIGHT_PIN = 15

_instance = None


def get(**kw):
    """The watch's single display instance (created on first use). Its power has to be on (power.start())."""
    global _instance
    if _instance is None:
        _instance = makerblocks_st7789.ST7789(WIDTH, HEIGHT, (18, 19, 5, 27, -1), BACKLIGHT_PIN, y_gap=80, madctl=0xC0, **kw)
    return _instance
