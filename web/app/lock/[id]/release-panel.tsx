"use client";

import { ArrowSquareOut, CheckCircle, LinkSimple, TelegramLogo, WarningCircle, XLogo } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, formatUnits, getAddress, isAddress, parseUnits } from "viem";
import { unlockCall } from "@/lib/vault/calls";
import { NFT_MANAGERS, vaultAddress, VaultConfigError } from "@/lib/vault/config";
import { unlockDigestForLock } from "@/lib/vault/digest";
import { assertKeysFitLock, wipe, type Seeds } from "@/lib/vault/keys";
import { buildProof } from "@/lib/vault/proof";
import { readLock, type LockInfo } from "@/lib/vault/read";
import { explorerUrl, shortAddress, txUrl } from "../../components/address";
import { ConnectButton } from "../../components/connect";
import { copyText, CopyButton } from "../../components/copy";
import { Countdown } from "../../components/countdown";
import { fmtAmount, fmtDate } from "../../components/format";
import { KeyChip } from "../../components/key-chip";
import { isoOf } from "../../components/proof";
import { postUrl, telegramUrl } from "../../components/share";
import { LockedToken, PairIcon } from "../../components/token-icon";
import { useWallet } from "../../components/wallet-store";
import { KeyOpener, type Opened } from "../key-opener";
import { readV3Pair, type Side } from "../holdings";
import { Err, Label, VAULT_SOON } from "../ui";
import { noAnswer, plainError, publicClient, send } from "../wallet";

const nowSec = () => Math.floor(Date.now() / 1000);
type Meta = { symbol: string; decimals: number };

