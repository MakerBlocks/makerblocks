/**
 * A ScratchLinkSocket implementation for the 'WSERIALPORT' socket type.
 *
 * Instead of talking to a Scratch Link daemon over a WebSocket, this socket drives a MicroPython board
 * through `@makerblocks/device-link` and emulates the JSON-RPC protocol that `io/serialport.js` expects:
 *
 * - requests: discover, connect, read, write, upload, uploadFirmware, abortUpload, updateBaudrate
 * - file manager / asset store requests (goal 5 and 6): fsList, fsStat, fsRead, fsWrite, fsRemove, fsMkdir,
 *   fsRename, fsStatvfs, assetList, assetPut, assetRemove, factoryReset, readMainPy
 * - the live peripheral probe (TODO 41): probe
 * - notifications: didDiscoverPeripheral, onMessage, uploadStdout, uploadStage, uploadBytes, uploadError,
 *   uploadWarning, uploadSuccess, setUploadAbortEnabled, firmwareUpdateRequired, boardCompatibility, peripheralUnplug,
 *   fsProgress
 *
 * Connect policy (docs/design-packs-and-capabilities.md section 3): `discover` probes the board
 * (`makerblocks_board.info()`), fetches `makerblocks_board.api()` and classifies the result against the board
 * manifest's firmware descriptor (`devices/board-compatibility.js`) into `boardCompatibility`. A board that
 * answers no REPL is still reported (as "no firmware") so the user can reflash it from the editor.
 * `upload` takes `config.drivers` (`[{path, text}]`): the pack driver modules the program imports, written to
 * `/lib/` before `main.py` unless the board already has the same content.
 *
 * Program uploads and file / asset operations share one queue so they never interleave on the REPL; a
 * firmware flash owns the port outright, so file requests are rejected while one runs.
 *
 * device-link owns the Web Serial port (`SerialSession`), drives the raw REPL (`Repl`), identifies the
 * board (`probe`), uploads programs through raw-paste mode (`uploadProgram`) and flashes firmware with
 * esptool-js (`flash`). It also picks the transport: the browser's native `navigator.serial`, the WebUSB
 * polyfill (Android) or `@makerblocks/web-serial-ble` (Web Bluetooth to the MakerBlocks bridge); a
 * `?transport=ble|usb|serial` query parameter or `localStorage['makerblocks.transport']` overrides it.
 *
 * Console output is forwarded as raw chunks (base64) as the board sends them, so a REPL prompt without a
 * newline (`>>> `) reaches the hardware console; the GUI concatenates the chunks.
 *
 * `@makerblocks/device-link` is required lazily so this module loads in Node for the unit tests, which inject
 * a `FakeSerialPort` through `setPortProviderForTests`; device-link loads esptool-js on demand (an async chunk).
 */
const Buffer = require('buffer').Buffer;
const log = require('./log');
const {fetcherForFiles, flashFailure} = require('../devices/firmware-files');
const {compileDrivers, compileTarget} = require('../devices/compiled-modules');

const FIRMWARE_FLASH_BAUDRATE = 921600;
/** A bus scan with id reads and a OneWire search on a few pins takes well under a second; allow for slow boards. */
const PROBE_TIMEOUT_MS = 15000;
/**
 * Deadline for each exchange while identifying the board at connect time. A MicroPython REPL answers within a
 * fraction of a second; a board still printing something else after this long (a vendor firmware's log, a boot
 * loop, an empty flash) is not one and is reported as "no firmware" with the Reflash offer instead of spinning
 * through the REPL's 10 s deadline on every recovery attempt (seen 2026-09-11 with the AMOLED's factory image).
 */
const IDENTIFY_TIMEOUT_MS = 2500;

/**
 * The asset store directory: its own LittleFS partition mounted there on the S3 boards, a plain directory on
 * the C3's single filesystem. The index is `<ASSET_ROOT>/index.json` (see device-link's `AssetStore`).
 */
const ASSET_ROOT = '/assets';
const MAIN_PY = '/main.py';
/**
 * The `kind` of an `uploadError` notification by the error's name, for the dialog to say the cause: the size check
 * after sending failed, a native module needs a newer firmware, or a pack driver cannot go to this board as it is
 * (a fetched package on a board without folders: docs/design-driver-import-microbit.md). Anything else is `other`.
 */
const UPLOAD_ERROR_KINDS = {UploadCheckError: 'check', UploadFirmwareError: 'firmware', UploadDriverError: 'driver'};

/**
 * An error that stops the upload because of a pack driver (`kind: 'driver'`).
 * @param {string} message - what is wrong and what to do
 * @returns {Error} the error, named `UploadDriverError`
 */
const driverError = message => {
    const error = new Error(message);
    error.name = 'UploadDriverError';
    return error;
};

/**
 * Only one peripheral can be reached through a Web Serial port, so it always gets this id.
 */
const DISCOVERED_PERIPHERAL_ID = 1;

// How long to wait for a board that reset to come back on USB before calling it gone.
const PORT_REACQUIRE_TIMEOUT_MS = 5000;
// After a firmware flash the board also boots the new image, so give it longer.
const POST_FLASH_REACQUIRE_TIMEOUT_MS = 15000;
/** How often a board restarted by its DAPLink interface is asked for its REPL, and the pause between two tries. */
const DAPLINK_BOOT_ATTEMPTS = 4;
const DAPLINK_BOOT_PAUSE_MS = 500;
/**
 * How often a board that was just flashed over USB is asked again while it says it has no board API, and the pause
 * between two tries: one that is asked while it is still starting says so too.
 */
const FLASHED_BOOT_ATTEMPTS = 4;
const FLASHED_BOOT_PAUSE_MS = 500;
// How long a board needs after a reset before its REPL answers, and how many times to try.

/**
 * @param {number} ms - how long to wait.
 * @returns {Promise} resolves after `ms`.
 */

let deviceLinkModule = null;

/**
 * @returns {object} the `@makerblocks/device-link` module, loaded on first use.
 */
const deviceLink = () => {
    if (!deviceLinkModule) {
        deviceLinkModule = require('@makerblocks/device-link');
    }
    return deviceLinkModule;
};

/**
 * One line naming the transport and the port for the hardware console, so a failing connection says what
 * it was talking to (Web Serial vs the WebUSB / BLE polyfills, USB vendor:product, a Bluetooth bridge).
 * @param {SerialPort} port - the port just opened.
 * @param {object} connection - device-link `describeConnection(port)`.
 * @returns {string} e.g. `serial, USB 303a:1001` or `ble, direct MakerBlocks-BOX-3F2A`.
 */
const describePort = (port, connection) => {
    const {transport, bluetooth} = connection;
    let info = {};
    try {
        info = (port && port.getInfo && port.getInfo()) || {};
    } catch (e) {
        info = {};
    }
    const hex = n => (typeof n === 'number' ? n.toString(16).padStart(4, '0') : null);
    const usb = hex(info.usbVendorId) && hex(info.usbProductId) ?
        `USB ${hex(info.usbVendorId)}:${hex(info.usbProductId)}` :
        null;
    const ble = bluetooth ? [bluetooth.via, bluetooth.name].filter(x => x).join(' ') : null;
    return [transport, usb, ble].filter(x => x).join(', ');
};

/**
 * Test hook: a function returning (a promise of) the `SerialPort` to use instead of asking the user.
 * @type {?function(): Promise<SerialPort>}
 */
let portProvider = null;
/** Tests replace the browser's WebUSB and dapjs with device-link's `fakeDaplink()`. */
let daplinkForTests = null;
/**
 * The port the last session opened (any socket): "Try again" after a flash reuses it instead of asking Chrome
 * for a port again (docs/design-connect-flow.md decision 21).
 */
let lastPort = null;
let portReacquirer = null;
/**
 * One console line per recovery step (device-link `RecoveryEvent`).
 * @param {object} event - the event.
 * @returns {string} what to print after `[link] `.
 */
const describeRecovery = event => {
    switch (event.kind) {
    case 'diagnosis':
        return {
            'silent': `the board did not answer (${event.detail})`,
            'desync': `the board answered out of step (${event.detail})`,
            'port-gone': `the board went away (${event.detail})`,
            'unreadable-port': `this browser cannot read the port (${event.detail})`,
            'busy': 'the board is busy',
            'board-error': `the board reported an error (${event.detail})`,
            'rom-download': 'the board is in its ROM download mode (BOOT0 held at reset)'
        }[event.diagnosis] || `${event.diagnosis}: ${event.detail}`;
    case 'strategy':
        return {
            'resync': 'interrupting the board and re-syncing',
            'reset-pulse': 'resetting it and retrying',
            'reacquire': 'waiting for the board to come back on USB',
            'user-action': 'this board needs a replug or a press of RESET'
        }[event.id] || event.id;
    case 'strategy-failed':
        return `${event.id} failed: ${event.detail}`;
    case 'capability':
        return event.detail;
    case 'retry':
        return `trying again (attempt ${event.attempt + 1})`;
    case 'gave-up':
        return `giving up: ${event.reason}`;
    default:
        return JSON.stringify(event);
    }
};

/** Test hook: options for the `Repl` (a short timeout so a dead board fails fast under tap). */
let replOptions = {};
// Recovery options (device-link `RecoveryOptions` plus `sleep`) for tests, which cannot wait 1.5 s per attempt.
let recoveryOptions = {};
// The previous socket's release of the port. The transport (`io/serialport.js`) makes a new socket for every
// scan, and a scan cancelled by closing the dialog may still be winding down on the port when the next one starts:
// the next open waits for it instead of failing with "The port is already open" (docs/design-board-recovery.md,
// decision 16).
let portRelease = Promise.resolve();

