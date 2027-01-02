# Q-Lock design contract, v2

Screen job: a trader who already has OKX DEX or GMGN open reads, in the same glance as price and liquidity, whether the dev can dump. Second job: a dev locks in under two minutes.
Category: trading terminal (OKX DEX, GMGN) with a token locker inside it (UNCX). Structure is borrowed from those products on purpose: a trader should not have to learn this page. Measured references and what each screen takes from them: `design-research/REFS-v2.md`.

## What is ours

1. **The lock sits where the order form sits.** On OKX and GMGN the right rail of a token page is the buy panel. Here it is the lock: share of supply, what opens it, countdown, then Buy.
2. **The coin is the padlock.** The token's own logo is the body of the lock and a shackle closes over it. Shackle position says how much is locked: shut (50% or more), part open (1% to 50%), swung open (nothing that counts), dashed (could not be read). On one lock (the wizard, its result, the lock's own page) the shackle is that lock: shut while it holds, part open once its date has passed or before it is made, swung open after release. Lists use the plain logo.
3. **Locks are marked on the chart**, at the candle they were made in.
4. **Ice means a post-quantum key.** It is the one brand colour and it is never used for price.

## Type

Hanken Grotesk 400 / 500 / 600 / 700 (800 in share images) with `next/font/google`. Its default figures are tabular. IBM Plex Mono 500 for addresses, hashes and block numbers.
Scale: 12 / 13 / 14 / 16 / 20 / 24 / 32. Labels 12 in ink-3, table numbers 14, tickers 16, panel titles 14 600, the lock verdict 32. Nothing on a screen is larger than 32. Sentence case. No uppercase labels.
Share images are 1200x630 pictures seen at a third of that size, so they have their own scale: text 24 / 28 / 32 / 40 / 48 / 128 / 152, frame padding 56, gaps 8 to 48.

## Colour (CSS variables in `app/globals.css`)

| Token | Value | Use |
|---|---|---|
| ground | #090a0c | page |
| panel | #101215 | rails, dialogs, table head |
| raised | #1a1d21 | inputs, chips, row hover |
| line / line-strong | #1f2328 / #363c44 | hairlines between zones / control borders |
| ink / ink-2 / ink-3 | #f4f5f6 / #a3aab2 / #868e97 | text, secondary, labels |
| ice | #8cd4ff, text on it #06202e | Quantum-Locked, Connect and Lock buttons |
| steel | #c6ccd4 | wallet-key locks |
| up / down | #35bf63 / #f4587c | price up, buy / price down, sell, error, no lock |
| warn | #ffb729 | market cap, a date close to opening, a partial read |

Green and red only ever mean what they mean on OKX: up and buy, down and sell. The Buy button is green text on a green tint, as on both references.

## Space and shape

4 / 8 / 12 / 16 / 24 / 32 / 48. Zones touch and are separated by hairlines, not by gaps and card borders. Radius: controls 8, chips 4, dialogs and floating lists 12, token logos 22% of their size. Touch targets are at least 44px on phones. On a pointer device controls may be 32px to 40px high.

## Layout

- Full width, 16px gutters (24px from 1280px). Header 56px, sticky: mark, tabs, search with `/`, network, wallet. A 32px status bar is fixed at the bottom from 1024px: network, block the board was read at, sources.
- Board rows are 64px, table head 40px and sticky. Ticker, age and address in the first cell, then the lock (share, key, time left), then the market numbers right aligned, a Buy action at the end. The lock comes before the price because it is what this board has and others do not. The column a list is sorted by is marked wherever it is on screen. A column with no number in any row is left out.
- The strip over the board answers the headline first: how many trending coins have a lock.
- Token page: 72px identity strip, then chart and tabs on the left and a 360px lock rail on the right.
- Phones: identity left and price right on one line, the lock verdict directly under it, then tabs. Buy and Share are fixed at the bottom of a token page, where OKX puts Trade. Other pages have the tab bar. Tables drop columns, never scroll sideways.

## Numbers

Dollars compact ($2.9K), prices with subscript zeros ($0.0₄1481), shares with one decimal from 10% up. A number nobody reports is shown as `--`. A diluted value is labelled FDV, never market cap. A sum with unpriced rows says how many were priced. Every price, candle and trade names its source on the page: the board reads GeckoTerminal, a token page reads OKX, and the two count liquidity differently. "None found" names the lockers that were read.

## Motion

The shackle swings shut once when a proof opens (560ms). Dialogs fade in 160ms. Nothing else moves. Everything stops under `prefers-reduced-motion`.
