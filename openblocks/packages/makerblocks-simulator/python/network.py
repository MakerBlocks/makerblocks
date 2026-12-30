# The simulator's `network`: the one of the firmware's tests (_network_base.py), on a board that knows its Wi-Fi network and has
# joined it, as this computer is in one.
import _network_base as _base
from _network_base import *

_sta = _base.WLAN(_base.STA_IF)
_sta._active = _sta._connected = True
_sta.ssid = "simulator"