/** How long a board gets to join a network in a test of it, and the whole test. */
const WIFI_JOIN_MS = 20000;
const WIFI_TEST_TIMEOUT_MS = 35000;

/** How long a board gets to say that it restarts with its new settings. */
const SETTINGS_RESTART_MS = 5000;

/**
 * How the board is reached without its cable. Firmware before API 1.11 does not say its Bluetooth name: the running
 * link does. Whether the board asks for its code can be chosen from API 1.11 on (`codeAsked`); earlier firmware always
 * asks over Wi-Fi, and says no code while that is off.
 */
const BOARD_LINK_QUERY = `import json, sys, makerblocks_net
_l = json.loads(makerblocks_net.info())
if "bluetoothName" not in _l:
    _b = sys.modules.get("ble_serial")
    _b = _b and _b.serial()
    _l["bluetoothName"] = _b.name if _b else ""
if hasattr(makerblocks_net, "use_code"):
    _l["codeAsked"] = bool(_l["code"])
print(json.dumps(_l))`;

/**
 * Join a network and say how it went, as JSON: `{result, address, detail}`. It is kept in wifi.ini, for programming
 * over Wi-Fi, only when the board got on it; otherwise the board goes back to the network it had. `password` None: the
 * one in wifi.ini. The number of tries is limited meanwhile, as `status()` says why the board was refused only after
 * the last one; it cannot be changed while the board is trying.
 */
const WIFI_TEST = `def _wifi_test(ssid, password):
    import time
    import makerblocks_net as net
    known = net.config()
    if password is None:
        password = known.get("password", "") if known.get("ssid") == ssid else ""
    try:
        sta = net.station(False)
    except RuntimeError as e:
        return {"result": "busy", "detail": str(e)}
    def wait(ms, done):
        end = time.ticks_add(time.ticks_ms(), ms)
        while not done() and time.ticks_diff(end, time.ticks_ms()) > 0:
            time.sleep_ms(100)
        return done()
    def stop():
        try:
            sta.disconnect()
        except OSError:
            pass
        time.sleep_ms(300)
        wait(3000, lambda: not sta.isconnected())
    stop()
    before = sta.config("reconnects")
    sta.config(reconnects=2)
    refused = [0, 0]
    def settled():
        s = sta.status()
        if sta.isconnected():
            return True
        if not 0 < s < 256:
            refused[0] = 0
        elif s != refused[0]:
            refused[:] = s, time.ticks_ms()
        # these are said after each try, the others only after the last one
        again = s in (201, 202, 210, 211, 212)
        return refused[0] and (not again or time.ticks_diff(time.ticks_ms(), refused[1]) > 5000)
    net.begin(ssid, password, False)
    wait(${WIFI_JOIN_MS}, settled)
    joined = sta.isconnected()
    status = sta.status()
    if not joined:
        stop()
    sta.config(reconnects=before)
    if joined:
        net.save(ssid=ssid, password=password, ota_wifi="on")
        import makerblocks_ws
        makerblocks_ws.start()
        return {"result": "joined", "address": net.address()}
    net.leave()
    if status in (201, 212):
        return {"result": "notFound"}
    if status in (2, 15, 202, 204, 210, 211):
        return {"result": "password"}
    return {"result": "noAnswer", "detail": str(status)}
`;

/**
 * The Wi-Fi networks the board sees, as JSON: `{result, networks: [[name in hex, signal in dBm, security]], detail}`.
 */
const WIFI_SCAN = `def _wifi_scan():
    import time
    import makerblocks_net as net
    try:
        sta = net.station(False)
    except RuntimeError as e:
        return {"result": "busy", "detail": str(e)}
    if not sta.isconnected():
        # while it tries to join a network the board refuses to look for others
        try:
            sta.disconnect()
        except OSError:
            pass
        time.sleep_ms(100)
    return {"result": "found", "networks": [[bytes(n[0]).hex(), n[3], n[4]] for n in sta.scan()]}
`;
const WIFI_SCAN_TIMEOUT_MS = 15000;

/** The kinds of security (`wifi_auth_mode_t`) of a network that asks for no password: none, and Enhanced Open. */
const NO_PASSWORD = [0, 9];

/**
 * Whether the chip has to restart, not only Python: on a board with memory for one radio, Wi-Fi keeps its memory
 * through a soft reset, and a program that uses Bluetooth would stop the chip. With programming over Wi-Fi on, the
 * firmware sees to that itself. Such a restart is not one of the quick ones that lead to update mode.
 */
const NEEDS_RESTART = `try:
    import makerblocks_net as _n
    _r = _n._one_radio and not _n.is_on("ota_wifi")
    if _r:
        import makerblocks_settings
        makerblocks_settings.reset("quick-starts")
except (ImportError, AttributeError):
    _r = False
print(bool(_r))`;

/**
 * @returns {Error} what a cancelled scan ends with: an `AbortError`, as `AbortSignal.reason` would be.
 */
const scanCancelled = () => (typeof DOMException === 'function' ?
    new DOMException('The scan was cancelled', 'AbortError') :
    Object.assign(new Error('The scan was cancelled'), {name: 'AbortError'}));

class WebSerialLinkSocket {
    constructor (type) {
        this._type = type;
        this._onOpen = null;
        this._onClose = null;
        this._onError = null;
        this._handleMessage = null;

        this._session = null;
        this._repl = null;
        this._files = null;
        this._openPromise = null;
        this._closed = false;
        this._firmware = null;
        // `toLinkDescriptor` of the selected board: how a board on stock MicroPython is identified (`identity`)
        // and whether its filesystem is flat (`filesystem`); null for the SpotPear boards.
        this._link = null;
        // device-link `Capabilities`: what this board declares it can do to recover and what the connection can
        // actually perform; built at the first scan, kept while the board stays the same.
        this._capabilities = null;
        this._compatibility = null;
        /**
         * device-link `MpyFormat`: the compiled modules the board loads and its MicroPython version (null: it loads
         * none); undefined until asked, again after each identification and each new REPL session.
         */
        this._mpyFormat = void 0;
        /** How the open port reaches the board (device-link `describeConnection`); null before a port is open. */
        this._connection = null;
        this._uploadAbort = null;
        // Uploads and file operations run one at a time, in request order.
        this._queue = Promise.resolve();
        this._flashing = false;
        // The identification in flight (`_discover`) and its cancellation: `close()` and a second scan abort it
        // (decisions 14-16).
        this._scan = null;
        this._scanAbort = null;
        // `open()` in flight (the port chooser may be up); set by `close()`: a port granted after it is left alone.
        this._opening = false;
        this._closeRequested = false;

        this._requestHandlers = {
            discover: this._discover,
            connect: this._connect,
            read: this._read,
            write: this._write,
            upload: this._upload,
            uploadFirmware: this._uploadFirmware,
            abortUpload: this._abortUpload,
            updateBaudrate: this._updateBaudrate,
            // File manager and asset store
            fsList: this._fsList,
            fsStat: this._fsStat,
            fsRead: this._fsRead,
            fsWrite: this._fsWrite,
            fsRemove: this._fsRemove,
            fsMkdir: this._fsMkdir,
            fsRename: this._fsRename,
            fsStatvfs: this._fsStatvfs,
            assetList: this._assetList,
            assetPut: this._assetPut,
            assetRemove: this._assetRemove,
            factoryReset: this._factoryReset,
            readMainPy: this._readMainPy,
            // Live peripheral probe (TODO 41)
            probe: this._probe,
            testWifi: this._testWifi,
            scanWifi: this._scanWifi,
            resumeProgram: this._resumeProgram,
            storeSettings: this._storeSettings
        };
    }

    /**
     * Replace the port chooser (the transport's `requestPort()`) for tests.
     * @param {?function({transport: ?string}): Promise<SerialPort>} fn - returns the port to use, given the transport
     * the person chose; null restores the default.
     */
    static setPortProviderForTests (fn) {
        portProvider = fn;
    }

    /**
     * Replace the board's USB interface (WebUSB and dapjs) for tests.
     * @param {?{usb: object, dapjs: object}} fake - device-link's `fakeDaplink()`; null restores the browser's.
     */
    static setDaplinkForTests (fake) {
        daplinkForTests = fake;
    }

    /**
     * Replace how a port is re-acquired after the board reset (device-link's `waitForPort`) for tests.
     * @param {?function(?SerialPort, object): Promise<?SerialPort>} fn - returns the port to reconnect on;
     * null restores the default.
     */
    static setPortReacquirerForTests (fn) {
        portReacquirer = fn;
    }

    /**
     * Replace the REPL options (`timeoutMs`, `clock`) for tests.
     * @param {object} options - device-link `ReplOptions`; an empty object restores the defaults.
     */
    static setReplOptionsForTests (options) {
        replOptions = options || {};
    }

    /**
     * Replace the recovery budget (`silenceMs`, `totalMs`, `maxActions`) and the waiter (`sleep`) for tests.
     * @param {object} options - device-link `RecoveryOptions` plus `sleep`; an empty object restores the defaults.
     */
    static setRecoveryOptionsForTests (options) {
        recoveryOptions = options || {};
    }

    /**
     * Replace `@makerblocks/device-link` for tests (a stub `flash`, ...).
     * @param {?object} module - the stand-in; null loads the real module again on next use.
     */
    static setDeviceLinkForTests (module) {
        deviceLinkModule = module;
    }

