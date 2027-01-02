"use client";

import { ArrowSquareOut, CalendarPlus, CheckCircle, LinkSimple, TelegramLogo, WarningCircle, XLogo } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { erc20Abi, formatUnits, getAddress, parseUnits, type Hex } from "viem";
import { unlockCall } from "@/lib/vault/calls";
import { positionKind, vaultAddress, VaultConfigError } from "@/lib/vault/config";
import { unlockDigestForLock } from "@/lib/vault/digest";
import { assertKeysFitLock, wipe, type Seeds } from "@/lib/vault/keys";
import { readUntil } from "@/lib/rpc";
import { buildProof } from "@/lib/vault/proof";
import { signedLock, slhOf, type SignedLock } from "@/lib/vault/onchain";
import { measureArrival } from "@/lib/vault/measure";
import { findLockTx, readLock, readPayout, signedUntil, wasReleased, type LockInfo } from "@/lib/vault/read";
import { AskChain } from "../../components/ask-chain";
import { explorerUrl, shortAddress, txUrl } from "../../components/address";
import { ConnectButton } from "../../components/connect";
import { copyText, CopyButton } from "../../components/copy";
import { Countdown, useNow, When } from "../../components/countdown";
import { grouped } from "../../components/amount";
import { fmtAmount, fmtHolds } from "../../components/format";
import { positionText, postUrl, shareText, telegramUrl } from "../../components/share";
import { LockedToken } from "../../components/token-icon";
import { useWallet } from "../../components/wallet-store";
import { keyEnding } from "../../locks/find";
import { useKeyFile } from "../key-opener";
import { readPositions, type Position } from "@/lib/vault/position";
import { recipientOf } from "./recipient";
import { Err, HOOK, Label, Missing, VAULT_SOON } from "../ui";
import { noAnswer, plainError, publicClient, send } from "../wallet";
import { checkFor, KeyCheck } from "./key-check";
import { icsText } from "./when";

const nowSec = () => Math.floor(Date.now() / 1000);
type Meta = { symbol: string; decimals: number };
/** What a release did, and what opened the lock for it. at is the block's time, null when it could not be read. */
type Result = { tx: string; amount: bigint; /** what the vault sent: less than amount when the token shrank its balance */ pays: bigint; to: string; at: number | null; arrives: bigint | null; signed: SignedLock };

const REPO = "https://github.com/kamalbuilds/q-lock";
const QLock = () => <span className="whitespace-nowrap">Q-Lock</span>;

