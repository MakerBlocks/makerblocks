# Programming without the cable

Most boards can take programs over Wi-Fi, and the ESP32-S3 and ESP32-P4 boards over Bluetooth too. The cable is needed
once, to set it up.

| Board | Programs over Wi-Fi | Programs over Bluetooth | New firmware without the cable |
|---|---|---|---|
| S3-1.28 LCD BOX, S3-1.43 AMOLED, S3 AI Dog | yes | yes | yes |
| ESP32-C3 SuperMini with the *Wireless updates* firmware | yes | no | yes, over Wi-Fi |
| C3-1.44 MiniTV | yes | no | yes, over Wi-Fi |
| ESP32-C3 SuperMini with the *Standard* firmware | yes | no | no |
| ESP32 DevKit (ESP32-WROOM-32E) | yes | no | no |
| Freenove ESP32 WROOM | yes | no | no |
| ESP32-P4 WIFI6 | yes | yes, once it is switched on | no |
| BBC micro:bit | no | no | no |

The board needs firmware with API 1.10 or newer. Install it once over USB. On the C3-1.44 MiniTV this first install erases
the files on the board, your program included, because they move to a much larger place (8 MB instead of 1 MB). Upload your
program again afterwards. The editor says so before it installs.

## Over Wi-Fi

1. Connect the board with the USB cable and open **Settings > Board settings >
   General settings**.
2. Set **Programming over Wi-Fi** to **On**, choose your network under **Wi-Fi SSID** and fill in **Wi-Fi Password**. The
   list shows the networks the board itself sees, so only those it can use (2.4 GHz). A padlock means that the network
   needs a password; a crossed-out symbol means that the board does not find it. For a network that hides its name choose
   **Type the name...**: capital and small letters matter. Under **Where to find this board** the dialog shows the
   address the board will have, such as `makerblocks-1a2b.local`.
3. Click **Test Wi-Fi** under the password. The board joins the network at once, and the editor then looks for it there.
   It tells you what is wrong: the password, a network the board does not find, or a computer that does not reach the
   board. When it works, the board keeps the network and joins it at every start. (You can also click **Save to board**
   without a test.)
4. From now on: click the board's name in the menu bar, then **Wi-Fi**, choose the board in the list, and upload as
   usual.

You can do the same right after installing the firmware: the last screen shows everything about the board (its name on the
network, its Bluetooth name, its code) and has a **Test Wi-Fi** button, which asks for your network if it knows none.

Good to know:

- While the list of networks is open, the board looks again every 5 seconds. Its program stops for that and starts again
  when you close the General settings.
- You can change the network only with the USB cable or over Bluetooth, not while you are connected over that network.
- The network name and password stay in your browser, which fills them in for your next board, and in the file `wifi.ini`
  on the board. They are never saved in a project. Anyone who has the board can read them there.
- Chrome may ask whether the page may reach devices on your local network. Allow it.
- A web page cannot search your network, so the editor lists only the boards this browser has met: it keeps the name of
  every board whose firmware it installed or that it connected by USB. *Wi-Fi off* beside a name means that programming
  over Wi-Fi was off when the board was last connected. On another computer, choose **Provide my own name...** at the end
  of the list and type the board's name or address. If the board needs its access code, the editor asks for it then and
  remembers it (see *Finding a board, and its code*).
- The computer and the board must be on the same network. Many guest and school networks keep devices apart; use the
  board's own hotspot there (see update mode).

## Over Bluetooth

On the S3 boards this is on already; on the ESP32-P4 board set **Programming over Bluetooth** to **On** in the General
settings first. Click the board's name in the menu bar, then **Bluetooth**, and choose
`MakerBlocks-...` in the browser's list. Programs take a few seconds,
new firmware several minutes; Wi-Fi is much faster. You can turn it off in the General settings, and try it there with
**Test Bluetooth** while the cable stays connected. A computer the board has not met yet is asked for the board's code.

## Settings the board keeps

