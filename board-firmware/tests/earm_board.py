# board: SIYEENOVEEARM
# The siyeenove eArm: nothing moves by itself, the joints' pulses, smooth moves, the gripper that lets go after 40 seconds, the
# joysticks and their buttons, steering, the buzzer that is quiet while its pin is high, and the pins.
import machine
import time
import utime
import makerblocks_board as sb
import makerblocks as sp

info = sb.info_dict("siyeenove eArm (version 275f29f5c6) with ESP32C3 (MakerBlocks ESP ABI 1)", "1.30.0")
print(info["board"], info["version"], info["api"], info["features"])
sp.board_setup()
import arm

print("nothing driven at the start", len(machine.PWM.instances), sorted(arm._pwm), [sp.joint_angle(j) for j in (1, 2, 3, 4)])
slept = []
time.sleep_ms = lambda ms: slept.append(ms)


def pulses():
    return {j: round(p.duty_u16() * 20000 / 65535) for j, p in sorted(arm._pwm.items())}


sp.move_joint(1, 0, 1000)
print("first move: straight there", pulses(), machine.PWM.instances[-1].pin, machine.PWM.instances[-1].freq())
seen = []
duty = arm._pwm[1].duty_u16
write = arm._write
arm._write = lambda j, a: (seen.append((j, a)), write(j, a))
slept.clear()
sp.move_joint(1, 180, 200)
print("over 200 ms", seen, sum(slept), pulses())
seen.clear()
sp.move_arm(90, 120, 60, 200, 0)
print("all at once", seen, pulses())
arm._write = write
grip = arm._timer
print("gripper", grip.period, end=" ")
grip.fire()
print("let go", sorted(arm._pwm), machine.Pin.levels[7], "still said to be at", sp.joint_angle(4))
sp.relax_arm(2)
print("relax", sorted(arm._pwm), end=" ")
sp.relax_arm()
print(sorted(arm._pwm))
for bad in (0, 5):
    try:
        sp.move_joint(bad, 90)
    except ValueError as e:
        print("ValueError:", e)

# joysticks: the first reading is the middle when it is near half of 3.3 V


def push(pin, uv):
    machine.ADC.values[pin] = uv * 65535 // 3300000


for p, uv in ((0, 1700000), (1, 1600000), (2, 3100000), (3, 1650000)):
    push(p, uv)
print("at rest", [sp.joystick(n, a) for n in (1, 2) for a in ("x", "y")])
push(2, 1650000)
print("the pushed one, let go", sp.joystick(2, "y"))
for uv in (0, 800000, 1500000, 1900000, 2100000, 3100000):
    push(1, uv)
    print(uv, sp.joystick(1, "x"), end="; ")
print()
push(1, 0)  # right: the base turns right, to a smaller angle
push(3, 3100000)  # left: the gripper opens
sp.steer_arm()
print("steer", {j: arm.angle(j) for j in (1, 2, 3, 4)}, sorted(arm._pwm))
for i in range(80):
    sp.steer_arm()
print("to the end", {j: arm.angle(j) for j in (1, 2, 3, 4)})

# the joysticks' buttons
print("buttons", [sp.get_button(n) for n in (1, 2, 3)])


def press(pin, level):
    utime.sleep_ms(sp.BUTTON_DEBOUNCE_MS + 10)
    machine.Pin.set_level(pin, level)
    machine.Pin.trigger(pin)


press(10, 0)
print("left pressed", [sp.get_button(n) for n in (1, 2)], sp.get_button(1), end=" ")
press(10, 1)
print("released", sp.get_button(1, "released"), sp.get_button(2, "released"))
hits = []
sp.set_button_callback(2, lambda: hits.append(1))
press(8, 0)
print("right, with a callback", hits, sp.get_button(2))

# the buzzer: quiet while the pin is high
sp.set_volume(50)
sp.tone_start(440)
b = machine.PWM.instances[-1]
print("tone", sp.sound_output_name(), b.pin, b.freq(), b.duty_u16(), end=" ")
sp.tone_stop()
print("off", sp.sound_output()._pwm, machine.Pin.levels.get(9, "pulled up"))

print("PIN_MAP", sorted(sp.PIN_MAP), "adc", sp.ADC_PINS)
sp.set_pin(18, 1)
print("pin 18", machine.Pin.levels[18])
for n in (9, 20):
    try:
        sp.set_pin(n, 1)
    except RuntimeError as e:
        print("RuntimeError:", e)
print("i2c", sp.i2c(1).sda, sp.i2c(1).scl)
