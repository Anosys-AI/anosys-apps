# Changelog

## 0.4.0

- Today by hour: press the horizontal bar for a chart of today's visits, humans over bots, with an arrow that climbs
  when you're ahead of yesterday at this time and falls when you're behind.
- The live screen has a small arrow for the same comparison. The back screen shows it as a percentage.
- A short celebration when today passes 100, 500, 1k visits and so on, or beats your best day.
- Country flags on visitor cards.
- New look: every skin has soft gradients. New skins: Forest (the new default), Neon, Lava, Candy, Ice and Galaxy,
  plus Classic (the original flat colours) and Auto, which changes with the time of day. The skin you chose stays.
- No more "Loading..." between screens, and the live screen no longer draws over the loading screen at start-up.
- The loading text scrolls out from behind the logo.

## 0.3.3

- Works with BUSY Bar firmware 1.6.2: the loading screen shows again (1.6.2 rejects a screen update when two parts of it share a name).

## 0.3.2

- The loader reads "website visitor tracker (by anosys)".

## 0.3.1

- Clearer descriptions: the app tracks your own website, using Anosys analytics.

## 0.3.0

- One pixel per bar, set up from the app's settings: paste a pixel key, or let the app create one through the
  Anosys MCP. Domains are picked up from the data instead of a fixed list.
- New loader, six skins and a Layout setting (big total, big clock, or Auto).
- Today's humans and bots are cumulative since midnight, with icons instead of H and B, and a custom digit font
  that stays readable at 7 pixels. Large counts shorten to k, M and B, and the layout adjusts to fit.
- Visitor cards show the place and the page opened.
- The wheel browses today's last 100 visits; the horizontal bar shows today per domain.
- Image-pixel hits (no JavaScript, mostly bots) are counted alongside JavaScript page views.
- Errors show the endpoint, parameters, status and reply on the back screen. Refused keys and rate limits back off
  instead of retrying.
- Demo mode with sample data.

## 0.2.0

- Daily totals read once at start, then updated from each window.
- Summary per site, history of the last visits.

## 0.1.0

- First version: visitors in the latest five-minute window, with page, place, network and human or bot.
