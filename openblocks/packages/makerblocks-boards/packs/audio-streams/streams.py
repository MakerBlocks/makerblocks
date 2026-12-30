# streams: sound that flows. A stream #n comes from an address in the network, a file, the microphone or two other streams mixed
# together; what it is changed by (volume, filters, echo) goes with it; and it goes to the speaker, into a file or to other devices.
# Uploaded to /lib/streams.py, with makerblocks_dsp and makerblocks_mp3 (machine code, board-firmware/natmods).
#
# A timer moves everything on every 20 ms, so the program does not wait: nothing here may block for long. A source gives pieces
# of at most 1152 samples (what an MP3 frame holds); all sound is 16 bits, one or two channels.
import gc
import time
from array import array
from math import cos, log, pi, sin, sqrt

import machine

import makerblocks_dsp as dsp
import makerblocks_engines as engines

try:
    import makerblocks_mp3  # now: later there may be no room for its code among the network's buffers
except ImportError:
    makerblocks_mp3 = None

TICK_MS = 20
MOST = 1152  # samples of each channel in a piece
FULL = 4096  # a volume of 1
AHEAD_MS = 150  # of sound the speaker's buffers hold, so that a picture may be drawn in between
VOICE_RATE = 16000
RATES = (8000, 16000)  # of a voice sent over a link

_streams = {}
_timer = None
_busy = False
_speaker = None  # what plays: the one _Speaker


def _large():
    """Whether the board has memory for big buffers (PSRAM)."""
    try:
        import esp32

        return any(region[0] > 1000000 for region in esp32.idf_heap_info(esp32.HEAP_DATA))
    except (ImportError, AttributeError):
        return False


def _shorts(count):
    return memoryview(array("h", bytes(2 * count)))


# ---- where bytes come from ----------------------------------------------------------------------------------------------

class _Bytes:
    """Bytes that arrive, in a buffer: seen() shows them, used(n) drops the first ones, fill() gets more without waiting."""

    live = False
    title = ""
    kind = ""  # what the server says it is
    failed = ""  # why it ended, when it should not have

    def __init__(self, size):
        self.buffer = bytearray(size)
        self.view = memoryview(self.buffer)
        self.first = self.end = 0
        self.over = False  # nothing more will come

    def seen(self):
        return self.view[self.first:self.end]

    def used(self, n):
        self.first += n
        if self.first == self.end:
            self.first = self.end = 0

    def skip(self, n):
        """Drop n bytes, whether they are here already or not; False while some are still to come."""
        take = min(n, self.end - self.first)
        self.used(take)
        return n - take

    def _room(self):
        """The free part of the buffer, as long as it gets."""
        if self.first and len(self.buffer) - self.end < 2048:
            n = self.end - self.first
            self.buffer[0:n] = self.view[self.first:self.end]
            self.first, self.end = 0, n
        return self.view[self.end:]

    def name(self):
        return ""

    def close(self):
        self.over = True


class _File(_Bytes):
    def __init__(self, path):
        super().__init__(8192)
        self.path = _path(path)
        self.file = open(self.path, "rb")
        self.size = self.file.seek(0, 2)
        self.file.seek(0)

    def name(self):
        return self.path.rsplit("/", 1)[-1].rsplit(".", 1)[0]

    def fill(self):
        if self.over:
            return
        while self.end - self.first < 4096:
            n = self.file.readinto(self._room()[:4096])
            if not n:
                self.close()
                return
            self.end += n

    def skip(self, n):
        n = super().skip(n)
        if n:
            self.file.seek(n, 1)
        return 0

    def seek(self, at):
        if self.file is None:
            self.file = open(self.path, "rb")
        self.over = False
        self.first = self.end = 0
        self.file.seek(at)

    def close(self):
        self.over = True
        if self.file is not None:
            self.file.close()
            self.file = None


class _Web(_Bytes):
    """What a web server sends: a file, or radio that never ends. When the connection breaks it is made again, and a file goes on
    where it was."""

    LOOKING, CONNECTING, SHAKING, ASKING, HEAD, BODY, WAITING = range(7)
    size = 0

    def __init__(self, address):
        super().__init__(131072 if _large() else 14336)
        self.address = address
        self.socket = None
        self.tries = 0
        self.moves = 0
        self.got = 0  # bytes of the file
        self.failed = ""
        self._look()

    def _look(self):
        import makerblocks_net

        if not makerblocks_net.connected():
            raise RuntimeError("the board is on no Wi-Fi network")
        import socket

        address = self.address
        self.secret = address.startswith("https://")
        rest = address.split("://", 1)[-1]
        self.host, slash, path = rest.partition("/")
        self.path = "/" + path
        name, _, port = self.host.partition(":")
        self.where = socket.getaddrinfo(name, int(port or (443 if self.secret else 80)), 0, socket.SOCK_STREAM)[0][-1]
        self._connect()

    def _connect(self):
        import socket

        self.socket = socket.socket()
        self.socket.setblocking(False)
        self.state = self.CONNECTING
        self.since = time.ticks_ms()
        try:
            self.socket.connect(self.where)
        except OSError as e:
            if e.args[0] != 119:  # in progress
                self._again(e)

    def _again(self, why):
        """The connection broke: once more, a little later each time."""
        self.hang_up()
        self.tries += 1
        if self.tries > 6:
            self.failed = "no connection to %s (%s)" % (self.host, why)
            self.over = True
            return
        self.state = self.WAITING
        self.since = time.ticks_ms()

    def hang_up(self):
        if self.socket is not None:
            try:
                self.socket.close()
            except OSError:
                pass
            self.socket = None

    def _ask(self):
        ask = "GET %s HTTP/1.0\r\nHost: %s\r\nUser-Agent: MakerBlocks\r\nIcy-MetaData: 1\r\n" % (self.path, self.host)
        if self.got and not self.live:
            ask += "Range: bytes=%d-\r\n" % self.got
        self.ask = memoryview((ask + "Connection: close\r\n\r\n").encode())
        self.state = self.ASKING

    def fill(self):
        """One step further; what cannot be done at once is tried again at the next call."""
        if self.over:
            return
        waited = time.ticks_diff(time.ticks_ms(), self.since)
        try:
            if self.state == self.WAITING:
                if waited > 250 << self.tries:
                    self._connect()
                return
            if waited > 10000:
                raise OSError("no answer")
            if self.state == self.CONNECTING:
                import select

                poll = select.poll()
                poll.register(self.socket, select.POLLOUT)
                ready = poll.poll(0)
                if not ready:
                    return
                if ready[0][1] & (select.POLLERR | select.POLLHUP):
                    raise OSError("refused")
                if self.secret:
                    import ssl

                    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
                    context.verify_mode = ssl.CERT_NONE
                    gc.collect()
                    self.socket = context.wrap_socket(self.socket, server_hostname=self.host.partition(":")[0],
                                                      do_handshake_on_connect=False)
                self._ask()
            if self.state == self.ASKING:
                n = self.socket.write(self.ask)
                if n is None:
                    return
                self.ask = self.ask[n:]
                if len(self.ask):
                    return
                self.state = self.HEAD
                self.head = b""
            if self.state == self.HEAD:
                part = self.socket.read(512)
                if part is None:
                    return
                if not part:
                    raise OSError("no answer")
                self.head += part
                end = self.head.find(b"\r\n\r\n")
                if end < 0:
                    if len(self.head) > 8192:
                        raise OSError("no web server")
                    return
                self._answer(_text(self.head[:end]), self.head[end + 4:])
            elif self.state == self.BODY:
                self._body()
        except OSError as e:
            self._again(e.args[0] if e.args else e)

    def _answer(self, head, rest):
        lines = head.split("\r\n")
        code = lines[0].split(" ")[1] if " " in lines[0] else ""
        about = {}
        for line in lines[1:]:
            name, _, value = line.partition(":")
            about[name.lower()] = value.strip()
        self.head = None
        if code[:1] == "3" and "location" in about and self.moves < 6:
            self.moves += 1
            to = about["location"]
            self.address = to if "://" in to else ("https://" if self.secret else "http://") + self.host + to
            self.hang_up()
            return self._look()
        if code not in ("200", "206"):
            self.failed = "the server of %s answered %s" % (self.host, code or "nonsense")
            self.over = True
            return self.hang_up()
        if self.got and code == "200" and not self.live:
            self.miss = self.got  # it does not go on where it was: what is known already is left out
            self.got = 0
        else:
            self.miss = 0
        kind = about.get("content-type", "").lower()
        length = int(about.get("content-length") or 0)
        self.live = not length
        if not self.live and not self.size:
            self.size = length
        if "mpegurl" in kind or "scpls" in kind or self.path.partition("?")[0].lower().rsplit(".", 1)[-1] in ("m3u", "pls"):
            self.list = rest
            self.kind = "list"
        else:
            self.kind = "aac" if "aac" in kind else ""
        name = about.get("icy-name")
        if name and not self.title:
            self.title = name
        self.every = int(about.get("icy-metaint") or 0)  # so many bytes of sound, then a note
        self.until = self.every
        self.note = None
        self.state = self.BODY
        self.since = time.ticks_ms()
        if rest:
            self._take(rest)

    def _body(self):
        for _ in range(4):
            if self.kind != "list" and not self.every and not self.miss:
                room = self._room()
                if not len(room):  # full: the server waits
                    self.since = time.ticks_ms()
                    return
                n = self.socket.readinto(room[:4096])
                if n is None:
                    return
                if not n:
                    return self._finished()
                self.end += n
                self.got += n
                self._good()
                continue
            if self.kind != "list" and len(self._room()) < 1400:
                self.since = time.ticks_ms()
                return
            part = self.socket.read(1400)
            if part is None:
                return
            if not part:
                return self._finished()
            self._take(part)

    def _good(self):
        self.since = time.ticks_ms()
        self.tries = 0

    def _take(self, part):
        self._good()
        if self.kind == "list":
            self.list += part
            if len(self.list) > 8192:
                self._finished()
            return
        while part:
            if self.every and not self.until:
                if self.note is None:  # its length, in 16 bytes
                    self.note = [part[0] * 16, b""]
                    part = part[1:]
                n = self.note[0] - len(self.note[1])
                self.note[1] += part[:n]
                part = part[n:]
                if len(self.note[1]) < self.note[0]:
                    return
                self._noted(self.note[1])
                self.note = None
                self.until = self.every
                continue
            sound = part[: self.until] if self.every else part
            part = part[len(sound):]
            self.until -= len(sound) if self.every else 0
            if self.miss:
                n = min(self.miss, len(sound))
                self.miss -= n
                self.got += n
                sound = sound[n:]
            room = self._room()
            n = min(len(room), len(sound))
            room[:n] = sound[:n]
            self.end += n
            self.got += n

    def _noted(self, note):
        at = note.find(b"StreamTitle='")
        if at >= 0:
            end = note.find(b"';", at)
            title = _text(note[at + 13: end if end > 0 else len(note)]).strip()
            if title:
                self.title = title

    def _finished(self):
        self.hang_up()
        if self.kind == "list":
            self.kind = ""
            text = _text(self.list)
            self.list = None
            for line in text.replace("\r", "\n").split("\n"):
                line = line.strip()
                if line.lower().startswith("file") and "=" in line:
                    line = line.partition("=")[2].strip()
                if "#EXT-X-" in line:
                    break
                if line and line[0] not in "#[" and "=" not in line.partition("://")[0] and self.moves < 6:
                    self.moves += 1
                    self.address = line if "://" in line else self.address.rsplit("/", 1)[0] + "/" + line
                    return self._look()
            self.failed = "this kind of list cannot be played"
            self.over = True
        elif self.live or self.got < self.size:
            self._again("it broke off")
        else:
            self.over = True

    def close(self):
        self.over = True
        self.hang_up()


