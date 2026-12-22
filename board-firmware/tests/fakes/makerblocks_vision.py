# makerblocks_vision stand-in: what the models would see in the next picture (cmodules/makerblocks_vision).
from makerblocks_image import RGB565, Image

seen_faces = []
seen_hands = []
seen_codes = []


def faces(image):
    assert isinstance(image, Image) and image.format == RGB565
    return seen_faces


def hands(image):
    assert isinstance(image, Image) and image.format == RGB565
    return seen_hands


def qr(image):
    assert isinstance(image, Image)
    return seen_codes
