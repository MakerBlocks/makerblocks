# makerblocks_camera stand-in: the camera on the CSI connector (cmodules/makerblocks_camera). `model` is the Camera
# Module that is plugged in, 0 for none.
from makerblocks_image import Image

model = 0
is_open = False
captures = []


def find(port):
    return model


def open(port):
    global is_open
    if not model:
        raise RuntimeError("no camera on the CAMERA connector")
    is_open = True
    return model


def capture(width, height, format=0):
    captures.append((width, height))
    p = Image(width, height, format)
    p.fill(0x2040C0)
    return p


def close():
    global is_open
    is_open = False
