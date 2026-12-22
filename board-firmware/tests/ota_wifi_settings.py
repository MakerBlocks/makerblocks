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
print("code", len(c), c.isdigit(), net.code() == c)
print("name", net.name(), "info", sorted(json.loads(net.info())))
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
print("hotspot", net.hotspot()[0], network.WLAN(1).ssid, len(network.WLAN(1).password))
net.save(password=None)
print("password" in open("wifi.ini").read())

print("hmac", binascii.hexlify(ws.hmac(b"Jefe", b"what do ya want for nothing?")).decode())
print("accept", ws._accept_key(b"dGhlIHNhbXBsZSBub25jZQ=="))
