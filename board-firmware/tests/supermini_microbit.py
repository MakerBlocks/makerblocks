# board: MAKERGOC3SUPERMINI
# The MakeCode runtime's micro:bit module on a board without a screen: button A is BOOT (GPIO9), no B, no logo; the
# matrix draws nothing, and the firmware's tick runs from a machine.Timer from the first display call, once.
import machine
import makerblocks_microbit as mb

print("buttons", mb.buttons(lambda pressed: None))
print("touched", mb.touched())
ticks = []
before = len(machine.Timer.instances)
mb.start_matrix(lambda: ticks.append(1), True)
mb.start_matrix(lambda: ticks.append(2), False)
timers = machine.Timer.instances[before:]
print("timers started", len(timers), "periodic", timers[0].mode == machine.Timer.PERIODIC, "period", timers[0].period)
timers[0].fire()
timers[0].fire()
print("ticks", ticks)
print("draw_matrix", mb.draw_matrix(bytes(range(25))), "show_matrix", mb.show_matrix(False), mb.show_matrix(True))
