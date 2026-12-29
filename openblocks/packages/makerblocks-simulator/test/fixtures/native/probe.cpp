// An extension that uses what the simulator gives an extension's C++. native.test.js runs what
// `make-fixtures.ts` built of it.
#include "pxt.h"
#include "nrf.h"

namespace probe {
int made = 7;
struct Made {
    Made() { made = 42; }
} theMade;

//%
int started() { return made; }
//%
float half(float x) { return x / 2; }
//%
bool isBoth(bool a, bool b = true) { return a && b; }
//%
int blink(int pin, int us) {
    uint32_t from = system_timer_current_time_us();
    MicroBitPin *p = getPin(pin);
    p->setDigitalValue(1);
    wait_us(us);
    p->setDigitalValue(0);
    return system_timer_current_time_us() - from;
}
//%
int level(int pin) { return getPin(pin)->getDigitalValue(); }
//%
void dim(int pin, int value) { getPin(pin)->setAnalogValue(value); }
//%
void turn(int pin, int angle) { getPin(pin)->setServoValue(angle); }
//%
int registers(int pin) {
    NRF_P0->DIRSET = 1 << pin;
    NRF_P0->OUTSET = 1 << pin;
    int high = (NRF_P0->IN >> pin) & 1;
    NRF_P0->OUTCLR = 1 << pin;
    return high * 2 + ((NRF_P0->IN >> pin) & 1);
}
//%
int ask(int address, int reg) {
    char data[1] = {(char)reg};
    if (uBit.i2c.write(address << 1, data, 1) != MICROBIT_OK)
        return -1;
    uBit.i2c.read(address << 1, data, 1);
    return (uint8_t)data[0];
}
//%
String greet(String name) {
    ManagedString s = MSTR(name);
    return PSTR(ManagedString("hello ") + s);
}
//%
Buffer twice(Buffer data) {
    Buffer out = mkBuffer(NULL, data->length * 2);
    for (int i = 0; i < data->length; i++)
        out->data[i * 2] = out->data[i * 2 + 1] = data->data[i];
    data->data[0] = 99;
    return out;
}
//%
int sum(RefCollection *list) {
    int all = 0;
    for (unsigned i = 0; i < list->length(); i++)
        all += toInt(list->getAt(i));
    list->head.set(0, fromInt(all));
    return all;
}
//%
void say(int n) { uBit.serial.printf("n=%d\r\n", n); }
//%
void write(int n) {
    printf("%d %s\r\n", n, "times");
    puts("done");
}
//%
void onNews(Action body) { registerWithDal(4242, 1, body); }
//%
void news() { MicroBitEvent(4242, 1); }
//%
void with(Action body, int n) { runAction1(body, fromInt(n)); }

int pulse = 0;
void onPulse(MicroBitEvent e) { pulse = e.timestamp; }
//%
void watch(int pin) {
    MicroBitPin *p = getPin(pin);
    p->eventOn(MICROBIT_PIN_EVENT_ON_PULSE);
    uBit.messageBus.listen(p->id, MICROBIT_PIN_EVT_PULSE_HI, onPulse);
}
//%
int lastPulse() { return pulse; }

int ticks = 0;
void onTick(MicroBitEvent) { ticks++; }
//%
void every(int ms) {
    uBit.messageBus.listen(777, 1, onTick);
    system_timer_event_every(ms, 777, 1);
}
//%
int ticked() { return ticks; }
//%
int waitForTicks(int n) {
    int from = ticks;
    while (ticks < from + n)
        fiber_sleep(1);
    return ticks;
}

void loop() {}
//%
void background() { create_fiber(loop); }
//%
void show() { uBit.display.scroll("hi"); }
//%
int typed() { return uBit.serial.eventAfter(1); }
} // namespace probe
