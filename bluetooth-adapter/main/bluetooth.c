// Finds, pairs and plays to Bluetooth headsets and speakers. SPDX-License-Identifier: MIT
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include "esp_a2dp_api.h"
#include "esp_a2dp_legacy_api.h"
#include "esp_avrc_api.h"
#include "esp_bt.h"
#include "esp_bt_device.h"
#include "esp_bt_main.h"
#include "esp_gap_bt_api.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "nvs.h"
#include "adapter.h"

#define MOST 16 // devices kept from a search

typedef struct {
    esp_bd_addr_t address;
    char name[64]; // "": not known yet
    const char *kind;
    int rssi;
} device_t;

static SemaphoreHandle_t lock;
static device_t devices[MOST];
static int device_count;
static bool finding, connect_after; // connect_after: the search has to stop first
static int asking = -1;             // the device whose name is being asked for
static enum { FREE, CONNECTING, CONNECTED, PLAYING } state;
static device_t peer;
static bool own_volume; // the headset changes its volume itself
static int volume = 50;

static const char *hex(const uint8_t *a, char *out) {
    sprintf(out, "%02x:%02x:%02x:%02x:%02x:%02x", a[0], a[1], a[2], a[3], a[4], a[5]);
    return out;
}

// The names of paired devices: the Bluetooth stack keeps their addresses only.
static void name_key(const uint8_t *a, char *key) {
    sprintf(key, "%02x%02x%02x%02x%02x%02x", a[0], a[1], a[2], a[3], a[4], a[5]);
}

static void keep_name(const device_t *d) {
    nvs_handle_t h;
    char key[13], old[sizeof(d->name)] = "";
    size_t size = sizeof(old);
    if (d->name[0] && nvs_open("names", NVS_READWRITE, &h) == ESP_OK) {
        name_key(d->address, key);
        if (nvs_get_str(h, key, old, &size) != ESP_OK || strcmp(old, d->name)) {
            nvs_set_str(h, key, d->name);
            nvs_commit(h);
        }
        nvs_close(h);
    }
}

static void kept_name(device_t *d) {
    nvs_handle_t h;
    char key[13];
    size_t size = sizeof(d->name);
    if (nvs_open("names", NVS_READONLY, &h) == ESP_OK) {
        name_key(d->address, key);
        if (nvs_get_str(h, key, d->name, &size) != ESP_OK) {
            d->name[0] = 0;
        }
        nvs_close(h);
    }
}

static void forget_one(const uint8_t *address) {
    nvs_handle_t h;
    char key[13];
    esp_bt_gap_remove_bond_device((uint8_t *)address);
    if (nvs_open("names", NVS_READWRITE, &h) == ESP_OK) {
        name_key(address, key);
        nvs_erase_key(h, key);
        nvs_commit(h);
        nvs_close(h);
    }
}

// What a device says it is; NULL: nothing that plays sound.
static const char *kind_of(uint32_t cod) {
    if (!esp_bt_gap_is_valid_cod(cod)) {
        return NULL;
    }
    if (esp_bt_gap_get_cod_major_dev(cod) == ESP_BT_COD_MAJOR_DEV_AV) {
        switch (esp_bt_gap_get_cod_minor_dev(cod)) {
            case 1: return "headset";
            case 2: return "handsfree";
            case 4: return "microphone";
            case 5: return "speaker";
            case 6: return "headphones";
            case 7: return "portable";
            case 8: return "car";
            default: return "sound";
        }
    }
    return esp_bt_gap_get_cod_srvc(cod) & ESP_BT_COD_SRVC_RENDERING ? "sound" : NULL;
}

static void name_from(uint8_t *eir, char *name, size_t size) {
    uint8_t length = 0;
    uint8_t *text = esp_bt_gap_resolve_eir_data(eir, ESP_BT_EIR_TYPE_CMPL_LOCAL_NAME, &length);
    if (!text) {
        text = esp_bt_gap_resolve_eir_data(eir, ESP_BT_EIR_TYPE_SHORT_LOCAL_NAME, &length);
    }
    if (text) {
        length = length < size - 1 ? length : size - 1;
        memcpy(name, text, length);
        name[length] = 0;
    }
}

