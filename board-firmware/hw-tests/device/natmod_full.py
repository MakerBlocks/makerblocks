# natmod suite (ESP32 boards without PSRAM): a native module still loads after a program has used so much memory that
# MicroPython's heap grew. The module's code comes from the system heap, which the growing heap once took whole
# (MemoryError for sen55's 10 KB). Runs after a soft reset, with ARGS["dir"] uploaded by hwtest.py.
import esp32, gc, sys

try:
    ARGS
except NameError:
    ARGS = {"dir": "/hwtest"}


def R(k, v):
    print("RESULT", k, repr(v))


def largest():
    return max(h[2] for h in esp32.idf_heap_info(esp32.HEAP_EXEC))


sys.path.insert(0, ARGS["dir"])
gc.collect()
R("system_before", largest())
kept = []
try:
    while largest() > 20 * 1024:
        kept.append(bytearray(1024))
except MemoryError:
    # The original ESP32 has memory only native code can use, so the program filled all of its own: loading a module
    # needs some of that too, for the file.
    del kept[-16:]
    gc.collect()
R("kept_kb", len(kept))
R("system_after", largest())
try:
    import sen55

    R("sen55", "loaded")
except Exception as e:
    R("sen55", "%s: %s" % (type(e).__name__, e))
kept = None
sys.path.remove(ARGS["dir"])
print("DONE")
