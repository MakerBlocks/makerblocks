# board: SPOTPEARS3AIDOG
# dog.py through makerblocks: the four leg servos on 50 Hz PWM, the leg angle -> pulse width (mirror, trim, range),
# smooth moves, poses, the gait, the tail and letting go. Importing moves nothing.
import machine
import dog
import makerblocks as sp

sleeps = []
dog._sleep_ms = sleeps.append
print("pins", sorted(dog.SERVO_PINS.items()), "nothing powered at import", dog.powered(), len(machine.PWM.instances))

print("pulses leg 1 (mirrored):", [dog.pulse_us(1, a) for a in (0, 45, 90, 135, 180)])
print("pulses leg 2:", [dog.pulse_us(2, a) for a in (0, 90, 180)])
print("clamped", dog.pulse_us(1, -20), dog.pulse_us(1, 999))

print("set_leg", sp.set_leg(1, 45), sp.leg_angle(1), "powered", dog.powered())
p = machine.PWM.instances[-1]
print("pwm", p.pin, p.freq(), p.duty_u16(), "= 2000 us of 20 ms", p.duty_u16() == 2000 * 65535 // 20000)

print("trim", sp.set_leg_trim(1, 5), dog.pulse_us(1, 90), sp.set_leg_trim(1, 99))
sp.set_leg_trim(1, 0)

del sleeps[:]
sp.move_leg(3, 150, 200)
print("move_leg 200 ms:", len(sleeps), "sleeps of", sleeps[0], "ms, angle", sp.leg_angle(3))

print("pose", sp.dog_pose("sit"), [sp.leg_angle(n) for n in (1, 2, 3, 4)])
print("pose", sp.dog_pose("lie down"), [sp.leg_angle(n) for n in (1, 2, 3, 4)])
print("pose", sp.dog_pose("Stand"), [sp.leg_angle(n) for n in (1, 2, 3, 4)], "powered", dog.powered())
try:
    sp.dog_pose("jump")
except ValueError as e:
    print("ValueError", e)

seen = []
_move = dog.move
def spy(targets, ms=300):
    seen.append((sorted(targets.items()), ms))
    _move(targets, ms)
dog.move = spy
sp.dog_walk("forward", 2, 100)
print("walk forward 2 at 100:", len(seen), "moves, last", seen[-1])


# The angles of the owner's firmware: front left, front right, back left, back right as pulses in degrees, before it
# reverses the two right-hand servos
def servo(moves):
    degrees = [[(dog.pulse_us(leg, a) - 500) * 180 // 2000 for leg, a in m] for m, _ in moves]
    return [(a, 180 - b, c, 180 - d) for a, b, c, d in degrees]


print("forward", servo(seen[:8]) == [(90, 45, 45, 90), (135, 45, 45, 135), (135, 90, 90, 135), (90, 90, 90, 90),
                                       (45, 90, 90, 45), (45, 135, 135, 45), (90, 135, 135, 90), (90, 90, 90, 90)])
del seen[:]
sp.dog_walk("backward", 1, 100)
print("backward", servo(seen[:8]) == [(90, 135, 135, 90), (45, 135, 135, 45), (45, 90, 90, 45), (90, 90, 90, 90),
                                        (135, 90, 90, 135), (135, 45, 45, 135), (90, 45, 45, 90), (90, 90, 90, 90)])
del seen[:]
sp.dog_walk("right", 1, 1)
print("turn right 1 at 1:", servo(seen[:4]), seen[0][1], "ms a move")
del seen[:]
sp.wag_tail(2)
print("wag 2:", seen, sp.set_tail(45), dog._angle[5])
print("lying down", servo([(sorted(dog.POSES["lie"].items()), 0)]), "sitting", servo([(sorted(dog.POSES["sit"].items()), 0)]))
dog.move = _move
for bad in (("up", 1), ("forward", "x")):
    try:
        sp.dog_walk(*bad)
    except ValueError as e:
        print("ValueError", e)
try:
    sp.set_leg(5, 90)
except ValueError as e:
    print("ValueError", e)

sp.relax_legs(2)
print("relax 2", dog.powered())
sp.relax_legs(5)
print("relax the tail", dog.powered())
sp.relax_legs()
print("relax all", dog.powered(), all(not q.alive for q in machine.PWM.instances))
sp.dog_wave(1)
print("wave", dog.powered(), sp.leg_angle(2))