static void found(int i) {
    char a[18];
    say("found %d %s %d %s %s", i + 1, devices[i].kind, devices[i].rssi, hex(devices[i].address, a), devices[i].name);
}

static void on_result(esp_bt_gap_cb_param_t *p) {
    uint32_t cod = 0;
    int rssi = -127;
    char name[64] = "";
    for (int i = 0; i < p->disc_res.num_prop; i++) {
        esp_bt_gap_dev_prop_t *x = p->disc_res.prop + i;
        if (x->type == ESP_BT_GAP_DEV_PROP_COD) {
            cod = *(uint32_t *)x->val;
        } else if (x->type == ESP_BT_GAP_DEV_PROP_RSSI) {
            rssi = *(int8_t *)x->val;
        } else if (x->type == ESP_BT_GAP_DEV_PROP_EIR) {
            name_from(x->val, name, sizeof(name));
        } else if (x->type == ESP_BT_GAP_DEV_PROP_BDNAME && !name[0]) {
            int n = x->len < (int)sizeof(name) - 1 ? x->len : (int)sizeof(name) - 1;
            memcpy(name, x->val, n);
            name[n] = 0;
        }
    }
    const char *kind = kind_of(cod);
    if (!kind) {
        return;
    }
    int i = 0;
    while (i < device_count && memcmp(devices[i].address, p->disc_res.bda, 6)) {
        i++;
    }
    if (i == MOST) {
        return;
    }
    bool news = i == device_count || (name[0] && strcmp(name, devices[i].name));
    if (i == device_count) {
        device_count++;
        devices[i] = (device_t) {0};
        memcpy(devices[i].address, p->disc_res.bda, 6);
    }
    devices[i].kind = kind;
    devices[i].rssi = rssi;
    if (name[0]) {
        strcpy(devices[i].name, name);
    }
    if (news && devices[i].name[0]) {
        found(i);
    }
}

// Asks the next device that did not give its name with the search; false: all known.
static bool ask_name(void) {
    for (int i = asking + 1; i < device_count; i++) {
        if (!devices[i].name[0]) {
            asking = i;
            if (esp_bt_gap_read_remote_name(devices[i].address) == ESP_OK) {
                return true;
            }
        }
    }
    return false;
}

static void search_over(void) {
    finding = false;
    say("searched %d", device_count);
}

static void connect_now(void) {
    connect_after = false;
    char a[18];
    say("connecting %s %s", hex(peer.address, a), peer.name);
    state = CONNECTING;
    if (esp_a2d_source_connect(peer.address) != ESP_OK) {
        state = FREE;
        say("failed connect");
    }
}

static void on_gap(esp_bt_gap_cb_event_t event, esp_bt_gap_cb_param_t *p) {
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    switch (event) {
        case ESP_BT_GAP_DISC_RES_EVT:
            on_result(p);
            break;
        case ESP_BT_GAP_DISC_STATE_CHANGED_EVT:
            if (p->disc_st_chg.state == ESP_BT_GAP_DISCOVERY_STOPPED) {
                asking = -1;
                if (connect_after) {
                    finding = false;
                    connect_now();
                } else if (finding && !ask_name()) {
                    search_over();
                }
            }
            break;
        case ESP_BT_GAP_READ_REMOTE_NAME_EVT:
            if (finding && asking >= 0) {
                if (p->read_rmt_name.stat == ESP_BT_STATUS_SUCCESS) {
                    strlcpy(devices[asking].name, (char *)p->read_rmt_name.rmt_name, sizeof(devices[asking].name));
                }
                found(asking);
                if (connect_after) {
                    finding = false;
                    connect_now();
                } else if (!ask_name()) {
                    search_over();
                }
            }
            break;
        case ESP_BT_GAP_AUTH_CMPL_EVT:
            if (p->auth_cmpl.stat == ESP_BT_STATUS_SUCCESS) {
                if (!memcmp(p->auth_cmpl.bda, peer.address, 6) && p->auth_cmpl.device_name[0]) {
                    strlcpy(peer.name, (char *)p->auth_cmpl.device_name, sizeof(peer.name));
                }
                say("paired %s", (char *)p->auth_cmpl.device_name);
            } else {
                say("failed pair");
            }
            break;
        case ESP_BT_GAP_PIN_REQ_EVT: { // an old headset with a fixed code, nearly always this one
            esp_bt_pin_code_t pin = {'0', '0', '0', '0'};
            esp_bt_gap_pin_reply(p->pin_req.bda, !p->pin_req.min_16_digit, 4, pin);
            break;
        }
        case ESP_BT_GAP_CFM_REQ_EVT: // only for the device this adapter is connecting to
            esp_bt_gap_ssp_confirm_reply(p->cfm_req.bda, !memcmp(p->cfm_req.bda, peer.address, 6) && state != FREE);
            break;
        default:
            break;
    }
    xSemaphoreGiveRecursive(lock);
}

