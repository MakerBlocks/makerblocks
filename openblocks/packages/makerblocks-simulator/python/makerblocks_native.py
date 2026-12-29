# The C++ of MakeCode extensions in the simulator (src/native.ts): each extension's module has its functions from `bind`. On a
# board they are in a native module.
import json
import sys
from binascii import hexlify, unhexlify

import _native

_ERRORS = {"RuntimeError": RuntimeError, "TypeError": TypeError, "ValueError": ValueError}

_objects = []  # what the C++ holds on to, by number
_numbers = {}  # id -> number
_arguments = {}  # number of a function -> how many arguments it is called with, where that is not what it is given
_is_running = False


def _pack(value):
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return "s" + value
    if isinstance(value, (bytes, bytearray, memoryview)):
        return "b" + hexlify(value).decode()
    if isinstance(value, (list, tuple)):
        return [_pack(item) for item in value]
    number = _numbers.get(id(value))
    if number is None:
        number = _numbers[id(value)] = len(_objects)
        _objects.append(value)
        if callable(value):
            _native.callable(number)
    return {"o": number}


def _unpack(value):
    if isinstance(value, str):
        return value[1:] if value[0] == "s" else bytearray(unhexlify(value[1:]))
    if isinstance(value, list):
        return [_unpack(item) for item in value]
    if isinstance(value, dict):
        return _objects[value["o"]]
    if isinstance(value, float) and value == int(value):
        return int(value)
    return value


def _tell_board():
    """The board's pins and its I2C bus, which a program may have moved."""
    try:
        import makerblocks
        import makerblocks_engines
    except ImportError:
        # the micro:bit, whose pins are counted as they are printed
        pins, bus = {n: n for n in list(range(17)) + [19, 20]}, (19, 20)
    else:
        pins = makerblocks.PIN_MAP
        try:
            bus = makerblocks_engines.i2c(1)._pins
        except Exception:
            bus = None
    _native.board(json.dumps({"pins": {str(n): gpio for n, gpio in pins.items()}, "i2c": bus}))


def _function(module, name):
    def call(*args):
        _tell_board()
        answer = json.loads(_native.call(module, name, json.dumps([_pack(arg) for arg in args])))
        if "error" in answer:
            raise _ERRORS[answer["kind"]](answer["error"])
        for i, value in answer["back"].items():
            given = args[int(i)]
            if isinstance(given, (bytearray, list)):
                given[:] = _unpack(value)
        run()
        return _unpack(answer["value"])

    return call


def bind(module, names):
    """Give a module the functions of its C++."""
    for name in _native.names(module).split():
        names[name] = _function(module, name)


def _call(number, args):
    """Call a function as MakeCode does: what it has no parameter for is left out."""
    f = _objects[number]
    given = _arguments.get(number, len(args))
    try:
        return f(*(args + [None] * given)[:given])
    except TypeError as e:
        words = str(e).split()
        # "function takes 0 positional arguments but 1 were given"
        if number in _arguments or "positional" not in words or words[-3:] != [str(given), "were", "given"]:
            raise
        _arguments[number] = int(words[words.index("positional") - 1])
    return _call(number, args)


def run():
    """What happened since the last time: first the C++ that waits for it, then the program's functions."""
    global _is_running
    if _is_running:
        return
    _is_running = True
    try:
        for error in json.loads(_native.tell()):
            print("RuntimeError:", error)
        while True:
            call = _native.next()
            if call is None:
                break
            number, args = json.loads(call)
            try:
                _call(number, _unpack(args))
            except Exception as e:
                sys.print_exception(e)
    finally:
        _is_running = False
