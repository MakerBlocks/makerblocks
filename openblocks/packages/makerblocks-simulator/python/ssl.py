# The simulator's `ssl`: the browser does the secret part (socket.py).
CERT_NONE = 0
CERT_REQUIRED = 2
PROTOCOL_TLS_CLIENT = 0


class SSLContext:
    def __init__(self, protocol=PROTOCOL_TLS_CLIENT):
        self.verify_mode = CERT_REQUIRED

    def load_verify_locations(self, cadata=None, cafile=None):
        pass

    def wrap_socket(self, sock, server_side=False, do_handshake_on_connect=True, server_hostname=None, client_id=None):
        sock._secret = True
        return sock


def wrap_socket(sock, **kwargs):
    return SSLContext().wrap_socket(sock)
