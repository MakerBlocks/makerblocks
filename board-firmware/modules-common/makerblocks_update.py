# makerblocks_update.py - programming a board without its cable: what _boot.py starts, update mode, and receiving
# firmware.
#
# Normally the board listens for the editor beside the program: Bluetooth (ble_serial.py) and, when wifi.ini says so,
# Wi-Fi (makerblocks_ws.py). In UPDATE MODE it starts without the program, so nothing else uses the radio, the memory
# or the motors. Ways in:
#   request()                        the editor's; a note in the settings store and a restart
#   BOOT held for 3 s                once the board runs, in its first 6 s (held *during* a reset, BOOT is the chip's
#                                    own USB loader, and none of this runs)
#   3 starts in a row that ended     a program that crashes the chip, or the power switched off and on three times
#     within 10 s                    quickly
# Update mode ends with the next restart, and by itself after 5 minutes without an editor. In it, BOOT held for 10 s
# deletes main.py.
#
# Firmware goes into the other OTA slot (ota.py). A new firmware is kept once it got through _boot.py; one that does
# not is replaced by the old one at the next reset (the bootloader's rollback).
import gc
import machine
import time

import makerblocks_settings as store

_NOTE = "update-mode"
_STARTS = "quick-starts"
_NO_WIFI = "no-wifi"
HOLD_MS = 3000
WATCH_MS = 6000
STABLE_MS = 10000
DELETE_MS = 10000
QUICK_STARTS = 3
IDLE_MS = 300000
PAGE_MS = 2500  # update mode on a very small screen: how long some of the lines stay
JOIN_MS = 20000  # update mode: how long the network of wifi.ini gets before the board makes its own

ROOT = "/"

active = False  # in update mode
_timer = None
_button = None
_started = 0
_held_since = None
_noted = False
_hotspot = None
_shown = None
_last_seen = 0


def request():
    """Restart into update mode."""
    store.set(_NOTE, "1")
    restart()


def restart(ms=300):
    """Restart soon, so the answer to the editor still gets out; its Wi-Fi connection is closed first, so it knows."""
    machine.Timer(-1).init(mode=machine.Timer.ONE_SHOT, period=ms, callback=_restart)


def restart_without_wifi():
    """Restart at once and start the program without Wi-Fi programming, this one time: makerblocks_net.py says why."""
    print("Bluetooth needs the memory of programming over Wi-Fi: the board starts again without Wi-Fi.")
    store.set(_NO_WIFI, "1")
    time.sleep_ms(200)
    _restart(None)
    raise SystemExit


def _restart(t):
    import sys

    ws = sys.modules.get("makerblocks_ws")
    if ws:
        try:
            ws.stop()
            time.sleep_ms(100)
        except Exception:
            pass
    machine.reset()


def _count_start():
    """Counts starts that follow each other quickly; the watch forgets them after STABLE_MS. The editor's restarts
    (a soft reset) do not count."""
    if machine.reset_cause() == machine.SOFT_RESET:
        n = 0
    else:
        try:
            n = int(store.get(_STARTS, "0")) + 1
        except ValueError:
            n = 1
    if n:
        store.set(_STARTS, n)
    else:
        store.reset(_STARTS)
    return n


def boot(name, button=0, ble=True, board_id=None, radio_sleeps=False):
    """The last thing _boot.py does. name: the board's part of its Bluetooth name; button: BOOT's GPIO, or something with
    value() on a board whose button is elsewhere; ble: False on a board with memory for one radio at a time, which is
    programmed over Wi-Fi only (makerblocks_net.py); otherwise Bluetooth programming is on unless wifi.ini
    (ota_bluetooth) or a file /ble.off says otherwise; board_id: the board's number in the Bluetooth profile, 0 when it
    has none; radio_sleeps: True on a board whose radio is a chip of its own that takes a while to wake: there Bluetooth
    programming is off until wifi.ini switches it on."""
    global active, _button, _timer, _started, _last_seen
    import makerblocks_net

    makerblocks_net._one_radio = not ble
    makerblocks_net._radio_sleeps = radio_sleeps
    makerblocks_net._bluetooth = name if ble else ""
    _button = machine.Pin(button, machine.Pin.IN, machine.Pin.PULL_UP) if isinstance(button, int) else button
    _started = _last_seen = time.ticks_ms()
    noted = store.get(_NOTE) is not None
    if noted:
        store.reset(_NOTE)
    no_wifi = store.get(_NO_WIFI) is not None
    if no_wifi:
        store.reset(_NO_WIFI)
    if noted or not no_wifi and _count_start() >= QUICK_STARTS:
        store.reset(_STARTS)
        active = True
    if active or makerblocks_net.is_on("ota_bluetooth", ble and not radio_sleeps) and not _exists(ROOT + "ble.off"):
        try:
            import ble_serial

            if board_id is None:
                ble_serial.start(board=name)
            else:
                ble_serial.start(board=name, board_id=board_id)
        except ImportError:
            pass  # a board that is programmed by cable and Wi-Fi only
        except Exception as e:
            print("Bluetooth programming:", repr(e))
    try:
        joining = (active or not no_wifi) and makerblocks_net.start_ota_network()
        if joining or active:
            import makerblocks_ws

            makerblocks_ws.start()
    except Exception as e:
        print("Wi-Fi programming:", repr(e))
    try:
        import ota

        ota.mark_valid()
    except ImportError:
        pass
    _timer = machine.Timer(-1)
    if active:
        _skip_main()
    else:
        _timer.init(mode=machine.Timer.PERIODIC, period=100, callback=_watch)


