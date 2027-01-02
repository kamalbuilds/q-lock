# Q-Lock

**An anti-rug lock for memecoins on X Layer: the creator's wallet alone can never open it, and anyone can check it in seconds.**

Live app: https://qlock-xlayer.vercel.app

![Proof page for a token with 20% of supply locked](docs/img/proof.png)

## The problem

A token team says "our supply is locked". A trader has two questions: how much, and who can open it?

On an ordinary locker the answer to the second question is a wallet key. Whoever holds or steals that key takes the tokens on unlock day. Quantum computers are expected to break the signatures those wallets use, so a lock that runs for years depends on a key type with an expiry date of its own.

## What Q-Lock does

1. **Lock.** Pick an ERC-20 amount or a Uniswap V3 or V4 position, from any launchpad, choose a date, and create a post-quantum key file in the browser.
2. **Prove.** Every token gets a public page with the amount, the share of supply, the unlock date and what opens the lock. It comes with an image made for sharing.
3. **Release.** After the date, the tokens move only with an ML-DSA-65 signature from that key file. The wallet that made the lock cannot release them by itself.

The leaderboard also reads PinkLock, so traders see current locks from both in one ranking, each labelled with what opens it.

## Why it is hard to copy

- **The signature check is the lock.** `unlock` has no owner test. It asks X Layer's ML-DSA-65 precompile whether the key file signed this exact release, and moves tokens only on a yes. This is a different release path, not a badge on a wallet-key one.
- **The whole path is built.** Key creation, an encrypted key file that is reopened before any token moves, in-browser signing for two post-quantum schemes, and release from any wallet.
- **Locks are comparable.** Q-Lock and PinkLock locks holding at least 1% of supply, and not yet due, sit in one ranking, each labelled with what opens it, so the difference shows at the moment a buyer looks.

## How it fits together

```mermaid
flowchart LR
  subgraph Browser
    W[Lock wizard]
    K[Key file<br/>encrypted with a passphrase]
    P[Proof page and leaderboard]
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
| `DEPLOYMENTS.md` | Network, addresses, transactions and precompile checks |

Built with [okx/xlayer-sdk](https://github.com/okx/xlayer-sdk), OpenZeppelin, Foundry, viem and Next.js.