static void send_volume(void) {
    if (own_volume) {
        esp_avrc_ct_send_set_absolute_volume_cmd(1, volume * 127 / 100);
        sound_gain(100);
    } else {
        sound_gain(volume);
    }
}

static void on_a2dp(esp_a2d_cb_event_t event, esp_a2d_cb_param_t *p) {
    char a[18];
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    if (event == ESP_A2D_CONNECTION_STATE_EVT) {
        if (p->conn_stat.state == ESP_A2D_CONNECTION_STATE_CONNECTED) {
            if (memcmp(peer.address, p->conn_stat.remote_bda, 6)) {
                peer = (device_t) {0};
                memcpy(peer.address, p->conn_stat.remote_bda, 6);
            }
            if (!peer.name[0]) {
                kept_name(&peer);
            }
            keep_name(&peer);
            state = CONNECTED;
            say("connected %s %s", hex(peer.address, a), peer.name);
            sound_connected(true);
            send_volume();
            esp_a2d_media_ctrl(ESP_A2D_MEDIA_CTRL_CHECK_SRC_RDY);
        } else if (p->conn_stat.state == ESP_A2D_CONNECTION_STATE_DISCONNECTED) {
            say(state == CONNECTING ? "failed connect" : "disconnected");
            state = FREE;
            own_volume = false;
            sound_connected(false);
        }
    } else if (event == ESP_A2D_MEDIA_CTRL_ACK_EVT) {
        bool good = p->media_ctrl_stat.status == ESP_A2D_MEDIA_CTRL_ACK_SUCCESS;
        if (p->media_ctrl_stat.cmd == ESP_A2D_MEDIA_CTRL_CHECK_SRC_RDY && good) {
            esp_a2d_media_ctrl(ESP_A2D_MEDIA_CTRL_START);
        } else if (!good && state == CONNECTED) {
            say("failed sound");
        }
    } else if (event == ESP_A2D_AUDIO_STATE_EVT && state != FREE) {
        bool on = p->audio_stat.state == ESP_A2D_AUDIO_STATE_STARTED;
        if (on != (state == PLAYING)) {
            state = on ? PLAYING : CONNECTED;
            say(on ? "ready" : "paused");
        }
    }
    xSemaphoreGiveRecursive(lock);
}

static int32_t on_data(uint8_t *data, int32_t length) {
    if (!data || length <= 0) {
        return 0;
    }
    sound_fill((int16_t *)data, length / 4);
    return length & ~3;
}

// The headset's side of the remote control: what it can do, and its volume.
static void on_remote(esp_avrc_ct_cb_event_t event, esp_avrc_ct_cb_param_t *p) {
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    if (event == ESP_AVRC_CT_CONNECTION_STATE_EVT && p->conn_stat.connected) {
        esp_avrc_ct_send_get_rn_capabilities_cmd(0);
    } else if (event == ESP_AVRC_CT_GET_RN_CAPABILITIES_RSP_EVT) {
        own_volume = esp_avrc_rn_evt_bit_mask_operation(ESP_AVRC_BIT_MASK_OP_TEST, &p->get_rn_caps_rsp.evt_set,
            ESP_AVRC_RN_VOLUME_CHANGE);
        send_volume();
        if (own_volume) {
            esp_avrc_ct_send_register_notification_cmd(2, ESP_AVRC_RN_VOLUME_CHANGE, 0);
        }
    } else if (event == ESP_AVRC_CT_CHANGE_NOTIFY_EVT && p->change_ntf.event_id == ESP_AVRC_RN_VOLUME_CHANGE) {
        volume = (p->change_ntf.event_parameter.volume * 100 + 63) / 127;
        say("volume %d", volume);
        esp_avrc_ct_send_register_notification_cmd(2, ESP_AVRC_RN_VOLUME_CHANGE, 0);
    }
    xSemaphoreGiveRecursive(lock);
}

