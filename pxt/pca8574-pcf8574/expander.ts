/**
 * PCF8574 / PCA8574 8-bit I/O expanders on the I2C bus, numbered 1 to 8 (MakerBlocks, MIT licence).
 *
 * The chips have no direction register: a pin written 1 is weakly high and is also an input that a button to GND
 * pulls low; a pin written 0 is strongly low. Reading returns the pins' levels, so the output byte is kept here:
 * writing one pin changes the kept byte, never a byte read back. Pins set as inputs stay 1 whatever is written.
 * PCF8574, PCF8574T, PCA8574: 0x20-0x27. PCF8574A, PCF8574AT, PCA8574A, PCA8574AD: 0x38-0x3F (base + A2*4 + A1*2 + A0).
 * INT is open-drain and goes low when an input changes; reading the pins lets it go. With a pin given for it, the
 * change watchers read the chip only after INT went low.
 *
 * The MakerBlocks editor has the same blocks in its pack pxt-pca8574-pcf8574, with an I2C bus to choose; MakeCode
 * has one I2C bus.
 */
//% color="#2E9E6B" weight=60 icon="\uf2db" block="I/O expander"
namespace ioExpander {
    export enum Chip {
        //% block="PCF8574 / PCA8574 (0x20)"
        PCF8574 = 0x20,
        //% block="PCF8574A / PCA8574A (0x38)"
        PCF8574A = 0x38
    }

    export enum Jumper {
        //% block="− (low)"
        Low = 0,
        //% block="+ (high)"
        High = 1
    }

    export enum Pin {
        //% block="P0"
        P0 = 0,
        //% block="P1"
        P1 = 1,
        //% block="P2"
        P2 = 2,
        //% block="P3"
        P3 = 3,
        //% block="P4"
        P4 = 4,
        //% block="P5"
        P5 = 5,
        //% block="P6"
        P6 = 6,
        //% block="P7"
        P7 = 7
    }

    export enum Mode {
        //% block="output"
        Output = 0,
        //% block="input"
        Input = 1
    }

    export enum Level {
        //% block="high"
        High = 1,
        //% block="low"
        Low = 0
    }

