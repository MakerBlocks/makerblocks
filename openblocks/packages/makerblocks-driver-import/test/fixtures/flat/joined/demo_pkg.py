# demo_pkg: the files of the package demo_pkg joined into one module for a board without folders, by the MakerBlocks
# driver importer (docs/design-driver-import-microbit.md). Each file follows whole, with its own licence notice;
# only its imports from demo_pkg itself are changed (the names are already in this module).
# From a test fixture (MIT).
# Files: demo_pkg/core.py, demo_pkg/sensor.py, demo_pkg/__init__.py
_makerblocks_flat = __import__("sys").modules
_makerblocks_flat["demo_pkg.core"] = _makerblocks_flat["demo_pkg.sensor"] = _makerblocks_flat["demo_pkg"]
core = sensor = _makerblocks_flat["demo_pkg"]
del _makerblocks_flat

# ---- demo_pkg/core.py ----
# SPDX-FileCopyrightText: 2026 MakerBlocks test fixture
# SPDX-License-Identifier: MIT
"""Registers and a helper.

Example::

    from demo_pkg.core import helper  # in a docstring: left alone
"""
from micropython import const

__version__ = "1.0.0"

_REG_ID = const(0xD0)
_SCALE = const(4)
PUBLIC = const(7)


def helper(x):
    return x * _SCALE


class Thing:
    "A thing; its text has a ; and a # in it"

    def name(self):
        return "core;#thing"

# ---- demo_pkg/sensor.py ----
# SPDX-FileCopyrightText: 2026 MakerBlocks test fixture
# SPDX-License-Identifier: MIT
"""A sensor that uses the core of its package."""
from micropython import const
CoreThing = Thing


_DATA = const(0xF7)


class Sensor(CoreThing):
    def __init__(self, bus):
        import demo_pkg.core as core

        self.core = core
        self.bus = bus

    def read(self):
        return helper(_REG_ID) + _DATA + self.core.PUBLIC

# ---- demo_pkg/__init__.py ----
# SPDX-FileCopyrightText: 2026 MakerBlocks test fixture
# SPDX-License-Identifier: MIT
"""A package written for the flattener's tests: its __init__ imports from a submodule."""
DemoSensor = Sensor