def _exists(path):
    import os

    try:
        os.stat(path)
        return True
    except OSError:
        return False


def _skip_main():
    """Take the file system away for the moment in which MicroPython looks for boot.py and main.py."""
    import vfs

    root = None
    for fs, path in vfs.mount():
        if path == "/":
            root = fs
    if root is None:
        _timer.init(mode=machine.Timer.ONE_SHOT, period=200, callback=lambda t: _enter())
        return
    vfs.umount("/")

    def back(t):
        vfs.mount(root, "/")
        _enter()

    _timer.init(mode=machine.Timer.ONE_SHOT, period=200, callback=back)


def _enter():
    print("Update mode: waiting for the editor. The program did not start; it is still on the board.")
    _show()
    _timer.init(mode=machine.Timer.PERIODIC, period=250, callback=_wait)


def _watch(t):
    """While the program runs: BOOT held at the start, and forgetting a start that went well."""
    global _held_since, _noted
    now = time.ticks_ms()
    if not _noted:
        if _button.value() == 0 and (_held_since is not None or time.ticks_diff(now, _started) < WATCH_MS):
            if _held_since is None:
                _held_since = now
            elif time.ticks_diff(now, _held_since) >= HOLD_MS:
                _noted = True
                request()
            return
        _held_since = None
    if time.ticks_diff(now, _started) >= STABLE_MS:
        store.reset(_STARTS)
        t.deinit()


def link():
    """The editor's connection without a cable (a stream), or None."""
    import sys

    ws = sys.modules.get("makerblocks_ws")
    if ws and ws.link():
        return ws.link()
    ble = sys.modules.get("ble_serial")
    s = ble and ble.serial()
    return s if s and s.open else None


def _wait(t):
    global _last_seen, _held_since, _hotspot
    now = time.ticks_ms()
    if link():
        _last_seen = now
    elif time.ticks_diff(now, _last_seen) > IDLE_MS:
        machine.reset()
    import makerblocks_net

    if _hotspot is None and not makerblocks_net.connected() and time.ticks_diff(now, _started) > (
            JOIN_MS if makerblocks_net.is_on("ota_wifi") else 0):
        try:
            _hotspot = makerblocks_net.hotspot()
        except Exception as e:
            _hotspot = ("", "")
            print("hotspot:", repr(e))
    if _button.value() != 0:
        _held_since = None
    elif _held_since is None:
        _held_since = now
    elif time.ticks_diff(now, _held_since) > DELETE_MS:
        _held_since = now
        delete_program()
    _show()


def delete_program():
    import os

    try:
        os.remove(ROOT + "main.py")
        print("The program was deleted.")
    except OSError:
        pass


def lines(few=False):
    """What update mode says on the screen; few: at most four lines, for a screen that has no room for more."""
    import makerblocks_net

    out = ["Editor connected" if link() else "Update mode"]
    code = makerblocks_net.code()
    say = "Code " + code if code else "No code"
    if makerblocks_net.connected():
        return out + [makerblocks_net.name(), makerblocks_net.address(), say]
    if not (_hotspot and _hotspot[0]):
        return out + [say]
    # The computer has to join the board's own network first
    ssid, password = _hotspot
    both = password == code  # 8 digits from an earlier firmware; or neither
    if few:
        return (out if both else []) + [ssid] + ([] if both else ["Key " + password]) + [say, "192.168.4.1"]
    if both:
        return out + ["Join this Wi-Fi:", ssid] + (["Password and code:", code] if code else [say]) + ["192.168.4.1"]
    return out + ["Join this Wi-Fi:", ssid, "Password:", password, "192.168.4.1", say]


