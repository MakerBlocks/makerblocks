# The console while no editor is connected over Wi-Fi: its last lines are kept, once, for the editor that connects.
import sys

sys.path.insert(0, "../modules-common")
sys.path.insert(0, "fakes")
import makerblocks_ws

k = makerblocks_ws.Kept(16)
print(k._take())
print(k.write(b"hello "), k.write(b"you"), k._take(), k._take())
k.write(b"0123456789")
k.write(b"abcdef")
print("exactly full", k._take())
k.write(b"0123456789")
k.write(b"abcdefghij")
print("wrapped", k._take())
k.write(b"a text much longer than what is kept")
print("longer than the buffer", k._take())
print("nothing to read", k.readinto(bytearray(4)), k.ioctl(3, 5))