    /**
     * Open the socket: ask for a port and open a session on it.
     * @param {object} [options] - `reusePort`: take the port the last session used when it is still granted and
     * present, matched by its USB ids after a reset, and ask Chrome only when it is gone (decision 21);
     * `transport`: `serial`, `usb`, `ble` or `wifi`, the way the person chose to connect (null: the browser decides);
     * `wifi`: the board on the network; `bluetooth`: `{codes, code}`, the codes of the boards the editor knows by
     * their Bluetooth names, and one typed for the board that asked for it last.
     */
    open (options = {}) {
        if (!(this._onOpen && this._onClose && this._onError && this._handleMessage)) {
            throw new Error('Must set open, close, message and error handlers before calling open on the socket');
        }
        if (this._type !== 'WSERIALPORT') {
            throw new Error(`Unknown WebSerial socket type: ${this._type}`);
        }

        this._opening = true;
        this._openPromise = this._openSession(options)
            .finally(() => {
                this._opening = false;
            })
            .catch(error => {
                if (error && error.name === 'WifiConnectError') this._notify('wifiFailed', {reason: error.reason});
                if (error && error.name === 'BluetoothCodeError') {
                    this._notify('bluetoothCode', {reason: error.reason, name: error.deviceName || null});
                }
                this._onError(error);
                throw error;
            });
        // The failure has been reported through the error handler; don't surface it as unhandled too.
        this._openPromise.catch(() => {});
    }

    /**
     * Close the link: cancel the identification in flight, then close the session once that scan and any open in
     * flight have settled, so no recovery rung reopens the port behind the closed dialog (decision 15). The next
     * socket's open waits for this.
     * @returns {Promise} resolves once the port is released.
     */
    close () {
        this._closeRequested = true;
        if (this._scanAbort) this._scanAbort.abort(scanCancelled());
        const scan = this._scan;
        const opening = this._openPromise;
        const released = (async () => {
            if (scan) await scan.catch(() => {});
            if (opening) await opening.catch(() => {});
            if (this._session) await this._session.close();
        })().catch(error => log.warn(`WebSerialLinkSocket: close failed: ${error.message}`));
        portRelease = released;
        return released;
    }

    /**
     * @returns {boolean} whether the link is in use: the port open, being opened, or a scan in flight. The
     * transport closes a socket only while it is open, and a scan or a pending chooser must be closable.
     */
    isOpen () {
        return !!(this._session && this._session.isOpen) || !!this._scan || this._opening;
    }

    /**
     * Handle a JSON-RPC request from `io/serialport.js`. Responses and notifications are delivered
     * back through the message handler, exactly as a WebSocket transport would.
     * @param {object} message - the JSON-RPC request.
     */
    sendMessage (message) {
        const handler = this._requestHandlers[message.method];
        if (!handler) {
            this._respond(message.id, null, {code: -32601, message: `Unknown method: ${message.method}`});
            return;
        }
        Promise.resolve()
            .then(() => handler.call(this, message.params || {}))
            .then(result => this._respond(message.id, result))
            .catch(error => {
                log.warn(`WebSerialLinkSocket: ${message.method} failed: ${error.message}`);
                this._respond(message.id, null, {code: -32000, message: error.message});
            });
    }

    setOnOpen (fn) {
        this._onOpen = fn;
    }

    setOnClose (fn) {
        this._onClose = fn;
    }

    setOnError (fn) {
        this._onError = fn;
    }

    setHandleMessage (fn) {
        this._handleMessage = fn;
    }

    /**
     * Ask the user for a port (or take the injected one), open a session on it and report `open`.
     */
    async _openSession (options = {}) {
        const {
            describeConnection, isWireless, requestPort, reacquirePort, setBluetoothCodes, tidyCode
        } = deviceLink();
        // One scan at a time on the port: wait for the previous socket to release it (decision 16).
        await portRelease;
        const transport = options.transport || null;
        const bluetooth = options.bluetooth || {};
        setBluetoothCodes(bluetooth.codes || {}, bluetooth.code);
        let port = null;
        if (portProvider) {
            port = await portProvider({transport});
        } else {
            if (options.reusePort && lastPort) port = await reacquirePort(lastPort).catch(() => null);
            // a page cannot look for boards on the network: the dialog says which one
            if (options.wifi) {
                deviceLink().setWifiTarget(Object.assign({}, options.wifi, {code: tidyCode(options.wifi.code || '')}));
            }
            // the code is for the board that asked for it: no need to pick it from the browser's list again. Nor is
            // there for the board of the last session: the browser does not list the Bluetooth devices it granted
            const sameDevice = bluetooth.code || (options.reusePort && transport === 'ble');
            if (sameDevice && lastPort && lastPort.getBridgeInfo) port = lastPort;
            if (!port) port = await requestPort({}, transport);
        }
        // Closed while the chooser was up (the dialog went away): leave the port alone and report nothing.
        if (this._closeRequested) return;
        this._createSession(port);
        await this._session.open();
        // How the board is reached (a Bluetooth bridge, or the board itself): the connect dialog shows it and
        // knows from it whether the board software can be installed over this connection.
        this._connection = describeConnection(port, transport);
        this._repl.wireless = isWireless(this._connection);
        this._uploadStdout(`[link] port open: ${describePort(port, this._connection)}\n`);
        this._onOpen();
    }

    /**
     * Wrap a port in a session (not yet open) and a REPL, wiring console output and disconnects.
     * @param {SerialPort} port - the Web Serial port.
     */
    _createSession (port) {
        lastPort = port;
        const {SerialSession, Repl} = deviceLink();
        const session = new SerialSession(port);
        // The console gets the program's output and the REPL's prompts; the raw REPL traffic of uploads and
        // probes goes to its own notification, shown only when asked (TODO 45, SerialSession.mode).
        session.on('output', chunk => this._handleChunk(chunk));
        session.on('protocol', chunk => this._handleProtocolChunk(chunk));
        session.on('close', () => this._handleClosed());
        session.on('error', error => {
            log.warn(`WebSerialLinkSocket: ${error.message}`);
            this._uploadStdout(`[link] ${error.message}\n`);
        });
        this._session = session;
        this._repl = new Repl(session, replOptions);
        if (this._connection) this._repl.wireless = deviceLink().isWireless(this._connection);
        this._files = null;
        this._mpyFormat = void 0;
    }

    /**
     * Make sure a session is open, re-establishing it when the device went away and came back.
     *
     * A board that resets (a firmware flash, `machine.reset()`, the RESET button) drops off USB and comes
     * back a moment later; Chrome then invalidates the port object with "The device has been lost" and our
     * read loop reports the session closed. The permission grant survives, so `getPorts()` hands out a
     * usable port for the same device without another chooser: a scan, an upload or a flash reconnects
     * instead of leaving the editor stuck until the page is reloaded.
     * @param {object} [options] - `timeoutMs`, how long to wait for the device to come back.
     * @returns {Promise} resolves once the session is open.
     */
    async _ensureSession (options = {}) {
        await (this._openPromise ? this._openPromise.catch(() => {}) : Promise.resolve());
        if (this._session && this._session.isOpen) return;
        const reacquire = portReacquirer || deviceLink().waitForPort;
        const previous = this._session ? this._session.port : null;
        // Outside a browser (unit tests) there is nothing to re-acquire: report it as "not connected" too.
        const port = await reacquire(previous, {timeoutMs: options.timeoutMs || PORT_REACQUIRE_TIMEOUT_MS})
            .catch(() => null);
        if (!port) {
            throw new Error('The board is not connected (the serial port went away)');
        }
        this._createSession(port);
        await this._session.open();
        this._closed = false;
        this._uploadStdout(`[link] reconnected: ${describePort(port, this._connection)}\n`);
    }

    /**
     * Run a task after every queued upload / file operation has finished. Rejects at once while a firmware
     * flash owns the port.
     * @param {function(): Promise} task - what to run.
     * @returns {Promise} the task's result.
     */
    _enqueue (task) {
        if (this._flashing) {
            return Promise.reject(new Error('A firmware flash is in progress; wait for it to finish'));
        }
        const run = this._queue.then(task, task);
        this._queue = run.catch(() => {});
        return run;
    }

    /**
     * @returns {boolean} whether the selected board's filesystem has no folders and no rename (the micro:bit).
     */
    _flat () {
        return Boolean(this._link && this._link.filesystem === 'flat');
    }

    /**
     * Device-link's file operations on the current session (the helper preamble is re-installed by it after
     * every board reset).
     * @returns {Files} the file operations.
     */
    _fileOps () {
        if (!this._session) {
            throw new Error('The board is not connected');
        }
        if (!this._files) {
            const {Files} = deviceLink();
            this._files = new Files(this._repl, {flat: this._flat()});
        }
        return this._files;
    }

    /**
     * Queue a file or asset operation. The board is left in the friendly REPL afterwards so the console gets
     * its prompt back (entering the raw REPL interrupts a running program, as `mpremote` does).
     * @param {function(Files): Promise} task - the operation, given the file operations.
     * @returns {Promise} the operation's result.
     */
    _withFiles (task) {
        return this._enqueue(async () => {
            await this._ensureSession();
            try {
                return await this._withRecovery(() => task(this._fileOps()));
            } finally {
                if (this._repl && this._repl.inRaw && this._session && this._session.isOpen) {
                    await this._repl.exitRaw().catch(() => {});
                }
            }
        });
    }

    _fsProgress (op, path, done, total) {
        this._notify('fsProgress', {op, path, done, total});
    }

    _assetStore (files) {
        const {AssetStore} = deviceLink();
        return new AssetStore(files, {root: ASSET_ROOT});
    }

    _handleClosed () {
        if (this._closed) return;
        this._closed = true;
        this._onClose();
    }

    _respond (id, result, error) {
        if (typeof id === 'undefined' || id === null) return;
        const response = {jsonrpc: '2.0', id};
        if (error) {
            response.error = error;
        } else {
            response.result = typeof result === 'undefined' ? null : result;
        }
        this._handleMessage(response);
    }

    _notify (method, params) {
        this._handleMessage({jsonrpc: '2.0', method, params});
    }

    _uploadStdout (message) {
        this._notify('uploadStdout', {message});
    }

