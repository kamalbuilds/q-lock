# Q-Lock design contract, v5

Screen job: a trader sees who locked how much, until when, and which kind of key opens it. Second job: a dev locks in three short steps and posts the proof.
OKX already shows price, liquidity, holders, tax and risk for every coin. Q-Lock shows none of that. It shows the promise and links out for the rest.
Category: token lockers (UNCX, PinkLock), dressed for people who live in OKX Wallet, GMGN and Pump.fun. Measured references and what each screen takes from them: `design-research/REFS-v3.md`.

## What is ours

1. **The coin is the padlock.** The token's own logo is the body of the lock and a shackle closes over it. Shut means it holds, however small the share. Open means no lock, a date that has passed, or a lock not made yet. Dashed means it could not be read.
2. **The key is drawn.** A public key is a plate with one cell per byte, brighter for a higher value: 1,952 cells for ML-DSA-65, 33 for a wallet key, 20 for a wallet address. Always the real bytes, read from the lock's own transaction. It is the public half, and the page says so: what opens the lock is the secret half in the dev's key file. A plate means nothing by itself, so it is only ever shown with a wallet's key at the same scale, each with its name and size over it: home, proof page, How it works, Q-Lock share images. Never caption the size as "stronger": the caption says what each kind is expected to survive.
3. **Ice means a post-quantum key, steel means a wallet key.** Ice is the one brand colour. A panel tinted ice is about a post-quantum lock.
4. **The chain can be asked.** A proof page puts the lock's signature, and a copy with one bit changed, to X Layer's own precompiles. Home does it with an ML-DSA-65 sample key in one small panel over the list, How it works with both kinds of key. Both call it a sample.
5. **Whose lock it is.** Every share image carries our mark and name as the checker, with the date and block. The padlock shows the state: open and grey for no lock found, shut and steel for a wallet-key lock, shut and ice for a Q-Lock. From 64px up its body is red by the part of what we know that is free to sell. The words name the locker, the date and who can open it from that date, so an ordinary lock never passes for ours.
6. **Locked and free, side by side.** The share that is locked and the share the same wallet can still sell stand next to each other at one size, on proof pages and cards. The larger one leads. A coin in both lockers starts with the Q-Lock share, then PinkLock's, then the free one. Several wallets are never called one. The wallet that was read is always named, the number is never called the dev's, and a zero says that other wallets are not checked.

## Type

Hanken Grotesk 400 / 500 / 600 / 700 (800 in share images) with `next/font/google`. Its default figures are tabular. IBM Plex Mono 500 for addresses, hashes and key files.
Scale: 12 / 14 / 16 / 20 / 24 / 28 / 32 / 40 / 56 / 64. Page titles 28 on phones and 40 from 768px. The share of supply is the largest thing on a screen: 24 to 32 in the list and on a tile, 40 to 56 on a proof page, 28 to 40 when three shares share a row. Sentence case. No uppercase labels.
Share images are 1200x630 pictures seen at a third of that size, so they have their own scale: text 24 / 28 / 32 / 40 / 96 / 112 / 128, frame padding 56. 112 leaves room for a key under it, 96 is for three shares.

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
| up / down | #35bf63 / #f4587c | confirmed, valid / error, rejected, and a share of 1% of supply or more that the page has read in a wallet, free to sell. `isLoose` decides |
| warn | #ffb729 | a date close to opening, a partial read, what cannot be undone |

Buy is neutral and the same on every coin. On a coin with no lock, "Ask the dev to lock" leads only when the launch wallet holds 1% or more; otherwise Share does.

## Space and shape

4 / 8 / 12 / 16 / 20 / 24 / 32 / 40. Content column 1200px wide with 16px gutters, 24px from 768px. Radius: tiles and panels 12, controls 8, chips 4, token logos 22% of their size. Panels have a tint and no border. Touch targets are at least 44px on phones.

## Layout

- Header 56px, sticky: mark, tabs, search with `/`, wallet. Status bar 32px from 1024px: block the board was read at, price sources.
- Home, first screen: headline, a line that says "post-quantum", the checker, and the live check beside it (under it on a phone). Then the busiest coins in a strip of small cards: coin, volume, launch wallet share. Then the table of real locks, which must start on the first desktop screen. From UNCX and Uniswap Explore: what trades goes in a strip, what is locked gets the table.
- Say a thing once. The verdict, the lockers read and the wallet caveat are in the strip's heading, not in its cards. No empty columns.
- Table: coin, locked, what the locking wallet holds, when it opens, locked value, 24 hour volume, on phones too. An empty ice padlock holds the first row until there is a Q-Lock. Coins with under $1,000 in their pools are folded. How the list is made is folded under it.
- Before the vault has an address the lock page is "Prepare your lock", says so above the steps, and ends in "Your key is ready" with no wallet prompts. No date, no sign-up.
- Proof page: padlock, the shares, supply bar, value, what opens next and who can open it, the locks, the chain's answer, the two keys. Fingerprint, whole key and contracts fold behind "Technical proof". Share image, share buttons and Buy in a 368px rail.
- Wizard: amount and date, key, lock. The warning about losing the key comes before the key is made, and a copy elsewhere and a written passphrase are confirmed one by one. The rail shows the same two numbers as the public card from step 1. The one amber box on the last step is the lost key warning, right over the button. A permanent lock is confirmed by typing the ticker. What a transfer fee keeps, and anything else odd the token admits to, is said in amber text before anything is signed. The lock button is off until the saved key has been opened, and goes off again when the page is left.
- Release page: what the lock holds, then the form with one button, then the live check. On a desktop the form is a 400px rail. Every locked page has "Check my key still opens this".
- Fees: one small block on the lock start page and on How it works, nowhere else.

## Numbers

Dollars compact ($2.9K), shares with one decimal from 10% up. A number nobody reports is shown as `--` or left out. A sum with unpriced rows says how many were priced. "No supply lock found" names the lockers that were read.

## Motion

The shackle swings shut once when a page opens (560ms). Dialogs and a new key fade in 160ms. Nothing else moves. Everything stops under `prefers-reduced-motion`.