export function ReleasePanel({ id, maker }: { id: string; /** whether the launch wallet made this lock, read on the server */ maker?: ReactNode }) {
  const [lock, setLock] = useState<LockInfo | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [inside, setInside] = useState<Position | null>(null);
  const pair = inside?.pair ?? null;
  // what the vault still has for this lock, when that is less than the lock says
  const [short, setShort] = useState<bigint | null>(null);
  // what the dev signed, from the lock's own transaction
  const [origin, setOrigin] = useState<{ tx: Hex; signed: SignedLock | null } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // the same clock as the countdown, so the form appears the second it reaches zero
  const now = useNow();
  const wallet = useWallet();
  const [toText, setTo] = useState<string | null>(null);
  // null until typed in: the whole lock goes out unless someone asks for less
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  // what the vault would pay and what of it would reach the recipient, for the recipient and amount named in key
  const [measured, setMeasured] = useState<{ key: string; pays: bigint; arrives: bigint | null } | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
    try {
      const l = await readLock(publicClient, BigInt(id));
      if (!live) return;
      setLock(l);
      // the pair is only a nicer name, so the page works without it
      if (l.isNFT && positionKind(l.token)) void readPositions(publicClient, [{ manager: l.token, tokenId: l.tokenId }], l.block).then(([p]) => live && setInside(p), () => {});
      const vault = vaultAddress();
      void findLockTx(publicClient, l, vault).then(async (tx) => {
        const t = await publicClient.getTransaction({ hash: tx });
        if (live) setOrigin({ tx, signed: signedLock(t.input, l, vault) });
      }).catch(() => {}); // the fingerprint below identifies the key without it
      if (!l.isNFT) {
        const [symbol, decimals] = await Promise.all([
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "symbol" }),
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "decimals" }),
        ]);
        if (live) setMeta({ symbol, decimals });
        void readPayout(publicClient, l.token, l.amount, vault).then(({ pays }) => live && pays < l.amount && setShort(pays), () => {}); // a release reads it again
      }
    } catch (e) {
      if (live) setLoadError(e instanceof VaultConfigError ? VAULT_SOON : noAnswer(e) ? "X Layer did not answer. Reload in a few seconds." : "This lock could not be read. Check the number in the address, then reload.");
    }
    })();
    return () => {
      live = false;
    };
  }, [id]);

  const to = toText ?? wallet?.account ?? "";

  const decimals = meta?.decimals ?? 0;
  const key = useKeyFile(checkFor(lock));
  const left = lock ? (lock.isNFT ? lock.tokenId : lock.amount) : 0n;
  const amountText = typedAmount ?? (lock && meta && !lock.isNFT ? formatUnits(left, decimals) : "");
  const recipient = recipientOf(to);
  const recipientOk = "address" in recipient;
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
  const measureKey = canOpen && !lock.isNFT && recipientOk && amount !== null ? `${recipient.address}:${amount}` : null;
  const token = lock?.token;
  useEffect(() => {
    if (!measureKey || !token) return;
    let live = true;
    const [recipient, raw] = measureKey.split(":");
    // a short wait, so typing an amount does not ask the chain once per digit
    const t = setTimeout(() => {
      void (async () => {
        const all = BigInt(raw);
        const pays = await readPayout(publicClient, token, all).then((p) => p.pays, () => all);
        const arrives = await measureArrival(publicClient, { token, from: vaultAddress(), to: getAddress(recipient), amount: pays }).catch(() => null);
        if (live) setMeasured({ key: measureKey, pays, arrives });
      })();
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [measureKey, token]);
  const arrival = measured && measured.key === measureKey ? measured : null;
  const missing = key.missing ?? (!recipientOk ? "Enter where it goes" : amount === null ? "Enter an amount" : measureKey && !arrival ? "Checking how much arrives" : null);

  async function release() {
    if (missing || !canOpen || !lock || !wallet || amount === null || !recipientOk) return;
    setError(null);
    let seeds: Seeds | null = null;
    try {
      const vault = vaultAddress();
      setStatus("Opening your key file...");
      const opened = await key.open();
      seeds = opened.seeds;
      assertKeysFitLock(opened.keys, lock);
      setStatus("Checking the lock on chain...");
      const fresh = await readLock(publicClient, lock.id, vault);
      if (fresh.released) throw new Error("This lock was already released.");
      if (Number(fresh.unlockTime) > nowSec()) throw new Error("This lock has not reached its unlock date yet.");
      // a release is final, so it is only signed for the payout that is on the page
      const pays = fresh.isNFT ? amount : (await readPayout(publicClient, fresh.token, amount, vault)).pays;
      if (arrival && pays < arrival.pays) {
        setMeasured({ ...arrival, pays, arrives: null });
        throw new Error("What the vault can pay for this lock just went down. Read the new amount, then press the button again.");
      }
      const deadline = await signedUntil(publicClient);
      const digest = unlockDigestForLock(fresh, recipient.address, amount, deadline, { vault });
      setStatus("Signing with your key file...");
      const proof = await buildProof(seeds, digest);
      setStatus("Confirm the release in your wallet. The signature works for 30 minutes.");
      const receipt = await send(wallet, unlockCall({ id: fresh.id, to: recipient.address, amount, deadline, proof, vault }), "Release");
      const after = await readUntil(() => readLock(publicClient, fresh.id, vault), (l) => wasReleased(fresh, l, amount));
      if (!wasReleased(fresh, after, amount)) throw new Error("The vault record did not change as expected. Check the transaction.");
      const at = await publicClient.getBlock({ blockNumber: receipt.blockNumber }).then(
        (b) => Number(b.timestamp),
        () => null,
      );
      setLock(after);
      setTypedAmount(null);
      setResult({ tx: receipt.transactionHash, amount, to: recipient.address, at, pays, arrives: arrival?.arrives ?? null, signed: { publicKey: proof.mlDsaPk, signature: proof.mlDsaSig, digest, slh: slhOf(proof) } });
    } catch (e) {
      setError(e instanceof VaultConfigError ? VAULT_SOON : plainError(e));
    } finally {
      if (seeds) wipe(seeds);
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
  // without the coin's decimals every amount on this page would be wrong, so wait for them
  if (!lock || !now || (!lock.isNFT && !meta))
    return (
      <>
        <h1 className="sr-only">Reading lock {id.slice(0, 20)}</h1>
        <div className="skeleton h-96 !rounded-panel" role="status" aria-label="Reading the lock" />
      </>
    );

  const say = (v: bigint) => `${fmtAmount(v, decimals)} ${meta?.symbol ?? ""}`;
  const what = lock.isNFT ? (inside?.empty ? `Empty ${positionKind(lock.token)} position ${lock.tokenId}` : pair ? `${pair[0].symbol} / ${pair[1].symbol} liquidity` : `${positionKind(lock.token) ? `${positionKind(lock.token)} position` : "NFT"} ${lock.tokenId}`) : say(lock.amount);
  // the act the button and the title name
  const act = `Release ${lock.isNFT ? what : amount === null ? (meta?.symbol ?? "") : say(amount)}`;
  const title = lock.released ? "Released" : result ? `${what} still in the lock` : canOpen ? `Release ${what}` : what;
  const head = lock.released ? "Released" : lock.permanent ? "Locked for good" : early ? "Locked" : "Ready to open";
  const note = lock.released ? (
    "Nothing is left in this lock."
  ) : lock.permanent ? (
    "Nobody can ever take this out, its creator included."
  ) : early ? (
    <>
      Opens <When at={Number(lock.unlockTime)} />, and only with its key file.
    </>
  ) : (
    <>
      Open since <When at={Number(lock.unlockTime)} />. The key file can release it.
    </>
  );
  const url = `${window.location.origin}/lock/${lock.id}`;
  const said = { unlockTime: lock.unlockTime, permanent: lock.permanent, tx: origin?.tx ?? null };
  const text = lock.isNFT || !meta ? positionText({ what: `${positionKind(lock.token) ? `${positionKind(lock.token)} position` : "NFT"} ${lock.isNFT ? lock.tokenId : ""}${pair ? ` (${pair[0].symbol} / ${pair[1].symbol})` : ""}`, ...said }) : shareText({ locker: "Q-Lock", amount: lock.amount, ...said }, { ...meta, percent: 0 });

  const calendar = early
    ? `data:text/calendar;charset=utf-8,${encodeURIComponent(icsText({ uid: `lock-${lock.id}-${lock.token}@q-lock`, at: Number(lock.unlockTime), made: now, title: `Lock ${lock.id} opens: ${what}`, url, note: `To release it you need the key file ending in ${keyEnding(lock.mlDsaPkHash)} and its passphrase.` }))}`
    : null;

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
            <LockedToken address={lock.isNFT ? (pair?.[0].address ?? null) : lock.token} symbol={meta?.symbol ?? pair?.[0].symbol} kind="quantum" state={lock.released || result ? "not_locked" : "locked"} size={84} empty="LP" />
          </span>
          <span className="max-md:hidden">
            <LockedToken address={lock.isNFT ? (pair?.[0].address ?? null) : lock.token} symbol={meta?.symbol ?? pair?.[0].symbol} kind="quantum" state={lock.released || result ? "not_locked" : "locked"} size={128} empty="LP" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-ink-2">Lock {lock.id.toString()}</p>
            <h1 id="lock-title" className="mt-1 text-[28px] leading-8 font-bold tracking-[-0.02em] break-words text-ice md:text-[40px] md:leading-11">
              {title}
            </h1>
            <p className="mt-2 text-base leading-6 text-ink-2">{note}</p>
            {inside && !lock.released && (
              <p className={`mt-1 text-base leading-6 ${inside.empty ? "font-semibold text-warn" : "text-ink-2"}`}>{inside.empty ? "There is no liquidity in this position, so this lock holds nothing of value." : fmtHolds(inside.pair) && `It holds ${fmtHolds(inside.pair)}.`}</p>
            )}
            {inside?.hook && !inside.empty && !lock.released && <p className="mt-1 text-sm leading-5 text-warn">{HOOK}</p>}
            {short !== null && !lock.released && !result && <p className="mt-1 text-base leading-6 font-semibold text-warn">The vault has {say(short)} left for it. {meta?.symbol} took the rest out of the vault by itself.</p>}
          </div>
        </div>
        {early && (
          <div className="mt-8">
            <h2 className="mb-3 font-semibold">Unlocks in</h2>
            <Countdown until={Number(lock.unlockTime)} />
            {calendar && (
              <a className="btn btn-secondary mt-4" href={calendar} download={`qlock-lock-${lock.id}.ics`}>
                <CalendarPlus size={16} aria-hidden="true" /> Add to calendar
              </a>
            )}
          </div>
        )}
        {!lock.released && !lock.permanent && !result && (
          <div>
            <KeyCheck lock={lock} />
          </div>
        )}
      </section>

      <aside aria-label="Release" className="min-w-0 rounded-panel bg-panel lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
      {result ? (
        <section className="p-4 md:p-6">
          <div role="status">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <CheckCircle size={20} weight="fill" className="text-up" aria-hidden="true" /> Released
            </h2>
            <p className="mt-2">
              <strong>{lock.isNFT ? what : say(result.pays)}</strong> sent to <span className="font-mono text-xs whitespace-nowrap">{shortAddress(result.to)}</span>
              {result.at !== null && (
                <>
                  {" "}
                  on <When at={result.at} />
                </>
              )}
              .
            </p>
            {result.pays < result.amount && <p className="mt-2 text-warn">{meta?.symbol} had shrunk the vault&apos;s balance, so that is what {say(result.amount)} of the lock paid.</p>}
            {result.arrives !== null && result.arrives < result.pays && <p className="mt-2 text-warn">{meta?.symbol} keeps a fee, so about {fmtAmount(result.arrives, decimals)} arrived.</p>}
          </div>
          <a className="btn btn-secondary mt-4" href={txUrl(result.tx)} target="_blank" rel="noopener noreferrer">
            Transaction <ArrowSquareOut size={16} aria-hidden="true" />
          </a>
          {!lock.released && !lock.isNFT && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-3">
                <strong>{say(lock.amount)}</strong> is still in lock {lock.id.toString()}.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => setResult(null)}>
                Release more
              </button>
            </div>
          )}
          <div className="mt-4">
            <AskChain what="release" signed={result.signed} />
          </div>
        </section>
      ) : canOpen ? (
        <section className="divide-y divide-line">
          <div className="p-4 md:p-6">
            <h2 className="text-base font-semibold">Your key file</h2>
            <p className="mt-1 mb-4 text-ink-2">
              Look for the file ending in <span className="font-mono text-xs whitespace-nowrap">{keyEnding(lock.mlDsaPkHash)}</span>.
            </p>
            {key.fields}
          </div>
          <div className="p-4 md:p-6">
            <Label htmlFor="to">Send to</Label>
            <textarea id="to" rows={2} className="field resize-none py-3 font-mono leading-6 break-all" value={to} onChange={(e) => setTo(e.target.value.replace(/\s/g, ""))} autoComplete="off" spellCheck={false} placeholder="0x..." aria-invalid={!!to && !recipientOk} />
            {wallet && to === wallet.account && <p className="mt-2 text-sm text-ink-2">Your connected wallet. If someone else may hold its key, send to another one.</p>}
            <Err>{to && !recipientOk ? recipient.error : null}</Err>
            {lock.isNFT ? (
              <p className="mt-4 text-sm text-ink-2">The whole position goes out at once.</p>
            ) : (
              <div className="mt-4">
                <Label htmlFor="amt">Amount</Label>
                <div className="relative">
                  <input id="amt" className="field pr-20" inputMode="decimal" value={typedAmount ?? grouped(amountText)} onFocus={() => setTypedAmount(amountText)} onChange={(e) => setTypedAmount(e.target.value)} placeholder="0" autoComplete="off" aria-invalid={!!amountError} />
                  <button type="button" onClick={() => setTypedAmount(null)} className="btn btn-secondary absolute top-1/2 right-1.5 !min-h-10 -translate-y-1/2 !px-3 text-sm">
                    All
                  </button>
                </div>
                <Err>{amountError}</Err>
                <p className="mt-2 text-sm text-ink-2">The whole lock, unless you type less. The rest can go out later.</p>
              </div>
            )}
          </div>
          <div className="p-4 md:p-6">
            {recipientOk && amount !== null && (
              <p className="mb-4">
                <strong>{lock.isNFT ? what : say(amount)}</strong> goes to <span className="font-mono text-xs break-all">{to.trim()}</span>. This cannot be undone.
              </p>
            )}
            <div aria-live="polite">
              {arrival && amount !== null && arrival.pays < amount && (
                <p className="mb-4 flex items-start gap-2 text-warn">
                  <WarningCircle size={20} weight="fill" className="shrink-0" aria-hidden="true" />
                  <span>
                    <strong>The vault pays {say(arrival.pays)} for these {say(amount)}.</strong> {meta?.symbol} shrank the vault&apos;s balance, so every lock takes its share of the loss. The lock goes down by the full {say(amount)}, and that is final.
                  </span>
                </p>
              )}
              {arrival && arrival.arrives !== null && arrival.arrives < arrival.pays && (
                <p className="mb-4 flex items-start gap-2 text-warn">
                  <WarningCircle size={20} weight="fill" className="shrink-0" aria-hidden="true" />
                  <span>
                    About {fmtAmount(arrival.arrives, decimals)} of the {say(arrival.pays)} arrives. {meta?.symbol} keeps a fee on every transfer.
                  </span>
                </p>
              )}
              {arrival && arrival.arrives === null && (
                <p className="mb-4 flex items-start gap-2 text-warn">
                  <WarningCircle size={20} weight="fill" className="shrink-0" aria-hidden="true" />
                  <span>
                    How much of the {say(arrival.pays)} arrives could not be measured. If {meta?.symbol} keeps a transfer fee, less lands. You can still release.
                  </span>
                </p>
              )}
              {status && <p className="mb-4 text-sm">{status}</p>}
            </div>
            <Err>{error}</Err>
            {wallet ? (
              <button type="button" onClick={release} disabled={!!missing || !!status} data-busy={!!status} aria-describedby={missing ? "missing" : undefined} className="btn btn-primary btn-lg mt-2 w-full !whitespace-normal py-3 text-center">
                {status ? "Releasing" : act}
              </button>
            ) : (
              <ConnectButton className="btn btn-primary btn-lg w-full !whitespace-normal py-3 text-center" label={`Connect wallet to ${act.replace("Release", "release")}`} />
            )}
            {wallet && !status && <Missing id="missing">{missing && `${missing}.`}</Missing>}
            <p className="mt-3 text-sm leading-5 text-ink-2">
              {wallet ? (
                <>
                  {shortAddress(wallet.account)} pays the network fee. <QLock /> takes nothing.
                </>
              ) : (
                "Any wallet can send this and pay the network fee. The key file is what opens the lock."
              )}
            </p>
          </div>
        </section>
      ) : (
        <div className="p-4 md:p-6">
          <h2 className="text-base font-semibold">{head}</h2>
          <p className="mt-1 text-ink-2">
            {early ? (
              <>
                The release form opens here on that date. It asks for the key file ending in <span className="font-mono text-xs whitespace-nowrap">{keyEnding(lock.mlDsaPkHash)}</span>.
              </>
            ) : lock.permanent ? (
              "There is no release form here, because the vault has no way to open it."
            ) : (
              note
            )}
          </p>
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
          {!lock.released && <p className="mt-1 max-w-xl text-ink-2">{lock.permanent ? "The vault refuses every release of it, whatever key signs." : "It opens only with its own key file, and that kind of key is made to withstand quantum computers."}</p>}
          {origin?.signed && !result && (
            <div className="mt-4">
              <AskChain signed={origin.signed} />
            </div>
          )}
          <p className="mt-3 flex items-center gap-1 text-xs text-ink-3">
            Fingerprint <span className="min-w-0 truncate font-mono text-ink-2">{lock.mlDsaPkHash}</span> <CopyButton text={lock.mlDsaPkHash} what="Key fingerprint" />
          </p>
        </section>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {(
            [
              [lock.isNFT ? `Position ${lock.tokenId}` : "Token", <AddressOut key="t" a={lock.token} />],
              [
                "Locked by",
                <span key="c" className="block text-right">
                  <AddressOut a={lock.creator} />
                  {maker}
                </span>,
              ],
              ["Vault", <AddressOut key="v" a={vaultAddress()} />],
              [
                "Signatures needed",
                <span key="s" className="block py-2 text-right">
                  ML-DSA-65 and SLH-DSA
                  <span className="block text-xs text-ink-3">checked by X Layer</span>
                </span>,
              ],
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
        {!lock.released && !lock.permanent && (
          <section aria-labelledby="gone" className="mt-6">
            <h2 id="gone" className="font-semibold">
              What if this site is gone?
            </h2>
            <p className="mt-2 max-w-xl text-ink-2">
              The contract needs no site. The{" "}
              <a className="link" href={REPO} target="_blank" rel="noopener noreferrer">
                open repository<span className="sr-only"> (opens in a new tab)</span>
              </a>{" "}
              holds this app, and anyone can run it. Clone it with its submodules, set <code className="font-mono text-xs break-all">NEXT_PUBLIC_VAULT_ADDRESS</code> to the vault address above, then run:
            </p>
            <pre className="mt-2 max-w-xl rounded-control bg-panel p-3 font-mono text-xs leading-5 break-all whitespace-pre-wrap">
              {`git clone --recurse-submodules ${REPO}\ncd q-lock/web && npm ci && npm run dev`}
            </pre>
          </section>
        )}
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
