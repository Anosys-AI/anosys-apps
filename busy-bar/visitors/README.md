# Website Visitors Tracker for the BUSY Bar

Watch **your own website's** visitors live on your desk. Any site you run (a blog, a store, docs, a SaaS app)
works: add one tracking tag from the free [Anosys](https://anosys.ai) analytics platform, and your
[BUSY Bar](https://busy.app) shows humans and bots so far today, where each new visitor is and which page they
opened, the last 100 visits, and a breakdown per domain.

<p align="center"><img src="screenshots/live-total.png" width="600" alt="Today: 244 humans, 212 bots, 456 visits, ahead of yesterday; the time on the right"></p>

It runs on the bar itself. Once it's set up, your computer can be off.

## Setup

You need a BUSY Bar on Wi-Fi and a free Anosys account. Everything below is typed into the app's settings on the
bar's web page (*Apps > Website Visitors Tracker > Settings*).

1. **Anosys MCP key.** Sign up at [console.anosys.ai](https://console.anosys.ai), open *My Profile > MCP Keys* and
   create a key. Paste it into **Anosys MCP key**.
2. **Your website's pixel.** Either:
   - paste its key into **Pixel key**. You'll find it in the console under *Collect > your pixel > Integration
     options > Impression*. Pasting the whole `<script>` tag works too; the app picks the key out of it.
   - or type a name, such as `my-blog`, into **Create pixel**, and the app creates the pixel for you. This needs a
     read+write MCP key. With a read-only key, create the pixel in the console and paste its key instead.
3. **Tracking code.** If the pixel is new, add the tracker to your site's `<head>`. Turn on **Show tracking code**
   and the bar's back screen shows the exact tag. It also shows it by itself after the app creates a pixel, until
   the first visit comes in.

Want to look around first? Turn on **Demo mode** and the app runs on sample data, no account needed.

## What you see

**Live.** The figure and the robot head are today's humans and bots, counted since midnight. In the middle is
today's total, on the right the time. On a quiet site the time gets the big digits instead (see *Layout*). While
the bar is checking Anosys, the colon blinks.

<p align="center"><img src="screenshots/live-clock.png" width="600" alt="Clock-first layout: humans and bots on the left, the time in big digits"></p>

**New visitors.** When a refresh finds visitors, each one gets a moment on screen: a coloured bar (green for a
person, orange for a bot), then their country's flag, their city and the page they opened. The bar beeps once, unless you turn that off.

<p align="center"><img src="screenshots/card.png" width="600" alt="A visitor card: a person from Lisbon, Portugal, scrolling to the page they opened"></p>

**Today's visits.** Turn the wheel left to step back through the last 100 visits, newest first, and right to come
forward. Press the round button for the full record. The back screen always shows the details.

<p align="center">
  <img src="screenshots/browse.png" width="600" alt="Browsing today's visits: a bot from Boardman at 14:38"><br>
  <img src="screenshots/visit-back.png" width="300" alt="Back screen: time, pages, place, network and domain of the visit">
</p>

**Compared with yesterday.** The small arrow on the live screen is green when today is ahead of yesterday at this
time, and red when it's behind. When today passes a round number of visits (100, 500, 1k...) or beats your best day,
the bar celebrates for a few seconds.

**Today by hour.** Press the horizontal bar for a chart of the day: one bar an hour, humans on top of bots. The
arrow in the corner climbs or falls with the comparison to yesterday, and the back screen has the numbers.

<p align="center">
  <img src="screenshots/chart.png" width="600" alt="Today by hour: one bar an hour, with a trend arrow in the corner"><br>
  <img src="screenshots/chart-back.png" width="300" alt="Back screen: today, yesterday by now, the change, the busiest hour and the best day">
</p>

**Per domain.** After the chart comes today per domain the pixel is on: the domain, then humans and bots with their
share. It goes through every domain and a total, then returns to the live view.

<p align="center">
  <img src="screenshots/summary-site.png" width="600" alt="example.com"><br>
  <img src="screenshots/summary-numbers.png" width="600" alt="183 humans (54%), 159 bots (46%)"><br>
  <img src="screenshots/summary-back.png" width="300" alt="Back screen: humans and bots per domain, with the total">
</p>

### Buttons

| Button | What it does |
| --- | --- |
| Wheel | Turn left to browse today's visits, right to come forward |
| Round button | While browsing: the visit in full |
| Horizontal bar | Today by hour, then per domain; press again to go back |
| Back | One step out; from the live view it closes the app |

## Settings

| Setting | What it does | Default |
| --- | --- | --- |
| Anosys MCP key | Your key from console.anosys.ai | |
| Pixel key | Your website pixel's key, or its whole `<script>` tag | |
| Create pixel | A name for a new pixel, if you don't have one yet | |
| Show tracking code | The tag for your site, on the back screen | off |
| Skin | The colours, see below. Auto changes them with the time of day | Forest |
| Layout | Big digits for the total, the clock, or Auto (the clock while today has under 100 visits) | Auto |
| Refresh, minutes | How often the app checks for new visits | 5 |
| Show bot visits | Whether bots get a visitor card | on |
| Beep when visitors arrive | One short beep per refresh with visitors | on |
| Exclude IPs | Addresses to leave out, comma-separated, such as your own while you test | |
| Demo mode | Sample data instead of your own | off |

### Skins

| | |
| --- | --- |
| <img src="screenshots/skin-forest.png" width="300" alt="Forest skin"><br>Forest | <img src="screenshots/skin-anosys.png" width="300" alt="Anosys skin"><br>Anosys |
| <img src="screenshots/skin-classic.png" width="300" alt="Classic skin"><br>Classic | <img src="screenshots/skin-aurora.png" width="300" alt="Aurora skin"><br>Aurora |
| <img src="screenshots/skin-sunset.png" width="300" alt="Sunset skin"><br>Sunset | <img src="screenshots/skin-ocean.png" width="300" alt="Ocean skin"><br>Ocean |
| <img src="screenshots/skin-amber.png" width="300" alt="Amber skin"><br>Amber | <img src="screenshots/skin-mono.png" width="300" alt="Mono skin"><br>Mono |
| <img src="screenshots/skin-neon.png" width="300" alt="Neon skin"><br>Neon | <img src="screenshots/skin-lava.png" width="300" alt="Lava skin"><br>Lava |
| <img src="screenshots/skin-candy.png" width="300" alt="Candy skin"><br>Candy | <img src="screenshots/skin-ice.png" width="300" alt="Ice skin"><br>Ice |
| <img src="screenshots/skin-galaxy.png" width="300" alt="Galaxy skin"><br>Galaxy | |

## How it counts

- **A visitor** is one IP address and browser, counted once per refresh window. Someone who reads three pages in
  five minutes is one visitor; someone who stays for twenty minutes shows up in four windows.
- **Human or bot.** A visit is a bot if the browser reports automation, the user agent says it's a crawler or a
  script, the address belongs to a hosting provider, or it never ran JavaScript (it only hit the image pixel).
  Everything else is a human. It's a heuristic, and a good one, not a guarantee.
- **What's queried.** Each refresh asks Anosys for exactly one clock-aligned window, such as 10:05 to 10:10. When
  the app starts it reads today from midnight in one go, then adds each window as it closes, so the day's totals
  cost almost nothing to keep up to date. One more query, after the first refresh, reads yesterday and today by hour
  for the chart and the comparison.
- **Domains** are the root domain of the page each hit came from, so `docs.example.com` and `example.com` count
  together.

## When something goes wrong

If a call to Anosys fails, the app keeps showing the last good numbers and puts the details on the back screen:
which endpoint it called, with what, the HTTP status and the reply. A few you might see:

| Message | What it means |
| --- | --- |
| `no response: Inactivity timeout` | Anosys took longer than the bar waits. The app retries; the answer is cached by then. |
| `Anosys busy, retry m:ss` | Anosys has paused your network after too many rejected keys. The countdown is real; the app waits it out. |
| `key refused` | The MCP key was revoked, mistyped or expired. Paste a fresh one. |
| `key is read-only` | *Create pixel* needs a read+write key. Create the pixel in the console instead. |

## Questions and problems

Email [support@anosys.ai](mailto:support@anosys.ai) or open an issue. Include the app version (in the bar's app
list) and what the back screen shows; the error screen and the setup screens also show the support address.

## Development

The app is one plain JavaScript file, `src/scripts/main.js`, plus `src/appmeta` (manifest, settings, icons). It's
built with BUSY's own CLI (`npm run build`), the same build the catalog runs. The bar runs it on JerryScript, so
the code sticks to ES2017 (no `?.` or `??`).

```bash
npm install                                     # once: BUSY's CLI
tools/install.sh                                # build, install over the USB cable and launch
BAR=192.168.1.50 tools/install.sh               # the same over Wi-Fi
node tools/simulate.mjs 5                       # run the app in Node against real data, print what it draws
SIM_KEYS="encoder:-1,ok,start" node tools/simulate.mjs 5   # ...and press buttons
SIM_COUNTS="123456,7654321" node tools/simulate.mjs 5      # ...with made-up totals, to check the layout
python3 tools/screenshot.py 10.0.4.20 . live 10            # save both screens as PNG
python3 tools/render_device.py 10.0.4.20 live.png          # the front screen drawn in the device, as on the bar's web page
node tools/mcp.mjs query_readonly '{"sql":"SELECT 1"}'     # call one Anosys MCP tool
```

Local tools read from `~/.config/anosys-apps/busy-bar/`: `mcp-key`, `bar-token` (the bar's HTTP API password,
for Wi-Fi) and `local.env` (`PIXEL_KEY`, `EXCLUDE_IPS`, `SKIN`, `LAYOUT`, `DEMO`). None of these are committed.

A few things about the bar that took a while to learn:

- The bar's HTTP client gives up after a few seconds of silence. Uncached Anosys queries can take longer, so the
  app retries; Anosys caches the finished result for ten minutes, so the retry is fast.
- Drawing the same elements again restarts any scrolling text. The app only sends what changed.
- The bar shows its own "Loading..." whenever an app has nothing on a display. Between screens, delete elements by
  id and keep a background up.
- Elements stay on screen until they're replaced. Screens that follow each other quickly reuse the same element
  ids, so they swap without a blank frame.
- A setting with `max_length` over 255 makes the whole settings page invalid.

See [CHANGELOG.md](CHANGELOG.md) for what changed between versions.
