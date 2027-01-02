"use client";

import { CheckCircle, Circle, CircleNotch, DownloadSimple, Plus } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { erc20Abi, formatUnits, getAddress, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import type { Market } from "@/lib/market";
import { erc721Abi } from "@/lib/vault/abi";
import { approveErc20Call, approveNftCall, lockCall } from "@/lib/vault/calls";
import { PERMANENT, positionKind, VaultConfigError, vaultAddress } from "@/lib/vault/config";
import { lockDigest } from "@/lib/vault/digest";
import { sealKeyFile } from "@/lib/vault/keyfile";
import { createSeeds, publicKeys, wipe, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import { readTraits } from "@/lib/vault/traits";
import { measureArrival } from "@/lib/vault/measure";
import { finishLock, type Origin } from "@/lib/vault/finish";
import { readUntil } from "@/lib/rpc";
import { buildProof } from "@/lib/vault/proof";
import { readPositions } from "@/lib/vault/position";
import { readLockFee, signedUntil } from "@/lib/vault/read";
import { grouped, percentOfSupply, plainAmount } from "../components/amount";
import { explorerUrl, shortAddress } from "../components/address";
import { ConnectButton } from "../components/connect";
import { CopyButton } from "../components/copy";
import { fmtAmount, fmtDate, fmtHolds, fmtPercent, fmtUsd } from "../components/format";
import { isLoose, isoOf, MIN_DAYS, percentOf } from "../components/proof";
import { positionText, shareText } from "../components/share";
import { SupplyBar } from "../components/supply-bar";
import { LockedToken } from "../components/token-icon";
import { vaultOpen } from "../components/vault-note";
import { useWallet, type Wallet } from "../components/wallet-store";
import type { Side } from "./holdings";
import { AmountField, PositionPicker, TokenPicker, type PickedPosition, type Unit } from "./asset-step";
import type { Token } from "./holdings";
import { onlyPasted, useHeldKey } from "./held-key";
import { useOnLeave } from "./leave";
import { PasteAgain, takeDraft } from "./paste-again";
import { KeyOpener, type Opened } from "./key-opener";
import { Err, HOOK, Label, Missing, PassField, VAULT_SOON } from "./ui";
import { downloadText, plainError, publicClient, send } from "./wallet";
import { useSent, Waiting } from "./waiting";
import { KeepCopy, Locked, type Done } from "./wizard-done";
import { CLOSED, Intro } from "./wizard-intro";
import { confirmed, keyFileName, opensAt, traitText, wordFor, type Typed } from "./wizard-text";

const DAY = 86_400n;
const PRESETS = [
  { id: "30", label: "30 days", days: 30n },
  { id: "90", label: "90 days", days: 90n },
  { id: "180", label: "180 days", days: 180n },
  { id: "365", label: "1 year", days: 365n },
] as const;
type Preset = (typeof PRESETS)[number]["id"] | "permanent" | "custom";

const STEPS = ["Amount and date", "Your key", vaultOpen() ? "Lock it" : "Ready"] as const;
const PHASES = ["Approve in your wallet", "Sign with your post-quantum key", "Confirm the lock in your wallet", "Check the vault's record"] as const;
const MIN_PASSPHRASE = 12;
/** Stands in for the vault when the transfer fee is tried out before the vault has an address. */
const NOBODY = getAddress(`0x${keccak256(toHex("qlock: a never-used recipient")).slice(-40)}`);
const TWO_KEYS = "The file holds two keys, ML-DSA-65 and SLH-DSA.";
const BOTH_SIGN = `${TWO_KEYS} Both must sign a release, and X Layer checks both.`;
const nowSec = () => Math.floor(Date.now() / 1000);

function Stepper({ step, reach, onGo }: { step: number; reach: number; onGo: (n: number) => void }) {
  return (
    <ol className="tabs border-b border-line max-sm:justify-between max-sm:!gap-2" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s}>
          <button type="button" disabled={i > reach} aria-current={i === step ? "step" : undefined} onClick={() => onGo(i)} className="flex items-center gap-2 max-sm:gap-1 disabled:!cursor-default disabled:hover:!text-ink-3 max-sm:!text-xs">
            {i < step ? <CheckCircle size={16} weight="fill" className="text-up" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
            {s}
            {i < step && <span className="sr-only">, done</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

const Next = ({ ready, missing, onClick }: { ready: boolean; missing: string; onClick: () => void }) => (
  <>
    <button type="button" disabled={!ready} aria-describedby={ready ? undefined : "next-missing"} onClick={onClick} className="btn btn-primary btn-lg mt-6 w-full">
      Continue
    </button>
    <Missing id="next-missing">{!ready && missing}</Missing>
  </>
);

const Tick = ({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: string }) => (
  <label className="flex min-h-11 cursor-pointer items-center gap-3">
    <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {children}
  </label>
);

function Line({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-4 py-2">
      <dt className="shrink-0 text-ink-3">{k}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

const AddressOut = ({ a, what }: { a: Address; what: string }) => (
  <span className="inline-flex items-center gap-3">
    <a className="link hit font-mono text-xs" href={explorerUrl(a)} target="_blank" rel="noopener noreferrer">
      {shortAddress(a)}
      <span className="sr-only"> (opens the explorer)</span>
    </a>
    <CopyButton text={a} what={what} />
  </span>
);

export function LockWizard() {
  const wallet = useWallet();
  const wanted = useSearchParams().get("token") ?? "";
  // a different account owns different tokens, so it starts over; the key file already made is kept
  return <Wizard wallet={wallet} wanted={wanted} />;
}

function Wizard({ wallet, wanted }: { wallet: Wallet | null; wanted: string }) {
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<"token" | "position">("token");
  const [picked, setPicked] = useState<{ account: Address | null; token: Token } | null>(null);
  // the token to look up again when the wallet changes, so connecting late keeps the draft
  const [want, setWant] = useState(wanted);
  const [market, setMarket] = useState<{ address: Address; market: Market | null } | null>(null);
  const [amountText, setAmountText] = useState("");
  const [unit, setUnit] = useState<Unit>("token");
  // what reaches the vault when the typed amount is sent; null when that could not be tried out
  const [measured, setMeasured] = useState<{ key: string; arrives: bigint | null } | null>(null);
  const [pos, setPos] = useState<{ account: Address; position: PickedPosition } | null>(null);
  // 0 until mounted: the page is prerendered, so the clock is read only in the browser
  const [now, setNow] = useState(0);

  const [preset, setPreset] = useState<Preset>("90");
  const [customDate, setCustomDate] = useState("");

  const key = useHeldKey();
  const { keys, file, verified, copied, written, mode, setMode, hold } = key;
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [show, setShow] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  // the key text was pasted back into the page that made it
  const [pasted, setPasted] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);

  const [fee, setFee] = useState<bigint | null>(null);
  const [phase, setPhase] = useState<number | null>(null);
  const [typed, setTyped] = useState<Typed>({ lock: "", text: "" });
  // what the picked position holds, read again on the last step. holds is null when that was not answered
  const [inside, setInside] = useState<{ key: string; holds: string | null; hook: boolean } | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  // a lock that left the wallet and has not shown up: the form stays away until it is known, a reload included
  const [sent, setSent] = useSent();

  const vaultReady = vaultOpen();

  useEffect(() => {
    const tick = () => setNow(nowSec());
    const t0 = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, []);
  useOnLeave(() => {
    setPass("");
    setPass2("");
  });

  // a finished lock is shown once: someone who comes back here wants the next one
  const startOver = () => {
    setDone(null);
    setStep(0);
    setPicked(null);
    setPos(null);
    setAmountText("");
    setTyped({ lock: "", text: "" });
    setPreset("90");
    setCustomDate("");
    key.reset();
  };
  const reset = useEffectEvent(startOver);
  useEffect(() => {
    if (done) return () => reset();
  }, [done]);

  useEffect(() => {
    if (!vaultReady) return;
    readLockFee(publicClient).then(setFee, () => setFee(null)); // read again, and enforced, right before locking
  }, [vaultReady]);

  // closing the tab halfway through two wallet prompts is almost never meant
  useEffect(() => {
    if (phase === null) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  // the button that was pressed is gone in the next step, so the keyboard goes to the step's title
  const heading = useRef<HTMLHeadingElement>(null);
  const stage = `${step} ${!!keys} ${verified}`;
  const shownStage = useRef(stage);
  useEffect(() => {
    if (shownStage.current === stage) return;
    shownStage.current = stage;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  const account = wallet?.account ?? null;
  const token = picked && picked.account === account ? picked.token : null;
  const position = pos && pos.account === wallet?.account ? pos.position : null;
  const address = token?.address;
  useEffect(() => {
    if (!address) return;
    let live = true;
    fetch(`/api/market/${address}`)
      .then((r) => r.json())
      .then((d: { market: Market | null }) => live && setMarket({ address, market: d.market ?? null }))
      .catch(() => {}); // the dollar value is left out, the lock does not depend on it
    return () => {
      live = false;
    };
  }, [address]);
  const quote = market && market.address === address ? market.market : null;

  // back from the reload that a pasted key asks for: the same lock, and the key still to be shown
  useEffect(() => {
    const d = takeDraft();
    if (!d) return;
    /* eslint-disable react-hooks/set-state-in-effect -- storage can only be read in the browser, and once */
    setKind(d.kind);
    setWant(d.token ?? "");
    setAmountText(d.amountText);
    setUnit(d.unit);
    setPreset(d.preset as Preset);
    setCustomDate(d.customDate);
    if (d.account && d.position) setPos({ account: d.account, position: { ...d.position, tokenId: BigInt(d.position.tokenId) } });
    setMode("old");
    setResumed(true);
    setStep(1);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [setMode]);

  const [traits, setTraits] = useState<{ address: Address; notes: string[] } | null>(null);
  const symbol = token?.symbol;
  const decimals = token?.decimals;
  const supply = token?.supply;
  useEffect(() => {
    if (!address || !symbol || decimals === undefined || supply === undefined) return;
    let live = true;
    readTraits(publicClient, address, supply).then(
      (t) => live && setTraits({ address, notes: traitText(t, symbol, decimals) }),
      () => {}, // the confirm step says it for every token
    );
    return () => {
      live = false;
    };
  }, [address, symbol, decimals, supply]);
  const traitNotes = traits && traits.address === address && preset !== "permanent" ? traits.notes : [];

  const amount = useMemo(() => {
    const plain = plainAmount(amountText);
    if (!token || plain === null) return null;
    try {
      const v = unit === "percent" ? percentOfSupply(plain, token.supply) : parseUnits(plain, token.decimals);
      return v > 0n ? v : null;
    } catch {
      return null;
    }
  }, [token, amountText, unit]);
  const amountError = token && amountText.trim() ? (amount === null ? (amountText.includes(",") ? "Write it without thousands separators, like 500000 or 0.5." : "Enter a number above zero.") : amount > token.supply ? "That is more than the whole supply." : wallet && amount > token.balance ? `This wallet holds ${fmtAmount(token.balance, token.decimals)} ${token.symbol}, ${fmtPercent(percentOf(token.balance, token.supply))} of supply.` : null) : null;

  // A token that keeps a fee on transfers locks less than was sent, and that has to be said before anything is signed.
  const measureKey = wallet && kind === "token" && token && amount !== null && amount <= token.balance ? `${token.address}|${wallet.account}|${amount}` : null;
  const confirming = step === 2;
  useEffect(() => {
    if (!measureKey) return;
    const [tokenAddress, from, raw] = measureKey.split("|") as [Address, Address, string];
    let live = true;
    const put = (arrives: bigint | null) => live && setMeasured({ key: measureKey, arrives });
    const t = setTimeout(() => {
      measureArrival(publicClient, { token: tokenAddress, from, to: vaultOpen() ? vaultAddress() : NOBODY, amount: BigInt(raw) }).then(put, () => put(null));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [measureKey, confirming]);
  const positionKey = position ? `${position.manager}|${position.tokenId}` : null;
  useEffect(() => {
    if (!positionKey) return;
    let live = true;
    const [manager, id] = positionKey.split("|") as [Address, string];
    void publicClient
      .getBlockNumber()
      .then((block) => readPositions(publicClient, [{ manager, tokenId: BigInt(id) }], block))
      .catch(() => [null])
      .then(([p]) => live && setInside({ key: positionKey, holds: p ? (p.empty ? "no liquidity" : fmtHolds(p.pair)) : null, hook: !!p?.hook }));
    return () => {
      live = false;
    };
  }, [positionKey, confirming]);
  const held = inside && inside.key === positionKey ? inside : null;
  const hit = measureKey && measured?.key === measureKey ? measured : null;
  const measuring = !!measureKey && !hit;

  // The unlock time is fixed when the user presses Lock, so presets count from that moment.
  const unlockTimeAt = (at: bigint): bigint | null => {
    if (preset === "permanent") return PERMANENT;
    if (preset === "custom") {
      const ms = Date.parse(`${customDate}T00:00:00Z`);
      return Number.isNaN(ms) ? null : BigInt(Math.floor(ms / 1000));
    }
    return at + PRESETS.find((p) => p.id === preset)!.days * DAY;
  };
  const preview = now ? unlockTimeAt(BigInt(now)) : null;
  const dateError = preset === "custom" && customDate && preview !== null ? (preview < BigInt(now) + 3600n ? "Pick a date at least a day ahead." : preview > BigInt(now) + 36_000n * DAY ? "That is too far away. Use permanent instead." : null) : null;
  const dateOk = preview !== null && !dateError;

  const forever = preset === "permanent";
  // nothing opens a permanent lock, so there is no copy to keep
  const tested = key.tested || (forever && verified);
  // typed out before a lock nobody can ever open
  const assetOk = kind === "token" ? !!token && amount !== null && !amountError : !!position;
  const lockToken = kind === "token" ? token?.address : position?.manager;
  const lockAmount = kind === "token" ? amount : (position?.tokenId ?? null);
  // the word counts for this lock only: another amount, coin, position, date or wallet, and it has to be typed again
  const thisLock = [account, lockToken, lockAmount, preset].join("|");
  const word = kind === "token" ? wordFor(token?.symbol ?? "") : String(position?.tokenId ?? "");
  const sure = !forever || confirmed(typed, thisLock, word);
  const ready = !!wallet && assetOk && dateOk && tested && vaultReady && !measuring && sure;
  const reach = !assetOk || !dateOk ? 0 : !tested ? 1 : 2;
  const at = Math.min(step, reach);

  // every digit, for the two steps that cannot be taken back
  const exact = kind === "token" && token && amount !== null ? `${grouped(formatUnits(amount, token.decimals))} ${token.symbol}` : null;
  const what =
    kind === "token"
      ? token && amount !== null
        ? `${fmtAmount(amount, token.decimals)} ${token.symbol}`
        : null
      : position
        ? `${positionKind(position.manager)} position ${position.tokenId}${position.pair ? ` (${position.pair[0].symbol} / ${position.pair[1].symbol})` : ""}`
        : null;
  const face: { address: string; symbol: string } | null = kind === "token" && token ? { address: token.address as string, symbol: token.symbol } : null;

  const passMissing = pass.length < MIN_PASSPHRASE ? `Type a passphrase of ${MIN_PASSPHRASE} characters or more. A few random words work well.` : pass !== pass2 ? "Repeat the same passphrase." : null;

  // a preset counts from the moment of locking, and while the vault is closed nobody knows that moment
  const dayKnown = vaultReady || preset === "custom" || forever;
  const length = PRESETS.find((p) => p.id === preset)?.label;
  const nameFor = (mlDsa: PublicKeys["mlDsa"]) => keyFileName(kind === "token" ? face?.symbol : `${position?.pair?.map((s) => s.symbol).join("") ?? ""}LP`, dayKnown ? unlockTimeAt(BigInt(nowSec())) : null, mlDsa);

  const holdOld = ({ seeds, keys: pk, file: f }: Opened) => {
    if (onlyPasted(pk, f.name)) return askAgain(seeds);
    hold(seeds, pk, { name: f.name ?? nameFor(pk.mlDsa), text: f.text, pasted: f.name === null }, true);
    setStep(1); // someone who left at step 3 stays here until the second copy is confirmed
  };

  function askAgain(seeds: Seeds) {
    wipe(seeds);
    setPasted(true);
  }

  async function createKey() {
    if (passMissing) return;
    setKeyError(null);
    setKeyBusy(true);
    try {
      const seeds = createSeeds();
      const pk = publicKeys(seeds);
      const made = { name: nameFor(pk.mlDsa), text: JSON.stringify(await sealKeyFile(seeds, pass), null, 2) };
      downloadText(made.name, made.text);
      hold(seeds, pk, made, false);
      setPass("");
      setPass2("");
    } catch (e) {
      setKeyError(plainError(e));
    } finally {
      setKeyBusy(false);
    }
  }

  async function lock() {
    if (!wallet || !ready || !what || !lockToken || lockAmount === null || !keys) return;
    setLockError(null);
    setPhase(0);
    const unlockTime = unlockTimeAt(BigInt(nowSec()))!;
    try {
      const vault = vaultAddress();
      const feeNow = await readLockFee(publicClient, vault);
      setFee(feeNow);
      const deadline = await signedUntil(publicClient);
      // the page was left while the chain was read, or the key was let go of after an earlier try
      if (!key.seeds.current) throw new Error("This page no longer holds your key. Go back to step 2 and open your key file again.");
      const digest = lockDigest({ vault, creator: wallet.account, token: lockToken, amount: lockAmount, unlockTime, mlDsaPkHash: keccak256(keys.mlDsa), slhDsaPk: keys.slhDsa, deadline });
      // Both signatures are made while the approval is being confirmed in the wallet.
      const proofP = buildProof(key.seeds.current, digest);
      proofP.catch(() => {});
      if (kind === "token") {
        const allowance = await publicClient.readContract({ address: lockToken, abi: erc20Abi, functionName: "allowance", args: [wallet.account, vault] });
        if (allowance < lockAmount) {
          await send(wallet, approveErc20Call({ token: lockToken, amount: lockAmount, vault }), "Approval");
          // wallets let people lower the amount, and the public RPC can lag a block behind the receipt
          for (let i = 0; ; i++) {
            const now = await publicClient.readContract({ address: lockToken, abi: erc20Abi, functionName: "allowance", args: [wallet.account, vault] });
            if (now >= lockAmount) break;
            if (i === 4) throw new Error(`The vault may take ${fmtAmount(now, token!.decimals)} ${token!.symbol} and this lock needs ${what}. Press Lock again and keep the full amount in the approval.`);
            await new Promise((done) => setTimeout(done, 1000));
          }
        }
      } else {
        const approved = await publicClient.readContract({ address: lockToken, abi: erc721Abi, functionName: "getApproved", args: [lockAmount] });
        if (approved !== vault) await send(wallet, approveNftCall({ token: lockToken, tokenId: lockAmount, vault }), "Approval");
      }
      setPhase(1);
      const proof = await proofP;
      setPhase(2);
      // from the moment the wallet has sent it, an error here no longer means there is no lock
      let hash: Hex | undefined;
      // read while it is on its way: a wallet can speed it up or cancel it, and then this hash is gone
      let first: Promise<Pick<Origin, "from" | "nonce"> | null> | undefined;
      const block = String(await publicClient.getBlockNumber({ cacheTime: 0 }));
      await send(wallet, lockCall({ token: lockToken, amount: lockAmount, unlockTime, deadline, proof, fee: feeNow, vault }), "Lock", (h) => {
        hash = h as Hex;
        first ??= readUntil(() => publicClient.getTransaction({ hash: h as Hex })).then(({ from, nonce }) => ({ from, nonce }), () => null);
      }).catch((e) => {
        if (!hash) throw e;
      });
      const tx = hash!;
      setPhase(3);
      const end = await finishLock(publicClient, tx, vault);
      if (end.state === "failed") throw new Error("No lock came out of that transaction, so nothing was locked. It failed, or it was cancelled in your wallet.");
      key.drop();
      if (end.state === "unknown") {
        const line = await first;
        return setSent({ tx, what, origin: line ? { ...line, creator: wallet.account, key: keccak256(keys.mlDsa), block } : null });
      }
      const stored = end.lock;
      const id = stored.id;
      const permanent = unlockTime === PERMANENT;
      // what arrived, which is less than what was sent when the token takes a fee on transfers
      if (token && !stored.isNFT) {
        const percent = percentOf(stored.amount, token.supply);
        const kept = `${fmtAmount(stored.amount, token.decimals)} ${token.symbol}`;
        // at the lock's own block or later: a node behind it still has the balance from before
        const free = await readUntil(() => publicClient.readContract({ address: token.address, abi: erc20Abi, functionName: "balanceOf", args: [wallet.account], blockNumber: stored.block })).then(
          (b) => ({ percent: percentOf(b, token.supply), wallets: 1 }),
          () => null, // the post leaves it out rather than guess
        );
        setDone({
          made: nowSec(),
          id,
          tx,
          unlockTime,
          headline: percent >= 0.01 ? `${fmtPercent(percent)} of ${token.symbol} is locked` : `${kept} is locked`,
          what: kept,
          tax: stored.amount < lockAmount ? `${token.symbol} takes a fee on every transfer, so ${fmtAmount(stored.amount, token.decimals)} of the ${what} you sent is in the lock.` : null,
          proofPath: `/t/${token.address}`,
          text: shareText({ locker: "Q-Lock", amount: stored.amount, unlockTime, permanent, tx }, { symbol: token.symbol, decimals: token.decimals, percent, free }),
        });
      } else {
        setDone({ made: nowSec(), id, tx, unlockTime, headline: `${positionKind(lockToken)} position ${lockAmount} is locked`, what, tax: null, proofPath: `/lock/${id}`, text: positionText({ what, unlockTime, permanent, tx }) });
      }
    } catch (e) {
      setLockError(e instanceof VaultConfigError ? VAULT_SOON : plainError(e));
    } finally {
      setPhase(null);
    }
  }

  if (done) return <Locked done={done} file={file} />;
  if (sent)
    return (
      <Waiting
        sent={sent}
        onFound={() => {
          startOver();
          setSent(null);
        }}
        onFailed={() => {
          // the key went when the lock was sent, so it has to come from its file again
          key.reset();
          setMode("old");
          // after a reload the form is empty: then it starts at the top, or the first digit typed would jump here
          setStep(assetOk && dateOk ? 1 : 0);
          setSent(null);
        }}
      />
    );

  const opens = forever ? "Never" : !dayKnown ? `${length} after you lock` : dateOk ? fmtDate(isoOf(preview!)) : null;
  const when = !forever && dateOk && dayKnown ? opensAt(preview!) : null;
  // nothing may read as locked while nothing can be
  const locked = vaultReady ? "locked" : "to lock";
  const arrives = kind === "token" && amount !== null ? (hit?.arrives ?? amount) : null;
  const share = token && arrives !== null ? percentOf(arrives, token.supply) : null;
  // what the public card will call free to sell: the rest of this wallet
  const left = token && wallet && amount !== null && amount <= token.balance ? percentOf(token.balance - amount, token.supply) : null;
  const usd = quote?.priceUsd && token && arrives !== null ? fmtUsd(quote.priceUsd * Number(formatUnits(arrives, token.decimals))) : null;
  const taxed = arrives !== null && amount !== null && arrives < amount;
  const taxNote =
    !hit || !token || amount === null
      ? null
      : hit.arrives === null
        ? `We could not check whether ${token.symbol} keeps a fee on transfers, so less than ${what} may arrive.`
        : taxed
          ? `You send ${what}. ${token.symbol} keeps a fee on every transfer, so about ${fmtAmount(arrives!, token.decimals)} arrives: ${fmtPercent(share!)} of supply.`
          : null;
  const lockMissing = phase !== null ? null : measuring ? "Checking how much of it arrives." : !sure ? `Type ${word} above first.` : null;
  const gone = kind === "token" ? "these tokens never come back" : "this position never comes back";
  const Title = at === 0 ? "h2" : "h1";
  return (
    <>
      {at === 0 ? <Intro /> : !vaultReady && <p className="mb-4 text-base leading-6 text-ink-2">{CLOSED}</p>}
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_368px]">
      <div className="min-w-0">
        <Stepper step={at} reach={reach} onGo={setStep} />
        <section aria-labelledby="step" className="pt-6">
          <Title id="step" ref={heading} tabIndex={-1} className={`mb-4 font-bold focus:outline-none ${at === 0 ? "text-xl" : "text-[28px] leading-8 tracking-[-0.02em] md:text-[40px] md:leading-11"}`}>
            {["What are you locking, and until when?", pasted && !verified ? "Show it from where you saved it" : verified ? "Your key works" : mode === "old" ? "Open your key file" : keys ? "Now prove you saved it" : forever ? "Make the keys this lock is recorded with" : "Make the key that opens it", !vaultReady ? "Your key is ready" : forever ? "Check it, then lock it forever" : "Check it, then lock"][at]}
          </Title>

          {at === 0 && (
            <>
              <div className="seg -ml-1 mb-4" role="group" aria-label="Kind of lock">
                {(["token", "position"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {k === "token" ? "Token" : "Liquidity"}
                  </button>
                ))}
              </div>
              {kind === "position" ? (
                wallet ? (
                  <PositionPicker key={wallet.account} account={wallet.account} picked={position} onPick={(p) => setPos(p && { account: wallet.account, position: p })} />
                ) : (
                  <div className="rounded-control border border-line py-10 text-center">
                    <p className="font-semibold">Connect the wallet that holds the position</p>
                    <p className="mx-auto mt-1 mb-4 max-w-sm text-ink-2">Uniswap V3 positions show up here. V4 positions are entered by number.</p>
                    <ConnectButton className="btn btn-primary" label="Connect wallet" />
                  </div>
                )
              ) : token ? (
                <>
                  <AmountField
                    connected={!!wallet}
                    token={token}
                    market={quote}
                    text={amountText}
                    onText={setAmountText}
                    unit={unit}
                    onUnit={(u) => {
                      if (u === unit) return;
                      setUnit(u);
                      setAmountText("");
                    }}
                    amount={amount}
                    error={amountError}
                  />
                  {traitNotes.map((t) => (
                    <p key={t} role="status" className="mt-2 text-sm leading-5 text-warn">
                      {t}
                    </p>
                  ))}
                  {taxNote && !amountError && (
                    <p role="status" className="mt-2 text-sm leading-5 text-warn">
                      {taxNote}
                    </p>
                  )}
                  <button
                    type="button"
                    className="link mt-3 inline-flex min-h-11 cursor-pointer items-center text-ink-2"
                    onClick={() => {
                      setPicked(null);
                      setWant("");
                      setAmountText("");
                    }}
                  >
                    Choose another token
                  </button>
                </>
              ) : (
                <TokenPicker
                  key={account}
                  account={account}
                  wanted={want}
                  onPick={(t) => {
                    setPicked({ account, token: t });
                    setWant(t.address);
                  }}
                />
              )}
              {(kind === "position" ? wallet : token) && (
                <>
              <h3 className="mt-8 mb-3 font-semibold">Locked for</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Lock length">
                {[...PRESETS.map((p) => ({ id: p.id as Preset, label: p.label })), { id: "custom" as Preset, label: "Pick a date" }, { id: "permanent" as Preset, label: "Permanent" }].map((p) => (
                  <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => setPreset(p.id)} className={`min-h-12 cursor-pointer rounded-control border px-4 text-left font-semibold transition-colors ${preset === p.id ? "border-ink bg-raised text-ink" : "border-line text-ink-2 hover:border-line-strong hover:text-ink"}`}>
                    {p.label}
                    {p.id === "permanent" && <span className="block text-xs font-medium text-warn">Nobody ever gets it back</span>}
                  </button>
                ))}
              </div>
              {preset === "custom" && (
                <div className="mt-4">
                  <Label htmlFor="date">Unlock date (UTC)</Label>
                  <input id="date" type="date" min={now ? isoOf(BigInt(now) + DAY).slice(0, 10) : undefined} className="field sm:!w-60" value={customDate} onChange={(e) => setCustomDate(e.target.value)} aria-invalid={!!dateError} aria-describedby="date-err" />
                  <Err id="date-err">{dateError}</Err>
                </div>
              )}
              <p className={`mt-4 text-sm leading-5 ${preset === "permanent" ? "rounded-control border border-warn px-4 py-3 text-warn" : "text-ink-2"}`}>
                {preset === "permanent"
                  ? "Permanent means nobody can ever take it out. Not you, not us, not with any key."
                  : dateOk
                    ? `Opens ${dayKnown ? "on " : ""}${opens}, and only with your key file. Nobody can bring the date forward.${preview! < BigInt(now) + BigInt(MIN_DAYS) * DAY ? ` Locks under ${MIN_DAYS} days do not rank on the board.` : ""}`
                    : "Choose the day the lock opens."}
              </p>
              <Next ready={assetOk && dateOk} missing={!assetOk ? (kind === "position" ? "Pick a position." : amountError ? "Fix the amount." : "Enter an amount.") : "Pick a date."} onClick={() => setStep(1)} />
                </>
              )}
            </>
          )}

          {at === 1 && (
            <>
              {!verified && (
                <div className="seg -ml-1 mb-4" role="group" aria-label="Which key">
                  <button type="button" aria-pressed={mode === "new"} onClick={() => setMode("new")}>
                    New key
                  </button>
                  <button type="button" aria-pressed={mode === "old"} onClick={() => setMode("old")}>
                    I already have a key file
                  </button>
                </div>
              )}
              {verified ? (
                <>
                  <p className="flex gap-2">
                    <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-up" aria-hidden="true" /> Your file opens with your passphrase. {BOTH_SIGN}
                  </p>
                  {forever ? (
                    <p className="mt-4 text-base leading-6 text-ink-2">Nothing opens a permanent lock, so there is nothing to keep.</p>
                  ) : (
                    <div className="mt-6 border-t border-line pt-6">
                      <p className="text-base leading-6 font-semibold">Now put a copy somewhere that is not this device.</p>
                      {file && <KeepCopy file={file} />}
                      <div className="mt-5 grid gap-1">
                        <Tick checked={copied} onChange={(on) => key.mark({ copied: on })}>
                          A copy is on another device or in my password manager
                        </Tick>
                        <Tick checked={written} onChange={(on) => key.mark({ written: on })}>
                          My passphrase is written down, away from the file
                        </Tick>
                      </div>
                    </div>
                  )}
                  <Next ready={tested} missing="Tick both when they are done." onClick={() => setStep(2)} />
                </>
              ) : pasted ? (
                <PasteAgain onFile={() => setPasted(false)} draft={{ account, kind, token: token?.address ?? null, amountText, unit, preset, customDate, position: position && { ...position, tokenId: position.tokenId.toString(), pair: position.pair && (position.pair.map(({ address, symbol }) => ({ address, symbol })) as [Side, Side]) } }} />
              ) : mode === "old" ? (
                <>
                  <p className="mb-4 max-w-xl text-base leading-6 text-ink-2">
                    {key.left ? "This page let go of your key when you left it. Open the file you saved to go on." : resumed ? "Now paste the text from where you saved it, or choose the file." : "Pick a Q-Lock key file you made before and type its passphrase."} It stays in this browser. {BOTH_SIGN}
                  </p>
                  <KeyOpener key="old" label="Open my key file" check={() => {}} onOpen={holdOld} />
                </>
              ) : !keys ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void createKey();
                  }}
                >
                  <p className="max-w-xl rounded-control border border-warn px-4 py-3 text-base leading-6 font-semibold text-warn">
                    {preset === "permanent" ? "Once this is locked nothing releases it, this key included." : `Lose the key file or its passphrase and ${gone}. Nobody can reset it, us included.`}
                  </p>
                  <p className="mt-4 max-w-xl text-base leading-6 text-ink-2">
                    {preset === "permanent" ? "A permanent lock still records your post-quantum keys." : "Your key file, not your wallet, releases what you lock."} The key file is made in this browser, encrypted with your passphrase, and never uploaded. {preset === "permanent" ? TWO_KEYS : BOTH_SIGN}
                  </p>
                  <div className="mt-6 grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="pass">Passphrase</Label>
                      <PassField id="pass" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} show={show} onToggle={() => setShow(!show)} aria-invalid={!!keyError} aria-describedby="pass-err" />
                    </div>
                    <div>
                      <Label htmlFor="pass2">Repeat it</Label>
                      <PassField id="pass2" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} show={show} aria-invalid={!!keyError} aria-describedby="pass-err" />
                    </div>
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {(
                      [
                        [pass.length >= MIN_PASSPHRASE, `${MIN_PASSPHRASE} characters or more`],
                        [!!pass && pass === pass2, "Both match"],
                      ] as const
                    ).map(([ok, t]) => (
                      <li key={t} className={`flex items-center gap-1.5 ${ok ? "text-up" : "text-ink-2"}`}>
                        {ok ? <CheckCircle size={16} weight="fill" aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />} {t}
                      </li>
                    ))}
                  </ul>
                  <Err id="pass-err">{keyError}</Err>
                  <button type="submit" disabled={keyBusy || !!passMissing} data-busy={keyBusy} aria-describedby={passMissing ? "make-missing" : undefined} className="btn btn-primary btn-lg mt-6 w-full">
                    <DownloadSimple size={18} weight="bold" aria-hidden="true" /> {keyBusy ? "Making your key" : "Make my key and save the file"}
                  </button>
                  <Missing id="make-missing">{passMissing}</Missing>
                </form>
              ) : (
                <>
                  <p className="max-w-xl text-base leading-6 text-ink-2">
                    <span className="font-mono text-xs break-all text-ink">{file?.name}</span> should be in your downloads. No file there? Copy it as text into a password manager. File and text are both encrypted, and useless without your passphrase.
                  </p>
                  {file && <KeepCopy file={file} />}
                  <div className="mt-6 border-t border-line pt-6">
                    <p className="mb-4 max-w-xl text-ink-2">Open your saved copy here. The lock button stays off until it opens, because a key you cannot open is a lock nobody can open.</p>
                    <KeyOpener
                      key="test"
                      label="Test my key file"
                      check={(k) => {
                        if (k.mlDsa !== keys.mlDsa || k.slhDsa !== keys.slhDsa) throw new Error("This is a different key file, not the one you just made.");
                      }}
                      onOpen={({ seeds, keys: pk, file: f }) => {
                        if (onlyPasted(pk, f.name)) return askAgain(seeds);
                        wipe(seeds);
                        key.mark({ opened: true });
                      }}
                    />
                  </div>
                </>
              )}
            </>
          )}

          {at === 2 && lockToken && lockAmount !== null && (
            <>
              <dl className="divide-y divide-line">
                <Line k={taxed ? "You send" : vaultReady ? "You lock" : "You will lock"}>{exact ?? what}</Line>
                {kind === "token" ? (
                  <Line k="Token">
                    <AddressOut a={lockToken} what="Token address" />
                  </Line>
                ) : (
                  <Line k="Holds">{!held ? "Checking" : (held.holds ?? "Could not be read")}</Line>
                )}
                {kind === "token" && token && (
                  <Line k="Share of supply">
                    {measuring ? "Checking" : `${fmtPercent(share!)}${usd ? `, ${usd} ${locked}` : ""}`}
                  </Line>
                )}
                {vaultReady && (
                  <Line k="Vault">
                    <AddressOut a={vaultAddress()} what="Vault address" />
                  </Line>
                )}
                <Line k="Opens">
                  {when ? (
                    <>
                      {when.utc}
                      {when.local && <span className="block text-xs font-normal text-ink-2">Your time: {when.local}</span>}
                    </>
                  ) : (
                    opens
                  )}
                </Line>
                <Line k="Opens with">{preset === "permanent" ? "Nothing" : "Your key file only"}</Line>
                <Line k="Key fingerprint">
                  <span className="font-mono text-xs">{shortAddress(keccak256(keys!.mlDsa))}</span>
                </Line>
                {vaultReady && <Line k="Q-Lock fee">{fee === null ? "Shown in your wallet" : fee === 0n ? "Free, you pay network gas" : `${formatUnits(fee, 18)} OKB plus network gas`}</Line>}
              </dl>
              {vaultReady ? (
                <>
                  <ol className="mt-5 grid gap-2 text-sm leading-5">
                    <li>
                      <strong>1 Approve.</strong> The vault may take {kind === "token" ? `exactly ${exact}` : "this one position"} and nothing else.
                    </li>
                    <li>
                      <strong>2 Lock.</strong> Once it is mined, nobody can undo it{forever ? "." : " before the date."}
                      {kind === "position" && (forever ? " Trading fees this position earns can never be collected." : " Trading fees the position earns stay in it until release.")}
                    </li>
                  </ol>
                  {[...traitNotes, ...(taxNote ? [taxNote] : []), ...(kind === "position" && (held?.hook || position?.hook) ? [HOOK] : [])].map((t) => (
                    <p key={t} role="status" className="mt-4 text-sm leading-5 text-warn">
                      {t}
                    </p>
                  ))}
                  <details className="mt-4 text-sm leading-5 text-ink-2">
                    <summary className="fold inline-flex min-h-11 cursor-pointer items-center hover:text-ink md:min-h-8">{forever ? "Good to know" : "What a release pays, and who signs it"}</summary>
                    <div className="grid max-w-xl gap-2 pt-1">
                      {!forever && <p>{BOTH_SIGN}</p>}
                      {kind === "token" && !forever && <p>A release pays back what was locked, without any yield the token added meanwhile: that stays in the vault for good. A token that changes balances by itself, or limits transfers, can pay out less or later.</p>}
                      <p>Never send anything straight to the vault&apos;s address: it cannot be taken out.</p>
                    </div>
                  </details>
              {phase !== null && (
                    <ol className="mt-4 space-y-3" aria-live="polite">
                      {PHASES.map((p, i) => (
                        <li key={p} className={`flex items-center gap-3 ${i === phase ? "font-semibold" : "text-ink-2"}`}>
                          {i < phase ? <CheckCircle size={20} weight="fill" className="text-up" aria-hidden="true" /> : i === phase ? <CircleNotch size={20} weight="bold" className="text-ink-2 motion-safe:animate-spin" aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
                          {p}
                          <span className="sr-only">{i < phase ? "done" : i === phase ? "in progress" : "waiting"}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <p className="mt-5 rounded-control border border-warn px-4 py-3 text-base leading-6 font-semibold text-warn">
                    {forever ? `${gone[0].toUpperCase()}${gone.slice(1)}. Not to you, not to us, not with any key.` : `Lose the key file or its passphrase and ${gone}. Nobody can recover that for you.`}
                  </p>
                  {forever && (
                    <div className="mt-4">
                      <Label htmlFor="sure">{kind === "token" ? `Type ${word} to lock it forever` : `Type the position's number, ${word}, to lock it forever`}</Label>
                      <input id="sure" className="field" inputMode={kind === "token" ? undefined : "numeric"} value={typed.lock === thisLock ? typed.text : ""} onChange={(e) => setTyped({ lock: thisLock, text: e.target.value })} autoComplete="off" autoCapitalize="off" spellCheck={false} />
                    </div>
                  )}
              <Err>{lockError}</Err>
              {wallet ? (
                <button type="button" onClick={lock} disabled={phase !== null || !ready} data-busy={phase !== null} aria-describedby={lockMissing ? "lock-missing" : undefined} className="btn btn-primary btn-lg mt-6 w-full">
                  {phase !== null ? "Locking" : `Lock ${kind === "token" ? what : `position ${position!.tokenId}`}${forever ? " forever" : ""}`}
                </button>
              ) : (
                <ConnectButton className="btn btn-primary btn-lg mt-6 w-full" label="Connect wallet to lock" full="Connect wallet to lock" />
              )}
              <Missing id="lock-missing">{lockMissing}</Missing>
                </>
              ) : (
                <div className="mt-5">
                  <p className="max-w-xl text-base leading-6 text-ink-2">Nothing was sent and nothing is locked. The day the vault opens, come back here, choose &quot;I already have a key file&quot;, set the amount and the length again, and lock with this one.</p>
                  {file && <KeepCopy file={file} lead />}
                  <Link className="btn btn-secondary btn-lg mt-2 w-full" href="/">
                    Back to the board
                  </Link>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <aside aria-label="Your lock" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <h2 className="mb-3 font-semibold">{vaultReady ? "What holders see" : "Preview, nothing is locked yet"}</h2>
        <div className="rounded-panel bg-ice-panel p-5">
          <div className="flex items-center gap-5">
            <LockedToken address={face?.address ?? null} symbol={face?.symbol} kind="quantum" state="locked" size={88} parts={share === null ? undefined : { quantum: share, wallet: 0, free: left }} empty={kind === "position" && position ? "LP" : <Plus size={32} weight="bold" className="text-ice" />} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base leading-5 font-semibold">{face?.symbol ?? (position ? `${positionKind(position.manager)} position` : kind === "position" ? "Your position" : "Your token")}</p>
              {share === null ? (
                <p className="mt-1 text-[40px] leading-11 font-bold tracking-[-0.02em] text-ice">{kind === "token" ? "Your %" : position ? `#${position.tokenId}` : "#"}</p>
              ) : (
                // the same two numbers, order and colours as the public card
                <div className={`mt-1 flex gap-x-5 ${left !== null && left > share ? "flex-row-reverse justify-end" : ""}`}>
                  <p className="text-ice">
                    <span className="block text-[28px] leading-8 font-bold tracking-[-0.02em]">{fmtPercent(share)}</span>
                    <span className="block text-xs leading-4 font-semibold">{locked}</span>
                  </p>
                  {!wallet && (
                    <p className="text-ink-2">
                      <span className="block text-base leading-8 font-bold">Not known yet</span>
                      <span className="block text-xs leading-4 font-semibold">free to sell</span>
                    </p>
                  )}
                  {left !== null && (
                    <p className={isLoose(left) ? "text-down" : "text-ink-2"}>
                      <span className="block text-[28px] leading-8 font-bold tracking-[-0.02em]">{left >= 0.01 ? fmtPercent(left) : "0%"}</span>
                      <span className="block text-xs leading-4 font-semibold">free to sell</span>
                    </p>
                  )}
                </div>
              )}
              <p className="mt-1 truncate text-xs leading-4 text-ink-2">{taxed ? `${fmtAmount(arrives!, token!.decimals)} ${token!.symbol}` : (kind === "position" ? (!position ? "Pick a position to start" : position.pair ? `${position.pair[0].symbol} / ${position.pair[1].symbol}` : "") : (what ?? (face ? "No amount yet" : "Pick a token to start")))}</p>
            </div>
          </div>
          <div className="mt-5">
            {kind === "position" && held?.holds && <p className="mb-3 text-sm leading-5 text-ink-2">Holds {held.holds}.</p>}
            {kind === "token" && <SupplyBar quantum={share ?? 0} wallet={0} held={share === null ? 0 : (left ?? 0)} />}
            <p className="mt-3 flex justify-between gap-3 text-sm leading-5">
              <span>{opens === "Never" ? "Never opens" : opens ? `Opens ${opens}` : "No date yet"}</span>
              {usd && <span className="text-ink-2">{usd} {locked}</span>}
            </p>
            {left !== null && share !== null && <p className="mt-2 text-xs leading-4 text-ink-2">Free to sell is what stays in this wallet. Your card shows both.</p>}
            {!wallet && share !== null && <p className="mt-2 text-xs leading-4 text-ink-2">Connect to see what stays in your wallet. Your card shows both.</p>}
          </div>
          <p className="mt-4 flex justify-between gap-3 border-t border-line-strong pt-4 text-sm leading-5">
            <span className="font-semibold text-ice">{preset === "permanent" ? "Nothing opens it" : "Opens with your key file"}</span>
            <span className="text-ink-2">{forever ? "" : verified ? "Saved and tested" : keys ? "Test it next" : "Made in step 2"}</span>
          </p>
        </div>
      </aside>
    </div>
    </>
  );
}