export function ReleasePanel({ id }: { id: string }) {
  const [lock, setLock] = useState<LockInfo | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [pair, setPair] = useState<[Side, Side] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const wallet = useWallet();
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
      // the pair is only a nicer name, so the page works without it
      if (l.isNFT && l.token === NFT_MANAGERS.uniswapV3) void readV3Pair(l.tokenId).then((p) => live && setPair(p), () => {});
      if (!l.isNFT) {
        const [symbol, decimals] = await Promise.all([
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "symbol" }),
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "decimals" }),
        ]);
        if (live) setMeta({ symbol, decimals });
      }
    } catch (e) {
      if (live) setLoadError(e instanceof VaultConfigError ? VAULT_SOON : noAnswer(e) ? "X Layer did not answer. Reload in a few seconds." : "This lock could not be read. Check the number in the address, then reload.");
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
      const receipt = await send(wallet, unlockCall({ id: fresh.id, to: recipient, amount, proof, vault }), "Release");
      const after = await readLock(publicClient, fresh.id, vault);
      const reduced = after.released || (!after.isNFT && !fresh.isNFT && after.amount === fresh.amount - amount);
      if (!reduced) throw new Error("The vault record did not change as expected. Check the transaction.");
      wipe(seedsRef.current);
      seedsRef.current = null;
      setOpened(null);
      setLock(after);
      setResult({ tx: receipt.transactionHash, lock: after });
    } catch (e) {
      setError(e instanceof VaultConfigError ? VAULT_SOON : plainError(e));
    } finally {
      setStatus(null);
    }
  }

  if (loadError)
    return (
      <p role="alert" className="panel flex items-start gap-3 p-5 leading-6">
        <WarningCircle size={24} className="shrink-0 text-warn" aria-hidden="true" /> {loadError}
      </p>
    );
  if (!lock || !now) return <div className="skeleton h-80 rounded-panel" role="status" aria-label="Reading the lock" />;

  const what = lock.isNFT ? (pair ? `${pair[0].symbol} / ${pair[1].symbol} liquidity` : `Uniswap position ${lock.tokenId}`) : `${fmtAmount(lock.amount, decimals)} ${meta?.symbol ?? ""}`;
  const head = lock.released ? "Released" : lock.permanent ? "Locked for good" : early ? "Locked" : "Ready to open";
  const note = lock.released
    ? "Nothing is left in this lock."
    : lock.permanent
      ? "Nobody can ever take this out, its creator included."
      : early
        ? `Opens on ${fmtDate(isoOf(lock.unlockTime))}, and only with its key file.`
        : "The date has passed. The key file can open it now.";
  const url = `${window.location.origin}${lock.isNFT ? `/lock/${lock.id}` : `/t/${lock.token}`}`;
  const text = `${what} locked in Q-Lock ${lock.permanent ? "for good" : `until ${fmtDate(isoOf(lock.unlockTime))}`}. Opens only with a post-quantum key. A stolen wallet key can't.`;

  return (
    <div className="grid gap-4">
      <section className="panel p-5 md:p-8" aria-labelledby="lock-title">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-9">
          <LockedToken address={lock.isNFT ? (pair?.[0].address ?? null) : lock.token} symbol={meta?.symbol ?? pair?.[0].symbol} kind="quantum" state={lock.released ? "not_locked" : canOpen ? "partly_locked" : "locked"} size={112} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              {pair && <PairIcon a={pair[0]} b={pair[1]} />}
              {!lock.released && <KeyChip quantum />}
            </div>
            <h1 id="lock-title" className="mt-2 text-[32px] leading-9 font-extrabold tracking-[-0.03em] break-words md:text-[40px] md:leading-11">
              {lock.released ? head : what}
            </h1>
            <p className="mt-2 text-ink-2">{note}</p>
          </div>
        </div>
        {early && (
          <div className="mt-6">
            <Countdown until={Number(lock.unlockTime)} />
          </div>
        )}
        <dl className="mt-6 grid gap-x-6 gap-y-3 border-t border-line pt-5 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-2">{lock.isNFT ? `Position ${lock.tokenId}` : "Token"}</dt>
            <dd className="flex items-center">
              <a className="link font-mono text-[13px]" href={explorerUrl(lock.token)} target="_blank" rel="noopener noreferrer">
                {shortAddress(lock.token)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <CopyButton text={lock.token} what="Address" />
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">Locked by</dt>
            <dd className="flex min-h-8 items-center">
              <a className="link font-mono text-[13px]" href={explorerUrl(lock.creator)} target="_blank" rel="noopener noreferrer">
                {shortAddress(lock.creator)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">Signatures needed</dt>
            <dd className="flex min-h-8 items-center font-semibold">{lock.dual ? "ML-DSA-65 and SLH-DSA" : "ML-DSA-65"}</dd>
          </div>
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          {!lock.isNFT && (
            <Link className="btn btn-secondary btn-sm" href={`/t/${lock.token}`}>
              Public proof
            </Link>
          )}
          {!lock.released && (
            <>
              <a className="btn btn-secondary btn-sm" href={postUrl(text, url)} target="_blank" rel="noopener noreferrer">
                <XLogo size={18} weight="bold" aria-hidden="true" /> Post on X
              </a>
              <a className="btn btn-secondary btn-sm" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer">
                <TelegramLogo size={18} weight="fill" aria-hidden="true" /> Telegram
              </a>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyText(url, "Link")}>
                <LinkSimple size={18} aria-hidden="true" /> Copy link
              </button>
            </>
          )}
        </div>
      </section>

      {result ? (
        <section className="panel p-5 md:p-6" role="status">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <CheckCircle size={24} weight="fill" className="text-up" aria-hidden="true" /> Released
          </h2>
          <p className="mt-2 text-ink-2">{lock.released || lock.isNFT ? "Everything in this lock went out." : `${fmtAmount(lock.amount, decimals)} ${meta?.symbol ?? ""} is still locked. Reload this page to release the rest.`}</p>
          <a className="btn btn-secondary btn-sm mt-4" href={txUrl(result.tx)} target="_blank" rel="noopener noreferrer">
            Transaction <ArrowSquareOut size={16} aria-hidden="true" />
          </a>
        </section>
      ) : canOpen ? (
        <section className="panel divide-y divide-line">
          <div className="p-5 md:p-6">
            <h2 className="mb-4 text-xl font-bold">Open your key file</h2>
            {opened ? (
              <p className="flex items-center gap-2">
                <CheckCircle size={20} weight="fill" className="text-up" aria-hidden="true" /> This key file fits the lock.
              </p>
            ) : (
              <KeyOpener onOpen={onOpen} />
            )}
            {!opened && <Err>{error}</Err>}
          </div>
          <div className="p-5 md:p-6">
            <h2 className="mb-4 text-xl font-bold">Choose where it goes</h2>
            <Label htmlFor="to">Send to</Label>
            <input id="to" className="field font-mono text-[15px]" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" spellCheck={false} placeholder="0x..." aria-invalid={!!to && !recipientOk} />
            <Err>{to && !recipientOk ? "An address starts with 0x and is 42 characters long." : null}</Err>
            {lock.isNFT ? (
              <p className="mt-4 text-sm text-ink-2">The whole position goes out at once.</p>
            ) : (
              <div className="mt-4">
                <Label htmlFor="amt">Amount</Label>
                <div className="relative">
                  <input id="amt" className="field pr-20" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0" autoComplete="off" aria-invalid={!!amountError} />
                  <button type="button" onClick={() => setAmountText(formatUnits(left, decimals))} className="btn btn-secondary absolute top-1/2 right-1.5 !min-h-10 -translate-y-1/2 !px-3 text-sm">
                    All
                  </button>
                </div>
                <Err>{amountError}</Err>
                <p className="mt-2 text-sm text-ink-2">You can release part now and the rest later.</p>
              </div>
            )}
          </div>
          <div className="p-5 md:p-6">
            <h2 className="mb-2 text-xl font-bold">Sign and release</h2>
            <p className="mb-4 text-sm leading-5 text-ink-2">
              {wallet ? (
                <>
                  <span className="font-mono text-[13px] text-ink">{shortAddress(wallet.account)}</span> pays the network fee.
                </>
              ) : (
                "Any wallet can send this. It only pays the network fee, the key file is what opens the lock."
              )}
            </p>
            {ready && amount !== null && (
              <p className="mb-4">
                Sending <strong>{lock.isNFT ? what : `${fmtAmount(amount, decimals)} ${meta?.symbol ?? ""}`}</strong> to <span className="font-mono text-[15px]">{shortAddress(to.trim())}</span>. This cannot be undone.
              </p>
            )}
            <div aria-live="polite">{status && <p className="mb-4 text-sm">{status}</p>}</div>
            {opened && <Err>{error}</Err>}
            {wallet ? (
              <button type="button" onClick={release} disabled={!ready || !!status} data-busy={!!status} className="btn btn-primary w-full">
                {status ? "Releasing" : !opened ? "Open your key file first" : !recipientOk ? "Enter a recipient" : amount === null ? "Enter an amount" : "Sign and release"}
              </button>
            ) : (
              <ConnectButton className="btn btn-primary w-full" label="Connect wallet" />
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
