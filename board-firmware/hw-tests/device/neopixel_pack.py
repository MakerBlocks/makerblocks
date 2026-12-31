# The NeoPixel pack's driver (openblocks/packages/makerblocks-boards/packs/c3-header-neopixel/pixels.py, put in
# front of this script by hwtest.py) on the board's free header pin, nothing connected. Checks what a strip holds
# and, where the chip counts pulses (esp32.PCNT: the S3, not the C3), that every bit leaves the pin: a WS2812 bit
# starts with one rising edge. The RMT driver adds one long pulse when it releases the pin after the frame (the
# bit-banged path does not); it comes after the last bit, so the LEDs pass it on past the end of the chain.
# ARGS: {"pin": the header pin id}. Prints RESULT <check> (ok, detail) lines, then DONE.
import time

import machine
from makerblocks import pin_gpio

PIN = ARGS["pin"]  # noqa: F821 - set by hwtest.py
GPIO = pin_gpio(PIN)


def result(name, ok, detail=""):
    print("RESULT %s %r" % (name, (bool(ok), str(detail))))


counter = None
try:
    import esp32

    if hasattr(esp32, "PCNT"):
        counter = esp32.PCNT(0, pin=machine.Pin(GPIO), rising=esp32.PCNT.INCREMENT, falling=esp32.PCNT.IGNORE)
        counter.start()
except Exception as e:  # noqa: BLE001 - no counter: the bits are not counted
    print("no pulse counter:", repr(e))
    counter = None


def sent(fn, leds):
    """Runs fn (one frame); (ok, rising edges) against 24 bits per LED, or None without a counter."""
    if counter is None:
        fn()
        return None
    counter.value(0)
    fn()
    n = counter.value()
    return (n in (24 * leds, 24 * leds + 1), "%d edges for %d bits" % (n, 24 * leds))


try:
    s = Strip(PIN, 8)  # noqa: F821 - from the driver in front
    result("made_and_cleared", s.count() == 8 and s._np[0] == (0, 0, 0), "8 LEDs on GPIO%d" % GPIO)
    s.fill(0xFF0000)
    result("fill", s._np[0] == (255, 0, 0) and s._np[7] == (255, 0, 0), s._np[0])
    result("grb_order", bytes(s._np.buf[0:3]) == b"\x00\xff\x00", bytes(s._np.buf[0:3]))
    bits = sent(s.show, 8)
    if bits:
        result("show_bits", *bits)
    s.brightness(50)
    s.set(1, 0x00FF00)
    result("brightness", s._np[1] == (0, 127, 0), s._np[1])
    s.set(99, 0xFFFFFF)
    bits = sent(lambda: s.rainbow(10), 8)
    result("rainbow", all(s._np[i] != (0, 0, 0) for i in range(8)))
    if bits:
        result("rainbow_bits", *bits)
    first = s._np[0]
    s.shift(1)
    result("shift", s._np[1] == first)
    s.clear()
    result("clear", all(s._np[i] == (0, 0, 0) for i in range(8)))
    result("idles_low", machine.Pin(GPIO).value() == 0)

    def send_time(count):
        t = Strip(PIN, count)  # noqa: F821
        t.fill(0x010203)
        start = time.ticks_us()
        t.show()
        return time.ticks_diff(time.ticks_us(), start)

    short, long = send_time(8), send_time(300)
    # 300 LEDs x 24 bits x 1.25 us = 9 ms on the line
    result("send_time", 7000 < long < 14000 and short < 2000, "8 LEDs %d us, 300 LEDs %d us" % (short, long))

    # Two strips numbered in the blocks, as the generated program makes them, and the single-strip functions
    one = Strip(PIN, 8)  # noqa: F821
    one.fill(0xFF0000)
    one.show()
    two = Strip(PIN, 4)  # noqa: F821
    two.fill(px_wheel(85))  # noqa: F821
    bits = sent(two.show, 4)
    result("second_strip", two._np[0] == (0, 255, 0) and (bits is None or bits[0]), bits[1] if bits else "")

    # The colours that arrive, after ordinary program code (the signal's own code is out of the flash cache then, so
    # its first refill is slow): a second counter with a filter that drops the short pulses counts the 1 bits.
    if counter is not None:
        import json, re, hashlib, binascii, gc, os

        ones = esp32.PCNT(1, pin=machine.Pin(GPIO), rising=esp32.PCNT.INCREMENT, falling=esp32.PCNT.IGNORE,
                          filter=48)  # 600 ns; 400 is a 0 and 800 a 1
        ones.start()
        wrong = []
        for size in (6, 12, 15, 24, 66, 90):  # bytes: 2 to 30 LEDs
            frame = os.urandom(size)
            want = sum(bin(b).count("1") for b in frame)
            for _ in range(4):
                json.loads(json.dumps({"a": [1, 2.5, "x", None]}))
                re.match("(a+)b", "aaab")
                hashlib.sha256(b"x").digest()
                binascii.b2a_base64(b"abc")
                gc.collect()
                try:
                    import no_such_module  # noqa: F401
                except ImportError:
                    pass
                counter.value(0)
                ones.value(0)
                machine.bitstream(machine.Pin(GPIO), 0, (400, 900, 800, 900), frame)
                got = (counter.value(), ones.value())
                if got[0] not in (8 * size, 8 * size + 1) or got[1] not in (want, want + 1):
                    wrong.append((size, got[0] - 8 * size, got[1] - want))
        ones.deinit()
        result("colours_after_code", not wrong, "(bytes, bits too many, wrong 1 bits): %r" % wrong[:6])
    px_init(PIN, 5)  # noqa: F821
    px_fill(0x0000FF)  # noqa: F821
    px_show()  # noqa: F821
    result("px_functions", px_count() == 5 and _default._np[4] == (0, 0, 255))  # noqa: F821
    Strip(PIN, 300).clear()  # noqa: F821
finally:
    if counter is not None:
        counter.deinit()
print("DONE")
