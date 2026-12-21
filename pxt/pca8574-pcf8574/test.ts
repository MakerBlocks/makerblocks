// Expander 1 with its jumpers at A2 -, A1 -, A0 +: an LED from VCC to P0 blinks while a button from P5 to GND is up.
ioExpander.setup(1, ioExpander.address(ioExpander.Chip.PCF8574A, ioExpander.Jumper.Low, ioExpander.Jumper.Low, ioExpander.Jumper.High))
ioExpander.setMode(1, ioExpander.Pin.P5, ioExpander.Mode.Input)
// INT wired to P8: the change blocks read the expander only after INT went low
ioExpander.interrupt(1, DigitalPin.P8)
ioExpander.inputChanges(1, () => {
    basic.showIcon(IconNames.Yes)
})
ioExpander.pinChanges(1, ioExpander.Pin.P5, () => {
    basic.showNumber(ioExpander.readPin(1, ioExpander.Pin.P5))
})
basic.forever(() => {
    if (ioExpander.pinReads(1, ioExpander.Pin.P5, ioExpander.Level.High)) ioExpander.togglePin(1, ioExpander.Pin.P0)
    basic.pause(500)
})
