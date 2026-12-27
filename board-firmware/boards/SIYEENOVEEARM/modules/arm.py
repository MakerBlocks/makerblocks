# arm.py - the four servos and the two joysticks of the siyeenove eArm (E1R0000).
#
# The joints: 1 the base (servo A, IO4), 2 the rear arm (B, IO5), 3 the forearm (C, IO6), 4 the gripper (D, IO7). Angles are the
# servos', 0 to 180. Built as in the maker's guide every joint stands in its middle at 90: the arm upright, the gripper open.
# More turns the base to the left, lowers the rear arm and the forearm, and opens the gripper.
#
# Nothing moves at start-up or import. A servo gets its first pulse with its first move, and goes there as fast as it can: it
# cannot say where it stands. After that a move takes the time asked for. The servos are fed from the battery through the board's
# switch, so with the switch off, or on the USB cable alone, nothing moves.
import machine
import time

GRIPPER = 4
SERVO_PINS = {1: 4, 2: 5, 3: 6, GRIPPER: 7}
SERVO_FREQ = 50  # Hz
SERVO_MIN_US = 500  # 0 degrees
SERVO_MAX_US = 2400  # 180 degrees
STEP_MS = 20  # one step of a move: one period of the servo's signal
# The maker's advice: the gripper's motor overheats when it holds something for more than 40 seconds. Let go after that.
GRIPPER_HOLD_MS = 40000

# joystick -> (left and right, up and down, pressed in)
JOYSTICK_PINS = {1: (1, 0, 10), 2: (3, 2, 8)}
JOYSTICK_MIDDLE = 15  # percent either way that is still the middle
MIDDLE_UV = 1650000  # half of 3.3 V; a stick's own middle is taken from its first reading when that is near
NEAR_UV = 250000
FULL_UV = 2600000  # the converter's readings end a little above this, before the stick does
STEER = ((1, "x", 1, -1), (1, "y", 2, 1), (2, "x", GRIPPER, -1), (2, "y", 3, -1))  # stick, axis, joint, direction
STEER_STEP = 3  # degrees for each look at a stick pushed all the way

_pwm = {}  # joint -> machine.PWM while the servo is driven
_angle = {1: 90, 2: 90, 3: 90, GRIPPER: 90}  # the last angle asked for
_adc = {}  # pin -> [machine.ADC, the voltage of the stick at rest]
_timer = None


def _joint(joint):
    joint = int(joint)
    if joint not in SERVO_PINS:
        raise ValueError("joint must be 1 (base), 2 (rear arm), 3 (forearm) or 4 (gripper), got %d" % joint)
    return joint


def _clamp(angle):
    return max(0, min(180, int(round(angle))))


def _write(joint, angle):
    global _timer
    us = SERVO_MIN_US + (SERVO_MAX_US - SERVO_MIN_US) * angle // 180
    duty = us * 65535 * SERVO_FREQ // 1000000
    p = _pwm.get(joint)
    if p is None:
        _pwm[joint] = machine.PWM(machine.Pin(SERVO_PINS[joint]), freq=SERVO_FREQ, duty_u16=duty)
    else:
        p.duty_u16(duty)
    _angle[joint] = angle
    if joint == GRIPPER:
        if _timer is None:
            _timer = machine.Timer(-1)
        _timer.init(mode=machine.Timer.ONE_SHOT, period=GRIPPER_HOLD_MS, callback=_let_go)


def _let_go(_):
    relax(GRIPPER)


def move(targets, ms=1000):
    """Move several joints together to {joint: angle} over ms milliseconds; returns when they are there."""
    targets = {_joint(j): _clamp(a) for j, a in targets.items()}
    start = {j: _angle[j] if j in _pwm else a for j, a in targets.items()}  # not driven yet: straight there
    steps = max(1, int(ms) // STEP_MS)
    for i in range(1, steps + 1):
        for j, end in targets.items():
            a = start[j] + (end - start[j]) * i // steps
            if j not in _pwm or a != _angle[j] or i == steps:
                _write(j, a)
        if i < steps:
            time.sleep_ms(STEP_MS)


def angle(joint):
    """The angle last asked of a joint (90 before its first move)."""
    return _angle[_joint(joint)]


def relax(joint=0):
    """Stop driving a joint, or all of them (0): it holds nothing any more, and the arm may sink."""
    for j in (list(_pwm) if int(joint) == 0 else [_joint(joint)]):
        if j == GRIPPER and _timer is not None:
            _timer.deinit()
        p = _pwm.pop(j, None)
        if p is not None:
            p.deinit()
            machine.Pin(SERVO_PINS[j], machine.Pin.OUT, value=0)


def _stick(joystick):
    joystick = int(joystick)
    if joystick not in JOYSTICK_PINS:
        raise ValueError("joystick must be 1 (left) or 2 (right), got %d" % joystick)
    return joystick


def joystick(n, axis="x"):
    """How far joystick 1 (left) or 2 (right) is pushed: "x" -100 (left) to 100 (right), "y" -100 (down) to 100 (up); 0 in the
    middle."""
    pin = JOYSTICK_PINS[_stick(n)][("x", "y").index(axis)]
    adc = _adc.get(pin)
    if adc is None:
        adc = _adc[pin] = [machine.ADC(machine.Pin(pin), atten=machine.ADC.ATTN_11DB), None]
    v = sum(adc[0].read_uv() for _ in range(8)) // 8
    if adc[1] is None:
        adc[1] = v if abs(v - MIDDLE_UV) < NEAR_UV else MIDDLE_UV
    rest = adc[1]
    v = min(100, (v - rest) * 100 // (FULL_UV - rest)) if v > rest else (v - rest) * 100 // rest
    if axis == "x":
        v = -v  # the voltage rises to the left
    return 0 if abs(v) < JOYSTICK_MIDDLE else v


def steer():
    """Let the joysticks move the arm a little, as in the maker's guide: the left one turns the base and moves the rear arm, the
    right one opens and closes the gripper and moves the forearm. For a loop: each call takes 0.02 seconds."""
    for n, axis, joint, direction in STEER:
        v = joystick(n, axis)
        if v:
            d = v * STEER_STEP * direction
            _write(joint, _clamp(_angle[joint] + (d // 100 or 1 if d > 0 else -(-d // 100 or 1))))
    time.sleep_ms(STEP_MS)
