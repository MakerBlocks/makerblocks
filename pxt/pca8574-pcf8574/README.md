# I/O expander: PCF8574, PCA8574 and their A versions

Eight more digital pins over I2C, from a PCF8574 or PCA8574 chip, up to eight expanders numbered 1 to 8. MakeCode
extension for the micro:bit; the MakerBlocks editor has the same blocks in its pack `pxt-pca8574-pcf8574`, where
each expander also chooses its I2C bus.

In MakeCode: **Extensions**, then paste `github:MakerBlocks/makerblocks/pxt/pca8574-pcf8574`.

## The chips

| Chip | Addresses | Supply |
|---|---|---|
| PCF8574, PCF8574T (the "/3" after the name is an ordering code) | 0x20-0x27 | 2.5-6 V |
| PCF8574A, PCF8574AT | 0x38-0x3F | 2.5-6 V |
| PCA8574 | 0x20-0x27 | 1.65-5.5 V |
| PCA8574A, PCA8574AD | 0x38-0x3F | 1.65-5.5 V |

The address is the base plus A2 × 4 + A1 × 2 + A0: on a module with jumpers, "−" is 0 and "+" is 1. The block
**address of [chip] with jumpers A2 [ ] A1 [ ] A0 [ ]** works it out.

The chips have no direction register:

- A pin written **high** is held high by a weak current (about 0.1 mA) and is an **input** at the same time: a
  button from the pin to GND pulls it low.
- A pin written **low** sinks up to 25 mA.
- So an **LED goes from VCC, through a resistor, to the pin**, and lights when the pin is low. An LED from the pin
  to GND barely lights.
- Reading gives the pins' levels, not what was written, so the blocks keep the output byte themselves; a pin set as
  an input stays high whatever is written.
- INT goes low when an input changes and clears when the pins are read. It is optional: the change blocks check
  the pins every 20 ms. Wire INT to a board pin and name it with "set expander INT pin", and they read the
  expander only after INT went low, which leaves the I2C bus quiet.

Modules carry pull-up resistors to their own supply. On a 3.3 V board (micro:bit, ESP32) feed the module 3.3 V, not
5 V, or it pulls SDA and SCL to 5 V.

## Blocks

| Block | Does |
|---|---|
| set up expander (n) at address (a) | before the others: expander n is the chip at address a; all its pins go high |
| address of (chip) with jumpers A2 A1 A0 | the address for the jumpers |
| expanders found | the expander addresses that answer |
| set expander (n) INT pin to (pin) | the board pin INT is wired to (optional, with a pull-up) |
| set expander (n) pin (P0-P7) as (input / output) | input: kept high, reads what drives it |
| set expander (n) pin (p) to (high / low) | makes the pin an output |
| toggle expander (n) pin (p) | |
| read expander (n) pin (p) | 1 or 0 |
| expander (n) pin (p) reads (high / low) | true or false |
| write expander (n) all pins (0-255) / read expander (n) all pins | P0 is the lowest bit |
| when expander (n) pin (p) changes | runs each time the level changes |
| when an input of expander (n) changes | runs each time a pin that is high changes: an input, or an output written high |

A block for an expander that is not set up, or a set-up with an address that is no expander's, stops the program
with error 140 or 141 (MakeCode's panic codes); in the MakerBlocks editor the console says why.

## Credits

Written for MakerBlocks. [rsp-esl/pxt-pcf8574](https://github.com/rsp-esl/pxt-pcf8574) (MIT) was read as a
reference for the addresses; no code is taken from it. The chips' behaviour is from NXP's PCF8574/74A and
PCA8574/74A datasheets.
