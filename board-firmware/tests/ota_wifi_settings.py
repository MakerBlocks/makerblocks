# board: SPOTPEARS3LCD128BOX
# makerblocks_net: wifi.ini (written by the editor, or by hand), the board's name and code, joining and the hotspot;
# makerblocks_ws: the HMAC the editor answers with (RFC 4231's test vector) and the handshake key (RFC 6455's).
import binascii
import json
import network
import makerblocks_net as net
import makerblocks_ws as ws

net.FILE = "wifi.ini"
print("without the file", net.config(), net.is_on("ota_wifi"), net.is_on("ota_bluetooth", True), net.start_ota_network())
net.save(ssid=' My "net" = 1 ', password="# no comment ", ota_wifi="on")
print(open("wifi.ini").read())
net._config = None
print("read back", net.config())
c = net.code()
print("code", len(c), all(ch in "34679ACDEFHJKMNPRTWXY" for ch in c), net.code() == c)
print("name", net.name(), "info", sorted(json.loads(net.info())))
print("Bluetooth name of a board without", repr(net.bluetooth_name()))
net._bluetooth = "BOX128"
said = json.loads(net.info())
print("the future names", said["wifi"], said["name"], said["bluetooth"], said["bluetoothName"], said["code"] == c)
print("hotspot's password", said["hotspot"][1] == "MAKE" + c)
nonce = b"n" * 16
answer = net._hmac(c.encode(), nonce)
print("proves", net._proves(nonce, answer), net._proves(nonce, answer[:16]), net._proves(nonce, answer[:4]), net._proves(nonce, b""),
      net._proves(nonce, bytes(16)))
net._proves(nonce, bytes(16)), net._proves(nonce, bytes(16))
print("five wrong ones", net._refuses(), net._proves(nonce, answer))
net._locked_at -= 61000
print("a minute later", net._refuses(), net._proves(nonce, answer))
net.use_code(False)
print("without a code", repr(net.code()), repr(json.loads(net.info())["code"]), net._proves(nonce, b""), net.hotspot(),
      network.WLAN(1).security)
net.use_code()
print("with one again", net.code() == c)
net.save(code="57646548")
print("8 digits of an earlier firmware", net.code(), net.hotspot()[1])
net.use_code()
print("give way to", len(net.code()))
with open("wifi.ini", "w") as f:
    f.write("[wifi]\n; by hand\nSSID = Home Net\r\npassword=a=b\nota_wifi = Yes\nnonsense\nname=robot\n")
net._config = None
print("by hand", net.config(), net.is_on("ota_wifi"), net.name())
print("at the start", net.start_ota_network(), network.WLAN(0).log[-1], network.hostname())
print("a program's network", net.join("Other", "pw", 1), net.address())
net.leave()
print("left", network.WLAN(0).log[-1])
network.WLAN(0).refuse = True
print("refused", net.join("Third", "pw", 0.1), repr(net.address()))
print("hotspot", net.hotspot()[0], network.WLAN(1).ssid, len(network.WLAN(1).password), network.WLAN(1).security)
net.save(password=None)
print("password" in open("wifi.ini").read())

print("hmac", binascii.hexlify(net._hmac(b"Jefe", b"what do ya want for nothing?")).decode())
print("accept", ws._accept_key(b"dGhlIHNhbXBsZSBub25jZQ=="))
