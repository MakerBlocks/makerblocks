#!/usr/bin/env python3
"""The chip firmware that the drv-vl53l5cx pack sends to a VL53L5CX, VL53L7CX or VL53L8CX after power on: packs/drv-vl53l5cx/<chip>.bin,
from the tables of ST's driver for that chip.

Usage: vl53-firmware.py <chip>=<its *_buffers.h> ... , for example vl53l5cx=vl53l5cx_buffers.h
The files now there are from STMicroelectronics/stm32-vl53l5cx 1e6b8b35 (driver 1.3.9), stm32duino/VL53L7CX 7b21bdb3 (1.2.3) and
stm32duino/VL53L8CX a93a9d67 (1.3.0), all BSD-3-Clause.

A file is the firmware, the settings, the crosstalk table, the command that asks for the chip's own calibration, and ST's notice,
which has to go along with the rest.
"""

import pathlib
import re
import sys

TABLES = (("FIRMWARE", 86016), ("DEFAULT_CONFIGURATION", 972), ("DEFAULT_XTALK", 776), ("GET_NVM_CMD", 40))
NOTICE = """

Firmware and settings of the {chip}. Copyright (c) 2021 STMicroelectronics. All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions
are met:
1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in
the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
"""


def table(text, chip, name, size):
    """The bytes of one array. One entry is a name: how many targets the chip looks for in a direction, 2 when one is asked for."""
    body = re.search(r"%s_%s\s*\[\w*\]\s*=\s*\{([^}]*)\}" % (chip, name), text).group(1)
    body = re.sub(r"/\*.*?\*/|//[^\n]*", "", body, flags=re.S).replace(chip + "_FW_NBTAR_RANGING", "2")
    data = bytes(int(x, 0) for x in re.split(r"[,\s]+", body) if x)
    if len(data) != size:
        raise SystemExit("%s_%s has %d bytes, not %d" % (chip, name, len(data), size))
    return data


for given in sys.argv[1:]:
    chip, path = given.split("=", 1)
    text = pathlib.Path(path).read_text(errors="replace")
    data = b"".join(table(text, chip.upper(), name, size) for name, size in TABLES)
    out = pathlib.Path(__file__).parents[1] / "packs/drv-vl53l5cx" / (chip + ".bin")
    out.write_bytes(data + NOTICE.format(chip=chip.upper()).encode())
    print(out.name, out.stat().st_size)
