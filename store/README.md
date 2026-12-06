# Store art and text

What Rider's store pages use, on Wavedash and on itch.io. None of it is part of the game's builds
(`tools/wavedash.sh` and `tools/itch.sh` copy only the game's own folders). Made by
`tools/store/art.mjs` (Playwright against a local server of the game).

| File | Size | What it shows |
|---|---|---|
| `cover.png` | 1920 × 1080 | The logo over Rome at dusk: computer riders at work among the sampietrini, the traffic, the lamps coming on. |
| `itch-cover.png` | 630 × 500 | The same, closer. |
| `itch-banner.png` | 1920 × 600 (`itch-banner-960.png` 960 × 300) | The logo over the city. |
| `screenshot-1-title.png` | 1920 × 1080 | The title, Bologna alive behind it. |
| `screenshot-2-bologna.png` | 1920 × 1080 | Bologna in the rain: walking under a portico, dry, with an order. |
| `screenshot-3-roma.png` | 1920 × 1080 | Rome in August at a nasone, thirsty, the board open. |
| `screenshot-4-newyork.png` | 1920 × 1080 | New York at night: an order on its way, taxis, the bike lanes. |
| `screenshot-5-phone.png` | 1920 × 1080 | Three phone screens: Paris's board, Milan's active orders, Isola's riders. |
| `listing.md` | | The store text in Italian and English, credits and licences, the classification. |

## Where each goes

**Wavedash** (Developer Portal): cover `cover.png`; screenshots 1 to 5 in order; description,
genre and tags from `listing.md`. The game id goes in `wavedash.toml` (empty now) or the repository
variable `WAVEDASH_GAME_ID_RIDER`.

**itch.io** (Edit game): cover `itch-cover.png`; banner `itch-banner.png`; the five screenshots;
the long description and credits; the classification from `listing.md`; the HTML5 build pushed by
`tools/itch.sh` (`sirmmo/rider:html5`), "This file will be played in the browser", viewport
1280 × 800, mobile friendly, fullscreen button.
