# dog.py - the AI Dog's servos: the four legs and the tail, angles, poses and gaits. WORK IN PROGRESS: nothing here has
# moved a real leg yet. The pins, the pulses, the mirrored side, which way a servo turns and the order of the gait
# are those of the firmware the dog's owner runs on it (README.ESP32-S3-AI-Dog.md, "Sources").
#
# Each leg is one hip servo on a 50 Hz PWM (machine.PWM), powered straight from the battery (4.2 V): a 180-degree
# position servo, 500..2500 us for 0..180 degrees.
#
# Angles in this module and in the blocks are the leg's, not the servo's: 90 is the leg straight down, more swings
# the foot forward (towards the head), less backward, on all four legs. A left-hand servo turns the other way (its 0
# degrees is the foot forward) and the right-hand servos are mounted mirrored, so MIRROR flips the left ones. TRIM
# corrects each servo's mounting by a few degrees. The tail is number 5: 90 is the middle.
#
# A servo is switched on by its first move and stays powered (holding its angle) until relax() or a soft reset
# (MicroPython stops every PWM then). Nothing moves at import or at boot. Nothing tells whether a tail servo is
# plugged in: without one its pulses go nowhere.
import machine
import time

# ---- configuration -----------------------------------------------------------------------------------------------
# Number -> GPIO: 1 front left, 2 front right, 3 back left, 4 back right, 5 the tail.
TAIL = 5
SERVO_PINS = {1: 17, 2: 13, 3: 18, 4: 14, TAIL: 12}
LEGS = (1, 2, 3, 4)
SERVO_FREQ = 50  # Hz
SERVO_MIN_US = 500
SERVO_MAX_US = 2500
MIRROR = {1: True, 2: False, 3: True, 4: False, TAIL: False}
TRIM = {1: 0, 2: 0, 3: 0, 4: 0, TAIL: 0}  # degrees added to each servo after assembly
ANGLE_MIN = 0  # the leg's range in degrees; narrow it if a leg hits the body (TO VERIFY on the real dog)
ANGLE_MAX = 180
STEP_MS = 20  # one interpolation step of a smooth move (one servo period)

# Poses: leg -> angle. TO VERIFY on the real dog: how each looks.
POSES = {
    "stand": {1: 90, 2: 90, 3: 90, 4: 90},
    "sit": {1: 90, 2: 90, 3: 160, 4: 160},  # back feet forward under the body: the rear goes down
    "lie": {1: 180, 2: 180, 3: 0, 4: 0},  # front feet forward, back feet back: the belly on the floor
    "bow": {1: 160, 2: 160, 3: 90, 4: 90},  # front feet forward: the chest goes down, a play bow
}
# Gait: a step is eight moves of the diagonal pairs (1 + 4, 2 + 3), one pair a quarter of the cycle behind the other.
# A leg straight down is the longest and carries the dog, so the pair that leaves 90 degrees backward pushes it on
# while the other pair, off to one side, is in the air. The two swinging exactly against each other would only rock.
# Signs are forward (+) and backward (-) of straight down when walking forward: (pair 1 + 4, pair 2 + 3).
GAIT = ((0, 1), (-1, 1), (-1, 0), (0, 0), (1, 0), (1, -1), (0, -1), (0, 0))
GAIT_AMPLITUDE = 45  # degrees either side of straight down
PAIR = {1: 0, 2: 1, 3: 1, 4: 0}
# Which way each leg swings for a direction: backward reversed, turning with one side reversed.
DIRECTIONS = {
    "forward": {1: 1, 2: 1, 3: 1, 4: 1},
    "backward": {1: -1, 2: -1, 3: -1, 4: -1},
    "left": {1: -1, 2: 1, 3: -1, 4: 1},
    "right": {1: 1, 2: -1, 3: 1, 4: -1},
}
WAG_AMPLITUDE = 45  # degrees either side of the tail's middle

_pwm = {}  # servo -> machine.PWM while it is powered
_angle = {1: 90, 2: 90, 3: 90, 4: 90, TAIL: 90}  # last angle asked for, per servo
_sleep_ms = time.sleep_ms  # tests replace it


def _leg(leg):
    leg = int(leg)
    if leg not in LEGS:
        raise ValueError("leg must be 1 (front left), 2 (front right), 3 (back left) or 4 (back right), got %d" % leg)
    return leg


def _clamp(angle):
    return max(ANGLE_MIN, min(ANGLE_MAX, int(round(angle))))


