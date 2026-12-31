"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, formatUnits, getAddress, isAddress, parseUnits } from "viem";
import { unlockCall } from "@/lib/vault/calls";
import { vaultAddress, VaultConfigError } from "@/lib/vault/config";
import { unlockDigestForLock } from "@/lib/vault/digest";
import { assertKeysFitLock, wipe, type Seeds } from "@/lib/vault/keys";
import { buildProof } from "@/lib/vault/proof";
import { readLock, type LockInfo } from "@/lib/vault/read";
import { explorerUrl, shortAddress, txUrl } from "../../components/address";
import { fmtAmount, fmtDate, fmtLeft } from "../../components/format";
import { KeyOpener, type Opened } from "../key-opener";
import { inputClass, panelClass } from "../ui";
import { connectWallet, plainError, publicClient, send, type Wallet } from "../wallet";

const nowSec = () => Math.floor(Date.now() / 1000);
type Meta = { symbol: string; decimals: number };

const badge = (l: LockInfo, now: number) =>
  l.released ? { text: "Released", tone: "border-line-strong text-ink-2" } : l.permanent ? { text: "Locked for good", tone: "border-locked/40 text-locked" } : Number(l.unlockTime) <= now ? { text: "Ready to open", tone: "border-partly/40 text-partly" } : { text: "Locked", tone: "border-locked/40 text-locked" };