    // By expander number (1-8; 0 unused): its address (0: not set up), the kept output byte, the input pins and the
    // levels last seen by the change watcher (-1: not seen yet, one entry per pin).
    let addresses: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    let latches: number[] = [255, 255, 255, 255, 255, 255, 255, 255, 255]
    let inputs: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    let seen: number[] = []
    for (let i = 0; i < 9 * 8; i++) seen.push(-1)
    // By expander number: the micro:bit pin its INT is wired to (-1: none), the levels last read for the watchers
    // (-1: read again) and, for the input watcher, the levels and the watched pins when it last looked (-1: never).
    let intPins: number[] = [-1, -1, -1, -1, -1, -1, -1, -1, -1]
    let levels: number[] = [-1, -1, -1, -1, -1, -1, -1, -1, -1]
    let seenAll: number[] = [-1, -1, -1, -1, -1, -1, -1, -1, -1]
    let seenMask: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0]

    function expander(n: number): number {
        if (n < 1 || n > 8 || addresses[n] == 0) control.panic(140)
        return addresses[n]
    }

    function write(n: number, value: number): void {
        latches[n] = (value | inputs[n]) & 0xff
        levels[n] = -1
        pins.i2cWriteNumber(expander(n), latches[n], NumberFormat.UInt8LE)
    }

    function read(n: number): number {
        return pins.i2cReadNumber(expander(n), NumberFormat.UInt8LE)
    }

    // The levels for the change watchers: read from the chip, unless an INT pin says nothing changed.
    function watched(n: number): number {
        if (intPins[n] < 0 || levels[n] < 0 || pins.digitalReadPin(<DigitalPin>intPins[n]) == 0) levels[n] = read(n)
        return levels[n]
    }

    function isExpanderAddress(a: number): boolean {
        return (a >= 0x20 && a <= 0x27) || (a >= 0x38 && a <= 0x3f)
    }

    /**
     * Set up expander n at an address; every pin starts high (an input).
     * @param n the expander's number, 1 to 8
     * @param address its I2C address: 0x20-0x27 or 0x38-0x3F
     */
    //% blockId=pcf8574_setup block="set up expander %n at address %address"
    //% n.min=1 n.max=8 n.defl=1 address.defl=0x20
    //% weight=100
    export function setup(n: number, address: number): void {
        if (n < 1 || n > 8 || !isExpanderAddress(address)) control.panic(141)
        addresses[n] = address
        inputs[n] = 0
        write(n, 0xff)
    }

    /**
     * The address of a chip with its three address jumpers.
     */
    //% blockId=pcf8574_address block="address of %chip with jumpers A2 %a2 A1 %a1 A0 %a0"
    //% weight=95
    export function address(chip: Chip, a2: Jumper, a1: Jumper, a0: Jumper): number {
        return chip + (a2 ? 4 : 0) + (a1 ? 2 : 0) + (a0 ? 1 : 0)
    }

    /**
     * The addresses of the expanders that answer on the I2C bus.
     */
    //% blockId=pcf8574_found block="expanders found"
    //% weight=90
    export function found(): number[] {
        const answering: number[] = []
        for (let a = 0x20; a <= 0x3f; a++) {
            if (!isExpanderAddress(a)) continue
            // MakeCode finds a device by writing to it: write what the chip holds (all high when not set up), so
            // nothing changes on its pins
            let value = 0xff
            for (let n = 1; n <= 8; n++) if (addresses[n] == a) value = latches[n]
            const probe = pins.createBuffer(1)
            probe[0] = value
            if (pins.i2cWriteBuffer(a, probe) == 0) answering.push(a)
        }
        return answering
    }

    /**
     * The micro:bit pin the expander's INT is wired to: the change blocks then read the expander only after INT
     * went low.
     */
    //% blockId=pcf8574_interrupt block="set expander %n INT pin to %pin"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=85
    export function interrupt(n: number, pin: DigitalPin): void {
        expander(n)
        pins.setPull(pin, PinPullMode.PullUp)
        intPins[n] = pin
        levels[n] = -1
    }

    /**
     * A pin as an input (kept high, so it reads what drives it) or an output.
     */
    //% blockId=pcf8574_setMode block="set expander %n pin %pin as %mode"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=80
    export function setMode(n: number, pin: Pin, mode: Mode): void {
        const bit = 1 << pin
        if (mode == Mode.Input) inputs[n] |= bit
        else inputs[n] &= ~bit & 0xff
        write(n, latches[n] | bit)
    }

    /**
     * A pin high or low; writing a pin makes it an output.
     */
    //% blockId=pcf8574_writePin block="set expander %n pin %pin to %level"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=75
    export function writePin(n: number, pin: Pin, level: Level): void {
        const bit = 1 << pin
        inputs[n] &= ~bit & 0xff
        write(n, level ? latches[n] | bit : latches[n] & ~bit)
    }

    //% blockId=pcf8574_togglePin block="toggle expander %n pin %pin"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=70
    export function togglePin(n: number, pin: Pin): void {
        const bit = 1 << pin
        inputs[n] &= ~bit & 0xff
        write(n, latches[n] ^ bit)
    }

    /**
     * A pin's level: 1 high, 0 low.
     */
    //% blockId=pcf8574_readPin block="read expander %n pin %pin"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=65
    export function readPin(n: number, pin: Pin): number {
        return (read(n) >> pin) & 1
    }

    //% blockId=pcf8574_pinReads block="expander %n pin %pin reads %level"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=60
    export function pinReads(n: number, pin: Pin, level: Level): boolean {
        return readPin(n, pin) == level
    }

    /**
     * All 8 pins at once, P0 the lowest bit; pins set as inputs stay high.
     */
    //% blockId=pcf8574_writeAll block="write expander %n all pins %value"
    //% n.min=1 n.max=8 n.defl=1 value.min=0 value.max=255 value.defl=255
    //% weight=50
    export function writeAll(n: number, value: number): void {
        write(n, value & 0xff)
    }

    //% blockId=pcf8574_readAll block="read expander %n all pins"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=45
    export function readAll(n: number): number {
        return read(n)
    }

    /**
     * Run code each time a pin's level changes (checked every 20 ms).
     */
    //% blockId=pcf8574_pinChanges block="when expander %n pin %pin changes"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=40
    export function pinChanges(n: number, pin: Pin, handler: () => void): void {
        control.inBackground(() => {
            while (true) {
                const level = (watched(n) >> pin) & 1
                const before = seen[n * 8 + pin]
                seen[n * 8 + pin] = level
                if (before >= 0 && before != level) handler()
                basic.pause(20)
            }
        })
    }

    /**
     * Run code each time a pin that is high changes level: an input, or an output written high (checked every
     * 20 ms). Pins written low are outputs, and are not watched.
     */
    //% blockId=pcf8574_inputChanges block="when an input of expander %n changes"
    //% n.min=1 n.max=8 n.defl=1
    //% weight=35
    export function inputChanges(n: number, handler: () => void): void {
        control.inBackground(() => {
            while (true) {
                const now = watched(n)
                const mask = latches[n]
                const before = seenAll[n]
                const beforeMask = seenMask[n]
                seenAll[n] = now
                seenMask[n] = mask
                if (before >= 0 && ((now ^ before) & mask & beforeMask) != 0) handler()
                basic.pause(20)
            }
        })
    }
}