def pulse_us(leg, angle):
    """The pulse width that puts a leg at an angle: trim, mirror, then 0..180 -> SERVO_MIN_US..SERVO_MAX_US."""
    a = _clamp(angle) + TRIM[leg]
    if MIRROR[leg]:
        a = 180 - a
    a = max(0, min(180, a))
    return SERVO_MIN_US + (SERVO_MAX_US - SERVO_MIN_US) * a // 180


def _write(leg, angle):
    duty = pulse_us(leg, angle) * 65535 * SERVO_FREQ // 1_000_000
    p = _pwm.get(leg)
    if p is None:
        p = machine.PWM(machine.Pin(SERVO_PINS[leg]), freq=SERVO_FREQ, duty_u16=duty)
        _pwm[leg] = p
    else:
        p.duty_u16(duty)
    _angle[leg] = _clamp(angle)


def set_angle(leg, angle):
    """Put one leg at an angle (0..180, 90 = straight down) at once."""
    leg = _leg(leg)
    _write(leg, angle)
    return _angle[leg]


def angle(leg):
    """The angle last asked of a leg (90 before any move)."""
    return _angle[_leg(leg)]


def move(targets, ms=300):
    """Move several legs together to {leg: angle} over ms milliseconds, in STEP_MS steps (blocking)."""
    targets = {k if k == TAIL else _leg(k): _clamp(v) for k, v in targets.items()}
    start = {leg: _angle[leg] for leg in targets}
    steps = max(1, int(ms) // STEP_MS)
    for i in range(1, steps + 1):
        for leg, end in targets.items():
            a = start[leg] + (end - start[leg]) * i // steps
            if leg not in _pwm or a != _angle[leg] or i == steps:
                _write(leg, a)
        if i < steps:
            _sleep_ms(STEP_MS)


def pose(name, ms=400):
    """One of POSES by name ("stand", "sit", "lie", "bow"), reached smoothly."""
    key = str(name).strip().lower()
    if key == "lie down":
        key = "lie"
    if key not in POSES:
        raise ValueError("pose must be one of %s, got %r" % (", ".join(sorted(POSES)), name))
    move(POSES[key], ms)
    return key


def phase_ms(speed):
    """Duration of one of a step's eight moves for a speed 1..100 (100 = fastest: 100 ms)."""
    speed = max(1, min(100, int(speed)))
    return 350 - 5 * speed // 2


def walk(direction="forward", steps=1, speed=50):
    """Walk `steps` steps "forward", "backward", or turning "left" or "right" (blocking), then stand."""
    key = str(direction).strip().lower()
    if key not in DIRECTIONS:
        raise ValueError("direction must be forward, backward, left or right, got %r" % direction)
    sign = DIRECTIONS[key]
    ms = phase_ms(speed)
    for _ in range(max(0, int(steps))):
        for phase in GAIT:
            move({leg: 90 + phase[PAIR[leg]] * sign[leg] * GAIT_AMPLITUDE for leg in LEGS}, ms)
    move(POSES["stand"], ms)
    return int(steps)


def tail(angle, ms=0):
    """Turn the tail to an angle (0..180, 90 = the middle), at once or over ms milliseconds."""
    if int(ms) > 0:
        move({TAIL: angle}, ms)
    else:
        _write(TAIL, angle)
    return _angle[TAIL]


def wag(times=3, ms=150):
    """Wag the tail `times` times (blocking) and stop in the middle."""
    for _ in range(max(0, int(times))):
        move({TAIL: 90 + WAG_AMPLITUDE}, ms)
        move({TAIL: 90 - WAG_AMPLITUDE}, ms)
    move({TAIL: 90}, ms)


def wave(times=3, leg=2):
    """Sit and wave a front leg (2 = front right) `times` times, then sit."""
    leg = _leg(leg)
    pose("sit")
    for _ in range(max(0, int(times))):
        move({leg: 170}, 200)
        move({leg: 130}, 200)
    move({leg: POSES["sit"][leg]}, 200)


def relax(leg=0):
    """Stop the pulses of one leg (1..4), the tail (5) or all (0): the servo goes limp and draws no holding current."""
    leg = int(leg)
    legs = list(_pwm) if leg == 0 else [leg if leg == TAIL else _leg(leg)]
    for n in legs:
        p = _pwm.pop(n, None)
        if p is not None:
            p.deinit()


def powered():
    """The servos being driven, in order (1..4 the legs, 5 the tail)."""
    return sorted(_pwm)
