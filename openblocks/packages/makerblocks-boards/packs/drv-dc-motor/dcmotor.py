# DC motors through a motor driver (pack drv-dc-motor). Each motor has two PWM pins, the two inputs of its half of the
# driver: AIN1/AIN2 or BIN1/BIN2 of a DRV8833. The same two pins work on an L298N (IN1/IN2, its ENA jumper on), an L293D
# (1A/2A, 1,2EN high) and a TB6612 (AIN1/AIN2, PWMA and STBY high). Pins are the header's logical ids or silk names
# (makerblocks.pin_gpio). Uploaded to /lib/dcmotor.py.
#
#   a    b    motor (DRV8833 data sheet, SLVSAR1E, tables 1 and 2)
#   PWM  0    forward
#   0    PWM  backward
#   1    1    brakes: its two ends are joined
#   0    0    coasts: its two ends are free
import machine

from makerblocks import pin_gpio

# Hz, as the board's own PWM blocks: all PWM of one frequency shares a timer of the chip, and servos (50 Hz) have another
FREQ = 1000
HIGH = 65535

_motors = {}


class Motor:
    def __init__(self, a, b):
        self._a = machine.PWM(machine.Pin(pin_gpio(a)), freq=FREQ, duty_u16=0)
        self._b = machine.PWM(machine.Pin(pin_gpio(b)), freq=FREQ, duty_u16=0)
        self.reversed = False
        self.speed = 0

    def _set(self, a, b):
        # low first: both high for a moment would brake
        for pwm, duty in sorted(((self._a, a), (self._b, b)), key=lambda pair: pair[1]):
            pwm.duty_u16(duty)

    def turn(self, speed):
        """-100 (backward) to 100 (forward) percent; 0 coasts."""
        self.speed = speed = max(-100, min(100, float(speed)))
        duty = int(abs(speed) * HIGH / 100)
        if (speed < 0) != self.reversed:
            self._set(0, duty)
        else:
            self._set(duty, 0)

    def brake(self):
        self.speed = 0
        self._set(HIGH, HIGH)

    def coast(self):
        self.turn(0)

    def deinit(self):
        self.coast()
        self._a.deinit()
        self._b.deinit()


def setup(n, a, b):
    """Motor n is on pins a and b."""
    n = int(n)
    if n in _motors:
        _motors.pop(n).deinit()
    _motors[n] = Motor(a, b)


def motor(n):
    n = int(n)
    if n not in _motors:
        raise RuntimeError("no motor %d: use its setup block first" % n)
    return _motors[n]


def turn(n, speed):
    motor(n).turn(speed)


def stop(n, how="brake"):
    """"brake" stops at once, "coast" lets the motor run out."""
    if how == "coast":
        motor(n).coast()
    else:
        motor(n).brake()


def other_way(n):
    """Motor n is mounted the other way round: its forward is backward, also while it turns."""
    m = motor(n)
    if not m.reversed:
        m.reversed = True
        if m.speed:
            m.turn(m.speed)


# A robot with two wheels: motor 1 is the left one, motor 2 the right one.


def drive(left, right):
    turn(1, left)
    turn(2, right)


def steer(direction, speed):
    """"forward", "backward", or "left" and "right": on the spot, the wheels turning against each other."""
    left, right = {"forward": (1, 1), "backward": (-1, -1), "left": (-1, 1), "right": (1, -1)}[direction]
    speed = float(speed)
    drive(left * speed, right * speed)


def stop_driving():
    stop(1)
    stop(2)
