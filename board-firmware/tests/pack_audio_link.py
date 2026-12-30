# board: ESP32S3DEVKIT
# The audio-streams pack over a link of the board-link pack: a voice goes out on UART 1, through a cable as slow as a real one, in on
# UART 2 and to the speaker; in the clear, with a password, and with the wrong one.
from streams_in_time import *

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/board-link")
import board_link
import makerblocks


class Uart:
    """Its bytes arrive at 115200 baud."""

    def __init__(self):
        self.box = bytearray()
        self.free = 0  # when the last byte is there
        self.most = 0

    def init(self, **kw):
        pass

    def write(self, data):
        self.other.box.extend(data)
        self.other.free = max(self.other.free, ms()) + len(data) / 11.52
        self.other.most = max(self.other.most, len(self.other.box))
        return len(data)

    def any(self):
        return max(0, len(self.box) - int(max(0, self.free - ms()) * 11.52 + 0.999))

    def read(self, n):
        data, self.box = bytes(self.box[:n]), self.box[n:]
        return data


uarts = {1: Uart(), 2: Uart()}
uarts[1].other, uarts[2].other = uarts[2], uarts[1]
makerblocks.enable_uart = lambda n, tx, rx, baud=115200: uarts[n]
wav("said.wav", tone(500, 3 * 16000, 16000), 16000)
for one, other in (("", ""), ("secret", "secret"), ("secret", "other")):
    print("==", one or "no password", "|", other or "no password")
    board_link.setup_wire(1, 1, 2)
    board_link.setup_wire(2, 4, 5)
    board_link.protect(1, one)
    board_link.protect(2, other)
    print(streams.open_file(1, "said.wav"), streams.open_link(2, 2))
    if I2S.last is not None:
        I2S.last.heard.clear()
    play(2)
    streams.to_link(1, 1)
    pass_time(4000000)
    got = heard()[0] if I2S.last.heard else []
    loud_part = got[8000:40000]
    print("%.1f s" % (len(got) / 16000), "lost", streams._get(2).source.lost, "damaged", board_link.link(2).damaged,
          "| rounds in a second", rounds(loud_part) // 2 if loud_part else 0, "| level near", loud(loud_part) // 500 * 500 if loud_part else 0,
          "| at most waiting", uarts[2].most < 1024)
    streams.stop(1)
    streams.stop(2)