    /**
     * The upload dialog's stages (docs/design-connect-flow.md decision 28): `stop` as an attempt starts, `send`
     * once the board's program stopped, then `check` and `restart`. Each is told once per attempt.
     * @param {string} stage - stop | send | check | restart.
     */
    _uploadStage (stage) {
        if (stage !== 'stop' && this._uploadStageSent === stage) return;
        this._uploadStageSent = stage;
        this._notify('uploadStage', {stage});
    }

    /**
     * The bytes of the file being sent, for the upload dialog's bar (decision 29).
     * @param {string} path - the file on the board.
     * @param {number} written - bytes so far.
     * @param {number} total - its size.
     */
    _uploadBytes (path, written, total) {
        this._notify('uploadBytes', {path, written, total});
    }

    /**
     * Forward output from the board to the hardware console, exactly as received.
     * @param {Uint8Array} chunk - the bytes.
     */
    _handleChunk (chunk) {
        this._notify('onMessage', {message: Buffer.from(chunk).toString('base64')});
    }

    /**
     * Forward protocol traffic (the raw REPL handshake, helpers' answers) to the console's "show protocol" view.
     * @param {Uint8Array} chunk - the bytes.
     */
    _handleProtocolChunk (chunk) {
        this._notify('onProtocol', {message: Buffer.from(chunk).toString('base64')});
    }

    /**
     * Compare the firmware version the board reports with the one the firmware descriptor expects.
     * The expected version is the `version` field of the descriptor supplied by the device (see
     * the board manifest, see packages/makerblocks-boards), so no firmware image needs to be embedded or parsed here.
     * @param {object} info - the `BoardInfo` from device-link's `probe()`.
     */
    _checkFirmwareVersion (info) {
        // of a board with several firmware types: the version of the one it runs
        const expectedVersion = this._link && this._link.types && this._compatibility ?
            this._compatibility.expectedVersion : this._firmware && this._firmware.version;
        const deviceVersion = info.firmwareVersion;
        if (!expectedVersion || !deviceVersion) return;
        if (deviceVersion !== expectedVersion) {
            this._notify('firmwareUpdateRequired', {
                peripheralId: DISCOVERED_PERIPHERAL_ID,
                name: info.machine,
                deviceVersion,
                expectedVersion
            });
        }
    }

    _decodeMessage (params) {
        return params.encoding === 'base64' ?
            Buffer.from(params.message, 'base64').toString() :
            params.message;
    }

    /**
     * Pulse the board's reset line.
     *
     * A quiet board ends every read in end-of-file, which the browser reports as a lost device and which
     * closes our session as soon as it is opened; the pulse therefore runs on a port we open ourselves and
     * close again, with no reader attached, because control signals still get through when reads do not.
     * @returns {Promise} resolves once the pulse has been sent.
     */
    /**
     * device-link's recovery context over this socket: the live session and REPL (recovery may replace them),
     * the board's capabilities and how to get the port back after a reset re-enumerated the device.
     * @returns {object} the context for `withRecovery`.
     */
    _recoveryContext () {
        const {Capabilities} = deviceLink();
        if (!this._capabilities) {
            this._capabilities = new Capabilities(this._firmware && this._firmware.recovery);
        }
        return {
            session: () => this._session,
            repl: () => this._repl,
            capabilities: this._capabilities,
            reacquire: async () => {
                if (this._session) await this._session.release().catch(() => {});
                await this._ensureSession();
            },
            sleep: recoveryOptions.sleep
        };
    }

    /**
     * Run an operation against the board, recovering it and starting the operation over when it stops
     * answering (docs/design-board-recovery.md): every door to the board goes through here, and the console
     * gets a line for every step.
     * @param {function(number): Promise} run - the operation; must be safe to start again from scratch.
     * @param {object} [options] - device-link `RecoveryOptions` (`policy` defaults to `restart`).
     * @returns {Promise} the operation's result.
     */
    _withRecovery (run, options = {}) {
        const {withRecovery} = deviceLink();
        const {sleep: _sleep, ...budget} = recoveryOptions;
        return withRecovery(this._recoveryContext(), run, Object.assign({}, budget, options, {
            onEvent: event => this._uploadStdout(`[link] ${describeRecovery(event)}\n`)
        }));
    }

    /**
     * Identify the board, recovering it when it does not answer.
     * @param {AbortSignal} [signal] - cancels the identification and its recovery ladder (a scan being closed).
     * @returns {Promise<object>} the `BoardInfo` from device-link's `probe()`.
     */
    async _probeBoard (signal) {
        const {probe} = deviceLink();
        await this._capabilities.probe(this._session.port);
        const timeoutMs = replOptions.identifyTimeoutMs || IDENTIFY_TIMEOUT_MS;
        return this._withRecovery(() => probe(this._repl, {timeoutMs}), {signal});
    }

    /**
     * The scan: identify the board on the port and report it. One at a time: a scan started while another is in
     * flight cancels it and waits for it (decision 16); a cancelled scan resolves quietly, reporting nothing, so
     * a dialog opened later never sees its outcome.
     * @param {object} params - the discover request (`firmware`, the selected board's descriptor).
     * @returns {Promise<null>} resolves when the scan has ended.
     */
    async _discover (params) {
        if (this._scan) {
            this._scanAbort.abort(scanCancelled());
            await this._scan.catch(() => {});
        }
        const abort = new AbortController();
        const scan = this._identify(params, abort.signal);
        this._scan = scan;
        this._scanAbort = abort;
        try {
            await scan;
        } catch (error) {
            if (!abort.signal.aborted) throw error;
            this._uploadStdout('[link] identification cancelled\n');
        } finally {
            if (this._scan === scan) {
                this._scan = null;
                this._scanAbort = null;
            }
        }
        return null;
    }

    /**
     * Report the board on the port as it was just classified: its name, then the verdict.
     * @param {string} name - what the board calls itself (`_classifyBoard`).
     */
    _reportBoard (name) {
        this._notify('didDiscoverPeripheral', {peripheralId: DISCOVERED_PERIPHERAL_ID, name, rssi: -70});
        this._notify('boardCompatibility', Object.assign({peripheralId: DISCOVERED_PERIPHERAL_ID, name},
            this._compatibility, {connection: this._connection}));
    }

    /**
     * Identify the board on the port and report it (`didDiscoverPeripheral`, `boardCompatibility`).
     * @param {object} params - the discover request.
     * @param {AbortSignal} signal - the scan's cancellation.
     */
    async _identify (params, signal) {
        const firmware = params.firmware || null;
        if (!this._capabilities || (firmware && firmware.board) !== (this._firmware && this._firmware.board)) {
            this._capabilities = null; // a different board declares different capabilities
        }
        this._firmware = firmware;
        if (this._flat() !== Boolean(params.link && params.link.filesystem === 'flat')) this._files = null;
        this._link = params.link || null;
        // A scan is also how the editor recovers after the board reset: re-open the port when it came back.
        await this._ensureSession();
        if (signal.aborted) throw scanCancelled();
        // An install follows: what is on the board is about to be replaced, and it may not answer at all.
        if (params.identify === false) return null;
        const {info, name} = await this._classifyBoard(signal);
        if (signal.aborted) throw scanCancelled();
        this._reportBoard(name);
        if (info) this._checkFirmwareVersion(info);
        return null;
    }

    /**
     * Probe the board and classify it against the firmware descriptor (the connect policy): the scan does this,
     * and so does a firmware flash once the board is back, so the banner never keeps a verdict about an image
     * that is no longer on the board.
     * @param {AbortSignal} [signal] - a scan's cancellation; the flash's re-check after it has none.
     * @returns {Promise<{info: ?object, name: string}>} what the probe found and the peripheral name
     */
    async _classifyBoard (signal) {
        const {bluetoothAdapterVersion, boardApi, Capabilities} = deviceLink();
        const {classifyBoard} = require('../devices/board-compatibility');
        const firmware = this._firmware;
        if (!this._capabilities) this._capabilities = new Capabilities(firmware && firmware.recovery);
        let info = null;
        let api = null;
        let error = null;
        let diagnosis = null;
        let bluetoothAdapter = null;
        try {
            info = await this._probeBoard(signal);
        } catch (e) {
            if (signal && signal.aborted) throw e; // cancelled: no verdict, nothing to report
            // No MicroPython answered (or nothing identifiable): still discover it so it can be reflashed --
            // unless recovery found the port unreadable or the board gone, which is not a firmware problem.
            error = e.message;
            // A stop the ladder could do nothing about, or a ladder that ended on the ROM download banner: the
            // verdict names the cause instead of "no firmware".
            diagnosis = e.name === 'UnrecoverableError' || e.diagnosis === 'rom-download' ? e.diagnosis : null;
            if (diagnosis === 'bluetooth-adapter') {
                bluetoothAdapter = bluetoothAdapterVersion(this._session.recentText());
            }
            log.warn(`WebSerialLinkSocket: no MicroPython REPL: ${e.message}`);
            this._uploadStdout(`[link] ${diagnosis ? e.message : `no MicroPython REPL: ${e.message}`}\n`);
        }
        if (info && info.source === 'makerblocks_board') {
            const result = await boardApi(this._repl);
            if (signal && signal.aborted) throw scanCancelled();
            api = result.api;
            if (!api) error = result.error;
        } else if (info) {
            error = 'no makerblocks_board module';
        }
        const modules = info ? await this._probeModules(signal) : null;
        // Leave the board in the friendly REPL so the console shows a prompt.
        if (info) await this._repl.exitRaw();
        const name = info ? info.machine :
            (bluetoothAdapter ? 'Bluetooth adapter' : 'Unknown device (no MicroPython)');
        this._compatibility = classifyBoard({info, api, error, diagnosis, bluetoothAdapter}, firmware, this._link);
        if (modules) this._compatibility.modules = modules;
        this._mpyFormat = void 0;
        return {info, name};
    }