def place(text, width, height, is_round, measure, sizes=(24, 16, 14, 12)):
    """Where each line goes, centred, in the largest size in which all of them fit: [(line, x, y, size), ...]. On a
    round screen a line has the width of the circle at its own height. measure(line, size) is its width in pixels."""
    out = []
    for size in sizes:
        tall = size * 5 // 4  # a line of Montserrat
        step = min(size * 3 // 2, height // len(text))
        top = (height - step * len(text)) // 2
        fits = step >= tall
        out = []
        for i, line in enumerate(text):
            y = top + i * step
            w = measure(line, size)
            room = width
            if is_round:
                r = width // 2
                far = max(abs(y - r), abs(y + tall - r))  # the end of the line that is nearer to the edge
                room = 2 * int((r * r - far * far) ** 0.5) - 8 if far < r else 0
            fits = fits and w <= room
            out.append((line, max(0, (width - w) // 2), y, size))
        if fits:
            break
    return out


def page(text, width, height, measure, turn, size=12, step=13):
    """What a screen too narrow for whole lines shows at the turn-th time: each line cut into pieces that fit, at its spaces
    where it has them, and as many lines at once as there is room for."""
    pages = [[]]
    for line in text:
        rows = []
        for word in line.split(" "):
            if rows and measure(rows[-1] + " " + word, size) <= width:
                rows[-1] += " " + word
                continue
            rows.append("")
            for c in word:
                if rows[-1] and measure(rows[-1] + c, size) > width:
                    rows.append("")
                rows[-1] += c
        if pages[-1] and len(pages[-1]) + len(rows) > height // step:
            pages.append([])
        pages[-1] += rows
    return pages[turn % len(pages)]


def _show():
    """The lines on the board's screen, when it has one and they changed; on a very small one some of them at a time."""
    global _shown
    try:
        import makerblocks as mb

        width, height = mb.SCREEN_WIDTH, mb.SCREEN_HEIGHT
    except (ImportError, AttributeError):
        return  # a board without a screen
    text = lines(height <= 64)
    turn = time.ticks_ms() // PAGE_MS if width < 100 else 0
    if (text, turn) == _shown:
        return
    first, _shown = _shown is None, (text, turn)
    try:
        if first:  # a second time would need memory for a second canvas, which the C3 does not have
            gc.collect()
            mb.init_display()
        import makerblocks_draw

        mb.clear_screen(0)
        if width < 100:
            text = page(text, width, height, makerblocks_draw.text_width, turn)
        for line, x, y, size in place(text, width, height, getattr(mb, "_SCREEN_ROUND", False),
                                      makerblocks_draw.text_width):
            mb.display_text_at_position(line, x, y, 0xFFFFFF, size)
    except Exception as e:
        print("screen:", repr(e))


# ---- firmware -------------------------------------------------------------------------------------------------------

def _same_chip(head):
    """Whether an image is one for this chip: the header's magic number and chip id, as in the running firmware."""
    import esp32

    mine = bytearray(16)
    esp32.Partition(esp32.Partition.RUNNING).readblocks(0, mine, 0)
    return head[0] == 0xE9 and head[12:14] == mine[12:14]


def receive(size, sha256, stream=None, idle_ms=20000):
    """Take a firmware image as plain bytes from the editor's connection into the other slot, check it and make it the
    one that starts next. Prints "READY", then "GOT <bytes>" every 32 KB, then "DONE" (the editor restarts the board).
    What was sent is refused, and nothing changes, when it is for another chip or its SHA-256 is not the announced
    one."""
    import ota

    s = stream or link()
    if s is None:
        raise RuntimeError("no editor is connected by Wi-Fi or Bluetooth")
    ota.begin(size, sha256)
    # From here on the bytes are the image's: not for the REPL, and no Ctrl-C in them
    if hasattr(s, "repl"):
        s.repl = False
    buf = bytearray(4096)
    mv = memoryview(buf)
    got = told = 0
    last = time.ticks_ms()
    print("READY")
    try:
        while got < size:
            n = s.readinto(mv[:min(4096, size - got)])
            if not n:
                if time.ticks_diff(time.ticks_ms(), last) > idle_ms:
                    raise OSError("the firmware stopped coming after %d of %d bytes" % (got, size))
                time.sleep_ms(2)
                continue
            last = time.ticks_ms()
            if got == 0 and (n < 14 or not _same_chip(buf)):
                raise ValueError("this firmware is for another chip")
            ota.write(mv[:n])
            got += n
            if got - told >= 32768:
                told = got
                print("GOT", got)
        ota.finish()
    except BaseException:
        ota.abort()
        raise
    finally:
        if hasattr(s, "repl"):
            s.repl = True
    print("DONE")
