# board: ESP32S3DEVKIT
# The setup block of the pack drv-i2s-speaker (makerblocks_i2s.setup): it claims the amplifier's pins and becomes the sound output,
# and it and the PDM output refuse each other, as both need I2S controller 0.
import sys

sys.path.append("../../modules-common")
import makerblocks
import makerblocks_engines as engines
import makerblocks_i2s


def attempt(what, fn, *args):
    try:
        fn(*args)
        print(what, "done", engines.sound_output_name())
    except Exception as e:
        print(what, type(e).__name__, e)


attempt("speaker", makerblocks_i2s.setup, 1, 18, 10, 11)
print(engines.engines())
attempt("PDM beside it", engines.enable_pdm, 1, 5)
attempt("on a pin twice", makerblocks_i2s.setup, 1, 18, 10, 10)
attempt("on other pins", makerblocks_i2s.setup, 1, 17, 10, 11)
print(engines.engines())
engines.disable("speaker", 1)
attempt("PDM alone", engines.enable_pdm, 1, 5)
attempt("speaker beside it", makerblocks_i2s.setup, 1, 18, 10, 11)
engines.disable("pdm", 1)
attempt("speaker again", makerblocks_i2s.setup, 1, 18, 10, 11)
attempt("another kind beside it", makerblocks_i2s.setup, 1, 4, 5, 6, "bluetooth")
