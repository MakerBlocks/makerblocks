# Keys and gestures in the simulation

A mouse presses one thing at a time. In the **Simulation** tab your keyboard can press the buttons of the board too, several at once.

## Keys for buttons

Every button has a small label with its key. The buttons of the board and its parts start with **1**, **2**, **3** and so on. On the
C3 MiniTV, K1 is **1** and K2 is **2**: hold both, and **when button K1+K2 pressed** starts.

The keys work while a program runs and the Simulation tab is open, but not while you type somewhere.

**To choose another key**

1. Click the label, for example **Key 1**. It now says **Press a key…**
2. Press the key you want. Escape leaves everything as it was, and **No key** takes the key away.

If the key already presses something else, you are asked:

| Choice | What happens |
|---|---|
| **Move it here** | The other button has no key any more. |
| **Use it for both** | One key presses both buttons at the same time. |
| **Cancel** | Nothing changes. |

Letters, digits and punctuation marks can be used. Enter, the space bar, Tab, Escape, the arrows, + and − cannot, because the page and the 3D
view need them.

Joysticks and keypads can have keys as well: open **Keys** on their card. They have none until you choose them. Your keys are saved with
the project.

## While the program starts

The simulation needs a moment to start. You can press a button or touch the screen at once: the program gets it as soon as it looks.

## Gestures on a touch screen

Below a touch screen is a list: swipe up, down, left and right, tap, double tap, long press. Choose one and click **Do it** while the program runs. A white dot
shows the finger. You can give a gesture a key, too.

You can also swipe on the simulated screen with the mouse or a finger.

The touch screen starts together with the display. If your program has no **when board starts** block, add one, or the board does not notice any touch. This is
the same on a real board.

The ESP32-P4 does not recognise gestures by itself. There the finger moves, and your program sees where it is.

## Buttons in 3D

Click the name of a button below the 3D view: the board turns until you see it. If your computer has a touch screen, two fingers can press
two buttons.
