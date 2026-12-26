# info suite (ESP32): a socket's callback (setsockopt(SOL_SOCKET, 20, f), what the editor's Wi-Fi connection listens
# with) is called while the program loops without a pause, and as before while it sleeps. The board sends the datagrams
# to itself: no network is needed.
import socket, time
import network  # starts the TCP/IP stack


def R(k, v):
    print("RESULT", k, repr(v))


calls = []


def heard(s):
    s.recvfrom(16)
    calls.append(time.ticks_ms())


def spin(ms, sleep):
    """Send a datagram, loop for ms, and tell after how many ms the callback was called (None: not at all) and how
    many rounds the loop made."""
    calls.clear()
    out.sendto(b"x", there)
    t = time.ticks_ms()
    n = 0
    while time.ticks_diff(time.ticks_ms(), t) < ms:
        n += 1
        if sleep:
            time.sleep_ms(1)
    return (time.ticks_diff(calls[0], t) if calls else None), n


there = socket.getaddrinfo("127.0.0.1", 18266)[0][-1]
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(there)
out = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    without = spin(1000, False)[1]
    s.recvfrom(16)
    s.setsockopt(socket.SOL_SOCKET, 20, heard)
    R("sleeping", spin(500, True)[0])
    at, rounds = spin(1000, False)
    R("busy", at)
    R("loop_kept_percent", 100 * rounds // without)
    s.setsockopt(socket.SOL_SOCKET, 20, None)
    R("switched_off", spin(500, False)[0])
finally:
    s.close()
    out.close()
print("DONE")