    /**
     * Which of the modules the board's settings need (`link.modules`) its firmware has: each is imported in the
     * raw REPL the probe left the board in.
     * @param {AbortSignal} [signal] - a scan's cancellation
     * @returns {Promise<?object>} module -> whether it imports, or null when the board's settings need none
     */
    async _probeModules (signal) {
        const wanted = (this._link && this._link.modules) || [];
        if (!wanted.length) return null;
        const found = {};
        for (const module of wanted) {
            try {
                await this._repl.exec(`import ${module}`);
                found[module] = true;
            } catch (e) {
                if (!(e && e.name === 'ReplError')) throw e;
                found[module] = false;
            }
            if (signal && signal.aborted) throw scanCancelled();
        }
        if (found.makerblocks_net) await this._reportLink();
        return found;
    }

    /**
     * The live peripheral probe: `makerblocks_board.probe(request)` on the board, queued like a file operation.
     * @param {object} params - `{request}`, the probe request (see device-link `probePeripherals`).
     * @returns {Promise<object>} the probe result.
     */
    _probe (params) {
        return this._withFiles(() => {
            const {probePeripherals} = deviceLink();
            return probePeripherals(this._repl, params.request || {}, {timeoutMs: PROBE_TIMEOUT_MS});
        });
    }

    /**
     * Let the board join a Wi-Fi network now, and keep it for programming over Wi-Fi when that works.
     * @param {object} params - `{ssid, password}`; `password` null: the one the board has for this network
     * @returns {Promise<{result: string, address: ?string, detail: ?string}>} `joined`, `notFound`, `password`,
     * `noAnswer` (the network did not let it in for another reason) or `busy` (the program uses the radio)
     */
    _testWifi ({ssid, password = null}) {
        // It would cut the connection the answer comes back on
        if (this._connection && this._connection.wifi) {
            return Promise.reject(new Error('The board is connected over Wi-Fi'));
        }
        const {pyStr} = deviceLink();
        const call = `_wifi_test(${pyStr(ssid)}, ${password === null ? 'None' : pyStr(password)})`;
        return this._withFiles(async () => {
            this._programPaused = this._byCable();
            const {stdout} = await this._repl.exec(
                `${WIFI_TEST}\nimport json\nprint(json.dumps(${call}))\ndel _wifi_test`,
                {timeoutMs: WIFI_TEST_TIMEOUT_MS});
            const answer = JSON.parse(stdout.trim().split('\n')
                .pop());
            if (answer.result === 'joined') await this._reportLink();
            return answer;
        });
    }

    _byCable () {
        return !(this._connection && (this._connection.wifi || this._connection.bluetooth));
    }

    /**
     * The Wi-Fi networks the board sees now, over the cable only. It stops the program: `_resumeProgram`.
     * @returns {Promise<{result: string, networks: ?Array.<{ssid: string, rssi: number, secured: boolean}>,
     * detail: ?string}>} `found`, each network once with its strongest signal, or `busy` (the program uses the radio)
     */
    _scanWifi () {
        if (!this._byCable()) return Promise.reject(new Error('The board is not connected with the USB cable'));
        return this._withFiles(async () => {
            this._programPaused = true;
            const {stdout} = await this._repl.exec(
                `${WIFI_SCAN}\nimport json\nprint(json.dumps(_wifi_scan()))\ndel _wifi_scan`,
                {timeoutMs: WIFI_SCAN_TIMEOUT_MS});
            const answer = JSON.parse(stdout.trim().split('\n')
                .pop());
            if (answer.result !== 'found') return answer;
            const networks = new Map();
            for (const [hex, rssi, security] of answer.networks) {
                const bytes = Buffer.from(hex, 'hex');
                const ssid = bytes.toString('utf8');
                // a hidden network has no name; one that is no text cannot be asked for
                if (!ssid.replace(/\0/g, '') || !Buffer.from(ssid, 'utf8').equals(bytes)) continue;
                const known = networks.get(ssid);
                if (!known || known.rssi < rssi) {
                    networks.set(ssid, {ssid, rssi, secured: !NO_PASSWORD.includes(security)});
                }
            }
            return {result: 'found', networks: [...networks.values()]};
        });
    }

    /**
     * Start the program again after `_scanWifi` or `_testWifi` stopped it; nothing when it runs.
     * @returns {Promise<void>} once the board restarts
     */
    _resumeProgram () {
        return this._enqueue(async () => {
            if (!this._programPaused || !this._session || !this._session.isOpen) return;
            await this._repl.enterRaw();
            await this._restartBoard();
        });
    }

    async _restartBoard () {
        this._programPaused = false;
        const {stdout} = await this._repl.exec(NEEDS_RESTART);
        if (/True\s*$/.test(stdout)) return this._repl.restart(SETTINGS_RESTART_MS);
        await this._repl.exitRaw();
        return this._repl.softReset(SETTINGS_RESTART_MS);
    }

    /**
     * Write settings the board keeps to it, now: each setting's statements in the raw REPL. The board says how it is
     * reached with them before it restarts, so that a connection without the cable comes back with a new code; its
     * program then runs again.
     * @param {object} params - `{settings}`: `settingsToSave` of @makerblocks/boards
     * @returns {Promise<{stored: boolean, setting: ?string, kind: ?string, detail: ?string}>} not `stored`: the setting
     * the board refused and those after it, as its firmware is too old (`firmware`) or for another reason (`error`)
     */
    _storeSettings ({settings}) {
        return this._withFiles(async () => {
            let answer = {stored: true};
            for (const {id, label, module, python, shown} of settings) {
                try {
                    await this._repl.exec(python);
                    this._uploadStdout(`${label}: ${shown}\n`);
                } catch (e) {
                    if (!(e && e.name === 'ReplError')) throw e;
                    const kind = module && /ImportError/.test(e.message) ? 'firmware' : 'error';
                    answer = {stored: false, setting: id, kind, detail: e.message};
                    break;
                }
            }
            // on its way to another network the board has no address yet
            await this._reportLink(settings.some(({id}) => id === 'ota-ssid') ? {address: ''} : {});
            await this._restartBoard();
            return answer;
        });
    }

    async _connect (params) {
        const config = params.peripheralConfig && params.peripheralConfig.config;
        if (config && config.baudRate && config.baudRate !== this._session.options.baudRate) {
            await this._session.setBaudRate(config.baudRate);
        }
        return null;
    }

    _read () {
        // Incoming chunks are pushed as `onMessage` notifications as soon as the port is open.
        return null;
    }

    async _write (params) {
        const bytes = params.encoding === 'base64' ?
            Buffer.from(params.message, 'base64') :
            Buffer.from(params.message);
        await this._session.write(new Uint8Array(bytes));
        return null;
    }

    _upload (params) {
        const source = this._decodeMessage(params);
        const drivers = (params.config && params.config.drivers) || [];
        const sprites = (params.config && params.config.sprites) || [];
        const sounds = (params.config && params.config.sounds) || [];
        // The editor's compiler for pack drivers (devices/compiled-modules.js); the VM passes it in the config.
        const compileModule = (params.config && params.config.compileModule) || null;
        // The board's settings, stored before it restarts with the program (devices/board-settings.js).
        const settings = (params.config && params.config.settings) || [];
        this._enqueue(() => this._uploadProgram(source, drivers, sprites, sounds, compileModule, settings))
            .catch(error => {
                this._uploadStdout(`Failed: ${error.message}\n`);
                // The dialog names the stage and the cause (docs/design-connect-flow.md decision 32).
                this._notify('uploadError', {
                    message: error.message,
                    kind: UPLOAD_ERROR_KINDS[error.name] || 'other'
                });
            });
        return null;
    }

    // ---- file manager (goal 6) ----

    _fsList (params) {
        return this._withFiles(files => files.ls(params.path || '/'));
    }

    _fsStat (params) {
        return this._withFiles(files => files.stat(params.path));
    }

    _fsRead (params) {
        return this._withFiles(async files => {
            const bytes = await files.read(params.path);
            return {path: params.path, bytes: bytes.length, data: Buffer.from(bytes).toString('base64')};
        });
    }

    _fsWrite (params) {
        const bytes = new Uint8Array(Buffer.from(params.data || '', 'base64'));
        return this._withFiles(async files => {
            const written = await files.write(params.path, bytes, {
                onProgress: (done, total) => this._fsProgress('write', params.path, done, total)
            });
            return {path: params.path, bytes: written};
        });
    }

    _fsRemove (params) {
        return this._withFiles(files => files.remove(params.path));
    }

    _fsMkdir (params) {
        return this._withFiles(files => files.mkdir(params.path));
    }

    _fsRename (params) {
        return this._withFiles(files => files.rename(params.from, params.to));
    }

    _fsStatvfs (params) {
        return this._withFiles(files => files.statvfs(params.path || '/'));
    }

    /**
     * The program the board runs at boot.
     * @returns {Promise<{path: string, text: ?string}>} its text, or null when there is none.
     */
    _readMainPy () {
        return this._withFiles(async files => {
            try {
                const bytes = await files.read(MAIN_PY);
                return {path: MAIN_PY, text: Buffer.from(bytes).toString('utf8')};
            } catch (error) {
                if (/ENOENT/.test(error.message)) return {path: MAIN_PY, text: null};
                throw error;
            }
        });
    }

    /**
     * Remove the user's program and every asset, then restart the board.
     * @returns {Promise<{program: boolean, assets: number}>} what was removed.
     */
    _factoryReset () {
        return this._withFiles(async files => {
            const {factoryReset} = deviceLink();
            const result = await factoryReset(files, {root: ASSET_ROOT, program: MAIN_PY});
            await this._repl.exitRaw();
            await this._repl.softReset();
            return result;
        });
    }

