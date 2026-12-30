# Files and SD cards

The **Files and folders** pack reads, writes and tidies up files. A path starting with `/sd/` is on the SD card, for example
`/sd/songs/first.mp3`; any other one, such as `/log.txt`, is in the board's own memory.

## The card

- **Boards with a slot** (1.28 BOX, ESP32-P4 WIFI6, T-Dongle S3): put the card in.
- **Boards with free pins**: connect a microSD card module and put **set up SD card module** under **when program starts**, or add
  the module in the Wiring tab, which makes the block for you. Most modules need 5 V at VCC.

The card has to be formatted as FAT32. Cards over 32 GB usually come as exFAT, which the board cannot read. **SD card ready?**
says whether it works. Use **finish with the SD card** before you take it out, or the last lines may be lost.

## Looking around

**name of file 1 in folder `/sd/songs`** goes through a folder, together with **number of files in folder**. File names are in
alphabetical order. **files in folder** gives them all at once, for the Arrays pack.

**make folder** also makes the folders it is in. **delete** removes a file, or a folder that is empty. The files the board needs
to work (`main.py`, `boot.py`, the `lib` and `assets` folders) cannot be changed with these blocks, and the file with the Wi-Fi
password cannot be read.

## Reading and writing

For a short text, **text in file**, **write text** and **add line** are all you need. A logbook is one block in a loop: **add line
(temperature) to file `/sd/log.txt`**.

For large files or files that are not text, open the file with a number:

1. **open file #1 … to read**, to write (the old file is gone), or to add at the end.
2. **read 1024 bytes from file #1** gives the next part, and **read next line** the next line of a text, until **at the end of
   file #1?**. **go to byte** jumps.
3. **close file #1**. A file you wrote is only complete once it is closed.
