# The simulator's `makerblocks_vision`. QR codes are read by the library the firmware has (scripts/micropython/modules-lvgl/
# sim_qr). Faces and hands are not looked for: they are where the person put them in front of the camera (src/camera.ts).
import _sim
import json


def _seen(what, image):
    return json.loads(_sim.ask("camera.seen", what, image.width, image.height) or "[]")


def faces(image):
    return _seen("face", image)


def hands(image):
    return _seen("hand", image)


def _text(code):
    try:
        return code.decode()
    except UnicodeError:
        return "".join(chr(c) if c < 0x80 else "?" for c in code)


def qr(image):
    import _sim_qr

    return [_text(code) for code in _sim_qr.read(image, image.width, image.height)]
