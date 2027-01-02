# Deployments

Network: X Layer mainnet, chain ID 196, RPC `https://rpc.xlayer.tech`

App: https://qlock-xlayer.vercel.app

## PQLockVault

| Item | Value |
|---|---|
| Deployer | `0x674065f86cC54afD848AC0C12F172beccF763dBe` |
| Contract | pending: the deployer holds 0 OKB |
| Source verification | pending deployment |
| Lock, extend, unlock transactions | pending deployment |

Run it: `node --env-file=.env scripts/mainnet.mjs deploy OWNER`, then `node --env-file=.env scripts/mainnet.mjs e2e VAULT_ADDRESS`.
The first command builds the committed source from scratch and compares the code onchain with that build, byte for byte. OWNER sets the fee for new locks and can hand the role over in two steps. The deployer's own address is accepted only with `--hot-owner`.
The second command locks 0.0005 WOKB, shows an early unlock being refused, extends the lock, sends a release with a bad signature and checks that it reverts onchain, then unlocks and checks the balance.
`node --env-file=.env scripts/mainnet.mjs permanent VAULT_ADDRESS` locks 0.0001 WOKB for good and checks that a release is refused with `NotUnlockedYet`.
`node --env-file=.env scripts/mainnet.mjs final TX...` waits until each transaction sits in a finalized block and reads its receipt again.
`node scripts/dry-run.mjs` runs deploy, e2e and permanent on a local chain first. It checks that a stale build is never shipped, and that a digest or a date made up by the RPC is never signed.

## Guards

`node scripts/guard-check.mjs` breaks each guard of the vault in a scratch copy and runs the test that protects it. On 2027-01-02 all 68 broken guards turned their test red, and the unbroken contract passed all 53 tests in `forge test`. One of those is an invariant test: over 2,880 random calls, open locks never add up to more than the vault holds.
The six tests named `Live` and `Fork` use the public RPC. The other 47 run offline: `forge test --no-match-test 'Live|Fork'`.

## Precompiles

`node scripts/gas.mjs` places the vault's code on mainnet through a state override, so the vault itself calls both live precompiles. At block 80117509 it made a lock with valid signatures and refused a spoiled one.

Checked with `node scripts/precompile-check.mjs` at block 80108588 on 2027-01-02. Random keys and message each run.

| Precompile | Valid signature | Tampered signature |
|---|---|---|
| ML-DSA-65 `0x786c617965720000000000000000000000000100` | `0x..01` | `0x..00` |
| SLH-DSA-SHA2-128s `0x786c617965720000000000000000000000000101` | `0x..01` | `0x..00` |

## OKX DEX API: integrator fees

**Yes, the API supports them, and the fee is paid inside the swap transaction, straight to the wallet you name. There is nothing to claim.**

- Set `feePercent` plus one of `fromTokenReferrerWalletAddress` or `toTokenReferrerWalletAddress`. Up to 3% on EVM chains. The docs name exclusions on other chains and none for X Layer. Sources: [swap parameters](https://web3.okx.com/onchainos/dev-docs/trade/dex-swap), [adding fees](https://web3.okx.com/onchainos/dev-docs/trade/dex-api-addfee).
- What OKX keeps, per its [fee page](https://web3.okx.com/onchainos/dev-docs/trade/api-fee): on the Trial tier (60 days, 1 request per second, up to 5 on approval), nothing from the partner fee, only positive slippage. On the Start-up tier (2 to 50 requests per second), 20% of partner fees. At a 0.35% fee that leaves 0.28%, or 0.14% each after a 50/50 split.

Proof on X Layer, router `0x7c5bee2a8091c3ef39072f64f18fac913060aeaf`:

| Case | Transaction | What the chain shows |
|---|---|---|
| Fee in the bought token | `0x66cec9124014d22ebfc1a7f62de5645e491859b073b6ebd3f8a589ee43167487` | 191,716 raw USDT0 (0.35%) to one address and 82,164 (0.15%) to a second, 54,502,207 to the trader |
| Fee in native OKB | `0xe584cec21fce309f9c63d45de3a9ca6ff1ee4184be01e6898701f0493b57fee3` | On a 0.1 OKB swap the referrer's balance rose by exactly 0.0005 OKB in that block |

### What this means for caller rewards

The router can pay two addresses in one swap, but the public API documents one referrer per call. So a 50/50 split needs one of these:

1. **A splitter contract per caller, named as the referrer (preferred).** The fee lands there and anyone can push half to the caller and half to the treasury. Traders never approve a contract of ours.
2. **A swap proxy** that receives the fee and splits it in the same transaction. Payout is instant, but traders must approve the proxy, so it carries more risk.

Test before building either: one small swap in each direction with a contract as the referrer, including native OKB. Every referrer seen onchain so far is an ordinary wallet.