export function ReleasePanel({ id }: { id: string }) {
  const [lock, setLock] = useState<LockInfo | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const seedsRef = useRef<Seeds | null>(null);
  const [opened, setOpened] = useState<{ dual: boolean } | null>(null);
  const [toText, setTo] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ tx: string; lock: LockInfo } | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
    try {
      const l = await readLock(publicClient, BigInt(id));
      if (!live) return;
      setLock(l);
      if (!l.isNFT) {
        const [symbol, decimals] = await Promise.all([
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "symbol" }),
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "decimals" }),
        ]);
        if (live) setMeta({ symbol, decimals });
      }
    } catch (e) {
      if (live) setLoadError(e instanceof VaultConfigError ? e.message : "This lock could not be read. It may not exist.");
    }
    })();
    const tick = () => setNow(nowSec());
    const t0 = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      live = false;
      clearTimeout(t0);
      clearInterval(t);
      if (seedsRef.current) wipe(seedsRef.current);
    };
  }, [id]);

  const to = toText ?? wallet?.account ?? "";

  async function connect() {
    setWalletError(null);
    try {
      setWallet(await connectWallet());
    } catch (e) {
      setWalletError(plainError(e));
    }
  }

  const decimals = meta?.decimals ?? 0;
  const left = lock ? (lock.isNFT ? lock.tokenId : lock.amount) : 0n;
  const recipientOk = isAddress(to.trim(), { strict: false });
  let amount: bigint | null = null;
  if (lock?.isNFT) amount = lock.tokenId;
  else if (lock && amountText.trim()) {
    try {
      const v = parseUnits(amountText.trim(), decimals);
      amount = v > 0n && v <= lock.amount ? v : null;
    } catch {
      amount = null;
    }
  }
  const amountError = lock && !lock.isNFT && amountText.trim() && amount === null ? `Enter an amount above zero and at most ${fmtAmount(lock.amount, decimals)}.` : null;
  const early = !!lock && !lock.permanent && Number(lock.unlockTime) > now;
  const canOpen = !!lock && !lock.released && !lock.permanent && !early;
  const ready = canOpen && !!wallet && !!opened && recipientOk && amount !== null;

  function onOpen({ seeds, keys }: Opened) {
    if (!lock) return wipe(seeds);
    try {
      const fit = assertKeysFitLock(keys, lock);
      if (seedsRef.current) wipe(seedsRef.current);
      seedsRef.current = seeds;
      setOpened(fit);
      setError(null);
    } catch (e) {
      wipe(seeds);
      setError(plainError(e));
    }
  }

  async function release() {
    if (!ready || !lock || !wallet || !seedsRef.current || amount === null) return;
    setError(null);
    try {
      const vault = vaultAddress();
      setStatus("Checking the lock on chain...");
      const fresh = await readLock(publicClient, lock.id, vault);
      if (fresh.released) throw new Error("This lock was already released.");
      if (Number(fresh.unlockTime) > nowSec()) throw new Error("This lock has not reached its unlock date yet.");
      const recipient = getAddress(to.trim());
      const digest = unlockDigestForLock(fresh, recipient, amount, { vault });
      setStatus("Signing with your key file...");
      const proof = await buildProof(seedsRef.current, digest, { slh: fresh.dual });
      setStatus("Confirm the release in your wallet...");
      const receipt = await send(wallet, unlockCall({ id: fresh.id, to: recipient, amount, proof, vault }));
      const after = await readLock(publicClient, fresh.id, vault);
      const reduced = after.released || (!after.isNFT && !fresh.isNFT && after.amount === fresh.amount - amount);
      if (!reduced) throw new Error("The vault record did not change as expected. Check the transaction.");
      wipe(seedsRef.current);
      seedsRef.current = null;
      setOpened(null);
      setLock(after);
      setResult({ tx: receipt.transactionHash, lock: after });
    } catch (e) {
      setError(e instanceof VaultConfigError ? e.message : plainError(e));
    } finally {
      setStatus(null);
    }
  }

  if (loadError)
    return (
      <p role="alert" className="rounded-panel border border-unlocked/40 bg-unlocked/10 p-4 text-base leading-6">
        {loadError}
      </p>
    );
  if (!lock) return <div className={panelClass} aria-busy="true"><p className="text-base text-ink-2">Reading the lock...</p></div>;

  const b = badge(lock, now);
  const what = lock.isNFT ? `Uniswap position ${lock.tokenId}` : `${fmtAmount(lock.amount, decimals)} ${meta?.symbol ?? ""}`;

  return (
    <div className="space-y-4">
      <section className={panelClass} aria-label="Lock summary">
        <div className="flex flex-wrap items-center gap-3">
          <p className="label">Lock {lock.id.toString()}</p>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${b.tone}`}>{b.text}</span>
        </div>
        <p className="num mt-3 text-[40px] leading-none uppercase">{what}</p>
        <dl className="mt-5 grid gap-4 text-base sm:grid-cols-2">
          <div>
            <dt className="label">Opens</dt>
            <dd className="mt-1">{lock.permanent ? "Never" : `${fmtDate(new Date(Number(lock.unlockTime) * 1000).toISOString())} (UTC)${early ? `, in ${fmtLeft(Number(lock.unlockTime) - now)}` : ""}`}</dd>
          </div>
          <div>
            <dt className="label">Token</dt>
            <dd className="mt-1">
              <a className="font-mono text-[15px] underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={explorerUrl(lock.token)} target="_blank" rel="noopener noreferrer">
                {shortAddress(lock.token)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </dd>
          </div>
          <div>
            <dt className="label">Created by</dt>
            <dd className="mt-1 font-mono text-[15px]">{shortAddress(lock.creator)}</dd>
          </div>
          <div>
            <dt className="label">Keys needed</dt>
            <dd className="mt-1">{lock.dual ? "Both post-quantum keys" : "One post-quantum key"}</dd>
          </div>
        </dl>
        <p className="mt-5">
          <Link className="btn btn-ghost" href={`/t/${lock.token}`}>
            See the public proof
          </Link>
        </p>
      </section>

      {result ? (
        <section className="rise rounded-panel border border-locked/40 bg-locked/10 p-4 md:p-6" role="status">
          <p className="label">Released</p>
          <p className="mt-2 text-base leading-6">{lock.released || lock.isNFT ? "The lock is now empty." : `${fmtAmount(lock.amount, decimals)} ${meta?.symbol ?? ""} is still locked. Open this page again to release the rest.`}</p>
          <a className="btn btn-secondary mt-4" href={txUrl(result.tx)} target="_blank" rel="noopener noreferrer">
            Transaction<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </section>
      ) : lock.released ? (
        <p className={`${panelClass} text-base leading-6 text-ink-2`}>This lock was released. Nothing is left in it.</p>
      ) : lock.permanent ? (
        <p className={`${panelClass} text-base leading-6 text-ink-2`}>This lock is permanent. It was made so that nobody, including its creator, can ever take the tokens out.</p>
      ) : early ? (
        <p className={`${panelClass} text-base leading-6 text-ink-2`}>This lock opens in {fmtLeft(Number(lock.unlockTime) - now)}. Come back with the key file then.</p>
      ) : (
        <>
          <section className={panelClass} aria-labelledby="r1">
            <h2 id="r1" className="text-xl font-semibold">1. Open your key file</h2>
            <div className="mt-4">
              {opened ? <p className="text-base text-ink-2">Key file accepted. It matches this lock.</p> : <KeyOpener onOpen={onOpen} />}
              {error && !opened && <p className="mt-3 text-sm leading-5 text-unlocked">{error}</p>}
            </div>
          </section>
          <section className={panelClass} aria-labelledby="r2">
            <h2 id="r2" className="text-xl font-semibold">2. Choose where it goes</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="to" className="label">
                  Send to
                </label>
                <input id="to" className={`mt-2 ${inputClass} font-mono`} value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" spellCheck={false} placeholder="0x..." aria-invalid={!!to && !recipientOk} />
                {to && !recipientOk && <p className="mt-2 text-sm text-unlocked">That is not an address.</p>}
              </div>
              {lock.isNFT ? (
                <p className="text-sm text-ink-2">The whole position goes out. It cannot be split.</p>
              ) : (
                <div>
                  <label htmlFor="amt" className="label">
                    Amount
                  </label>
                  <div className="relative mt-2">
                    <input id="amt" className={`${inputClass} pr-20 font-mono`} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.0" autoComplete="off" aria-invalid={!!amountError} />
                    <button type="button" onClick={() => setAmountText(formatUnits(left, decimals))} className="absolute top-1/2 right-2 h-9 -translate-y-1/2 rounded-control bg-raised px-3 text-sm font-semibold hover:bg-line">
                      Max
                    </button>
                  </div>
                  {amountError && <p className="mt-2 text-sm text-unlocked">{amountError}</p>}
                  <p className="mt-2 text-sm text-ink-2">You can release part now and the rest later.</p>
                </div>
              )}
            </div>
          </section>
          <section className={panelClass} aria-labelledby="r3">
            <h2 id="r3" className="text-xl font-semibold">3. Sign and release</h2>
            <div className="mt-4 space-y-4">
              {!wallet ? (
                <>
                  <p className="text-base leading-6 text-ink-2">Connect any wallet. It only pays the network fee. The key file decides who can open the lock.</p>
                  <button type="button" onClick={connect} className="btn btn-secondary w-full sm:w-auto">
                    Connect wallet
                  </button>
                  {walletError && <p className="text-sm text-unlocked">{walletError}</p>}
                </>
              ) : (
                <p className="text-sm text-ink-2">
                  Fee payer <span className="font-mono">{shortAddress(wallet.account)}</span>
                </p>
              )}
              {ready && amount !== null && (
                <p className="text-base leading-6">
                  You are sending <strong className="font-semibold">{lock.isNFT ? what : `${fmtAmount(amount, decimals)} ${meta?.symbol ?? ""}`}</strong> to <span className="font-mono text-[15px]">{shortAddress(to.trim())}</span>. This cannot be undone.
                </p>
              )}
              <div aria-live="polite">
                {status && <p className="text-sm">{status}</p>}
                {error && opened && <p className="text-sm leading-5 text-unlocked">{error}</p>}
              </div>
              <button type="button" onClick={release} disabled={!ready || !!status} className="btn btn-primary w-full sm:w-auto">
                {status ? "Working..." : "Sign and release"}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
