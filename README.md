# anosys-apps

Small, open-source apps that put your own data from [Anosys](https://anosys.ai), the analytics and observability platform, on hardware you already have: a desk
display, a status light, a spare screen. Each app lives in its own folder, runs on its own, and connects to Anosys
the same way.

## Apps

| App | Runs on | What it does |
| --- | --- | --- |
| [Website Visitors Tracker](busy-bar/visitors) | [BUSY Bar](https://busy.app) | Live visitors to your own website (any site with the Anosys tracker): humans and bots today, where each visitor came from and which page they opened, the last 100 visits, and a per-domain breakdown. |

<p align="center">
  <img src="busy-bar/visitors/screenshots/live-total.png" width="540" alt="Website Visitors Tracker on a BUSY Bar: 41 humans, 61 bots, 102 visits today">
</p>

More devices are on the way. If you'd like to see Anosys on something specific, open an issue.

## How the apps connect to Anosys

Every app follows the same three steps, so if you've set up one you know how the next one works.

1. **Create a free Anosys account** at [console.anosys.ai](https://console.anosys.ai).
2. **Create an MCP key** under *My Profile > MCP Keys*. Keys are read-only by default, which is all most apps need.
   An app that creates things for you (for example a new tracking pixel) asks for a read+write key and says so.
3. **Point the app at your data.** For website apps that's a pixel key, copied from *Collect* in the console, or
   created by the app itself.

Under the hood the apps call the Anosys MCP endpoint (`https://console.anosys.ai/mcp`) over plain HTTPS. A few
rules they all stick to:

- **Read-only and bounded.** Queries go through `query_readonly` and ask for a fixed, clock-aligned window
  (say 10:05 to 10:10) with literal timestamps, so each one scans only those minutes and the server can cache it.
- **Your key stays on your device.** Apps keep it in the device's own settings and send it only to Anosys.
- **Identified traffic.** Each request carries an `X-Client: <app>/<version>` header, so usage can be counted from
  Anosys's own logs. No separate analytics, no tracking pixel inside the apps.
- **Polite on failure.** A refused key is never retried in a loop, and a `429` waits exactly as long as
  `Retry-After` says.

## Repository layout

```
anosys-apps/
  README.md                this file
  LICENSE                  MIT, covers every app
  busy-bar/
    visitors/              one app: its code, tools, screenshots, README and changelog
  <device>/
    <app>/                 the same shape for every new app
```

Each app folder has its own README with setup, screenshots and a development section, plus a `CHANGELOG.md`.
Device-specific build files (lock files, store manifests) stay inside the app's folder.

## Adding an app

- Put it in `<device>/<app>/`, with a README that starts with a screenshot and a one-line description.
- Use the setup flow above. Don't invent a new way to sign in.
- Send `X-Client: <device>-<app>/<version>` with every Anosys request.
- Keep secrets out of the repo. Local tools read keys from `~/.config/anosys-apps/<device>/`.
- Test against real data before opening a pull request, and say in the PR how you tested it.

## Questions and problems

Email [support@anosys.ai](mailto:support@anosys.ai), or open an issue in this repository. For a problem with
an app, say which app and version, and paste what the device shows (most apps print the failing request on screen).

## Privacy

The apps show data your Anosys pixels already collected about visitors to your own sites, such as approximate
location, network and pages viewed. They don't collect anything new. See the
[Anosys privacy policy](https://anosys.ai/legal.html).

## License

[MIT](LICENSE)