    // ---- asset store (goal 5) ----

    _assetList () {
        return this._withFiles(async files => {
            const store = this._assetStore(files);
            const assets = await store.list();
            return {root: ASSET_ROOT, assets};
        });
    }

    /**
     * Store a converted costume or sound.
     * @param {object} params - `{entry: {name, kind, format, width, height, source}, data: base64}`.
     * @returns {Promise<object>} the index entry as stored.
     */
    _assetPut (params) {
        const entry = params.entry;
        if (!entry || !entry.name || !entry.kind || !entry.format) {
            return Promise.reject(new Error('assetPut needs an entry with name, kind and format'));
        }
        const bytes = new Uint8Array(Buffer.from(params.data || '', 'base64'));
        return this._withFiles(files => this._assetStore(files).put(entry, bytes, {
            onProgress: (done, total) => this._fsProgress('put', `${ASSET_ROOT}/${entry.name}`, done, total)
        }));
    }

    _assetRemove (params) {
        return this._withFiles(files => this._assetStore(files).remove(params.name));
    }

    _abortUpload () {
        if (this._uploadAbort) {
            this._uploadAbort.abort();
        }
        return null;
    }

    async _updateBaudrate (params) {
        await this._session.setBaudRate(params.baudRate);
        return null;
    }

    _uploadFirmware (params) {
        const firmware = params.firmware || this._firmware;
        if (!firmware) {
            throw new Error('No firmware descriptor is available for this device');
        }
        // Wait for queued file operations, then own the port until the flash is done.
        this._enqueue(async () => {
            this._flashing = true;
            try {
                await this._flashFirmware(firmware, params.files);
            } finally {
                this._flashing = false;
            }
        }).catch(error => {
            this._uploadStdout(`Failed: ${error.message}\n`);
            // The dialog offers "try again / choose the files" for a download or integrity failure.
            this._notify('uploadError', flashFailure(error));
        });
        return null;
    }

    /**
     * Write the program to `main.py` through the raw REPL (raw-paste mode, flow controlled) and restart
     * the board so it runs.
     * @param {string} source - the program.
     * @param {Array} drivers - pack driver modules (devices/drivers.js).
     * @param {Array} sprites - sprite bundles (devices/sprites.js).
     * @param {Array} sounds - project sounds (devices/sounds.js).
     * @param {?function} compileModule - compiles a Python driver to a `.mpy` file (devices/compiled-modules.js).
     * @param {Array.<object>} settings - the board's settings (`settingsToApply` of @makerblocks/boards), stored once
     * the
     * program is on the board and before it restarts with it.
     */
    async _uploadProgram (source, drivers = [], sprites = [], sounds = [], compileModule = null, settings = []) {
        const {uploadProgram} = deviceLink();
        const flat = this._flat();
        const unusable = drivers.find(driver => driver.error);
        if (unusable) throw driverError(unusable.error);
        this._checkNativeModules(drivers);
        if (flat) {
            // Assets go to /assets, which a filesystem without folders does not have (drivers go next to main.py).
            const extras = [[sprites, 'sprite costumes'], [sounds, 'sounds']]
                .filter(([list]) => list.length).map(([, what]) => what);
            if (extras.length) {
                throw new Error(`This board has no folders, so it cannot hold ${extras.join(' and ')}: ` +
                    'remove the blocks that need them.');
            }
        }
        this._uploadAbort = new AbortController();
        this._notify('setUploadAbortEnabled', true);
        let result;
        try {
            await this._ensureSession();
            // A board that stops answering is recovered and the whole upload starts again (never resumed:
            // it writes main.py.tmp and renames on success, so the previous program stays until then; a flat
            // filesystem is written in place and starts over from the first byte).
            result = await this._withRecovery(async attempt => {
                if (this._uploadAbort.signal.aborted) return {aborted: true, bytes: 0, durationMs: 0, roundTrips: 0};
                if (attempt > 0) this._uploadStdout(`Starting the upload again (attempt ${attempt + 1})...\n`);
                this._uploadStage('stop');
                if (drivers.length) {
                    await this._uploadDrivers(drivers, this._uploadAbort.signal, flat, compileModule);
                }
                if (sprites.length) await this._uploadSprites(sprites, this._uploadAbort.signal);
                if (sounds.length) await this._uploadSounds(sounds, this._uploadAbort.signal);
                this._uploadStdout(`Uploading main.py (${source.length} bytes)...\n`);
                return uploadProgram(this._repl, source, {
                    filesystem: flat ? 'flat' : void 0,
                    beforeRestart: settings.length ? () => this._applySettings(settings) : void 0,
                    abortSignal: this._uploadAbort.signal,
                    onStage: stage => this._uploadStage(stage),
                    onProgress: (written, total) => {
                        this._uploadStdout(`Written ${written} of ${total} bytes\n`);
                        this._uploadBytes('main.py', written, total);
                    }
                });
            });
        } finally {
            this._uploadAbort = null;
            this._notify('setUploadAbortEnabled', false);
        }
        const abortedText = flat ?
            'Upload aborted; the board has no program now.\n' :
            'Upload aborted; the board restarted with its previous program.\n';
        this._uploadStdout(result.aborted ? abortedText :
            `Upload finished in ${(result.durationMs / 1000).toFixed(1)} s; the board restarted.\n`);
        this._notify('uploadSuccess', {aborted: result.aborted});
    }

    /**
     * Store the board's settings: each option's statements, in the raw REPL. A setting the board cannot take does
     * not fail the upload: a firmware without the module it needs, or one that raises, is said in the log and as
     * `uploadWarning`; a default value on a firmware without the module is said in the log only, as such a board
     * behaves that way already.
     * @param {Array.<{id: string, label: string, value: string, python: string, module: ?string,
     * isDefault: boolean}>} settings - `settingsToApply` of @makerblocks/boards
     */
    async _applySettings (settings) {
        for (const setting of settings) {
            try {
                await this._repl.exec(setting.python);
                this._uploadStdout(`${setting.label}: ${setting.shown || setting.value}\n`);
            } catch (e) {
                if (!(e && e.name === 'ReplError')) throw e;
                const missing = setting.module && /ImportError/.test(e.message);
                if (missing && setting.isDefault) {
                    this._uploadStdout(`${setting.label}: the firmware has no ${setting.module} module\n`);
                    continue;
                }
                const message = missing ?
                    `${setting.label} was not set on the board: it needs a newer firmware, with the ${
                        setting.module} module.` :
                    `${setting.label} was not set on the board: ${e.message}`;
                log.warn(`WebSerialLinkSocket: ${message}`);
                this._uploadStdout(`${message}\n`);
                this._notify('uploadWarning', {message, setting: setting.id, kind: missing ? 'firmware' : 'error'});
            }
        }
    }

    /**
     * Tell the editor how the board is reached without its cable, so it can show it and offer the board later: its
     * names on the network and over Bluetooth, its last address and its code.
     * @param {object} [known] - what is known better than the board says it
     */
    async _reportLink (known = {}) {
        try {
            const {stdout} = await this._repl.exec(BOARD_LINK_QUERY);
            const link = Object.assign(JSON.parse(stdout), known);
            deviceLink().followCode(this._session.port, link);
            this._notify('boardLink', link);
        } catch (e) {
            log.warn(`WebSerialLinkSocket: the board did not say how to reach it: ${e.message}`);
        }
    }

    /**
     * Refuse native modules the board's firmware cannot load: they are linked against the function table of the
     * MakerBlocks micro:bit firmware, whose banner says `MakerBlocks ABI <n>`, or of an ESP32 board's MakerBlocks
     * firmware
     * with the ESP32 runtime (`esp`), whose banner says `MakerBlocks ESP ABI <n>`; any other firmware would refuse or
     * crash on them.
     * @param {Array.<{path: string, abi: ?number, esp: ?boolean}>} drivers - the modules to upload.
     * @throws {Error} when a module needs another firmware than the board's
     */
    _checkNativeModules (drivers) {
        const natives = drivers.filter(driver => driver.bytes && driver.abi);
        if (!natives.length) return;
        const machine = (this._compatibility && this._compatibility.machine) || '';
        const abiOf = regex => {
            const match = regex.exec(machine);
            return match ? parseInt(match[1], 10) : null;
        };
        const abi = abiOf(/MakerBlocks ABI (\d+)/);
        const espAbi = abiOf(/MakerBlocks ESP ABI (\d+)/);
        const wrong = natives.filter(driver => driver.abi !== (driver.esp ? espAbi : abi));
        if (!wrong.length) return;
        const names = wrong.map(driver => driver.path.slice(driver.path.lastIndexOf('/') + 1)).join(', ');
        const need = wrong[0].esp ?
            `a MakerBlocks firmware with the ESP32 runtime for MakeCode C++ (MakerBlocks ESP ABI ${wrong[0].abi})` :
            `the MakerBlocks micro:bit firmware (V2, MakerBlocks ABI ${wrong[0].abi})`;
        const how = wrong[0].esp ? 'Update the board\'s firmware' :
            'Install that firmware under Settings > Board settings > Firmware';
        throw new Error(`${names} need${wrong.length === 1 ? 's' : ''} ${need}, but this board says "${
            machine || 'nothing'}". ${how}, or remove the blocks that use C++.`);
    }

