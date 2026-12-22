# fan.py - the AI Dog's optional fan. Nothing on the board tells whether one is fitted, so the board setting
# "dog-fan" does (the editor's Board settings): "pcb12" is the fan of PCB 1.2 (GPIO9), "pcb11" that of PCB 1.0 and 1.1
# (GPIO19, which is also the ESP32-S3's USB D-: USB may stop while it is a PWM output). Without it no pin is touched.
import machine

SETTING = "dog-fan"
PINS = {"pcb12": 9, "pcb11": 19}
FREQ = 25000  # Hz, above what can be heard

_pwm = None


def pin():
    """The fan's GPIO, or None without a fan."""
    import makerblocks_settings

    return PINS.get(makerblocks_settings.get(SETTING))


def speed(percent):
    """Run the fan at 0..100 %; 0 stops it."""
    global _pwm
    percent = max(0, min(100, int(percent)))
    gpio = pin()
    if gpio is None:
        raise RuntimeError("no fan is chosen: pick the dog's board version under Fan in the Board settings")
    duty = percent * 65535 // 100
    if _pwm is None:
        _pwm = machine.PWM(machine.Pin(gpio), freq=FREQ, duty_u16=duty)
    else:
        _pwm.duty_u16(duty)
    return percent
