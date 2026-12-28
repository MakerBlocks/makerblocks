# board: ESP32S3DEVKIT
# The drv-dc-motor pack's driver (openblocks/packages/makerblocks-boards/packs/drv-dc-motor/dcmotor.py) on pretend PWM pins:
# both directions, the limits, braking and coasting, a motor mounted the other way round, and a robot with two wheels.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-dc-motor")

import machine

duty = {}


class PWM:
    def __init__(self, pin, freq, duty_u16):
        self.id = pin.id
        print("PWM on", pin.id, freq, "Hz")
        self.duty_u16(duty_u16)

    def duty_u16(self, value):
        assert 0 <= value <= 65535
        duty[self.id] = value

    def deinit(self):
        print("PWM off", self.id)
        del duty[self.id]


machine.PWM = PWM
import dcmotor


def show(what, *pins):
    print(what, " ".join("%d:%d%%" % (p, round(duty[p] / 655.35)) for p in pins))


try:
    dcmotor.turn(1, 50)
except RuntimeError as e:
    print(e)

dcmotor.setup(1, 5, "IO4")
show("set up", 5, 4)
for speed in (50, -50, 100, -100, 250, -250, 0, "30", 0.4):
    dcmotor.turn(1, speed)
    show("turn %s:" % speed, 5, 4)
dcmotor.stop(1, "brake")
show("brake:", 5, 4)
dcmotor.turn("1", 20)
show("turn 20:", 5, 4)
dcmotor.stop(1, "coast")
show("coast:", 5, 4)

dcmotor.setup(2, 7, 6)
for direction in ("forward", "backward", "left", "right"):
    dcmotor.steer(direction, 60)
    show(direction + ":", 5, 4, 7, 6)
dcmotor.other_way(2)
show("motor 2 the other way, at once:", 5, 4, 7, 6)
dcmotor.other_way(2)
dcmotor.steer("forward", 60)
show("forward:", 5, 4, 7, 6)
dcmotor.drive(80, -20)
show("drive 80 -20:", 5, 4, 7, 6)
dcmotor.stop_driving()
show("stop driving:", 5, 4, 7, 6)

dcmotor.turn(2, 40)
dcmotor.setup(2, 15, 16)
show("motor 2 on other pins:", 15, 16)
dcmotor.turn(2, 40)
show("turn 40:", 15, 16)
print("pins in use:", sorted(duty))
