# The web in the simulation

A program in the **Simulation** tab can read real web pages: your browser fetches them. The simulated board is always in a Wi-Fi network, so
**join Wi-Fi** works with any name. But a browser is stricter than a board, and some things only work on a real one.

## What works

- The blocks **text from**, **lines from**, **JSON from**, **picture from** and **save … as file**, when the site allows it.
- MP3 radio stations that allow it, with the extension **Audio streams**.

These services allowed it when we last tried (January 2027). None of them needs a key:

| Service | What for |
|---|---|
| `https://api.open-meteo.com` | weather as JSON |
| `https://en.wikipedia.org/api/rest_v1/page/summary/Robot` | the start of a Wikipedia article as JSON |
| `https://api.wheretheiss.at/v1/satellites/25544` | where the space station is |
| `https://raw.githubusercontent.com` | files on GitHub |
| `https://picsum.photos/200` | a random photo |
| `http://stream.radioparadise.com/mp3-128` | MP3 radio |

## Why a site is blocked

Under the simulation you see which site gave nothing, and the reason:

| Reason | What it means |
|---|---|
| It does not allow other web pages to read it | The site is there. Browsers let a web page read another site only when that site agrees. This protects you: otherwise any page could read your mail or your bank with your login. Most news sites, shops and other ordinary websites do not agree. |
| No secure answer (https) | The editor itself came over https, and then browsers block plain http. A wrong address looks the same. |
| It is in your own network | Browsers do not let this page read your router, printer or another board. |
| The connection is not for a web page | Chat servers, time servers and the like. A browser only speaks to web servers. |
| Nothing was sent | The simulation gets pages. It does not send data to a site. |
| Nothing answers | The address is probably wrong. |

MakerBlocks cannot switch these rules off. **A real board has none of them:** upload the program and try it there.

## What else needs a real board

- Visiting the board from another device, for example a stream that it shares.
- Messages between boards.
- **connect TCP**, and **set clock from the internet**.
