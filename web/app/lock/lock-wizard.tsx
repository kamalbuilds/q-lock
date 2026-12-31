"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { erc20Abi, formatUnits, getAddress, isAddress, keccak256, parseEventLogs, parseUnits, type Address } from "viem";
import { erc721Abi, vaultAbi } from "@/lib/vault/abi";
import { approveErc20Call, approveNftCall, lockCall } from "@/lib/vault/calls";
import { NFT_MANAGERS, NftNotAllowedError, PERMANENT, VaultConfigError, vaultAddress } from "@/lib/vault/config";
import { lockDigest } from "@/lib/vault/digest";
import { sealKeyFile } from "@/lib/vault/keyfile";
import { createSeeds, publicKeys, wipe, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import { buildProof } from "@/lib/vault/proof";
import { checkLockTarget, readLock, readLockFee } from "@/lib/vault/read";
import { explorerUrl, shortAddress, txUrl } from "../components/address";
import { fmtAmount, fmtDate } from "../components/format";
import { KeyOpener } from "./key-opener";
import { inputClass, panelClass } from "./ui";
import { connectWallet, downloadText, plainError, publicClient, send, type Wallet } from "./wallet";

const DAY = 86_400n;
const PRESETS = [
  { id: "30", label: "30 days", days: 30n },
  { id: "90", label: "90 days", days: 90n },
  { id: "180", label: "180 days", days: 180n },
  { id: "365", label: "1 year", days: 365n },
] as const;
type Preset = (typeof PRESETS)[number]["id"] | "permanent" | "custom";

type Token = { address: Address; symbol: string; decimals: number; balance: bigint };
const MIN_PASSPHRASE = 12;
const nowSec = () => Math.floor(Date.now() / 1000);
const iso = (t: bigint) => new Date(Number(t) * 1000).toISOString();

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <section className={panelClass} aria-labelledby={`step-${n}`}>
      <div className="flex items-center gap-3">
        <span className="num text-[28px] text-ink-3" aria-hidden="true">
          {n}
        </span>
        <h2 id={`step-${n}`} className="text-xl font-semibold">
          {title}
        </h2>
        {done && <span className="ml-auto rounded-full border border-locked/40 px-2.5 py-0.5 text-xs font-semibold text-locked">Done</span>}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

const Err = ({ children }: { children: ReactNode }) => (children ? <p className="mt-2 text-sm leading-5 text-unlocked">{children}</p> : null);

export function LockWizard() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [fee, setFee] = useState<bigint | null>(null);

  const [kind, setKind] = useState<"token" | "position">("token");
  const [tokenText, setTokenText] = useState("");
  const [tokenRes, setTokenRes] = useState<{ key: string; token?: Token; error?: string } | null>(null);
  const [amountText, setAmountText] = useState("");
  const [manager, setManager] = useState<Address>(NFT_MANAGERS.uniswapV3);
  const [idText, setIdText] = useState("");
  const [posRes, setPosRes] = useState<{ key: string; error?: string } | null>(null);
  // 0 until mounted: the page is prerendered, so the clock is read only in the browser
  const [now, setNow] = useState(0);

  const [preset, setPreset] = useState<Preset>("90");
  const [customDate, setCustomDate] = useState("");

  const seedsRef = useRef<Seeds | null>(null);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [keys, setKeys] = useState<PublicKeys | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  const [status, setStatus] = useState<string | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: bigint; tx: string; token: Address } | null>(null);

  const configError = useMemo(() => {
    try {
      vaultAddress();
      return null;
    } catch (e) {
      return e instanceof VaultConfigError ? e.message : null;
    }
  }, []);

  useEffect(() => {
    const tick = () => setNow(nowSec());
    const t0 = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
      if (seedsRef.current) wipe(seedsRef.current);
    };
  }, []);

  async function connect() {
    setWalletError(null);
    try {
      const w = await connectWallet();
      setWallet(w);
      setFee(await readLockFee(publicClient));
    } catch (e) {
      setWalletError(e instanceof VaultConfigError ? e.message : plainError(e));
    }
  }

  // Token details for the address typed.
  const tokenKey = `${wallet?.account}|${tokenText.trim()}`;
  const addressBad = !!tokenText.trim() && !isAddress(tokenText.trim(), { strict: false });
  useEffect(() => {
    if (kind !== "token" || !wallet || !tokenText.trim() || !isAddress(tokenText.trim(), { strict: false })) return;
    const address = getAddress(tokenText.trim());
    const key = tokenKey;
    let live = true;
    (async () => {
      try {
        if ((await checkLockTarget(publicClient, address)) === "nft") return live && setTokenRes({ key, error: "That is a position manager. Use the Uniswap position tab for it." });
        const [symbol, decimals, balance] = await Promise.all([
          publicClient.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
          publicClient.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
          publicClient.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.account] }),
        ]);
        if (live) setTokenRes({ key, token: { address, symbol, decimals, balance } });
      } catch (e) {
        if (live) setTokenRes({ key, error: e instanceof NftNotAllowedError ? e.message : "That address is not a token on X Layer." });
      }
    })();
    return () => {
      live = false;
    };
  }, [kind, tokenText, wallet, tokenKey]);
  const tokenHit = tokenRes?.key === tokenKey ? tokenRes : null;
  const token = tokenHit?.token ?? null;
  const tokenError = addressBad ? "That is not an address. It starts with 0x and is 42 characters long." : (tokenHit?.error ?? null);

  // Position ownership.
  const tokenId = /^\d{1,30}$/.test(idText.trim()) ? BigInt(idText.trim()) : null;
  const posKey = `${wallet?.account}|${manager}|${idText.trim()}`;
  useEffect(() => {
    if (kind !== "position" || !wallet || tokenId === null) return;
    const key = posKey;
    let live = true;
    publicClient
      .readContract({ address: manager, abi: erc721Abi, functionName: "ownerOf", args: [tokenId] })
      .then((owner) => live && setPosRes({ key, error: owner === wallet.account ? undefined : `This wallet does not own position ${tokenId}. It is held by ${shortAddress(owner)}.` }))
      .catch(() => live && setPosRes({ key, error: `Position ${tokenId} does not exist.` }));
    return () => {
      live = false;
    };
  }, [kind, manager, tokenId, wallet, posKey]);
  const posHit = posRes?.key === posKey ? posRes : null;
  const positionOk = !!posHit && !posHit.error;
  const positionError = idText.trim() && tokenId === null ? "A position number is digits only." : (posHit?.error ?? null);

  const amount = useMemo(() => {
    if (!token || !amountText.trim()) return null;
    try {
      const v = parseUnits(amountText.trim(), token.decimals);
      return v > 0n ? v : null;
    } catch {
      return null;
    }
  }, [token, amountText]);
  const amountError = token && amountText.trim() ? (amount === null ? "Enter a number above zero." : amount > token.balance ? `This wallet holds only ${fmtAmount(token.balance, token.decimals)} ${token.symbol}.` : null) : null;

  // The unlock time is fixed when the user presses Lock, so presets count from that moment.
  const unlockTimeAt = (nowSec: bigint): bigint | null => {
    if (preset === "permanent") return PERMANENT;
    if (preset === "custom") {
      const ms = Date.parse(`${customDate}T00:00:00Z`);
      return Number.isNaN(ms) ? null : BigInt(Math.floor(ms / 1000));
    }
    return nowSec + PRESETS.find((p) => p.id === preset)!.days * DAY;
  };
  const preview = now ? unlockTimeAt(BigInt(now)) : null;
  const dateError = preset === "custom" && customDate && preview !== null ? (preview < BigInt(now) + 3600n ? "Pick a date at least a day ahead." : preview > BigInt(now) + 36_000n * DAY ? "That is too far away. Use permanent instead." : null) : null;
  const dateOk = preview !== null && !dateError;

  const assetOk = kind === "token" ? !!token && amount !== null && !amountError : positionOk && tokenId !== null;
  const lockToken = kind === "token" ? token?.address : manager;
  const lockAmount = kind === "token" ? amount : tokenId;
  const ready = !!wallet && assetOk && dateOk && !!keys && verified && !configError;

  async function createKey() {
    setKeyError(null);
    if (pass.length < MIN_PASSPHRASE) return setKeyError(`Use a passphrase of at least ${MIN_PASSPHRASE} characters. A few random words work well.`);
    if (pass !== pass2) return setKeyError("The two passphrases are different.");
    setKeyBusy(true);
    try {
      const seeds = createSeeds();
      const pk = publicKeys(seeds);
      const file = await sealKeyFile(seeds, pass);
      downloadText(`qlock-key-${keccak256(pk.mlDsa).slice(2, 10)}.json`, JSON.stringify(file, null, 2));
      if (seedsRef.current) wipe(seedsRef.current);
      seedsRef.current = seeds;
      setKeys(pk);
      setVerified(false);
      setPass("");
      setPass2("");
    } catch (e) {
      setKeyError(plainError(e));
    } finally {
      setKeyBusy(false);
    }
  }

  async function lock() {
    if (!wallet || !ready || !lockToken || lockAmount === null || !seedsRef.current || !keys) return;
    setLockError(null);
    const unlockTime = unlockTimeAt(BigInt(nowSec()))!;
    try {
      const vault = vaultAddress();
      setStatus("Reading the vault fee...");
      const feeNow = await readLockFee(publicClient, vault);
      setFee(feeNow);
      const digest = lockDigest({ vault, creator: wallet.account, token: lockToken, amount: lockAmount, unlockTime, slhDsaPk: keys.slhDsa });
      // Both signatures are made while the approval is being confirmed in the wallet.
      const proofP = buildProof(seedsRef.current, digest, { slh: true });
      proofP.catch(() => {});
      if (kind === "token") {
        const allowance = await publicClient.readContract({ address: lockToken, abi: erc20Abi, functionName: "allowance", args: [wallet.account, vault] });
        if (allowance < lockAmount) {
          setStatus("Approve the vault in your wallet...");
          await send(wallet, approveErc20Call({ token: lockToken, amount: lockAmount, vault }));
        }
      } else {
        const approved = await publicClient.readContract({ address: lockToken, abi: erc721Abi, functionName: "getApproved", args: [lockAmount] });
        if (approved !== vault) {
          setStatus("Approve the position in your wallet...");
          await send(wallet, approveNftCall({ token: lockToken, tokenId: lockAmount, vault }));
        }
      }
      setStatus("Signing with your key file...");
      const proof = await proofP;
      setStatus("Confirm the lock in your wallet...");
      const receipt = await send(wallet, lockCall({ token: lockToken, amount: lockAmount, unlockTime, proof, fee: feeNow, vault }));
      const id = parseEventLogs({ abi: vaultAbi, eventName: "Locked", logs: receipt.logs })[0]?.args.id;
      if (id === undefined) throw new Error("The lock went through but its number could not be read. Check the transaction.");
      const stored = await readLock(publicClient, id, vault);
      if (stored.creator !== wallet.account || stored.unlockTime !== unlockTime || stored.released) throw new Error("The vault record does not match what you asked for. Check the transaction.");
      wipe(seedsRef.current);
      seedsRef.current = null;
      setDone({ id, tx: receipt.transactionHash, token: lockToken });
    } catch (e) {
      setLockError(e instanceof VaultConfigError ? e.message : plainError(e));
    } finally {
      setStatus(null);
    }
  }

  if (done)
    return (
      <section className="rise rounded-panel border border-locked/40 bg-locked/10 p-4 md:p-6" role="status">
        <p className="label">Locked on X Layer</p>
        <h1 className="mt-2 font-display text-[40px] leading-none font-bold uppercase">Lock number {done.id.toString()}</h1>
        <p className="mt-3 max-w-xl text-base leading-6 text-ink-2">Your key file is now the only thing that can open this lock. Keep it and its passphrase safe: there is no other copy and no recovery.</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Link className="btn btn-primary" href={`/t/${done.token}`}>
            See the public proof
          </Link>
          <Link className="btn btn-secondary" href={`/lock/${done.id}`}>
            Release page
          </Link>
          <a className="btn btn-secondary" href={txUrl(done.tx)} target="_blank" rel="noopener noreferrer">
            Transaction<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </section>
    );

  return (
    <div className="space-y-4">
      <div className="rounded-panel border border-partly/40 bg-partly/10 p-4 md:p-6" role="note">
        <p className="label text-partly">Read this first</p>
        <ul className="mt-2 space-y-2 text-base leading-6">
          <li>If you lose the key file or forget its passphrase, the locked tokens are gone for good. Nobody can recover them, including us.</li>
          <li>A Uniswap position stays in the vault until it is released. Trading fees it earns cannot be collected before then.</li>
        </ul>
      </div>
      {configError && (
        <p role="alert" className="rounded-panel border border-unlocked/40 bg-unlocked/10 p-4 text-sm leading-5">
          {configError}
        </p>
      )}

      <Step n={1} title="Connect your wallet" done={!!wallet}>
        {wallet ? (
          <p className="text-base">
            <a className="font-mono text-[15px] underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={explorerUrl(wallet.account)} target="_blank" rel="noopener noreferrer">
              {shortAddress(wallet.account)}
            </a>{" "}
            <span className="text-ink-2">on X Layer{fee !== null && fee > 0n ? `. This vault charges ${formatUnits(fee, 18)} OKB per lock.` : ". No fee besides network gas."}</span>
          </p>
        ) : (
          <>
            <button type="button" onClick={connect} className="btn btn-primary w-full sm:w-auto">
              Connect wallet
            </button>
            <Err>{walletError}</Err>
          </>
        )}
      </Step>

      <Step n={2} title="What to lock" done={assetOk}>
        <div role="tablist" aria-label="Kind of lock" className="inline-flex rounded-control border border-line-strong p-1">
          {(["token", "position"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`min-h-10 rounded-[6px] px-4 text-sm font-semibold ${kind === k ? "bg-ink text-ground" : "text-ink-2 hover:text-ink"}`}>
              {k === "token" ? "Token" : "Uniswap position"}
            </button>
          ))}
        </div>
        {kind === "token" ? (
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="token" className="label">
                Token address
              </label>
              <input id="token" className={`mt-2 ${inputClass} font-mono`} value={tokenText} onChange={(e) => setTokenText(e.target.value)} placeholder="0x..." autoComplete="off" spellCheck={false} disabled={!wallet} aria-invalid={!!tokenError} />
              <Err>{tokenError}</Err>
              {token && (
                <p className="mt-2 text-sm text-ink-2">
                  {token.symbol} · you hold <span className="font-mono">{fmtAmount(token.balance, token.decimals)}</span>
                </p>
              )}
            </div>
            <div>
              <label htmlFor="amount" className="label">
                Amount
              </label>
              <div className="relative mt-2">
                <input id="amount" className={`${inputClass} pr-20 font-mono`} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.0" autoComplete="off" disabled={!token} aria-invalid={!!amountError} />
                <button type="button" disabled={!token} onClick={() => token && setAmountText(formatUnits(token.balance, token.decimals))} className="absolute top-1/2 right-2 h-9 -translate-y-1/2 rounded-control bg-raised px-3 text-sm font-semibold hover:bg-line disabled:opacity-60">
                  Max
                </button>
              </div>
              <Err>{amountError}</Err>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="manager" className="label">
                Position type
              </label>
              <select id="manager" className={`mt-2 ${inputClass}`} value={manager} onChange={(e) => setManager(e.target.value as Address)} disabled={!wallet}>
                <option value={NFT_MANAGERS.uniswapV3}>Uniswap V3</option>
                <option value={NFT_MANAGERS.uniswapV4}>Uniswap V4</option>
              </select>
            </div>
            <div>
              <label htmlFor="posid" className="label">
                Position number
              </label>
              <input id="posid" className={`mt-2 ${inputClass} font-mono`} inputMode="numeric" value={idText} onChange={(e) => setIdText(e.target.value)} placeholder="12345" autoComplete="off" disabled={!wallet} aria-invalid={!!positionError} />
              <Err>{positionError}</Err>
              {positionOk && <p className="mt-2 text-sm text-ink-2">This wallet owns it.</p>}
            </div>
          </div>
        )}
      </Step>

      <Step n={3} title="Locked until" done={dateOk}>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Lock length">
          {[...PRESETS.map((p) => ({ id: p.id as Preset, label: p.label })), { id: "permanent" as Preset, label: "Permanent" }, { id: "custom" as Preset, label: "Pick a date" }].map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} onClick={() => setPreset(p.id)} className={`btn min-h-11 ${preset === p.id ? "btn-primary" : "btn-secondary"}`}>
              {p.label}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="mt-4">
            <label htmlFor="date" className="label">
              Date (UTC)
            </label>
            <input id="date" type="date" className={`mt-2 ${inputClass} sm:w-60`} value={customDate} onChange={(e) => setCustomDate(e.target.value)} aria-invalid={!!dateError} />
            <Err>{dateError}</Err>
          </div>
        )}
        <p className="mt-4 text-sm text-ink-2">
          {preset === "permanent" ? "A permanent lock never opens, not even for you. It uses both of your keys." : dateOk ? `Opens on ${fmtDate(iso(preview!))} (UTC) and only with your key file.` : "Choose when the lock opens."}
        </p>
      </Step>

      <Step n={4} title="Create your key file" done={verified}>
        {!keys ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void createKey();
            }}
          >
            <p className="text-base leading-6 text-ink-2">This file is the only key to the lock. Your wallet key cannot open it. It is made here in your browser and never leaves it.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pass" className="label">
                  Passphrase
                </label>
                <input id="pass" type="password" autoComplete="new-password" className={`mt-2 ${inputClass}`} value={pass} onChange={(e) => setPass(e.target.value)} />
              </div>
              <div>
                <label htmlFor="pass2" className="label">
                  Repeat it
                </label>
                <input id="pass2" type="password" autoComplete="new-password" className={`mt-2 ${inputClass}`} value={pass2} onChange={(e) => setPass2(e.target.value)} />
              </div>
            </div>
            <div aria-live="polite">
              <Err>{keyError}</Err>
            </div>
            <button type="submit" disabled={keyBusy} className="btn btn-primary w-full sm:w-auto">
              {keyBusy ? "Creating..." : "Create and download key file"}
            </button>
          </form>
        ) : verified ? (
          <p className="text-base text-ink-2">The downloaded file opens with your passphrase. Store it somewhere safe, then lock.</p>
        ) : (
          <div className="space-y-4">
            <p className="text-base leading-6">
              Your file was downloaded. <strong className="font-semibold">Prove it works before any tokens move:</strong> choose the file you just saved and type its passphrase again.
            </p>
            <KeyOpener
              label="Check downloaded file"
              expect={keys}
              onOpen={({ seeds }) => {
                wipe(seeds);
                setVerified(true);
              }}
            />
          </div>
        )}
      </Step>

      <Step n={5} title="Lock it">
        {ready && lockToken && lockAmount !== null ? (
          <div className="space-y-4">
            <dl className="grid gap-3 text-base sm:grid-cols-2">
              <div>
                <dt className="label">Locking</dt>
                <dd className="mt-1 font-mono">{kind === "token" ? `${fmtAmount(lockAmount, token!.decimals)} ${token!.symbol}` : `${manager === NFT_MANAGERS.uniswapV3 ? "Uniswap V3" : "Uniswap V4"} position ${lockAmount}`}</dd>
              </div>
              <div>
                <dt className="label">Opens</dt>
                <dd className="mt-1">{preset === "permanent" ? "Never" : `${fmtDate(iso(preview!))} (UTC)`}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="label">Key</dt>
                <dd className="mt-1 font-mono text-sm text-ink-2">{keccak256(keys!.mlDsa).slice(0, 18)}... (fingerprint of the file you saved)</dd>
              </div>
            </dl>
            <p className="text-sm leading-5 text-ink-2">Your wallet will ask you to approve, then to lock. The lock cannot be undone by anyone before the date.</p>
            <div aria-live="polite">
              {status && <p className="text-sm text-ink">{status}</p>}
              <Err>{lockError}</Err>
            </div>
            <button type="button" onClick={lock} disabled={!!status} className="btn btn-primary w-full sm:w-auto">
              {status ? "Working..." : "Approve and lock"}
            </button>
          </div>
        ) : (
          <p className="text-base text-ink-2">Finish the steps above to lock.</p>
        )}
      </Step>
    </div>
  );
}