Programming over Wi-Fi, over Bluetooth and the code are settings of the board itself, not of your project. The General
settings show what the connected board has. After a change the button at the foot says **Save to board**: the board gets
the change at once and restarts with its program. Your other boards stay as they are, and an upload does not change these
settings. Without a connected board you can only fill in the network, for later.

If you switch off what you are connected by, the connection ends once it is saved; the dialog says so before.

## Finding a board, and its code

You do not need a screen on the board for this. While it is connected, by cable or without, the editor shows:

- under **Settings > Board settings > Board information**, at the top: your Wi-Fi network with the board's name and IP
  address on it, its Bluetooth name, and its code;
- under **Settings > Board settings > General settings**, in **Where to find this board**: the same for the settings
  you are choosing, before you save them, and the Wi-Fi network the board makes itself in update mode, with its password.

The **code** is six letters and digits, such as `K7MR4X`. It keeps others from programming your board. Letters and digits
that look alike (0 and O, 1 and I, 5 and S) are not used, and capitals do not matter when you type it. The browser learns
the code when the board is connected by USB, so you type it only on another computer.

With **Code for programming without the cable** in the General settings you choose:

- **Ask for a code:** the board makes up a code. **Make a new code** below it replaces the code, for example the 8 digits
  of an earlier firmware by a short one, or a code too many people know. This browser learns the new one; other computers
  ask for it once.
- **No code:** handy in a closed room, but anyone on the same network or near the board can then program it. In update
  mode its own Wi-Fi network has no password either.

The short code, the code over Bluetooth and the choice need firmware with API 1.11 or newer. With earlier firmware the
code is 8 digits, for Wi-Fi only.

## Update mode (emergency recovery mode)

When a program keeps the board from answering, start it in update mode. The program does not run, and the board waits for
the editor over Wi-Fi and, on the S3 and P4 boards, Bluetooth.

- **Let the board start, then hold BOOT for 3 seconds**, within the first 6 seconds. (Holding BOOT *while* the board
  starts is something else: the chip's own USB recovery.)
- Or switch the board off and on three times quickly. A program that keeps crashing gets there by itself.

If the board finds no known network, it opens its own: `MakerBlocks-XXXX`. The password is `MAKE` followed by the board's
code, for example `MAKEK7MR4X` (with earlier firmware, the 8 digits alone). Join it with your computer and connect to the
address `192.168.4.1`. On boards with a screen, the screen shows the name, the password, the address and the code; for the
others, note them down from the General settings beforehand.

Update mode ends when the board restarts, or after 5 minutes without an editor. In update mode, holding BOOT for
10 seconds deletes the program from the board.

## Boards with two firmware versions

The ESP32-C3 SuperMini has 4 MB of memory, too little for everything. You choose what it is for:

- **Wireless updates:** new firmware goes over Wi-Fi too, and a firmware that does not start is replaced by the one before.
  There is little room for files (320 KB), and no LVGL, the library for screens.
- **Standard:** 960 KB for files, and LVGL for a screen you wire to the board. New firmware needs the USB cable.

The board tells the editor which one it has when you connect. Extensions that need something it lacks are marked ✗, and
the editor does not upload them.

To change it, connect the board **with the USB cable** and open **Settings > Board settings > Firmware**
(or click **Change firmware version** in the General settings). This erases the files on the board, so upload your
program again afterwards. It does not work over Wi-Fi or Bluetooth: there may be no space for the other firmware, and it
divides the memory differently.

## Blocks that use Wi-Fi or Bluetooth

A program may use Wi-Fi and Bluetooth itself. The editor puts a warning on a block when it would take the connection away:

- **join Wi-Fi** with another network than the one in the General settings: the board leaves the network the editor uses.
- **ESP-NOW wireless** blocks: they then use the channel of your Wi-Fi network, so the other board must be on it too.
- On the **C3 boards**, Bluetooth messages: these boards have memory for Wi-Fi or for Bluetooth, not for both. The board
  restarts without Wi-Fi, and you need the cable or update mode to program it again.
