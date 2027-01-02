# Q-Lock design contract

Screen job: tell a memecoin trader, in three seconds, whether the dev can dump. Second job: let a dev lock in under two minutes.
Category: trading product (OKX Wallet, GMGN, Pump.fun, Uniswap explore) crossed with a token locker (UNCX). Measured references live in `design-research/REFS.md`.

## The one idea

**The coin is the padlock.** A token's own logo is the body of the lock and a shackle closes over it. Two channels, never mixed:

- Shackle position says how much is locked: shut (50% or more), part open (1% to 50%), swung open (nothing that counts), dashed (could not be read).
- Colour says what opens it: **ice** for a post-quantum key (Quantum-Locked), **steel** for an ordinary wallet key, **red** for no lock.

Used at hero size on the home page, the proof page and the share image, where the shackle is the token's share. On one lock (the wizard summary, its result and the lock's own page) the shackle is that lock: shut while it holds, part open once its date has passed or before it is made, swung open after release. Lists use the plain logo.

## Type

Hanken Grotesk 400 / 500 / 600 / 700 / 800 for everything, loaded with `next/font/google`. Its default figures are tabular, so numbers line up without a second family. IBM Plex Mono 500 only for addresses, hashes and block numbers.
Scale: 12 / 13 / 14 / 16 / 20 / 24 / 32 / 44 / 64. Sentence case everywhere. No uppercase labels.
Share images are 1200x630 pictures seen at a third of that size, so they have their own scale: text 22 / 26 / 30 / 34 / 38 / 42 / 46 / 84 / 92 / 108, frame padding 52 by 64, gaps 8 to 34.

## Colour (CSS variables in `app/globals.css`)

| Token | Value | Use |
|---|---|---|
| ground | #0e1013 | page |
| panel | #15181c | rows, cards |
| raised | #1d2126 | inputs, chips, table head |
| line / line-strong | #262b31 / #3a414a | hairlines / control borders |
| ink / ink-2 / ink-3 | #f2f4f6 / #a8b0ba / #8a939e | text, secondary, tertiary |
| ice | #8cd4ff, text on it #06202e | primary action and Quantum-Locked, nothing else |
| steel | #c6ccd4 | wallet-key locks |
| up / down | #4fd08a / #ff7d7d | price change, success, error, no lock |
| warn | #ffc14d | a date close to opening, a partial read |

## Space and shape

Spacing 4 / 8 / 12 / 16 / 24 / 32 / 48 / 72. Panels 16px radius, controls 10px, chips 6px, token logos 22% of their size. Content is 1120px wide with a 16px gutter on phones. List rows are 72px on desktop. Touch targets are at least 44px.

## Layout

Top bar with search and wallet on every page. The home page carries that search at full size right under the bar instead of twice. Phones get a bottom tab bar (Explore, Lock, My locks). Tables become two-line rows on phones, never a sideways scroll.

## Numbers

Dollars compact ($2.9K), prices with subscript zeros ($0.0₄1481), shares with one decimal from 10% up. A number nobody reports is shown as `--`. A diluted value is labelled FDV, never market cap. A sum with unpriced rows says how many were priced. Countdowns tick every second on the proof page.

## Motion

The shackle swings shut once when a proof opens (560ms). Presses move 1px. Toasts and dialogs fade in 160ms. Everything stops under `prefers-reduced-motion`.