// The buttons on the headset.
static void on_button(esp_avrc_tg_cb_event_t event, esp_avrc_tg_cb_param_t *p) {
    if (event == ESP_AVRC_TG_PASSTHROUGH_CMD_EVT && p->psth_cmd.key_state == ESP_AVRC_PT_CMD_STATE_PRESSED) {
        const char *name = "other";
        switch (p->psth_cmd.key_code) {
            case ESP_AVRC_PT_CMD_PLAY: name = "play"; break;
            case ESP_AVRC_PT_CMD_PAUSE: name = "pause"; break;
            case ESP_AVRC_PT_CMD_STOP: name = "stop"; break;
            case ESP_AVRC_PT_CMD_FORWARD: name = "next"; break;
            case ESP_AVRC_PT_CMD_BACKWARD: name = "previous"; break;
            case ESP_AVRC_PT_CMD_VOL_UP: name = "louder"; break;
            case ESP_AVRC_PT_CMD_VOL_DOWN: name = "quieter"; break;
        }
        say("button %s", name);
    }
}

void bluetooth_start(void) {
    lock = xSemaphoreCreateRecursiveMutex();
    ESP_ERROR_CHECK(esp_bt_controller_mem_release(ESP_BT_MODE_BLE));
    esp_bt_controller_config_t controller = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_bt_controller_init(&controller));
    ESP_ERROR_CHECK(esp_bt_controller_enable(ESP_BT_MODE_CLASSIC_BT));
    esp_bluedroid_config_t host = BT_BLUEDROID_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_bluedroid_init_with_cfg(&host));
    ESP_ERROR_CHECK(esp_bluedroid_enable());

    esp_bt_gap_set_device_name("MakerBlocks");
    esp_bt_gap_register_callback(on_gap);
    esp_bt_io_cap_t none = ESP_BT_IO_CAP_NONE; // no screen and no keys: pairs without a code
    esp_bt_gap_set_security_param(ESP_BT_SP_IOCAP_MODE, &none, sizeof(none));
    esp_bt_gap_set_pin(ESP_BT_PIN_TYPE_VARIABLE, 0, (esp_bt_pin_code_t) {0});

    esp_avrc_ct_register_callback(on_remote);
    esp_avrc_ct_init();
    esp_avrc_tg_register_callback(on_button);
    esp_avrc_tg_init();
    esp_avrc_psth_bit_mask_t keys = {0};
    const uint8_t taken[] = {ESP_AVRC_PT_CMD_PLAY, ESP_AVRC_PT_CMD_PAUSE, ESP_AVRC_PT_CMD_STOP, ESP_AVRC_PT_CMD_FORWARD,
        ESP_AVRC_PT_CMD_BACKWARD, ESP_AVRC_PT_CMD_VOL_UP, ESP_AVRC_PT_CMD_VOL_DOWN};
    for (size_t i = 0; i < sizeof(taken); i++) {
        esp_avrc_psth_bit_mask_operation(ESP_AVRC_BIT_MASK_OP_SET, &keys, taken[i]);
    }
    esp_avrc_tg_set_psth_cmd_filter(ESP_AVRC_PSTH_FILTER_SUPPORTED_CMD, &keys);

    esp_a2d_register_callback(on_a2dp);
    esp_a2d_source_register_data_callback(on_data);
    esp_a2d_source_init();
    // a paired headset that is switched on may connect by itself; nobody can find this board
    esp_bt_gap_set_scan_mode(ESP_BT_CONNECTABLE, ESP_BT_NON_DISCOVERABLE);
}

