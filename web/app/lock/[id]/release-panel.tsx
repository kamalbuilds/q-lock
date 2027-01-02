"use client";

import { ArrowSquareOut, CheckCircle, LinkSimple, TelegramLogo, WarningCircle, XLogo } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, formatUnits, getAddress, isAddress, keccak256, parseUnits, type Hex } from "viem";
import { unlockCall } from "@/lib/vault/calls";
import { NFT_MANAGERS, positionKind, vaultAddress, VaultConfigError } from "@/lib/vault/config";
import { unlockDigestForLock } from "@/lib/vault/digest";
import { assertKeysFitLock, wipe, type Seeds } from "@/lib/vault/keys";
import { buildProof } from "@/lib/vault/proof";
import { signedLock } from "@/lib/vault/onchain";
import { findLockTx, readLock, type LockInfo } from "@/lib/vault/read";
import { explorerUrl, shortAddress, txUrl } from "../../components/address";
import { ConnectButton } from "../../components/connect";
import { copyText, CopyButton } from "../../components/copy";
import { Countdown, useNow } from "../../components/countdown";
import { fmtAmount, fmtDate } from "../../components/format";
import { KeyPlate } from "../../components/key-plate";
import { isoOf } from "../../components/proof";
import { postUrl, telegramUrl } from "../../components/share";
import { LockedToken } from "../../components/token-icon";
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
  // drawn on the page, read from the lock's own transaction
  const [origin, setOrigin] = useState<{ tx: Hex; key: Hex | null } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // the same clock as the countdown, so the form appears the second it reaches zero
  const now = useNow();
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
      const vault = vaultAddress();
      void findLockTx(publicClient, l, vault).then(async (tx) => {
        const t = await publicClient.getTransaction({ hash: tx });
        if (live) setOrigin({ tx, key: signedLock(t.input, l, vault)?.publicKey ?? null });
      }).catch(() => {}); // the fingerprint below identifies the key without it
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
    return () => {
      live = false;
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
      <div role="alert" className="flex min-h-96 flex-col items-center justify-center py-12 text-center">
        <WarningCircle size={32} className="text-warn" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-bold">Lock {id.slice(0, 20)} could not be shown</h1>
        <p className="mt-1 mb-4 max-w-sm text-ink-2">{loadError}</p>
        <Link href="/" className="btn btn-secondary">
          See all locks
        </Link>
      </div>
    );
  if (!lock || !now) return <div className="skeleton h-96 !rounded-panel" role="status" aria-label="Reading the lock" />;

  const what = lock.isNFT ? (pair ? `${pair[0].symbol} / ${pair[1].symbol} liquidity` : `${positionKind(lock.token) ? `${positionKind(lock.token)} position` : "NFT"} ${lock.tokenId}`) : `${fmtAmount(lock.amount, decimals)} ${meta?.symbol ?? ""}`;
  const head = lock.released ? "Released" : lock.permanent ? "Locked for good" : early ? "Locked" : "Ready to open";
  const note = lock.released
    ? "Nothing is left in this lock."
    : lock.permanent
      ? "Nobody can ever take this out, its creator included."
      : early
        ? `Opens on ${fmtDate(isoOf(lock.unlockTime))}, and only with its key file.`
        : "The date has passed. The key file can open it now.";
  const url = `${window.location.origin}/lock/${lock.id}`;
  const text = `${what} locked in Q-Lock ${lock.permanent ? "for good" : `until ${fmtDate(isoOf(lock.unlockTime))}`}. Opens only with a post-quantum key. A stolen wallet key can't.`;

  const actions = (
        <div className="mt-4 flex flex-wrap gap-2">
          {!lock.isNFT && (
            <Link className="btn btn-secondary" href={`/t/${lock.token}`}>
              Public proof
            </Link>
          )}
          {!lock.released && (
            <>
              <a className="btn btn-secondary" href={postUrl(text, url)} target="_blank" rel="noopener noreferrer">
                <XLogo size={16} weight="bold" aria-hidden="true" /> Post on X
              </a>
              <a className="btn btn-secondary" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer">
                <TelegramLogo size={16} weight="fill" aria-hidden="true" /> Telegram
              </a>
              <button type="button" className="btn btn-secondary" onClick={() => copyText(url, "Link")}>
                <LinkSimple size={16} aria-hidden="true" /> Copy link
              </button>
            </>
          )}
        </div>
  );
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr]">
      <section aria-labelledby="lock-title" className="min-w-0 lg:col-start-1">
        <div className="flex items-center gap-5 md:gap-8">
          <span className="md:hidden">
            <LockedToken address={lock.isNFT ? (pair?.[0].address ?? null) : lock.token} symbol={meta?.symbol ?? pair?.[0].symbol} kind="quantum" state={lock.released || canOpen ? "not_locked" : "locked"} size={84} />
          </span>
          <span className="max-md:hidden">
            <LockedToken address={lock.isNFT ? (pair?.[0].address ?? null) : lock.token} symbol={meta?.symbol ?? pair?.[0].symbol} kind="quantum" state={lock.released || canOpen ? "not_locked" : "locked"} size={128} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-ink-2">Lock {lock.id.toString()}</p>
            <h1 id="lock-title" className="mt-1 text-[28px] leading-8 font-bold tracking-[-0.02em] break-words text-ice md:text-[40px] md:leading-11">
              {lock.released ? head : what}
            </h1>
            <p className="mt-2 text-base leading-6 text-ink-2">{note}</p>
          </div>
        </div>
        {early && (
          <div className="mt-8">
            <h2 className="mb-3 font-semibold">Unlocks in</h2>
            <Countdown until={Number(lock.unlockTime)} />
          </div>
        )}
      </section>

      <aside aria-label="Release" className="min-w-0 rounded-panel bg-panel lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
      {result ? (
        <section className="p-4 md:p-6" role="status">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CheckCircle size={20} weight="fill" className="text-up" aria-hidden="true" /> Released
          </h2>
          <p className="mt-2 text-ink-2">{lock.released || lock.isNFT ? "Everything in this lock went out." : `${fmtAmount(lock.amount, decimals)} ${meta?.symbol ?? ""} is still locked. Reload this page to release the rest.`}</p>
          <a className="btn btn-secondary mt-4" href={txUrl(result.tx)} target="_blank" rel="noopener noreferrer">
            Transaction <ArrowSquareOut size={16} aria-hidden="true" />
          </a>
        </section>
      ) : canOpen ? (
        <section className="divide-y divide-line">
          <div className="p-4 md:p-6">
            <h2 className="mb-4 text-base font-semibold">Open your key file</h2>
            {opened ? (
              <p className="flex items-center gap-2">
                <CheckCircle size={20} weight="fill" className="text-up" aria-hidden="true" /> This key file fits the lock.
              </p>
            ) : (
              <KeyOpener
                check={(k) => {
                  if (keccak256(k.mlDsa) !== lock.mlDsaPkHash) throw new Error("This key file belongs to another lock. This one needs the file whose name contains " + lock.mlDsaPkHash.slice(2, 10) + ".");
                }}
                onOpen={onOpen}
              />
            )}
            {!opened && <Err>{error}</Err>}
          </div>
          <div className="p-4 md:p-6">
            <h2 className="mb-4 text-base font-semibold">Choose where it goes</h2>
            <Label htmlFor="to">Send to</Label>
            <textarea id="to" rows={2} className="field resize-none py-3 font-mono leading-6 break-all" value={to} onChange={(e) => setTo(e.target.value.replace(/\s/g, ""))} autoComplete="off" spellCheck={false} placeholder="0x..." aria-invalid={!!to && !recipientOk} />
            {wallet && to === wallet.account && <p className="mt-2 text-sm text-ink-2">Your connected wallet.</p>}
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
          <div className="p-4 md:p-6">
            <h2 className="mb-2 text-base font-semibold">Sign and release</h2>
            <p className="mb-4 text-sm leading-5 text-ink-2">
              {wallet ? (
                <>
                  <span className="font-mono text-xs text-ink">{shortAddress(wallet.account)}</span> pays the network fee.
                </>
              ) : (
                "Any wallet can send this. It only pays the network fee, the key file is what opens the lock."
              )}
            </p>
            {ready && amount !== null && (
              <p className="mb-4">
                Sending <strong>{lock.isNFT ? what : `${fmtAmount(amount, decimals)} ${meta?.symbol ?? ""}`}</strong> to <span className="font-mono text-xs break-all">{to.trim()}</span>. This cannot be undone.
              </p>
            )}
            <div aria-live="polite">{status && <p className="mb-4 text-sm">{status}</p>}</div>
            {opened && <Err>{error}</Err>}
            {wallet ? (
              <button type="button" onClick={release} disabled={!ready || !!status} data-busy={!!status} className="btn btn-primary btn-lg w-full">
                {status ? "Releasing" : !opened ? "Open your key file first" : !recipientOk ? "Enter a recipient" : amount === null ? "Enter an amount" : "Sign and release"}
              </button>
            ) : (
              <ConnectButton className="btn btn-primary btn-lg w-full" label="Connect wallet" />
            )}
          </div>
        </section>
      ) : (
        <div className="p-4 md:p-6">
          <h2 className="text-base font-semibold">{head}</h2>
          <p className="mt-1 text-ink-2">{early ? `The release form opens here on ${fmtDate(isoOf(lock.unlockTime))}. It asks for the key file made with this lock.` : note}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- the real share image, drawn by our own route */}
          <img src={`/lock/${lock.id}/opengraph-image`} alt="The card that shows up when this lock is shared" width={1200} height={630} className="mt-4 aspect-[1200/630] h-auto w-full rounded-control bg-ground" />
          {actions}
        </div>
      )}
      </aside>

      <div className="min-w-0 lg:col-start-1">
        <section aria-labelledby="key" className="rounded-panel bg-ice-panel p-4 md:p-6">
          <h2 id="key" className="text-xl font-bold text-ice">
            {lock.released ? "Opened with its post-quantum key" : lock.permanent ? "Nobody can open this lock" : "A stolen wallet cannot open this lock"}
          </h2>
          {!lock.released && !lock.permanent && <p className="mt-1 text-ink-2">The secret half of this key is in the dev&apos;s key file. This is the public half.</p>}
          {origin?.key && <KeyPlate hex={origin.key} tone="quantum" label="The lock's ML-DSA-65 public key, 1,952 bytes drawn as 1,952 cells" className="mt-4" />}
          <p className="mt-3 flex items-center gap-1 text-xs text-ink-3">
            Fingerprint <span className="min-w-0 truncate font-mono text-ink-2">{lock.mlDsaPkHash}</span> <CopyButton text={lock.mlDsaPkHash} what="Key fingerprint" />
          </p>
        </section>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {(
            [
              [lock.isNFT ? `Position ${lock.tokenId}` : "Token", <AddressOut key="t" a={lock.token} />],
              ["Locked by", <AddressOut key="c" a={lock.creator} />],
              ["Signatures needed", lock.dual ? "ML-DSA-65 and SLH-DSA" : "ML-DSA-65"],
              ...(origin
                ? [
                    [
                      "Made in",
                      <a key="x" className="link hit font-mono text-xs" href={txUrl(origin.tx)} target="_blank" rel="noopener noreferrer">
                        {shortAddress(origin.tx)}
                        <span className="sr-only"> (the transaction, opens in a new tab)</span>
                      </a>,
                    ] as const,
                  ]
                : []),
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex min-h-12 items-center justify-between gap-4">
              <dt className="text-ink-3">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {(canOpen || result) && actions}
      </div>
    </div>
  );
}

const AddressOut = ({ a }: { a: string }) => (
  <span className="flex items-center gap-1">
    <a className="link hit font-mono text-xs" href={explorerUrl(a)} target="_blank" rel="noopener noreferrer">
      {shortAddress(a)}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
    <CopyButton text={a} what="Address" />
  </span>
);
