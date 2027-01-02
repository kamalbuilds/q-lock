# Architecture

## Lifecycle of a lock

```mermaid
stateDiagram-v2
  [*] --> Locked: lock, both keys proven
  Locked --> Locked: extend, both signatures
  Locked --> Permanent: extend to PERMANENT, both signatures
  Locked --> Open: unlock time passes
  Open --> Locked: extend, both signatures
  Open --> Open: partial unlock
  Open --> Released: last unlock
  Released --> [*]
  Permanent --> [*]
```

Every lock registers an ML-DSA-65 key and an SLH-DSA-SHA2-128s key. Extending and releasing always need a signature from both, and the keys of a lock never change.

## What each signature covers

Every message is a keccak256 hash that includes the chain ID and the vault address, so a signature works on one chain and one vault only.

| Action | Also bound into the message | Effect |
|---|---|---|
| Lock | creator, token, amount, unlock time, both keys, deadline | Proves the creator holds both keys before any tokens move, and ties the two together |
| Extend | lock ID, current unlock time, amount still locked, new unlock time, deadline | Each extension and each release cancels older signatures |
| Unlock | lock ID, unlock time, amount still locked, recipient, amount, deadline | No replay, no late submission, and no redirecting the payout |

Release and extension can be submitted by any wallet. Authority comes from the signature, so losing the original wallet does not lose the tokens.

## Signature checks

```mermaid
flowchart TD
  A[extend or unlock] --> B{Before the deadline, with<br/>both keys of this lock?}
  B -->|no| X[revert]
  B -->|yes| C{ML-DSA-65 precompile<br/>returns exactly 1?}
  C -->|no| X
  C -->|yes| E{SLH-DSA precompile<br/>returns exactly 1?}
  E -->|no| X
  E -->|yes| G[continue]
```

Key and signature lengths are checked before the call. An empty or malformed answer counts as a rejection.

| Scheme | Precompile | Input |
|---|---|---|
| ML-DSA-65 (FIPS 204) | `0x786c617965720000000000000000000000000100` | public key, signature, message |
| SLH-DSA-SHA2-128s (FIPS 205) | `0x786c617965720000000000000000000000000101` | public key, message, signature |

## Token handling

- **Taxed tokens:** the vault records what arrived, measured by balance before and after.
- **Sender surcharges:** if a token takes extra from the vault on release, the lock being released pays it.
- **Transfer caps:** a lock can be released in parts.
- **Uniswap positions:** V3 and V4 position NFTs are held whole and returned whole. Each NFT is tied to its newest lock.
- **Reentrancy:** lock, extend and unlock share one guard.

### Tokens that change balances on their own

Plain ERC-20 tokens and Uniswap positions never reach these rules. A token that rebases, charges the sender, limits transfers or settles interest late follows them:

- **One pool per token.** All locks of a token share the vault's balance, and the vault tracks the total it owes. If the token cuts that balance, each release pays its share, `amount * balance / owed`. The split goes by locked amount, so a later lock can use up growth that came before it.
- **The signed amount comes off the lock.** A release lowers the lock by the full signed amount, whatever the recipient gets. A surcharge comes on top, up to what is left in the lock. The signature sets the amount, the recipient and the deadline, and the app signs for 30 minutes.
- **Spare balance pays first.** What the vault holds beyond its locks covers a surcharge before the lock does. That lets a token that rounds by one unit leave in full.
- **Something has to leave.** A release after which the vault holds no less than before reverts, and the lock stays open. If a token pays out interest during the transfer, release more than that interest, or send the vault any amount of the token first to settle it.
- **A transfer that is cut short closes the amount asked for.** Release in parts the token moves whole.
- **One sender for everybody.** Releases of a token all leave from the vault's address, so a limit per sender or per minute is shared by its locks.
- **One address, one pool.** The vault counts per token address. A token that answers at two addresses has two separate totals over one balance.

## Keys in the browser

The app creates random seeds for both schemes and encrypts them with a passphrase (PBKDF2-SHA256, then AES-256-GCM). The file is downloaded, and the wizard asks for it back and opens it before the lock button works. Seeds stay in the browser and never reach a server. SLH-DSA signing runs in a Web Worker so the page stays responsive.

## Reading locks

The site reads the chain directly and has no database. Each lock stores the block it was made in, so the app finds its transaction with a single-block log query. PinkLock records are read on the server and cached for ten minutes. The ranking lists locks that hold at least 1% of supply and are not yet due.
