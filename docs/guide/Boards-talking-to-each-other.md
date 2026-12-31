# Boards talking to each other

The **Board link** pack sends messages from one board to another. A message has a name and a value, for example *speed* and
*50*, and the other board has a block that starts when it arrives. The pack also reads what other devices send over a UART: a
GPS module, a laser distance sensor, a Bluetooth module.

## By radio

No wires and no Wi-Fi network are needed.

1. On both boards put **set up wireless link #1 in group 1** under **when program starts**. Boards in the same group hear
   each other; choose another number when somebody else in the room does the same.
2. On one board: **send message `speed` with `50` on link #1**.
3. On the other: **when message `speed` arrives on link #1**, and use **message value** under it.

- Every ESP32 board can do this, except the ESP32-P4 WIFI6: link that one by wire.
- A board in a Wi-Fi network has to stay on the network's radio channel. The other boards look for it there, so the first
  message can take a second or two. Two boards in two different networks usually do not hear each other.
- **protect link #1 with password** keeps others out: only boards with the same password understand the messages. Somebody
  could still record a message and send it again, so do not open a real door with it.

## By wire

Two boards that are close together can use three wires. This also works where the radio is busy.

| First board | Second board |
|---|---|
| TX pin | RX pin |
| RX pin | TX pin |
| GND | GND |

Put **set up link #1 TX … RX …** on both boards with the pins you chose, then send and receive as above. TX goes to RX on
both sides. Only link boards whose pins work with 3.3 V.

The watches, the AI Dog and the 1.43 AMOLED have no free pins for this; they link by radio.

## Was the message received?

A message is sent again until the other board confirms it, for a bit more than half a second. **other board connected on link
#1?** tells whether the other board was heard in the last three seconds. A message is a name with a text or a number, a
little under 1,000 letters by wire and 200 by radio.

## Reading other devices

Open the device's UART with **enable UART** (UART blocks), then:

- **when a line starting with `$GPRMC` arrives on UART #1** starts for a line of text, and **rest of the line** is what
  follows. **part 3 of … split at `,`** takes one piece out of it.
- **packets on UART #1 start with bytes `0xAA 0x55` and have 8 bytes** describes packets made of numbers. **when a packet
  arrives on UART #1** starts for each, and **number at byte 3 of the packet as …** reads a number out of it. The device's
  data sheet shows how its packets look.
