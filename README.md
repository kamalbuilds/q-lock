# Q-Lock

**Lock a token so that only a post-quantum key can ever release it, and let anyone check the lock in seconds.**

Live app: https://qlock-xlayer.vercel.app

![Trending X Layer coins with their locked supply beside price, market cap and volume](docs/img/market.png)

## The problem

A token team says "our supply is locked". A trader has two questions: how much, and who can open it?

On an ordinary locker the answer to the second question is a wallet key. Whoever holds or steals that key takes the tokens on unlock day. Quantum computers are expected to break the signatures those wallets use, so a lock that runs for years depends on a key type with an expiry date of its own.

## What Q-Lock does

1. **Lock.** Pick an ERC-20 amount or a Uniswap V3 or V4 position, choose a date, and create a post-quantum key file in the browser.
2. **Prove.** Every token gets a public page with the amount, the share of supply, the unlock date and what opens the lock. It comes with an image made for sharing.
3. **Release.** After the date, the tokens move only with an ML-DSA-65 signature from that key file. The wallet that made the lock cannot release them by itself.

## Built for the trader who has GMGN or OKX DEX open

- **Market.** Trending X Layer coins with the locked share, the unlock date and the key that opens it, next to price, market cap, liquidity, volume and trades. Tabs for every locked coin, the ones unlocking this month and the Quantum-Locked ones.
- **Token page.** Live candles with each lock drawn on the candle it was made in, the latest trades, and the lock where an order form usually sits: share of supply, who can open it, countdown.
- **Both lockers in one place.** Locks are read from Q-Lock and PinkLock straight from the chain, each labelled with what opens it.

![Token page for a coin with 20% of supply locked, with the lock marked on its price chart](docs/img/proof.png)

Creating a lock works like a swap form, and the panel beside it shows what holders will see.

![Lock form with the amount, its share of supply and a live summary](docs/img/lock.png)

## How it fits together

```mermaid
flowchart LR
  subgraph Browser
    W[Lock wizard]
    K[Key file<br/>encrypted with a passphrase]
    P[Market and token pages]
  end
  subgraph XLayer[X Layer mainnet]
    V[PQLockVault]
    M[ML-DSA-65 precompile<br/>0x...0100]
    S[SLH-DSA precompile<br/>0x...0101]
    PL[PinkLock]
    T[ERC-20 tokens and<br/>Uniswap positions]
  end
  W -->|creates| K
  W -->|lock| V
  K -->|signs release| V
  V -->|verifies| M
  V -->|verifies| S
  V <-->|holds and releases| T
  P -->|reads| V
  P -->|reads| PL
```

## What happens on lock and release

```mermaid
sequenceDiagram
  actor Dev
  participant App as Browser app
  participant Vault as PQLockVault
  participant PQ as X Layer PQ precompiles
  Dev->>App: token, amount, date
  App->>App: create keys, encrypt key file
  Dev->>App: reopen the downloaded file to prove it works
  App->>Vault: approve, then lock(token, amount, date, signature)
  Vault->>PQ: is this signature valid for this key?
  PQ-->>Vault: 1
  Vault->>Vault: record what actually arrived
  Note over Dev,Vault: the unlock date passes
  Dev->>App: open key file, choose recipient
  App->>Vault: unlock(id, recipient, amount, signature)
  Vault->>PQ: verify again
  PQ-->>Vault: 1
  Vault->>Dev: tokens to the signed recipient
```

More detail, including the lock lifecycle and what each signature covers: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Why post-quantum is the product, not a badge

- Release is impossible without a signature that X Layer's native ML-DSA-65 precompile accepts.
- The recipient is part of the signed message, so nobody can redirect a release.
- Extending a lock, or making it permanent, also needs SLH-DSA-SHA2-128s. The two schemes rest on different mathematics.
- The vault is non-upgradeable. The admin role covers the fee for new locks, capped in code, and a one-time identity badge address. It has no path to locked tokens.

## Check it yourself

| Do this | See this |
|---|---|
| `node scripts/precompile-check.mjs` | Both mainnet precompiles accept a valid signature and reject a tampered one |
| `forge test` | Real SDK signatures verified by the live mainnet precompiles, plus a real Uniswap V3 position locked and released on a mainnet fork |
| `node scripts/pinklock-survey.mjs out.json` | Every PinkLock record on X Layer, read from the chain |
| Open [the proof page for IMOK](https://qlock-xlayer.vercel.app/t/0xaCfC9277254f63Ede9C6Bb0521B20121C8654665) | A real lock with its amount, date and owner |

## Run it

Needs Foundry and Node 20.19 or newer.

```sh
git clone --recurse-submodules https://github.com/kamalbuilds/q-lock
cd q-lock
npm ci
forge test

cd web
npm ci
npm run dev
```

## Repository

| Path | What is there |
|---|---|
| `src/PQLockVault.sol` | The vault: lock, extend, unlock |
| `src/PQVerifier.sol` | Calls to the two signature precompiles |
| `test/` | Contract tests |
| `scripts/` | Precompile check, deployment, mainnet run, PinkLock survey |
| `web/lib/vault/` | Keys, key file, signing and vault reads in the browser |
| `web/app/` | Leaderboard, proof page, lock wizard, release page |
| `DEPLOYMENTS.md` | Addresses, transactions and the OKX DEX fee findings |

Built with [okx/xlayer-sdk](https://github.com/okx/xlayer-sdk), OpenZeppelin, Foundry, viem and Next.js.