    /**
     * Refuse native modules that need more entries of the function table than the board's firmware has: an older
     * firmware of the same MakerBlocks ESP ABI, whose table is shorter (it only grows). Its loader would refuse them at
     * import; this says so before anything is written. A firmware that does not say how long its table is
     * (`makerblocks_abi.COUNT`) is not checked.
     * @param {Array.<{path: string, bytes: ?Uint8Array, esp: ?boolean, entries: ?number}>} drivers - the modules.
     * @throws {Error} an `UploadFirmwareError` when a module needs a newer firmware
     */
    async _checkTableLength (drivers) {
        const natives = drivers.filter(driver => driver.bytes && driver.esp && driver.entries);
        if (!natives.length) return;
        let count = null;
        try {
            const {stdout} = await this._repl.exec('import makerblocks_abi\nprint(makerblocks_abi.COUNT)');
            const lines = stdout.trim().split(/\r?\n/);
            const last = lines[lines.length - 1].trim();
            if (/^\d+$/.test(last)) count = parseInt(last, 10);
        } catch (e) {
            if (!(e && e.name === 'ReplError')) throw e;
        }
        if (count === null) return;
        const old = natives.filter(driver => driver.entries > count);
        if (!old.length) return;
        const names = old.map(driver => driver.path.slice(driver.path.lastIndexOf('/') + 1)).join(', ');
        const most = Math.max(...old.map(driver => driver.entries));
        const error = new Error(`${names} need${old.length === 1 ? 's' : ''} a newer firmware: ${
            most} function table entries, and this board's firmware has ${count}. Update the board's firmware, ` +
            'or remove the blocks that use C++.');
        error.name = 'UploadFirmwareError';
        throw error;
    }

    /**
     * Write the pack driver modules a program imports to `/lib/`, skipping the ones the board already has with
     * the same content (one read per driver instead of a hash sidecar: drivers are a few KB). A board without
     * folders (the micro:bit) gets them next to main.py, `<module>.py`, where its MicroPython finds them too;
     * they are written in place by the program upload's writer, which removes a driver that is not whole. A
     * native module (`bytes`, a MakeCode extension's C++) is written the same way. Where the board loads compiled
     * modules, a Python driver goes as `<module>.mpy`, compiled by `compileModule` (devices/compiled-modules.js);
     * one that does not compile goes as Python, and the upload says why (`uploadWarning`).
     * @param {Array.<{path: string, text: ?string, bytes: ?Uint8Array, pack?: string}>} drivers - the modules.
     * @param {AbortSignal} abortSignal - the upload's abort signal.
     * @param {boolean} flat - the board's filesystem has no folders.
     * @param {?function} compileModule - the editor's compiler, null to send Python drivers as they are.
     */
    async _uploadDrivers (drivers, abortSignal, flat, compileModule) {
        const {Files, readMpyFormat, writeInPlace} = deviceLink();
        await this._repl.enterRaw({softReset: true});
        await this._checkTableLength(drivers);
        this._uploadStage('send');
        const files = new Files(this._repl, {flat});
        if (compileModule && this._mpyFormat === void 0 && drivers.some(driver => typeof driver.text === 'string')) {
            this._mpyFormat = await readMpyFormat(this._repl);
        }
        const modules = await compileDrivers(drivers, this._mpyFormat || null, compileModule);
        this._checkMustCompile(modules, compileModule);
        const onBoard = flat ? path => path.slice(path.lastIndexOf('/') + 1) : path => path;
        // The names in each folder, listed once, to find the files a module leaves behind under its other name.
        const listings = new Map();
        const exists = async path => {
            const dir = flat ? '/' : (path.slice(0, path.lastIndexOf('/')) || '/');
            if (!listings.has(dir)) {
                let names = [];
                try {
                    names = (await files.ls(dir)).map(entry => entry.name);
                } catch (e) {
                    if (!/ENOENT/.test(e.message)) throw e;
                }
                listings.set(dir, new Set(names));
            }
            return listings.get(dir).has(path.slice(path.lastIndexOf('/') + 1));
        };
        for (const driver of modules) {
            if (abortSignal.aborted) return;
            const path = onBoard(driver.path);
            if (driver.compileError) this._reportCompileError(path, driver.compileError);
            const wanted = driver.bytes ? Uint8Array.from(driver.bytes) : new TextEncoder().encode(driver.text);
            if (await this._hasDriver(files, path, wanted, driver.isData)) {
                this._uploadStdout(`Driver ${path} is up to date.\n`);
            } else {
                if (driver.compiledFrom) {
                    this._uploadStdout(`Compiled ${driver.compiledFrom} for MicroPython ${driver.micropython}.\n`);
                }
                this._uploadStdout(`Uploading driver ${path} (${wanted.length} bytes)...\n`);
                await this._writeDriver(files, path, wanted, abortSignal, flat, writeInPlace);
            }
            const stale = driver.stale && onBoard(driver.stale);
            if (stale && !abortSignal.aborted && await exists(stale)) {
                await files.remove(stale);
                this._uploadStdout(`Removed ${stale}, left over from an earlier upload.\n`);
            }
        }
    }

    /**
     * Whether the board has a driver already.
     * @param {Files} files - device-link `Files` on the board.
     * @param {string} path - where it is.
     * @param {Uint8Array} bytes - what it should be.
     * @param {boolean} [isData] - a pack's data file, which is large: the board makes a sum of it.
     * @returns {Promise<boolean>} true when it does not have to be sent
     */
    async _hasDriver (files, path, bytes, isData) {
        try {
            if (isData) return await files.isSame(path, bytes);
            const existing = await files.read(path);
            return existing.length === bytes.length && existing.every((b, i) => b === bytes[i]);
        } catch (e) {
            return false;
        }
    }

    /**
     * Refuse the upload, before anything is written, when a driver that only fits the board compiled (a fetched
     * package joined into one module for a board without folders, devices/drivers.js) did not compile.
     * @param {Array.<object>} modules - the drivers as `compileDrivers` made them.
     * @param {?function} compileModule - the editor's compiler, null when compiled uploads are off.
     * @throws {Error} an `UploadDriverError` that says why and what to do
     */
    _checkMustCompile (modules, compileModule) {
        const driver = modules.find(module => module.mustCompile && !module.bytes);
        if (!driver) return;
        const file = driver.path.slice(driver.path.lastIndexOf('/') + 1);
        const needs = `${file} has to go to this board compiled`;
        if (driver.compileError) {
            throw driverError(`${needs}, and it does not compile (${driver.compileError.message}).`);
        }
        if (compileModule && (!compileTarget(this._mpyFormat || null) || driver.notLoaded)) {
            throw driverError(`${needs}, and its firmware does not load compiled modules: install the MakerBlocks ` +
                'micro:bit firmware under Settings > Board settings > Firmware.');
        }
        throw driverError(`${needs}: turn compiled pack drivers back on in the settings.`);
    }

    /**
     * Write one driver module: in place on a board without folders, else after making its folder.
     * @param {Files} files - device-link `Files` on the board.
     * @param {string} path - where it goes.
     * @param {Uint8Array} bytes - its content.
     * @param {AbortSignal} abortSignal - the upload's abort signal.
     * @param {boolean} flat - the board's filesystem has no folders.
     * @param {function} writeInPlace - device-link `writeInPlace`.
     */
    async _writeDriver (files, path, bytes, abortSignal, flat, writeInPlace) {
        const onProgress = (written, total) => this._uploadBytes(path, written, total);
        if (flat) {
            await writeInPlace(files, path, bytes, {abortSignal, onProgress});
            return;
        }
        // Every folder on the way: a fetched driver's package sits in /lib/<package>/.
        const parts = path.split('/').slice(1, -1);
        for (let i = 1; i <= parts.length; i++) {
            try {
                await files.mkdir(`/${parts.slice(0, i).join('/')}`);
            } catch (e) {
                if (!/EEXIST/.test(e.message)) throw e;
            }
        }
        await files.write(path, bytes, {abortSignal, onProgress});
    }

    /**
     * Say that a driver could not be compiled and goes to the board as Python: in the log, and as `uploadWarning`
     * for the upload dialog (a mistake in a pack's driver should not pass unseen).
     * @param {string} path - the driver as it goes to the board.
     * @param {Error} error - what the compiler said (`@makerblocks/mpy-cross` `MpyCrossError`: `kind`, `line`).
     */
    _reportCompileError (path, error) {
        const file = path.slice(path.lastIndexOf('/') + 1);
        const message = `${file} could not be compiled (${error.message}); it is uploaded as Python source instead.`;
        log.warn(`WebSerialLinkSocket: ${message}`);
        this._uploadStdout(`${message}\n`);
        this._notify('uploadWarning', {
            message,
            file,
            kind: error.kind || null,
            line: typeof error.line === 'number' ? error.line : null
        });
    }

    /**
     * Write the sprite costumes a program uses to /assets/sprites/ (device-link `uploadSprites`: one directory
     * per sprite with an index.json, files the board already has are skipped by hash) and the stage's backdrops
     * to /assets/backdrops/ (the bundle flagged `backdrops`).
     * @param {Array.<{name: string, backdrops: boolean, costumes: Array.<{name: string, bytes: string}>}>} sprites -
     * bundles, base64 bytes.
     * @param {AbortSignal} abortSignal - the upload's abort signal.
     */
    async _uploadSprites (sprites, abortSignal) {
        const {Files, backdropBundle, spriteBundle, uploadSprites} = deviceLink();
        await this._repl.enterRaw({softReset: true});
        this._uploadStage('send');
        const bundles = sprites.map(sprite => {
            const costumes = (sprite.costumes || []).map(costume => ({
                name: costume.name,
                bytes: new Uint8Array(Buffer.from(costume.bytes, 'base64'))
            }));
            // The stage's backdrops go to /assets/backdrops/ (design decision 11).
            return sprite.backdrops ? backdropBundle(costumes) : spriteBundle(sprite.name, costumes);
        });
        const result = await uploadSprites(new Files(this._repl), bundles, {
            abortSignal,
            onBytes: (path, written, total) => this._uploadBytes(path, written, total),
            onProgress: message => this._uploadStdout(message)
        });
        if (result.skipped && !result.written) this._uploadStdout('Sprite costumes and backdrops are up to date.\n');
    }

