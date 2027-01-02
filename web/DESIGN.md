# Q-Lock design contract, v3

Screen job: a trader sees who locked how much, until when, and which kind of key opens it. Second job: a dev locks in three short steps and posts the proof.
OKX already shows price, liquidity, holders, tax and risk for every coin. Q-Lock shows none of that. It shows the promise and links out for the rest.
Category: token lockers (UNCX, PinkLock), dressed for people who live in OKX Wallet, GMGN and Pump.fun. Measured references and what each screen takes from them: `design-research/REFS-v3.md`.

## What is ours

1. **The coin is the padlock.** The token's own logo is the body of the lock and a shackle closes over it. Shut means it holds, however small the share. Open means no lock, a date that has passed, or a lock not made yet. Dashed means it could not be read.
2. **The key is drawn.** A public key is a plate with one cell per byte, brighter for a higher value: 1,952 cells for ML-DSA-65, 33 for a wallet key, 20 for a wallet address. Always the real bytes, read from the lock's own transaction. It is the public half, and the page says so: what opens the lock is the secret half in the dev's key file. A plate means nothing by itself, so it is only ever shown with a wallet's key at the same scale: home, proof page, How it works, Q-Lock share images. Never caption the size as "stronger": the caption says what each kind is expected to survive.
3. **Ice means a post-quantum key, steel means a wallet key.** Ice is the one brand colour. A panel tinted ice is about a post-quantum lock.
4. **The chain can be asked.** The proof page lets any visitor put the lock's signature, and a changed copy, to X Layer's own precompile.

5. **Whose lock it is.** Our padlock, name and mark stand on a share image only when the lock is a Q-Lock. Every other lock is named after its locker, on the tile and on the card.
6. **What one wallet still holds.** Next to every lock, what the wallet behind it has outside it. Red, because it can be sold. Several wallets are never called one.

## Type

Hanken Grotesk 400 / 500 / 600 / 700 (800 in share images) with `next/font/google`. Its default figures are tabular. IBM Plex Mono 500 for addresses, hashes and key files.
Scale: 12 / 14 / 16 / 20 / 24 / 28 / 32 / 40 / 56 / 64. Page titles 28 on phones and 40 from 768px. The share of supply is the largest thing on a screen: 24 to 32 on a tile, 40 to 56 on the first tile, 40 to 64 on a proof page. Sentence case. No uppercase labels.
Share images are 1200x630 pictures seen at a third of that size, so they have their own scale: text 24 / 28 / 32 / 40 / 48 / 128 / 152, frame padding 56.

## Colour (CSS variables in `app/globals.css`)

| Token | Value | Use |
|---|---|---|
| ground | #090a0c | page |
| panel | #101215 | tiles, dialogs, form rails |
| raised | #1a1d21 | inputs, chips, tile hover |
| ice-panel / hover | #0e1c25 / #12242f | anything about a post-quantum lock |
| line / line-strong | #1f2328 / #363c44 | hairlines / control borders |
| ink / ink-2 / ink-3 | #f4f5f6 / #b9c0c7 / #a0a8b1 | text, secondary, labels. The faintest text measures 6.6 to 1 on the lightest panel it sits on |
| ice | #8cd4ff, text on it #06202e | post-quantum, Connect and Lock buttons |
| steel | #c6ccd4 | wallet-key locks |
| up / down | #35bf63 / #f4587c | confirmed, valid, buy / error, rejected, no lock |
| warn | #ffb729 | a date close to opening, a partial read, what cannot be undone |

Buy is the one green button, and only on a proof page.

## Space and shape

4 / 8 / 12 / 16 / 20 / 24 / 32 / 40. Content column 1200px wide with 16px gutters, 24px from 768px. Radius: tiles and panels 12, controls 8, chips 4, token logos 22% of their size. Panels have a tint and no border. Touch targets are at least 44px on phones.

## Layout

- Header 56px, sticky: mark, tabs, search with `/`, wallet. Status bar 32px from 1024px: block the board was read at, price sources.
- Home: headline, the checker as the widest thing under it, the developer button second, the fee in one line. The two keys sit beside it. Then the ten busiest coins as open padlocks, then the board.
- Board: four equal columns of padlock tiles on a desktop, one row each on phones. Q-Locks first once there are any, then PinkLock's, each under its own name and ranked by share. Coins with under $1,000 to trade against are folded away and not ranked. The last tile fills its row: "Your coin next", or what it means when a coin is missing.
- Proof page: padlock, share, one sentence, supply bar, what the same wallet still holds, time left, then the chain's own answer about the signature, then the two keys. Share image, Buy and facts in a 368px rail.
- Wizard: amount and date, key, lock. The warning about losing the key comes before the key is made. The rail shows the tile the lock will become. The lock button is off until the saved key has been opened again.
- Release page: what the lock holds, then the form with one button, then the live check. On a desktop the form is a 400px rail.

## Numbers

Dollars compact ($2.9K), shares with one decimal from 10% up. A number nobody reports is shown as `--` or left out. A sum with unpriced rows says how many were priced. "No lock found" names the lockers that were read.

## Motion

The shackle swings shut once when a page opens (560ms). Dialogs and a new key fade in 160ms. Nothing else moves. Everything stops under `prefers-reduced-motion`.
