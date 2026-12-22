# Programming without the cable

Most boards can take programs over Wi-Fi, and the ESP32-S3 boards over Bluetooth too. The cable is needed once, to set
it up.

| Board | Programs over Wi-Fi | Programs over Bluetooth | New firmware without the cable |
|---|---|---|---|
| S3-1.28 LCD BOX, S3-1.43 AMOLED, S3 AI Dog | yes | yes | yes |
| ESP32-C3 SuperMini with the *Wireless updates* firmware | yes | no | yes, over Wi-Fi |
| C3-1.44 MiniTV | yes | no | yes, over Wi-Fi |
| ESP32-C3 SuperMini with the *Standard* firmware | yes | no | no |
| ESP32-P4 WIFI6, BBC micro:bit | no | no | no |

The board needs firmware with API 1.10 or newer. Install it once over USB. On the C3-1.44 MiniTV this first install erases
the files on the board, your program included, because they move to a much larger place (8 MB instead of 1 MB). Upload your
program again afterwards. The editor says so before it installs.

## Over Wi-Fi

1. Select your board and open **Settings > Board settings**.
2. Set **Programming over Wi-Fi** to **On** and type your network's name and password. Only 2.4 GHz networks work.
3. Connect the USB cable and upload a program. The board stores the network and joins it from then on.
4. Connect the board once more over USB, so the editor learns its name and code.
5. From now on: **Connect > Wi-Fi**, choose the board, and upload as usual.

Good to know:

- The network name and password stay in your browser and in the file `wifi.ini` on the board. They are never saved in a
  project. Anyone who has the board can read them there.
- Chrome may ask whether the page may reach devices on your local network. Allow it.
- A web page cannot search your network, so the editor lists only boards it has met. For another board, type its
  address and the 8-digit code its screen shows in update mode.
- The computer and the board must be on the same network. Many guest and school networks keep devices apart; use the
  board's own hotspot there (see update mode).

## Over Bluetooth

On the S3 boards this is on already: **Connect > Bluetooth**, then choose `MakerBlocks-...`. Programs take a few seconds,
new firmware several minutes; Wi-Fi is much faster. You can turn it off in the Board settings.

## Update mode

When a program keeps the board from answering, start it in update mode. The program does not run, and the board waits for
the editor over Wi-Fi and, on the S3 boards, Bluetooth.

- **Let the board start, then hold BOOT for 3 seconds**, within the first 6 seconds. (Holding BOOT *while* the board
  starts is something else: the chip's own USB recovery.)
- Or switch the board off and on three times quickly. A program that keeps crashing gets there by itself.

If the board finds no known network, it opens its own: `MakerBlocks-XXXX`, with the board's code as the password. Join it
with your computer and connect to the address `192.168.4.1`. On boards with a screen, the screen shows the name, the
address and the code.

Update mode ends when the board restarts, or after 5 minutes without an editor. In update mode, holding BOOT for
10 seconds deletes the program from the board.

## Boards with two firmware versions

The ESP32-C3 SuperMini has 4 MB of memory, too little for everything. You choose what it is for:

- **Wireless updates:** new firmware goes over Wi-Fi too, and a firmware that does not start is replaced by the one before.
  There is little room for files (320 KB), and no LVGL, the library for screens.
- **Standard:** 960 KB for files, and LVGL for a screen you wire to the board. New firmware needs the USB cable.

The board tells the editor which one it has when you connect. Extensions that need something it lacks are marked ✗, and
the editor does not upload them.

To change it, connect the board **with the USB cable** and click the **Firmware** button above the blocks (or **Change
firmware version** in the board's information or the Board settings). This erases the files on the board, so upload your
program again afterwards. It does not work over Wi-Fi or Bluetooth: there may be no space for the other firmware, and it
divides the memory differently.

## Blocks that use Wi-Fi or Bluetooth

A program may use Wi-Fi and Bluetooth itself. The editor puts a warning on a block when it would take the connection away:

- **join Wi-Fi** with another network than the one in the Board settings: the board leaves the network the editor uses.
- **ESP-NOW wireless** blocks: they then use the channel of your Wi-Fi network, so the other board must be on it too.
- On the **C3 boards**, Bluetooth messages: these boards have memory for Wi-Fi or for Bluetooth, not for both. The board
  restarts without Wi-Fi, and you need the cable or update mode to program it again.