    /**
     * Write the sounds a program plays to /assets/sounds/ (device-link `uploadSounds`: one flat directory with
     * an index.json mapping names to files, files the board already has are skipped by hash).
     * @param {Array.<{name: string, bytes: string}>} sounds - encoded WAVs, base64 bytes.
     * @param {AbortSignal} abortSignal - the upload's abort signal.
     */
    async _uploadSounds (sounds, abortSignal) {
        const {Files, soundBundle, uploadSounds} = deviceLink();
        await this._repl.enterRaw({softReset: true});
        this._uploadStage('send');
        const bundle = soundBundle(sounds.map(sound => ({
            name: sound.name,
            bytes: new Uint8Array(Buffer.from(sound.bytes, 'base64'))
        })));
        const result = await uploadSounds(new Files(this._repl), bundle, {
            abortSignal,
            onBytes: (path, written, total) => this._uploadBytes(path, written, total),
            onProgress: message => this._uploadStdout(message)
        });
        if (result.skipped && !result.written) this._uploadStdout('Sounds are up to date.\n');
    }

    /**
     * Flash the board's firmware and identify the board again.
     * @param {object} firmware - the board's firmware descriptor: either a manifest with `images: [{name, addr,
     * url}]` or the legacy `{bootloader, partitionTable, app}` entries of `{addr, url}`, plus `flashSize`,
     * `flashFreq`, optional `flashMode` and `version`; or, with `flasher: 'daplink'`, `images: [{name, url,
     * usbBoardIds}]` of .hex files.
     * @param {?Object.<string, Uint8Array>} [files] - images the user chose (file name -> bytes) instead of
     * downloading them; checked against the descriptor's sha256 the same way.
     */
    async _flashFirmware (firmware, files = null) {
        if (firmware.flasher === 'daplink') {
            await this._flashThroughDaplink(firmware, files);
        } else if (this._session && deviceLink().isWireless(this._connection)) {
            await this._updateOverTheAir(firmware, files);
        } else {
            await this._flashWithEsptool(firmware, files);
        }
        this._notify('uploadSuccess', {aborted: false});
    }

    /**
     * Install a .hex through the board's DAPLink interface chip over WebUSB (device-link `flashHex`). The serial
     * port stays open: the interface chip keeps it while it restarts the board.
     * @param {object} firmware - the descriptor (`images` with `usbBoardIds`).
     * @param {?Object.<string, Uint8Array>} [files] - images the user chose instead of downloading them.
     */
    async _flashThroughDaplink (firmware, files = null) {
        const {flashHex, realClock, requestDaplinkDevice, sleep} = deviceLink();
        this._notify('setUploadAbortEnabled', false);
        // The browser's list of USB devices needs the click that started the install: ask before the download.
        this._uploadStdout('Looking for the board\'s USB interface...\n');
        const fake = daplinkForTests;
        const device = await (fake ? requestDaplinkDevice(fake.usb) : requestDaplinkDevice());
        const chosen = fetcherForFiles(files);
        // The interface reports after every 62 bytes it takes: the dialog hears of each percentage once.
        let reported = -1;
        await flashHex(device, firmware, Object.assign({
            onLog: line => this._uploadStdout(`${line}\n`),
            onProgress: (image, written, total) => {
                const percent = Math.round((written / total) * 100);
                if (percent === reported) return;
                reported = percent;
                this._uploadStdout(`Writing ${image}: ${percent}%\n`);
            }
        }, chosen ? {fetchImage: chosen} : {}, fake ? {dapjs: fake.dapjs} : {}));
        if (!this._session) return; // nothing was scanned before: the dialog identifies the board itself
        // What the REPL session knew of the board is gone with the old software.
        this._files = null;
        for (let attempt = 0; attempt < DAPLINK_BOOT_ATTEMPTS; attempt++) {
            try {
                await this._ensureSession({timeoutMs: POST_FLASH_REACQUIRE_TIMEOUT_MS});
                const {name} = await this._classifyBoard();
                if (this._compatibility.state !== 'no-firmware' || attempt === DAPLINK_BOOT_ATTEMPTS - 1) {
                    this._uploadStdout(`[link] ${this._compatibility.reason}\n`);
                    this._reportBoard(name);
                    return;
                }
            } catch (e) {
                log.warn(`WebSerialLinkSocket: could not probe the board after the install: ${e.message}`);
                return;
            }
            // still starting: MicroPython makes its filesystem on the first start
            await sleep(realClock, DAPLINK_BOOT_PAUSE_MS);
        }
    }

    /**
     * Install the board's firmware over its own Bluetooth or Wi-Fi link, into its other slot (device-link
     * `updateFirmware`): only the application image, the bootloader and the partition table stay.
     * @param {object} firmware - the descriptor.
     * @param {?Object.<string, Uint8Array>} [files] - images the user chose instead of downloading them.
     */
    async _updateOverTheAir (firmware, files = null) {
        const {normalizeManifest, downloadImages, fetchImage, updateFirmware} = deviceLink();
        this._notify('setUploadAbortEnabled', false);
        const runs = this._compatibility && this._compatibility.firmwareType;
        const type = runs && this._link && this._link.types.find(({id}) => id === runs);
        if (type && !(type.firmware && type.firmware.version === firmware.version)) {
            // another type has another partition table, and may not fit into the slot this one leaves
            throw new Error('Another firmware type needs the USB cable: it divides the board\'s memory differently');
        }
        const manifest = normalizeManifest(firmware);
        const image = manifest.images.find(({name, url}) => name === 'app' || /(^|\/)micropython\.bin$/.test(url));
        if (!image) throw new Error('This firmware has no application image to send to the board');
        this._uploadStdout(`Getting ${image.name}...\n`);
        const [data] = await downloadImages(Object.assign({}, manifest, {images: [image]}),
            fetcherForFiles(files) || fetchImage);
        const says = {
            prepare: 'The board restarts into update mode, without its program...\n',
            check: 'The board checks what it got...\n',
            restart: 'The board restarts with the new firmware...\n'
        };
        let reported = -1;
        const {to} = await updateFirmware(this._repl, this._session, data, {
            onStage: stage => says[stage] && this._uploadStdout(says[stage]),
            onProgress: (written, total) => {
                const percent = Math.round((written / total) * 100);
                if (percent === reported) return;
                reported = percent;
                this._uploadStdout(`Writing ${image.name}: ${percent}%\n`);
            }
        });
        this._files = null;
        this._uploadStdout(`The board runs the new firmware (${to}).\n`);
        const {name} = await this._classifyBoard();
        this._reportBoard(name);
    }

    /**
     * Flash the firmware images with esptool-js through device-link, reusing the port this session holds.
     * @param {object} firmware - the descriptor.
     * @param {?Object.<string, Uint8Array>} [files] - images the user chose instead of downloading them.
     */
    async _flashWithEsptool (firmware, files = null) {
        const {flash, realClock, requestPort, sleep} = deviceLink();
        await (this._openPromise ? this._openPromise.catch(() => {}) : Promise.resolve());
        if (this._session) {
            // The board may have reset since the last operation; flash the port it has now.
            await this._ensureSession().catch(() => {});
        } else {
            // No session yet (the scan never found a board): ask for the port now.
            this._createSession(await (portProvider ? portProvider() : requestPort()));
        }
        this._notify('setUploadAbortEnabled', false);
        const chosen = fetcherForFiles(files);
        await flash(this._session.port, firmware, Object.assign({
            session: this._session,
            baudRate: FIRMWARE_FLASH_BAUDRATE,
            onLog: line => this._uploadStdout(`${line}\n`),
            onProgress: (image, written, total) =>
                this._uploadStdout(`Writing ${image}: ${Math.round((written / total) * 100)}%\n`),
            onTerminal: line => log.debug(line)
        }, chosen ? {fetchImage: chosen} : {}));

        // The flashed board reboots and re-enumerates on USB, which invalidates the port object: wait for it
        // to come back and open the port it has now, instead of the stale handle.
        let back = false;
        try {
            await this._ensureSession({timeoutMs: POST_FLASH_REACQUIRE_TIMEOUT_MS});
            back = true;
        } catch (e) {
            log.warn(`WebSerialLinkSocket: could not reopen the port after flashing: ${e.message}`);
            this._uploadStdout(`[link] the board did not come back on USB: ${e.message}\n`);
            this._notify('peripheralUnplug', {});
        }
        if (back) {
            // The image on the board changed: probe it again so the banner reflects what runs now.
            try {
                let {name} = await this._classifyBoard();
                for (let attempt = 1; attempt < FLASHED_BOOT_ATTEMPTS &&
                    this._compatibility.state === 'unknown-build'; attempt++) {
                    await sleep(realClock, FLASHED_BOOT_PAUSE_MS);
                    ({name} = await this._classifyBoard());
                }
                this._uploadStdout(`[link] ${this._compatibility.reason}\n`);
                // the board's name changed with its software: report it with the verdict
                this._reportBoard(name);
            } catch (e) {
                log.warn(`WebSerialLinkSocket: could not probe the board after flashing: ${e.message}`);
            }
        }
    }
}

// Transport selection and the flash strategy live in device-link; expose them for the GUI and the unit tests.
WebSerialLinkSocket.selectTransport = env => deviceLink().selectTransport(env);
WebSerialLinkSocket.getTransportPreference = () => deviceLink().getTransportPreference();
WebSerialLinkSocket.selectSerialApi = () => deviceLink().selectSerialApi();
WebSerialLinkSocket.chooseFlashStrategy = bridgeInfo => deviceLink().chooseFlashStrategy(bridgeInfo);

module.exports = WebSerialLinkSocket;