def _text(data):
    try:
        return bytes(data).decode()
    except (UnicodeError, ValueError):
        return "".join(chr(b) for b in data)


def _path(name):
    """A path as the program gives it: on the card, where there is one in use."""
    name = str(name)
    if name.startswith("/sd/"):
        try:
            import makerblocks_sd

            return makerblocks_sd.file(name)
        except ImportError:
            pass
    return name


# ---- from bytes to sound --------------------------------------------------------------------------------------------------

class _Decoder:
    """Pieces of sound from bytes: a WAV file (16 bits, or the IMA ADPCM of a project's sounds), MP3, or AAC with its pack."""

    def __init__(self, data):
        self.data = data
        self.kind = None
        self.rate = VOICE_RATE
        self.channels = 1
        self._space(2 * MOST)
        self.to_skip = 0
        self.started = False
        self.title = ""
        self.start = 0  # where the sound begins in the file
        self.kbits = 0
        self.length = None

    def _space(self, count):
        import uctypes

        samples = array("h", bytes(2 * count))
        self.pcm = memoryview(samples)
        self.raw = memoryview(uctypes.bytearray_at(uctypes.addressof(samples), 2 * count))  # the same as bytes

    @property
    def over(self):
        return self.kind == "over"

    def why(self):
        return self.data.failed

    def name(self):
        return self.data.title or self.title or self.data.name()

    def _end(self):
        self.kind = "over"
        self.data.close()
        if not self.started and not self.why():
            self.data.failed = "there is no sound in it"
        return None

    def next(self):
        """The next piece, None when there is none now (then see over)."""
        data = self.data
        if self.over:
            return None
        data.fill()
        if data.kind == "list":
            return None
        if self.to_skip:
            self.to_skip = data.skip(self.to_skip)
            if self.to_skip and not data.over:
                return None
        if self.kind is None and not self._look():
            return self._end() if data.over and self.kind is None and len(data.seen()) < 12 else None
        return getattr(self, "_" + self.kind)()

    def _look(self):
        """Find out what it is; True when it can start."""
        data = self.data
        seen = data.seen()
        if len(seen) < 12 or len(seen) < 2048 and isinstance(data, _Web) and not data.over:
            return False
        first = bytes(seen[:12])
        if first[:3] == b"ID3":
            size = (first[6] << 21 | first[7] << 14 | first[8] << 7 | first[9]) + 10
            self._id3(bytes(seen[: min(size, len(seen), 4096)]))
            self.start += size
            self.to_skip = data.skip(size)
            return False
        if first[:4] == b"RIFF" and first[8:] == b"WAVE":
            data.used(12)
            self.start += 12
            self.kind = "chunks"
            self.form = None
        elif first[0] == 0xFF and first[1] & 0xF6 == 0xF0 or data.kind == "aac":
            try:
                import makerblocks_aac
            except ImportError:
                data.failed = "this is AAC sound, which this program cannot play"
                self._end()
                return False
            self.aac = makerblocks_aac
            self.state = makerblocks_aac.start()
            self.kind = "aac"
        else:
            if makerblocks_mp3 is None:
                data.failed = "this board cannot play MP3 sound, only WAV"
                self._end()
                return False
            self.mp3 = makerblocks_mp3
            gc.collect()
            self.state = bytearray(makerblocks_mp3.STATE)
            self.kind = "mp3"
        return True

    def _id3(self, tag):
        """Title and performer from the note in front of an MP3 file."""
        wide = tag[3] == 4
        found = {}
        at = 10
        while at + 10 < len(tag) and tag[at]:
            size = (tag[at + 4] << 21 | tag[at + 5] << 14 | tag[at + 6] << 7 | tag[at + 7]) if wide else int.from_bytes(tag[at + 4:at + 8], "big")
            name = tag[at:at + 4]
            if name in (b"TIT2", b"TPE1") and at + 10 + size <= len(tag) and size > 1:
                code, text = tag[at + 10], tag[at + 11:at + 10 + size]
                if code in (1, 2):
                    big = text[:2] == b"\xfe\xff" or code == 2
                    text = text[2:] if text[:2] in (b"\xff\xfe", b"\xfe\xff") else text
                    text = "".join(chr(text[i] << 8 | text[i + 1] if big else text[i + 1] << 8 | text[i]) for i in range(0, len(text) - 1, 2))
                else:
                    text = _text(text) if code == 3 else "".join(chr(b) for b in text)
                found[name] = text.split("\0")[0].strip()
            at += 10 + size
        self.title = " - ".join(found[k] for k in (b"TPE1", b"TIT2") if found.get(k))

    def _mp3(self):
        data = self.data
        while True:
            seen = data.seen()
            if len(seen) < 1500 and not data.over:
                return None
            if not len(seen):
                return self._end()
            used, n, channels, rate, kbits = self.mp3.decode(self.state, seen[:8192], self.pcm)
            if n and not self.started:
                self._about(bytes(seen[: min(used, 200)]), n, rate, kbits)
            if used:
                data.used(used)
            if n:
                self.rate, self.channels = rate, channels
                return self.pcm[: n * channels]
            if not used:
                if data.over:
                    return self._end()
                if len(seen) >= 8192:
                    data.used(4096)  # no sound in here
                return None

    def _about(self, frame, n, rate, kbits):
        """How long the file is: the first frame says how many there are, or all are as long as the first."""
        self.started = True
        self.kbits = kbits
        size = getattr(self.data, "size", 0)
        for mark in (b"Xing", b"Info"):
            at = frame.find(mark)
            if at > 0 and frame[at + 7] & 1:
                self.length = int.from_bytes(frame[at + 8:at + 12], "big") * n / rate
                return
        if size and kbits:
            self.length = (size - self.start) / (125 * kbits)

    def _aac(self):
        data = self.data
        while True:
            seen = data.seen()
            if len(seen) < 1600 and not data.over:
                return None
            if not len(seen):
                return self._end()
            used, n, channels, rate = self.aac.decode(self.state, seen[:4096], self.pcm)
            data.used(used)
            if n:
                self.started = True
                self.rate, self.channels = rate, channels
                return self.pcm[: n * channels]
            if not used:
                return self._end() if data.over else None

    def _chunks(self):
        """The parts of a WAV file up to the sound."""
        data = self.data
        while True:
            seen = data.seen()
            if len(seen) < 8:
                return self._end() if data.over else None
            name = bytes(seen[:4])
            size = int.from_bytes(bytes(seen[4:8]), "little")
            if name == b"data":
                data.used(8)
                self.start += 8
                if self.form is None:
                    data.failed = "not a WAV file"
                    return self._end()
                form, self.channels, self.rate, _, self.block, bits = self.form
                self.left = size if 0 < size < 0x7FFFFFFF else None
                if form == 0x11 and self.channels == 1:
                    import makerblocks_adpcm

                    self.adpcm = makerblocks_adpcm
                    count = makerblocks_adpcm.samples_per_block(self.block)
                    if count > len(self.pcm):
                        self._space(count)
                    per_second = self.rate * self.block / count
                    self.kind = "ima"
                elif form in (1, 0xFFFE) and bits == 16 and self.channels in (1, 2):
                    per_second = self.rate * self.block
                    self.kind = "wav"
                else:
                    data.failed = "this kind of WAV file cannot be played: save it with 16 bits"
                    return self._end()
                self.per_second = per_second
                self.kbits = int(per_second) // 125
                self.started = True
                if self.left:
                    self.length = self.left / per_second
                    self.whole = self.left
                return getattr(self, "_" + self.kind)()
            if name == b"fmt ":
                if len(seen) < 24:
                    return self._end() if data.over else None
                import struct

                self.form = struct.unpack("<HHIIHH", bytes(seen[8:24]))
            size += 8 + (size & 1)
            self.start += size
            self.to_skip = data.skip(size)
            if self.to_skip:
                return None

    def _wav(self):
        seen = self.data.seen()
        n = min(len(seen), 2 * len(self.pcm)) if self.left is None else min(len(seen), 2 * len(self.pcm), self.left)
        n = min(n, 2 * MOST * self.channels) // (2 * self.channels) * (2 * self.channels)
        if not n:
            return self._end() if self.data.over or self.left is not None and self.left < 2 * self.channels else None
        self.raw[:n] = seen[:n]
        self._eat(n)
        return self.pcm[: n // 2]

    def _ima(self):
        seen = self.data.seen()
        n = self.block if self.left is None else min(self.block, self.left)
        if len(seen) < n or n < 5:
            return self._end() if self.data.over or n < 5 else None
        count = self.adpcm.decode_block(seen[:n], self.pcm, 100)
        self._eat(n)
        return self.pcm[:count]

    def _eat(self, n):
        self.data.used(n)
        if self.left is not None:
            self.left -= n

    def jump(self, seconds):
        """Go to a place in a file; the time it is there, None when it cannot."""
        data = self.data
        if not isinstance(data, _File) or not self.started:
            return None
        seconds = max(0, seconds)
        if self.kind in ("wav", "ima"):
            at = min(int(seconds * self.per_second), self.whole) // self.block * self.block
            self.left = self.whole - at
        else:
            at = int((data.size - self.start) * min(1, seconds / self.length)) if self.length else 0
            self.state = bytearray(len(self.state))
        data.seek(self.start + at)
        return seconds

    def close(self):
        self.kind = "over"
        self.data.close()


class _Microphone:
    """The board's microphone, or the one of the pack INMP441. A board whose sound chip can only play or listen hears while
    nothing plays."""

    channels = 1
    rate = VOICE_RATE
    over = False
    length = None
    started = True
    alone = False  # its chip can only play or listen

    def __init__(self):
        self.pcm = _shorts(512)
        self.i2s = None
        self._start()

    def _start(self):
        self.wide = True  # 32 bits, one channel
        self.shift = 12
        try:
            import i2s_mic

            if i2s_mic._i2s is None:
                raise RuntimeError("no microphone: use its setup block first")
            self.now = lambda: i2s_mic._i2s
        except ImportError:
            try:
                import mic

                mic.start(VOICE_RATE)
                self.now = lambda: mic._i2s
            except ImportError:
                import makerblocks

                if not hasattr(makerblocks, "_i2s_in"):
                    raise RuntimeError("this board has no microphone")
                makerblocks._i2s_in(VOICE_RATE)
                self.now = lambda: makerblocks._i2s_rx
                self.wide = False  # 16 bits, two channels
                self.alone = True
        self.i2s = self.now()
        self.raw = memoryview(bytearray(1024))  # 256 samples
        self.zero = array("i", bytes(20))
        self.numbers = _pass(True, 40, VOICE_RATE)
        self.taken = time.ticks_ms()
        self.owed = 0

    def why(self):
        return ""

    def name(self):
        return ""

    def next(self):
        if self.now() is not self.i2s:  # the speaker took the sound chip
            if engines.sampled_output().queued():
                return None
            self._start()
        now = time.ticks_ms()
        # so many samples have come since the last look; one buffer of 256 at a time, and only when it is full
        self.owed += time.ticks_diff(now, self.taken) * (VOICE_RATE // 1000)
        self.taken = now
        if self.owed > 3584:  # what was not looked at in time is lost
            self.owed = 3584
        if self.owed < 320:
            return None
        self.i2s.readinto(self.raw)
        if time.ticks_diff(time.ticks_ms(), now) > 2:  # it had to wait: the count is ahead
            self.owed = 0
            self.taken = time.ticks_ms()
        else:
            self.owed -= 256
        pcm = self.pcm[:256]
        if self.wide:
            dsp.from32(self.raw, pcm, self.shift)
        else:
            dsp.one(self.raw, pcm)
        dsp.filter(self.zero, self.numbers, pcm, 1)
        return pcm

    def close(self):
        self.over = True


class _FromLink:
    """The voice another board sends over a link of the pack Board link, in numbered packets. It starts with a few in hand; one that is lost
    is covered with the one before, softer each time."""

    HOLD = 3
    channels = 1
    length = None
    started = True
    over = False

    def __init__(self, n):
        import board_link

        self.links = board_link
        self.n = int(n)
        self.rate = VOICE_RATE
        self.pcm = _shorts(2 * MOST)
        self.box = {}
        self.want = None  # the number of the next packet
        self.last = 0  # samples of the last one
        self.lost = 0
        self.when = time.ticks_ms()
        board_link.link(n).sounds = self.came

    def why(self):
        return ""

    def name(self):
        return ""

    def came(self, number, body):
        if len(body) > 5 and body[0] < len(RATES) and 2 * len(body) - 9 <= len(self.pcm) and (
                self.want is None or number - self.want & 255 < 128) and len(self.box) < 32:
            self.box[number] = body
            self.when = time.ticks_ms()

    def next(self):
        self.links._ask(self.n)
        box = self.box
        if self.want is None:
            if len(box) < self.HOLD:
                return None
            some = next(iter(box))
            self.want = min(box, key=lambda number: (number - some + 128) & 255)
        if self.want not in box:
            if len(box) < 2:  # late, or lost: the ones after it will tell
                if time.ticks_diff(time.ticks_ms(), self.when) > 300:
                    self.want = None
                    self.last = 0
                    box.clear()
                return None
            self.lost += 1
            pcm = self.pcm[: self.last or 160]
            dsp.gain(pcm, FULL // 2, FULL // 3)
        else:
            import makerblocks_adpcm

            body = box.pop(self.want)
            self.rate = RATES[body[0]]
            self.last = makerblocks_adpcm.decode_block(body[1:], self.pcm, 100)
            pcm = self.pcm[: self.last]
        self.want = self.want + 1 & 255
        return pcm

    def close(self):
        self.over = True
        try:
            self.links.link(self.n).sounds = None
        except ValueError:
            pass


class _Mixed:
    """Two streams together. It keeps the higher rate, and the two channels if one of them has two, from its start to its end."""

    length = None
    started = True
    over = False
    PIECE = 512

    def __init__(self, one, other):
        self.parts = [_Part(one, self), _Part(other, self)]
        for part in self.parts:
            part.stream.user = self
        self.rate = None

    def why(self):
        return ""

    def name(self):
        return self.parts[0].stream.title()

    def next(self):
        one, other = self.parts
        for part in self.parts:
            part.stream.look()
        if one.stream.ended and other.stream.ended and not one.count and not other.count:
            self.over = True
            return None
        if self.rate is None:
            for part in self.parts:
                if part.stream.piece is None and not part.patient():
                    return None
            there = [part.stream for part in self.parts if part.stream.piece is not None]
            if not there:
                return None
            self.rate = max(stream.rate for stream in there)
            self.channels = max(stream.channels for stream in there)
        ready = [part.fill() for part in self.parts]
        if not any(ready) and not (one.stream.ended and other.stream.ended):
            return None
        for part, full in zip(self.parts, ready):
            if not full and not part.patient():
                return None
        dsp.mix(one.buffer[: self.PIECE * self.channels], other.buffer[: self.PIECE * self.channels], FULL, FULL)
        for part in self.parts:
            part.count = 0
        return one.buffer[: self.PIECE * self.channels]

    def close(self):
        self.over = True
        for part in self.parts:
            if part.stream.user is self:
                part.stream.user = None


class _Part:
    """One of a mix's two streams, brought to the mix's rate and channels."""

    def __init__(self, stream, mix):
        self.stream = stream
        self.mix = mix
        self.buffer = _shorts(2 * mix.PIECE)
        self.count = 0  # samples of each channel in it
        self.state = array("i", [0, 0, 0])
        self.late = None

    def fill(self):
        mix, stream = self.mix, self.stream
        channels = mix.channels
        while self.count < mix.PIECE:
            piece = stream.look()
            if piece is None:
                # silence for the rest
                rest = self.buffer[self.count * channels: mix.PIECE * channels]
                dsp.gain(rest, 0, 0)
                return False
            room = self.buffer[self.count * channels: mix.PIECE * channels]
            into = room
            if stream.channels != channels:  # one to two: made in the first half, then spread
                into = room[: len(room) // 2] if channels == 2 else room
            if stream.channels == 2 and channels == 1:
                used = min(len(piece) // 2, len(room))
                made = dsp.one(piece[: 2 * used], room)
            else:
                used, made = dsp.resample(self.state, piece, into, stream.channels, stream.rate * 65536 // mix.rate)
                if channels != stream.channels:
                    dsp.two(into[:made], room)
            stream.took(used)
            self.count += made
        self.late = None
        return True

    def patient(self):
        """Whether the mix may go on without this part, which has nothing now: it is over, or late for a while."""
        if self.stream.ended or self.stream.paused:
            return True
        now = time.ticks_ms()
        if self.late is None:
            self.late = now
        return time.ticks_diff(now, self.late) > 100


# ---- what changes a sound --------------------------------------------------------------------------------------------------

ONE = 1 << 28


def _numbers(b0, b1, b2, a0, a1, a2):
    return array("i", [int(max(-7.99, min(7.99, v / a0)) * ONE) for v in (b0, b1, b2, a1, a2)])


def _pass(high, freq, rate, sharp=0.7071):
    """A filter that keeps what is above (high) or below a frequency."""
    w = 2 * pi * min(freq, rate * 0.45) / rate
    a, c = sin(w) / (2 * sharp), cos(w)
    if high:
        return _numbers((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a)
    return _numbers((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a)


def _shelf(high, freq, gain, rate):
    """A filter that makes everything above (high) or below a frequency louder or quieter, by gain dB."""
    v = 10 ** (gain / 40)
    w = 2 * pi * min(freq, rate * 0.45) / rate
    c = cos(w) if not high else -cos(w)
    a = sin(w) / 2 * sqrt(2)
    r = 2 * sqrt(v) * a
    s = 1 if not high else -1
    return _numbers(v * ((v + 1) - (v - 1) * c + r), s * 2 * v * ((v - 1) - (v + 1) * c), v * ((v + 1) - (v - 1) * c - r),
                    (v + 1) + (v - 1) * c + r, s * -2 * ((v - 1) + (v + 1) * c), (v + 1) + (v - 1) * c - r)


class _Filter:
    """Filters one after the other; make(rate) gives each one's numbers."""

    def __init__(self, *make):
        self.make = make
        self.form = None

    def __call__(self, pcm, rate, channels):
        if self.form != (rate, channels):
            self.form = (rate, channels)
            numbers = array("i")
            for make in self.make:
                numbers.extend(make(rate))
            self.numbers = numbers
            self.state = array("i", bytes(4 * len(numbers) * channels))
        dsp.filter(self.state, self.numbers, pcm, channels)


class _Echo:
    def __init__(self, ms, strength):
        self.ms, self.strength = ms, strength
        self.form = None

    def __call__(self, pcm, rate, channels):
        if self.form != (rate, channels):
            self.form = (rate, channels)
            self.line = _shorts(max(1, rate * self.ms // 1000) * channels)
            self.at = 0
        self.at = dsp.echo(self.line, self.at, pcm, self.strength, self.strength)


class _Robot:
    phase = 0

    def __call__(self, pcm, rate, channels):
        self.phase = dsp.robot(pcm, channels, self.phase, 50 * 65536 // rate)


class _Limiter:
    def __init__(self, most):
        self.most = most
        self.state = array("i", [0])

    def __call__(self, pcm, rate, channels):
        dsp.limit(self.state, pcm, channels, self.most, 11 if rate < 24000 else 12)


class _Gate:
    def __init__(self, least):
        self.least = least
        self.state = array("i", [1 << 29, 0])  # closed

    def __call__(self, pcm, rate, channels):
        dsp.gate(self.state, pcm, channels, self.least, rate // 5)


EFFECTS = ("tone", "keep", "robot", "echo", "gate", "limiter")  # in this order


def _percent(rms):
    """How loud a sound is, 0 to 100: 100 for the loudest sine there is, 0 for 60 dB less."""
    return max(0, min(100, int(100 + 14.476 * log(rms / 23170)))) if rms else 0


class _Ear:
    """What a program can ask about a sound: how loud, a clap, how high, and how much of it is bass or treble."""

    CLAP_RISE, CLAP_LEAST, CLAP_FALL, CLAP_PIECES, CALM = 20, 55, 12, 8, 6

    def __init__(self):
        self.level = self.loudest = self.floor = self.peak = self.since = 0
        self.calm = self.CALM
        self.clapped = False
        self.tail = None  # the last sound, one channel at 16 kHz or less, for the pitch
        self.tail_asked = self.bands_asked = None
        self.bands = None
        self.heard = None  # the pitch an event already told
        self.buffer = _shorts(MOST)

    def hear(self, pcm, rate, channels):
        level = self.level = _percent(dsp.level(pcm)[0])
        if level > self.loudest:
            self.loudest = level
        self._judge(level)
        for_tail = self.tail_asked is not None and time.ticks_diff(time.ticks_ms(), self.tail_asked) < 2000
        for_bands = self.bands_asked is not None and time.ticks_diff(time.ticks_ms(), self.bands_asked) < 2000
        if not for_tail and not for_bands:
            self.tail = self.bands = None
            return
        n = len(pcm) // channels
        one = self.buffer[:n]
        if for_bands:
            if self.bands is None or self.bands[0] != rate:
                self.bands = [rate, [_Filter(lambda r: _pass(False, 250, r)), _Filter(lambda r: _pass(True, 250, r), lambda r: _pass(False, 2500, r)),
                                     _Filter(lambda r: _pass(True, 2500, r))], [0, 0, 0]]
            for i, part in enumerate(self.bands[1]):
                self._one(pcm, one, channels)
                part(one, rate, 1)
                new = _percent(dsp.level(one)[0])
                old = self.bands[2][i]
                self.bands[2][i] = new if new > old else old - (old - new + 3) // 4
        if for_tail:
            self._one(pcm, one, channels)
            if self.tail is None or self.tail_rate != min(rate, VOICE_RATE):
                self.tail_rate = min(rate, VOICE_RATE)
                self.tail = _shorts(1024)
                self.tail_full = 0
                self.tail_state = array("i", [0, 0, 0])
                self.tail_filter = _Filter(lambda r: _pass(False, 0.4 * self.tail_rate, r))
            if rate > self.tail_rate:
                self.tail_filter(one, rate, 1)
                made = dsp.resample(self.tail_state, one, one, 1, rate * 65536 // self.tail_rate)[1]
                one = one[:made]
            n = len(one)
            keep = 1024 - n
            if keep > 0:
                self.tail[:keep] = self.tail[n:]
                self.tail[keep:] = one
            else:
                self.tail[:] = one[n - 1024:]
            self.tail_full = min(1024, self.tail_full + n)

    def _one(self, pcm, one, channels):
        if channels == 2:
            dsp.one(pcm, one)
        else:
            one[:] = pcm

    def _judge(self, level):
        """A clap is loud at once and soon over."""
        if self.calm:
            self.calm -= 1
            self.floor = max(level, self.floor)
        elif self.peak:
            self.since += 1
            if level > self.peak:
                self.peak = level
            elif level <= self.peak - self.CLAP_FALL:
                self.clapped = True
                self.peak = 0
                self.calm = self.CALM
            elif self.since >= self.CLAP_PIECES:
                self.peak = 0
                self.floor = level
        elif level >= self.CLAP_LEAST and level >= self.floor + self.CLAP_RISE:
            self.peak = level
            self.since = 0
        else:
            self.floor += (level - self.floor) / (16 if level > self.floor else 4)

    def pitch(self):
        """How high the sound is in Hz, 0 when it has no clear pitch."""
        self.tail_asked = time.ticks_ms()
        if self.tail is None or self.tail_full < 1024 or self.level < 25:
            return 0
        period, clear = dsp.pitch(self.tail[: 1024 if self.tail_rate > 12000 else 700], 4, self.tail_rate // 60)
        return int(self.tail_rate * 256 / period + 0.5) if period and clear > 750 else 0


# ---- a stream ---------------------------------------------------------------------------------------------------------------

class _Stream:
    def __init__(self, n):
        self.n = n
        self.effects = {}
        self.gain = self.wanted = FULL  # now, and where a fade goes
        self.fade_step = FULL
        self.targets = []
        self.songs = None
        self.ear = _Ear()
        self.user = None  # the mix that takes it
        self.source = None
        self.reset()

    def reset(self):
        self.raw = None  # a piece nobody has taken yet
        self.piece = None  # what is left of the one in use
        self.rate, self.channels = VOICE_RATE, 1
        self.paused = False
        self.ended = False
        self.told = True  # that it ended
        self.seconds = 0.0
        self.buffering = False
        self.in_hand = 1  # seconds of sound a stream from the network waits for

    def begin(self, source):
        self.close()
        self.reset()
        self.told = False
        self.source = source
        live = isinstance(source, _Decoder) and isinstance(source.data, _Web)
        self.buffering = live  # some sound has to be there before it starts

    def close(self):
        source, self.source = self.source, None
        if source is not None:
            source.close()
        self.raw = self.piece = None

    def _buffered(self):
        """A stream from the network starts with a second of sound in hand, or half a buffer; after a break, with twice as much each
        time, so that a slow connection gives few long breaks instead of many short ones."""
        data = self.source.data
        data.fill()
        if not self.source.kbits and data.end - data.first > 4096:
            self.next()  # its first piece, which is kept, says how much a second is
        enough = min(len(data.buffer) // 2, 125 * (self.source.kbits or 256) * self.in_hand)
        if data.over or data.end - data.first >= enough:
            self.buffering = False
        return not self.buffering

    def next(self):
        """The source's next piece, as it is; None when there is none now."""
        if self.raw is not None:
            return self.raw
        source = self.source
        if source is None or self.ended:
            return None
        try:
            pcm = self.raw = source.next()
        except (OSError, ValueError, RuntimeError, MemoryError) as e:
            return self._over(str(e) or type(e).__name__)
        if pcm is None:
            if source.over:
                return self._over(source.why())
            if isinstance(source, _Decoder) and isinstance(source.data, _Web) and source.started:
                self.buffering = True
                self.in_hand = min(2 * self.in_hand, 16)
        return pcm

    def look(self):
        """What is there of the current piece, or the next one, changed as the program wants it; None when there is none now."""
        if self.piece is not None:
            return self.piece
        if self.paused or self.buffering and not self._buffered():
            return None
        pcm = self.next()
        if pcm is None:
            return None
        self.raw = None
        source = self.source
        self.rate, self.channels = source.rate, source.channels
        for name in EFFECTS:
            effect = self.effects.get(name)
            if effect is not None:
                effect(pcm, self.rate, self.channels)
        if self.gain != self.wanted or self.gain != FULL:
            step = self.fade_step * len(pcm) // self.channels // self.rate + 1
            to = min(self.gain + step, self.wanted) if self.wanted > self.gain else max(self.gain - step, self.wanted)
            dsp.gain(pcm, self.gain, to)
            self.gain = to
        self.ear.hear(pcm, self.rate, self.channels)
        self.piece = pcm
        return pcm

    def took(self, count):
        """count samples of each channel are used."""
        self.seconds += count / self.rate
        rest = self.piece[count * self.channels:]
        self.piece = rest if len(rest) else None

    def _over(self, why):
        if why:
            print("stream #%d: %s" % (self.n, why))
        if self.songs is not None and self.songs.step(1, by_itself=True):
            return None
        self.source.close()
        self.ended = True
        return None

    def title(self):
        if self.source is None:
            return ""
        return self.source.name()

    def run(self):
        """Give the targets what they have room for, at most a tenth of a second of sound at a time."""
        least = self.seconds + 0.1
        while self.targets and self.seconds < least:
            for target in self.targets:
                if not target.ready(self):
                    return
            piece = self.look()
            if piece is None:
                if self.ended:
                    for target in self.targets[:]:
                        target.finish(self)
                return
            rate, channels = self.rate, self.channels
            for target in self.targets[:]:
                try:
                    target.put(piece, rate, channels)
                except (OSError, MemoryError, RuntimeError) as e:  # the card is full, say
                    print("stream #%d: %s" % (self.n, _why(e)))
                    target.finish(self)
            self.took(len(piece) // channels)


class _Songs:
    """Files played one after the other."""

    def __init__(self, stream, files, shuffled, again):
        self.stream = stream
        self.files = files
        self.again = again
        self.at = 0
        if shuffled:
            from random import randint

            for i in range(len(files) - 1, 0, -1):
                j = randint(0, i)
                files[i], files[j] = files[j], files[i]

    def step(self, by, by_itself=False):
        """To the next file, or the one before; the ones that cannot be opened are left out."""
        for _ in range(len(self.files)):
            at = self.at + by
            if by_itself and at >= len(self.files) and not self.again:
                return False
            self.at = at % len(self.files)
            try:
                source = _Decoder(_File(self.files[self.at]))
            except OSError:
                by = by or 1
                continue
            self.stream.begin(source)
            return True
        return False


# ---- where it goes ------------------------------------------------------------------------------------------------------------

class _Speaker:
    """The sound output. A note or a sound of the project comes first: the stream waits until it is over."""

    def __init__(self, out):
        self.out = out
        self.form = None
        self.rest = None
        self.buffer = _shorts(2 * MOST)
        self.one = not isinstance(out, _i2s_output())  # the PDM output has one channel

    def _others(self):
        """Whether something else has the output."""
        import sys

        sound = sys.modules.get("makerblocks_sound")
        if sound is not None and sound._cur is not None and sound.sound_playing():
            return True
        out = self.out
        if getattr(out, "_tone", None) is not None:
            return True
        return self._now() != self.form and out.queued() > 0

    def _now(self):
        out = self.out
        return out._format if hasattr(out, "_format") else (out.rate, 1) if out.rate else None

    def sounding(self):
        return self.form is not None and self._now() == self.form and self.out.queued() > 0

    def ready(self, stream):
        if self._others():
            return False
        if self.rest is not None:
            if self._now() != self.form:
                self._open(self.form)
            n = self.out.write(self.rest) or 0
            self.rest = self.rest[n // 2:] if n < 2 * len(self.rest) else None
            if self.rest is not None:  # full: not again and again for a few samples
                return False
        return True

    def _open(self, form):
        rate, channels = form
        try:
            self.out.start(rate, channels, AHEAD_MS)
        except TypeError:  # an output that decides itself
            self.out.start(rate, channels)
        self.form = form

    def put(self, piece, rate, channels):
        n = len(piece)
        buffer = self.buffer
        if n > len(buffer):
            buffer = self.buffer = _shorts(n)
        if channels == 2 and self.one:
            n = dsp.one(piece, buffer)
            channels = 1
        else:
            buffer[:n] = piece
        part = buffer[:n]
        volume = engines.volume()
        if not getattr(self.out, "own_volume", False) and volume != 100:
            level = _level(volume)
            dsp.gain(part, level, level)
        elif not volume:
            dsp.gain(part, 0, 0)
        if self.form != (rate, channels) or self._now() != self.form:  # it may run at this rate already, for the sound before
            self._open((rate, channels))
        n = self.out.write(part) or 0
        self.rest = part[n // 2:] if n < 2 * len(part) else None

    def finish(self, stream):
        stream.targets.remove(self)

    def stop(self):
        self.rest = None
        if self.form is not None and self._now() == self.form:
            self.out.stop()
        self.form = None


def _i2s_output():
    try:
        import makerblocks_i2s

        return makerblocks_i2s.I2sOutput
    except ImportError:
        return ()


def _level(volume):
    """The volume of the Sound blocks as a factor of the samples, like the other sounds have it."""
    return int(getattr(engines, "gain", int)(volume) * FULL) // 100  # an older firmware has no gain()


class _Record:
    """A WAV file that is written while the stream goes on. A board's own flash takes about 40 KB a second: too little for plain samples,
    so there the file is one channel of IMA ADPCM, a quarter of the size. An SD card gets the samples as they are."""

    BLOCK = 512  # bytes of ADPCM

    def __init__(self, path):
        path = _path(path)
        self.plain = path.startswith("/sd/")
        self.file = open(path, "wb")
        self.form = None
        self.size = 0

    def ready(self, stream):
        return True

    def put(self, piece, rate, channels):
        if self.form is None:
            self.form = (rate, channels if self.plain else 1)
            self.samples = 0
            self.file.write(self.head())
            if not self.plain:
                self.one = _shorts(MOST)
                self.pcm = _shorts(2 * self.BLOCK - 7)
                self.block = bytearray(self.BLOCK)
                self.full = self.index = 0
        if self.plain:
            if (rate, channels) == self.form:
                self.size += self.file.write(piece)
        elif rate == self.form[0]:
            if channels == 2:
                one = self.one[: len(piece) // 2]
                dsp.one(piece, one)
            else:
                one = piece
            while len(one):
                n = min(len(one), len(self.pcm) - self.full)
                self.pcm[self.full:self.full + n] = one[:n]
                self.full += n
                self.samples += n
                one = one[n:]
                if self.full == len(self.pcm):
                    self.flush()

    def flush(self):
        self.index = dsp.adpcm(self.pcm, self.block, self.index)
        self.size += self.file.write(self.block)
        self.full = 0

    def head(self):
        rate, channels = self.form
        if self.plain:
            return _wav_head(rate, channels, self.size)
        import struct

        count = 2 * self.BLOCK - 7
        return struct.pack("<4sI4s4sIHHIIHHHH4sII4sI", b"RIFF", 52 + self.size, b"WAVE", b"fmt ", 20, 0x11, 1, rate, rate * self.BLOCK // count,
                           self.BLOCK, 4, 2, count, b"fact", 4, self.samples, b"data", self.size)

    def finish(self, stream):
        stream.targets.remove(self)
        self.close()

    def close(self):
        if self.file is not None:
            if self.form is not None:
                if not self.plain and self.full:
                    for i in range(self.full, len(self.pcm)):
                        self.pcm[i] = 0
                    self.flush()
                self.file.seek(0)
                self.file.write(self.head())
            self.file.close()
            self.file = None


class _Paced:
    """A target that takes the sound at the speed it is meant to be heard."""

    def __init__(self):
        self.due = time.ticks_ms()

    def ready(self, stream):
        if any(not isinstance(target, _Paced) for target in stream.targets):
            return True  # the speaker sets the pace; a recording too, which only wants to be done
        late = time.ticks_diff(time.ticks_ms(), self.due)
        if late > 500:
            self.due = time.ticks_ms()
        return late >= 0

    def put(self, piece, rate, channels):
        self.due = time.ticks_add(self.due, len(piece) * 1000 // (channels * rate))

    def finish(self, stream):
        stream.targets.remove(self)


class _ToLink(_Paced):
    """A voice for another board: packets of IMA ADPCM, one channel, 16000 samples a second, or 8000 when that is too much for one.
    Nobody confirms what goes by radio, so every packet goes a second time, just before the next one."""

    def __init__(self, n, ms):
        super().__init__()
        import board_link

        self.links = board_link
        self.n = int(n)
        link = board_link.link(n)
        most = board_link.MOST[link.way] - 3 - 1 - (39 if link.key is not None else 0)  # the board's id, the rate, the password's part
        most = min(MOST, (most - 4) * 2)
        ms = max(5, float(ms))
        self.kind = 1 if ms * 16 <= most else 0
        self.rate = RATES[self.kind]
        self.size = int(min(most, ms * self.rate // 1000)) | 1  # samples
        self.block = _shorts(self.size)
        self.full = 0
        self.body = bytearray(5 + self.size // 2)
        self.body[0] = self.kind
        self.view = memoryview(self.body)[1:]
        self.index = 0
        self.number = 0
        self.again = link.way == "radio"
        self.before = None
        self.form = None

    def put(self, piece, rate, channels):
        super().put(piece, rate, channels)
        if self.form != rate:
            self.form = rate
            self.state = array("i", [0, 0, 0])
            self.filter = _Filter(lambda r: _pass(False, 0.42 * self.rate, r)) if rate > self.rate else None
            self.one = _shorts(MOST)
        one = self.one[: len(piece) // channels]
        if channels == 2:
            dsp.one(piece, one)
        else:
            one[:] = piece
        if self.filter is not None:
            self.filter(one, rate, 1)
        while len(one):
            used, made = dsp.resample(self.state, one, self.block[self.full:], 1, rate * 65536 // self.rate)
            one = one[used:]
            self.full += made
            if self.full == self.size:
                self.index = dsp.adpcm(self.block, self.view, self.index)
                self.number = self.number + 1 & 255
                link = self.links._ask(self.n)
                if self.before is not None:
                    link.send(self.links.SOUND, self.before, self.number - 1 & 255)
                body = bytes(self.body)
                link.send(self.links.SOUND, body, self.number)
                if self.again:
                    self.before = body
                self.full = 0
            elif not used and not made:
                break


class _Shared(_Paced):
    """The stream as a WAV file without an end, for a browser, a player or another board in the same network. The address has a code
    made of chance in it: who does not know it hears nothing."""

    PORT = 8000
    MOST_LISTENERS = 3

    def __init__(self):
        super().__init__()
        import os
        import socket

        import makerblocks_net

        if not makerblocks_net.connected():
            raise RuntimeError("the board is on no Wi-Fi network")
        letters = "23456789abcdefghjkmnpqrstuvwxyz"
        self.code = "".join(letters[b % len(letters)] for b in os.urandom(6))
        self.address = "http://%s:%d/%s" % (makerblocks_net.address(), self.PORT, self.code)
        self.door = socket.socket()
        self.door.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            self.door.bind(("0.0.0.0", self.PORT))
            self.door.listen(2)
        except OSError:
            self.door.close()
            raise
        self.door.setblocking(False)
        self.form = None
        self.listeners = []  # [socket, what it asked so far or None, what is still to be sent, since when]
        self.space = 65536 if _large() else 12288

    def ready(self, stream):
        try:
            guest = self.door.accept()[0]
            guest.setblocking(False)
            if len(self.listeners) < self.MOST_LISTENERS:
                self.listeners.append([guest, b"", bytearray(), time.ticks_ms()])
            else:
                guest.close()
        except OSError:  # nobody
            pass
        for listener in self.listeners[:]:
            try:
                if listener[1] is not None:
                    self._asked(listener)
                self._send(listener)
            except OSError:
                self._leave(listener)
        return super().ready(stream)

    def _asked(self, listener):
        if b"\r\n\r\n" not in listener[1]:
            part = listener[0].read(512)
            if part:
                listener[1] += part
            elif part is not None or time.ticks_diff(time.ticks_ms(), listener[3]) > 3000 or len(listener[1]) > 4096:
                raise OSError(0)
            return
        if self.form is None:  # no sound yet
            return
        path = listener[1].split(b" ", 2)[1:2]
        if not path or path[0].partition(b"?")[0].split(b".")[0] != b"/" + self.code.encode():
            listener[0].write(b"HTTP/1.0 404 Not Found\r\nConnection: close\r\n\r\n")
            raise OSError(0)
        listener[1] = None
        listener[2] += b"HTTP/1.0 200 OK\r\nContent-Type: audio/wav\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        listener[2] += _wav_head(self.form[0], self.form[1], 0x7FFFFF00)

    def _send(self, listener):
        while listener[2]:
            n = listener[0].write(memoryview(listener[2])[:4096])
            if not n:
                return
            listener[2] = listener[2][n:]

    def _leave(self, listener):
        listener[0].close()
        self.listeners.remove(listener)

    def put(self, piece, rate, channels):
        super().put(piece, rate, channels)
        if self.form != (rate, channels):
            for listener in self.listeners[:]:
                if listener[1] is None:  # it cannot be told in the middle: it has to come again
                    self._leave(listener)
            self.form = (rate, channels)
        sound = None
        for listener in self.listeners:
            if listener[1] is None and len(listener[2]) < self.space:  # who is too slow misses something
                sound = sound or bytes(piece)
                listener[2] += sound

    def finish(self, stream):
        """The next song goes on here; stop_sharing() closes it."""
        for listener in self.listeners[:]:
            self._leave(listener)

    def close(self):
        self.finish(None)
        self.door.close()


def _wav_head(rate, channels, size):
    import struct

    return struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", (36 + size) & 0xFFFFFFFF, b"WAVE", b"fmt ", 16, 1, channels, rate, 2 * channels * rate,
                       2 * channels, 16, b"data", size)


# ---- the timer --------------------------------------------------------------------------------------------------------------

def _tick(_=None):
    global _busy
    if _busy:
        return
    _busy = True
    try:
        for stream in list(_streams.values()):
            if stream.targets:
                stream.run()
    finally:
        _busy = False


def _run():
    global _timer
    if _timer is None:
        _timer = machine.Timer(-1)
        _timer.init(mode=machine.Timer.PERIODIC, period=TICK_MS, callback=_tick)


def _get(n):
    n = int(n)
    if n not in _streams:
        _streams[n] = _Stream(n)
    return _streams[n]


def _held(what, *args):
    """Do something while the timer leaves the streams alone."""
    global _busy
    was, _busy = _busy, True
    try:
        return what(*args)
    finally:
        _busy = was


# ---- the blocks: opening ------------------------------------------------------------------------------------------------------

def _open_on(n, make):
    stream = _get(n)

    def work():
        stream.songs = None
        stream.close()
        gc.collect()
        try:
            stream.begin(make())
        except (OSError, ValueError, RuntimeError, MemoryError) as e:
            stream.reset()
            stream.ended = True
            print("stream #%d: %s" % (stream.n, _why(e)))
            return False
        return True

    good = _held(work)
    _run()
    return good


def _why(e):
    if isinstance(e, OSError) and e.args:
        if e.args[0] == 2:
            return "no such file"
        if e.args[0] in (-202, -2):
            return "no such address"
    return str(e) or type(e).__name__


def open_web(n, address):
    address = str(address).strip()
    return _open_on(n, lambda: _Decoder(_Web(address if "://" in address else "http://" + address)))


def open_file(n, name):
    good = _open_on(n, lambda: _Decoder(_File(name)))
    if good:
        stream = _get(n)
        for _ in range(4):  # over a title and the head of the file to the first sound: then its length is known
            if _held(stream.next) is not None or stream.ended:
                break
        good = not stream.ended
    return good


def open_microphone(n):
    return _open_on(n, _Microphone)


def open_link(n, link):
    """What another board sends over a link (the pack Board link)."""
    return _open_on(n, lambda: _FromLink(link))


def mix(one, other, n):
    """Streams one and other together as stream n: they go into it, instead of to a speaker of their own."""
    a, b = _get(one), _get(other)
    if len({int(one), int(other), int(n)}) < 3:
        raise ValueError("mix three different streams: two that go into a third")

    def make():
        for part in (a, b):  # recordings go on
            part.targets = [target for target in part.targets if isinstance(target, _Record)]
        return _Mixed(a, b)

    return _open_on(n, make)


SOUND_FILES = (".mp3", ".wav", ".aac")


def open_folder(n, folder, shuffled=False, again=False):
    """The sound files of a folder, one after the other."""
    import os

    folder = _path(str(folder).rstrip("/") or "/")
    try:
        names = sorted(e[0] for e in os.ilistdir(folder) if e[1] == 0x8000 and e[0].lower().endswith(SOUND_FILES) and e[0][0] != ".")
    except OSError:
        names = []
    if not names:
        print("stream #%d: no sound files in %s" % (int(n), folder))
        return False
    stream = _get(n)
    songs = _Songs(stream, [folder.rstrip("/") + "/" + name for name in names], shuffled, again)
    good = _held(songs.step, 0)
    stream.songs = songs if good else None
    _run()
    return good


def next_song(n, by=1):
    stream = _get(n)
    if stream.songs is not None:
        _held(stream.songs.step, by)


# ---- the blocks: playing ------------------------------------------------------------------------------------------------------

def _hears(stream):
    """Whether the sound chip has to listen for this stream, so that it cannot play it."""
    source = stream.source
    if isinstance(source, _Mixed):
        return any(_hears(part.stream) for part in source.parts)
    return isinstance(source, _Microphone) and source.alone


def play(n):
    """Stream n to the speaker; the one that played until now stops."""
    global _speaker

    if _get(n).user is not None:
        raise RuntimeError("stream #%d goes into a mix: play the mix" % int(n))
    if _hears(_get(n)):
        raise RuntimeError("this board cannot listen and play at the same time: record the microphone, share it or send it to another board")

    def work():
        global _speaker
        out = engines.sampled_output()
        if out is None:
            raise RuntimeError("no sound output: add a speaker block")
        if _speaker is None or _speaker.out is not out:
            _speaker = _Speaker(out)
        for stream in _streams.values():
            if _speaker in stream.targets:
                stream.targets.remove(_speaker)
        stream = _get(n)
        stream.paused = False
        stream.targets.append(_speaker)

    engines._stop_sampled()
    _held(work)
    _run()


def pause(n):
    _get(n).paused = True


def go_on(n):
    _get(n).paused = False


def _drop(stream, target):
    if target in stream.targets:
        stream.targets.remove(target)
    if target is _speaker:
        target.stop()
    elif hasattr(target, "close"):
        target.close()


def stop(n):
    """End stream n: its connection or file is closed, and what was recorded is complete."""
    stream = _get(n)

    def work():
        stream.songs = None
        stream.close()
        for target in stream.targets[:]:
            _drop(stream, target)
        stream.reset()
        stream.ended = True

    _held(work)


def playing(n):
    """Whether stream n still has sound to give (a pause does not count)."""
    stream = _streams.get(int(n))
    if stream is None or stream.source is None or stream.paused:
        return False
    return not stream.ended or not stream.told and _speaker is not None and _speaker.sounding()


def ended(n):
    """True once when stream n has come to its end."""
    stream = _streams.get(int(n))
    if stream is None or stream.told or not stream.ended or _speaker is not None and (_speaker.rest is not None or _speaker.sounding()):
        return False
    stream.told = True
    return True


def title(n):
    return _get(n).title()


def position(n):
    return round(_get(n).seconds, 1)


def length(n):
    source = _get(n).source
    return round(source.length or 0, 1) if source is not None else 0


def jump(n, seconds):
    """Go to a place in a file."""
    stream = _get(n)

    def work():
        source = stream.source
        if isinstance(source, _Decoder) and not stream.ended:
            at = source.jump(float(seconds))
            if at is not None:
                stream.raw = stream.piece = None
                stream.seconds = at

    _held(work)


def record(n, name):
    """Write stream n into a WAV file until it ends or is stopped."""
    stream = _get(n)
    target = _Record(name)
    _held(stream.targets.append, target)
    _run()


def stop_recording(n):
    stream = _get(n)
    for target in stream.targets[:]:
        if isinstance(target, _Record):
            _held(_drop, stream, target)


def to_link(n, link, ms=20):
    """Stream n over a link to another board, as a voice, in packets of so many milliseconds."""
    stream = _get(n)
    target = _ToLink(link, ms)

    def work():
        for old in stream.targets[:]:
            if isinstance(old, _ToLink) and old.n == target.n:
                stream.targets.remove(old)
        stream.targets.append(target)

    _held(work)
    _run()


def stop_sending(n):
    stream = _get(n)
    for target in stream.targets[:]:
        if isinstance(target, _ToLink):
            _held(_drop, stream, target)


def share(n):
    """Let other devices in the network hear stream n; address() says where."""
    stream = _get(n)
    stop_sharing()
    _held(stream.targets.append, _Shared())
    _run()


def _sharing():
    return [(stream, target) for stream in _streams.values() for target in stream.targets if isinstance(target, _Shared)]


def stop_sharing():
    for stream, target in _sharing():
        _held(_drop, stream, target)


def address():
    """Where the shared stream can be heard, "" when none is."""
    for _, target in _sharing():
        return target.address
    return ""


# ---- the blocks: changing the sound ---------------------------------------------------------------------------------------------

def set_level(n, percent, seconds=0):
    """The volume of one stream, 0 to 200 percent, at once or in so many seconds."""
    stream = _get(n)
    stream.wanted = int(max(0, min(200, float(percent))) * FULL / 100)
    seconds = max(0, float(seconds))
    stream.fade_step = int(abs(stream.wanted - stream.gain) / seconds) + 1 if seconds else 1 << 24


def _effect(n, name, effect):
    effects = _get(n).effects
    if effect is None:
        effects.pop(name, None)
    else:
        effects[name] = effect


def tone(n, bass, treble):
    """Deep and high notes louder or quieter, -12 to 12 dB."""
    bass, treble = (max(-12, min(12, float(v))) for v in (bass, treble))
    _effect(n, "tone", _Filter(lambda rate: _shelf(False, 250, bass, rate), lambda rate: _shelf(True, 3500, treble, rate)) if bass or treble else None)


def keep_below(n, freq):
    freq = max(20, float(freq))
    _effect(n, "keep", _Filter(lambda rate: _pass(False, freq, rate, 0.541), lambda rate: _pass(False, freq, rate, 1.307)))


def keep_above(n, freq):
    freq = max(20, float(freq))
    _effect(n, "keep", _Filter(lambda rate: _pass(True, freq, rate, 0.541), lambda rate: _pass(True, freq, rate, 1.307)))


def keep_between(n, low, high):
    low, high = sorted((max(20, float(low)), max(20, float(high))))
    _effect(n, "keep", _Filter(lambda rate: _pass(True, low, rate), lambda rate: _pass(False, high, rate)))


def echo(n, ms, percent):
    percent = max(0, min(90, float(percent)))
    _effect(n, "echo", _Echo(int(max(10, min(1000, float(ms)))), int(percent * FULL / 100)) if percent else None)


def robot(n, on=True):
    _effect(n, "robot", _Robot() if on else None)


def limiter(n, percent):
    """Never louder than this, 100: as loud as it gets."""
    percent = max(1, min(100, float(percent)))
    _effect(n, "limiter", _Limiter(int(32767 * percent / 100)) if percent < 100 else None)


def gate(n, loudness):
    """Silence while the sound is quieter than this (0 to 100, as loudness() says it)."""
    loudness = max(0, min(100, float(loudness)))
    _effect(n, "gate", _Gate(int(32767 * 10 ** ((loudness - 100) * 0.03))) if loudness else None)


def plain(n):
    """Without all of that."""
    stream = _get(n)
    stream.effects.clear()
    stream.wanted = FULL


# ---- the blocks: listening -------------------------------------------------------------------------------------------------------

def _hear(n):
    """A stream nobody plays or records is listened to all the same."""
    stream = _get(n)
    if not stream.targets and stream.user is None:
        stream.targets.append(_Paced())
        _run()
    return stream.ear


def loudness(n):
    """How loud stream n was since the last time, 0 to 100."""
    ear = _hear(n)
    value = max(ear.level, ear.loudest)
    ear.loudest = ear.level
    return value


def louder(n, than):
    return _hear(n).level > float(than)


def clap(n):
    ear = _hear(n)
    was, ear.clapped = ear.clapped, False
    return was


def pitch(n):
    return _hear(n).pitch()


def pitch_heard(n, freq):
    """True when a note of about this height (within half a semitone) starts."""
    ear = _hear(n)
    now = ear.pitch()
    freq = float(freq)
    if not now or abs(now - freq) > freq * 0.03:
        if ear.heard == freq:
            ear.heard = None
        return False
    was, ear.heard = ear.heard, freq
    return was != freq


BANDS = {"bass": 0, "middle": 1, "treble": 2}


def band(n, name):
    """How much of the sound is bass, middle or treble, 0 to 100."""
    ear = _hear(n)
    ear.bands_asked = time.ticks_ms()
    return ear.bands[2][BANDS[name]] if ear.bands else 0


# ---- the blocks: piece by piece -----------------------------------------------------------------------------------------------------

class Piece:
    """A piece of sound a program has in hand."""

    def __init__(self, sound, rate, channels):
        self.sound, self.rate, self.channels = sound, rate, channels

    def ms(self):
        return len(self.sound) * 1000 // (self.channels * self.rate)

    def __len__(self):
        return len(self.sound)

    def __str__(self):
        return "%d ms of sound" % self.ms() if len(self.sound) else ""


_hand = None  # the decoder of decode()
_by_hand = None


def next_piece(n):
    """The next piece of stream n: it waits for one; an empty one at the end."""
    stream = _get(n)
    while True:
        piece = _held(stream.look)
        if piece is not None:
            break
        if stream.source is None or stream.ended or stream.paused:
            return Piece(b"", VOICE_RATE, 1)
        time.sleep_ms(5)
    found = Piece(array("h", piece), stream.rate, stream.channels)
    _held(stream.took, len(piece) // stream.channels)
    return found


class _Given(_Bytes):
    """Bytes the program read itself."""

    live = None

    def fill(self):
        pass


def decode(data):
    """Sound from bytes of an MP3 or WAV file, in the order they are in the file; an empty piece while more are needed. No bytes:
    the file is over, and what was still kept comes out."""
    global _hand
    data = memoryview(data.encode() if isinstance(data, str) else data)
    if _hand is None or _hand.over or bytes(data[:4]) == b"RIFF" or bytes(data[:3]) == b"ID3":
        _hand = _Decoder(_Given(16384))
    given = _hand.data
    given.over = not len(data)
    out = array("h")
    while True:
        room = given._room()
        n = min(len(room), len(data))
        room[:n] = data[:n]
        given.end += n
        data = data[n:]
        while True:
            before = given.first, given.end, _hand.kind
            piece = _hand.next()
            if piece is not None:
                out.extend(piece)
            elif before == (given.first, given.end, _hand.kind):
                break
        if not len(data) or not n:
            break
    if _hand.why():
        print("decode:", _hand.why())
    return Piece(out, _hand.rate, _hand.channels)


def play_piece(piece):
    """Play a piece; it returns when the next one may come, so that there is no gap."""
    global _speaker
    if not isinstance(piece, Piece) or not len(piece):
        return
    out = engines.sampled_output()
    if out is None:
        raise RuntimeError("no sound output: add a speaker block")
    if _speaker is None or _speaker.out is not out:
        _speaker = _Speaker(out)
    speaker = _speaker
    sound = memoryview(piece.sound)
    size = MOST * piece.channels
    for at in range(0, len(sound), size):
        while not _held(speaker.ready, None):
            time.sleep_ms(2)
        _held(speaker.put, sound[at:at + size], piece.rate, piece.channels)
    while not _held(speaker.ready, None):
        time.sleep_ms(2)


_written = None  # (name, the file pieces go into)


def add_piece(piece, name):
    """Write a piece at the end of a WAV file that is new with the first one; finish_file() completes it."""
    global _written
    if not isinstance(piece, Piece) or not len(piece):
        return
    if _written is None or _written[0] != name:
        finish_file()
        _written = name, _Record(name)
    size = MOST * piece.channels
    sound = memoryview(piece.sound)
    for at in range(0, len(sound), size):
        _written[1].put(sound[at:at + size], piece.rate, piece.channels)


def finish_file():
    global _written
    if _written is not None:
        _written[1].close()
        _written = None


def piece_loudness(piece):
    return _percent(dsp.level(piece.sound)[0]) if isinstance(piece, Piece) and len(piece) else 0
