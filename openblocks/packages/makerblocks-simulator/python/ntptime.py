# The simulator's `ntptime`: a browser reaches no time server.
import _web

host = "pool.ntp.org"
timeout = 1


def time():
    _web.refuse(host, "raw")
    raise OSError(116, "ETIMEDOUT")


def settime():
    time()
