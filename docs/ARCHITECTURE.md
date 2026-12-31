# Architecture

## Lifecycle of a lock

```mermaid
stateDiagram-v2
  [*] --> Locked: lock, ML-DSA-65 proof of key
  Locked --> Locked: extend, both signatures
  Locked --> Permanent: extend to PERMANENT, both signatures
  Locked --> Open: unlock time passes
  Open --> Locked: extend, both signatures
  Open --> Open: partial unlock
  Open --> Released: last unlock
  Released --> [*]
  Permanent --> [*]
```

A lock that has an SLH-DSA key needs both signatures for every later action, including release. The app registers both by default.

## What each signature covers

Every message is a keccak256 hash that includes the chain ID and the vault address, so a signature works on one chain and one vault only.

| Action | Also bound into the message | Effect |
|---|---|---|
| Lock | creator, token, amount, unlock time, SLH-DSA key | Proves the creator holds the key before any tokens move |
| Extend | lock ID, current unlock time, new unlock time, SLH-DSA key | Each extension cancels older signatures |
| Unlock | lock ID, unlock time, amount still locked, recipient, amount | No replay, and no redirecting the payout |

Release and extension can be submitted by any wallet. Authority comes from the signature, so losing the original wallet does not lose the tokens.

## Signature checks

```mermaid
flowchart TD
  A[extend or unlock] --> B{Key matches the hash<br/>stored with the lock?}
  B -->|no| X[revert]
  B -->|yes| C{ML-DSA-65 precompile<br/>returns exactly 1?}
  C -->|no| X
  C -->|yes| D{Does the lock have<br/>an SLH-DSA key?}
  D -->|no| G[continue]
  D -->|yes| E{SLH-DSA precompile<br/>returns exactly 1?}
  E -->|no| X
  E -->|yes| G
```

Key and signature lengths are checked before the call. An empty or malformed answer counts as a rejection.

| Scheme | Precompile | Input |
|---|---|---|
| ML-DSA-65 (FIPS 204) | `0x786c617965720000000000000000000000000100` | public key, signature, message |
| SLH-DSA-SHA2-128s (FIPS 205) | `0x786c617965720000000000000000000000000101` | public key, message, signature |

## Token handling

- **Taxed tokens:** the vault records what arrived, measured by balance before and after.
- **Transfer caps:** a lock can be released in parts.
- **Uniswap positions:** V3 and V4 position NFTs are held whole and returned whole. Each NFT is tied to its newest lock.
- **Reentrancy:** lock, extend and unlock share one guard.

## Keys in the browser

The app creates random seeds for both schemes and encrypts them with a passphrase (PBKDF2-SHA256, then AES-256-GCM). The file is downloaded, and the wizard asks for it back and opens it before the lock button works. Seeds stay in the browser and never reach a server. SLH-DSA signing runs in a Web Worker so the page stays responsive.

## Reading locks

The site reads the chain directly and has no database. Each lock stores the block it was made in, so the app finds its transaction with a single-block log query. PinkLock records are read on the server and cached for ten minutes. The ranking lists locks that hold at least 1% of supply and are not yet due.
