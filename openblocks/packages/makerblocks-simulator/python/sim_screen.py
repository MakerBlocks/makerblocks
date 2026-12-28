# What LVGL still has to do when a program is at its end. Its event loop (lv_utils) runs on a timer for ever; it only serves the
# screen, so the program is over all the same once nothing moves on the screen.
import sys
import time

import _sim


def _loop():
    utils = sys.modules.get("lv_utils")
    return utils and utils.event_loop.current_instance()


def is_moving():
    """Whether something on the screen still moves by itself."""
    loop = _loop()
    if not loop:
        return False
    import lvgl

    _sim.background(loop.timer._id)
    return lvgl.anim_count_running() > 0


def finish():
    """Let the screen show what was drawn last."""
    if _loop():
        time.sleep_ms(100)