void bluetooth_find(int seconds) {
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    if (finding || state == CONNECTING) {
        say("busy");
    } else {
        int units = seconds * 100 / 128;
        device_count = 0;
        asking = -1;
        finding = esp_bt_gap_start_discovery(ESP_BT_INQ_MODE_GENERAL_INQUIRY, units < 1 ? 1 : units > 48 ? 48 : units, 0) == ESP_OK;
        say(finding ? "finding" : "failed find");
    }
    xSemaphoreGiveRecursive(lock);
}

void bluetooth_stop_finding(void) { esp_bt_gap_cancel_discovery(); }

// Fills `out` from the search's list or the paired devices; false: nobody of that name.
static bool look_up(const char *who, device_t *out) {
    char *end;
    long n = strtol(who, &end, 10);
    if (*who && !*end && n >= 1 && n <= device_count) {
        *out = devices[n - 1];
        return true;
    }
    for (int i = 0; *who && i < device_count; i++) {
        if (!strncasecmp(devices[i].name, who, strlen(who))) {
            *out = devices[i];
            return true;
        }
    }
    int count = MOST;
    esp_bd_addr_t known[MOST];
    if (esp_bt_gap_get_bond_device_list(&count, known) != ESP_OK) {
        return false;
    }
    for (int i = 0; i < count; i++) {
        char a[18];
        device_t d = {0};
        memcpy(d.address, known[i], 6);
        kept_name(&d);
        if (!*who || !strcasecmp(hex(known[i], a), who) || (d.name[0] && !strncasecmp(d.name, who, strlen(who)))) {
            *out = d;
            return true;
        }
    }
    return false;
}

void bluetooth_connect(const char *who) {
    device_t d;
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    if (state != FREE) {
        say("busy");
    } else if (!look_up(who, &d)) {
        say("unknown %s", who);
    } else {
        peer = d;
        if (finding) {
            connect_after = true;
            if (asking < 0) {
                esp_bt_gap_cancel_discovery();
            }
        } else {
            connect_now();
        }
    }
    xSemaphoreGiveRecursive(lock);
}

void bluetooth_disconnect(void) {
    if (state == FREE) {
        say("disconnected");
    } else {
        esp_a2d_source_disconnect(peer.address);
    }
}

void bluetooth_forget(const char *who) {
    device_t d;
    int count = MOST;
    esp_bd_addr_t known[MOST];
    if (!strcmp(who, "all")) {
        if (esp_bt_gap_get_bond_device_list(&count, known) == ESP_OK) {
            for (int i = 0; i < count; i++) {
                forget_one(known[i]);
            }
        }
        say("forgotten");
    } else if (*who && look_up(who, &d)) {
        forget_one(d.address);
        say("forgotten");
    } else {
        say("unknown %s", who);
    }
}

void bluetooth_known(void) {
    int count = MOST;
    esp_bd_addr_t known[MOST];
    char a[18];
    if (esp_bt_gap_get_bond_device_list(&count, known) != ESP_OK) {
        count = 0;
    }
    for (int i = 0; i < count; i++) {
        device_t d = {0};
        memcpy(d.address, known[i], 6);
        kept_name(&d);
        say("known %s %s", hex(known[i], a), d.name);
    }
    say("knows %d", count);
}

void bluetooth_volume(int percent) {
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    volume = percent < 0 ? 0 : percent > 100 ? 100 : percent;
    send_volume();
    say("volume %d", volume);
    xSemaphoreGiveRecursive(lock);
}

void bluetooth_state(void) {
    xSemaphoreTakeRecursive(lock, portMAX_DELAY);
    static const char *const NAMES[] = {"free", "connecting", "connected", "ready"};
    say("state %s%s volume %d%s frames %u", NAMES[state], finding ? " finding" : "", volume, own_volume ? " own" : "",
        (unsigned)sound_asked());
    if (state == CONNECTED || state == PLAYING) { // for a board that started while the headset was connected
        char a[18];
        say("connected %s %s", hex(peer.address, a), peer.name);
        if (state == PLAYING) {
            say("ready");
        }
    }
    xSemaphoreGiveRecursive(lock);
}

bool bluetooth_connected(void) { return state == CONNECTED || state == PLAYING; }

bool bluetooth_busy(void) { return finding || state == CONNECTING; }
