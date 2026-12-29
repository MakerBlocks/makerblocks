# The simulator's `makerblocks_camera`, the firmware's C driver for the camera on the CAMERA connector: the page makes the
# pictures (src/camera.ts).
import _sim
import makerblocks_image
import time
import uctypes


def find(port):
    return int(_sim.ask("camera.find") or 0)


def open(port):
    model = _sim.ask("camera.open")
    if model is None:
        raise RuntimeError("no camera on the CAMERA connector")
    return int(model)


def capture(width, height, format=makerblocks_image.RGB565):
    image = makerblocks_image.Image(width, height, format)
    rate = _sim.ask("camera.shoot", image.width, image.height)
    if rate is None:
        raise RuntimeError("set up the camera first")
    while not _sim.ask("camera.frame", uctypes.addressof(image), format == makerblocks_image.GRAY):
        pass  # the clock stands still
    every = 1000000 // int(rate)
    time.sleep_us(every - time.ticks_us() % every)  # until the sensor's next picture
    return image


def close():
    _sim.ask("camera.close")
