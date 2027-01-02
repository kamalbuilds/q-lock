"use client";

import { ArrowSquareOut, CheckCircle, Circle, CircleNotch, Copy, DownloadSimple, Eye, EyeSlash, Info, Plus, TelegramLogo, XLogo } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { erc20Abi, formatUnits, keccak256, parseEventLogs, parseUnits, type Address } from "viem";
import type { Market } from "@/lib/market";
import { erc721Abi, vaultAbi } from "@/lib/vault/abi";
import { approveErc20Call, approveNftCall, lockCall } from "@/lib/vault/calls";
import { NFT_MANAGERS, PERMANENT, VaultConfigError, vaultAddress } from "@/lib/vault/config";
import { lockDigest } from "@/lib/vault/digest";
import { sealKeyFile } from "@/lib/vault/keyfile";
import { createSeeds, publicKeys, wipe, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import { buildProof } from "@/lib/vault/proof";
import { readLock, readLockFee } from "@/lib/vault/read";
import { plainAmount } from "../components/amount";
import { shortAddress, txUrl } from "../components/address";
import { ConnectButton } from "../components/connect";
import { copyText } from "../components/copy";
import { fmtAmount, fmtDate, fmtPercent, fmtUsd } from "../components/format";
import { isoOf, MIN_DAYS, MIN_PERCENT, percentOf } from "../components/proof";
import { postUrl, shareText, telegramUrl } from "../components/share";
import { SupplyBar } from "../components/supply-bar";
import { LockedToken } from "../components/token-icon";
import { useWallet, type Wallet } from "../components/wallet-store";
import { AmountField, PositionPicker, TokenPicker, type PickedPosition } from "./asset-step";
import type { Token } from "./holdings";
import { KeyOpener } from "./key-opener";
import { Err, Label, VAULT_SOON } from "./ui";
import { downloadText, plainError, publicClient, send } from "./wallet";

const DAY = 86_400n;
const PRESETS = [
  { id: "30", label: "30 days", days: 30n },
  { id: "90", label: "90 days", days: 90n },
  { id: "180", label: "180 days", days: 180n },
  { id: "365", label: "1 year", days: 365n },
] as const;
type Preset = (typeof PRESETS)[number]["id"] | "permanent" | "custom";

const STEPS = ["Amount and date", "Your key", "Lock it"] as const;
const PHASES = ["Approve in your wallet", "Sign with your post-quantum key", "Confirm the lock in your wallet", "Check the vault's record"] as const;
const MIN_PASSPHRASE = 12;
const nowSec = () => Math.floor(Date.now() / 1000);

/** A finished lock. Everything the result shows is fixed here, so a wallet switch or a new draft cannot rename it. */
type Done = { id: bigint; tx: string; unlockTime: bigint; what: string; face: Face; proofPath: string; text: string; /** set when the token kept a part of the transfer */ tax: string | null };
type Face = { address: string; symbol: string } | null;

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

const Next = ({ ready, label, missing, onClick }: { ready: boolean; label: string; missing: string; onClick: () => void }) => (
  <button type="button" disabled={!ready} onClick={onClick} className="btn btn-primary btn-lg mt-6 w-full">
    {ready ? label : missing}
  </button>
);

function Line({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-4 py-2">
      <dt className="shrink-0 text-ink-3">{k}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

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
  const [pos, setPos] = useState<{ account: Address; position: PickedPosition } | null>(null);
  // 0 until mounted: the page is prerendered, so the clock is read only in the browser
  const [now, setNow] = useState(0);

  const [preset, setPreset] = useState<Preset>("90");
  const [customDate, setCustomDate] = useState("");

  const seedsRef = useRef<Seeds | null>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [show, setShow] = useState(false);
  const [keys, setKeys] = useState<PublicKeys | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  const [fee, setFee] = useState<bigint | null>(null);
  const [phase, setPhase] = useState<number | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const vaultReady = useMemo(() => {
    try {
      return !!vaultAddress();
    } catch (e) {
      if (e instanceof VaultConfigError) return false;
      throw e;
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
    heading.current?.focus();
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

  const amount = useMemo(() => {
    const plain = plainAmount(amountText);
    if (!token || plain === null) return null;
    try {
      const v = parseUnits(plain, token.decimals);
      return v > 0n ? v : null;
    } catch {
      return null;
    }
  }, [token, amountText]);
  const amountError = token && amountText.trim() ? (amount === null ? (amountText.includes(",") ? "Write it without thousands separators, like 500000 or 0.5." : "Enter a number above zero.") : wallet && amount > token.balance ? `This wallet holds ${fmtAmount(token.balance, token.decimals)} ${token.symbol}.` : null) : null;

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

  const assetOk = kind === "token" ? !!token && amount !== null && !amountError : !!position;
  const lockToken = kind === "token" ? token?.address : position?.manager;
  const lockAmount = kind === "token" ? amount : (position?.tokenId ?? null);
  const ready = !!wallet && assetOk && dateOk && !!keys && verified && vaultReady;
  const reach = !assetOk || !dateOk ? 0 : !(keys && verified) ? 1 : 2;
  const at = Math.min(step, reach);

  const what =
    kind === "token"
      ? token && amount !== null
        ? `${fmtAmount(amount, token.decimals)} ${token.symbol}`
        : null
      : position
        ? position.pair
          ? `${position.pair[0].symbol} / ${position.pair[1].symbol} liquidity`
          : `${position.manager === NFT_MANAGERS.uniswapV3 ? "Uniswap V3" : "Uniswap V4"} position ${position.tokenId}`
        : null;
  const face: Face = kind === "token" ? (token ? { address: token.address as string, symbol: token.symbol } : null) : position?.pair ? position.pair[0] : null;

  async function createKey() {
    setKeyError(null);
    if (pass.length < MIN_PASSPHRASE) return setKeyError(`Use at least ${MIN_PASSPHRASE} characters. A few random words work well.`);
    if (pass !== pass2) return setKeyError("The two passphrases are different.");
    setKeyBusy(true);
    try {
      const seeds = createSeeds();
      const pk = publicKeys(seeds);
      const made = { name: `qlock-key-${keccak256(pk.mlDsa).slice(2, 10)}.json`, text: JSON.stringify(await sealKeyFile(seeds, pass), null, 2) };
      downloadText(made.name, made.text);
      if (seedsRef.current) wipe(seedsRef.current);
      seedsRef.current = seeds;
      setFile(made);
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
    if (!wallet || !ready || !what || !lockToken || lockAmount === null || !seedsRef.current || !keys) return;
    setLockError(null);
    setPhase(0);
    const unlockTime = unlockTimeAt(BigInt(nowSec()))!;
    try {
      const vault = vaultAddress();
      const feeNow = await readLockFee(publicClient, vault);
      setFee(feeNow);
      const digest = lockDigest({ vault, creator: wallet.account, token: lockToken, amount: lockAmount, unlockTime, slhDsaPk: keys.slhDsa });
      // Both signatures are made while the approval is being confirmed in the wallet.
      const proofP = buildProof(seedsRef.current, digest, { slh: true });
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
      const receipt = await send(wallet, lockCall({ token: lockToken, amount: lockAmount, unlockTime, proof, fee: feeNow, vault }), "Lock");
      setPhase(3);
      const id = parseEventLogs({ abi: vaultAbi, eventName: "Locked", logs: receipt.logs })[0]?.args.id;
      if (id === undefined) throw new Error("The lock went through but its number could not be read. Check the transaction.");
      const stored = await readLock(publicClient, id, vault);
      if (stored.creator !== wallet.account || stored.unlockTime !== unlockTime || stored.released) throw new Error("The vault record does not match what you asked for. Check the transaction.");
      wipe(seedsRef.current);
      seedsRef.current = null;
      const tx = receipt.transactionHash;
      const permanent = unlockTime === PERMANENT;
      // what arrived, which is less than what was sent when the token takes a fee on transfers
      setDone(
        token && !stored.isNFT
          ? { id, tx, unlockTime, face, tax: stored.amount < lockAmount ? `${token.symbol} takes a fee on every transfer, so ${fmtAmount(stored.amount, token.decimals)} of the ${what} you sent is in the lock.` : null, what: `${fmtAmount(stored.amount, token.decimals)} ${token.symbol}`, proofPath: `/t/${token.address}`, text: shareText({ locker: "Q-Lock", amount: stored.amount, unlockTime, permanent, tx }, { symbol: token.symbol, decimals: token.decimals, percent: percentOf(stored.amount, token.supply) }) }
          : { id, tx, unlockTime, face, tax: null, what, proofPath: `/lock/${id}`, text: `${what} locked in Q-Lock ${permanent ? "for good" : `until ${fmtDate(isoOf(unlockTime))}`}. Opens only with a post-quantum key.\nTx: ${txUrl(tx)}\n#XLayer #PostQuantum #抗量子` },
      );
    } catch (e) {
      setLockError(e instanceof VaultConfigError ? VAULT_SOON : plainError(e));
    } finally {
      setPhase(null);
    }
  }

  if (done) return <Locked done={done} file={file} />;

  const opens = preset === "permanent" ? "Never" : dateOk ? fmtDate(isoOf(preview!)) : null;
  const share = kind === "token" && token && amount !== null ? percentOf(amount, token.supply) : null;
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_368px]">
      <div className="min-w-0">
        <Stepper step={at} reach={reach} onGo={setStep} />
        {!vaultReady && (
          <p role="status" className="mt-4 flex items-start gap-2 rounded-control bg-ice-panel px-4 py-3 text-ink-2">
            <Info size={16} className="mt-0.5 shrink-0 text-ice" aria-hidden="true" /> Get ready now: coin, date and key file. The last step opens the day the Q-Lock vault goes live on X Layer.
          </p>
        )}
        <section aria-labelledby="step" className="pt-6">
          <h2 id="step" ref={heading} tabIndex={-1} className="mb-4 text-xl font-bold focus:outline-none">
            {["What are you locking, and until when?", verified ? "Your key works" : keys ? "Now prove you saved it" : "Make the key that opens it", "Check it, then lock"][at]}
          </h2>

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
                  <AmountField connected={!!wallet} token={token} market={quote} text={amountText} onText={setAmountText} error={amountError} />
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
                    ? `Opens on ${fmtDate(isoOf(preview!))}, and only with your key file. Nobody can bring the date forward.${preview! < BigInt(now) + BigInt(MIN_DAYS) * DAY ? ` Locks under ${MIN_DAYS} days do not rank on the board.` : ""}`
                    : "Choose the day the lock opens."}
              </p>
              <Next ready={assetOk && dateOk} label="Continue" missing={!assetOk ? (kind === "position" ? "Pick a position" : amountError ? "Fix the amount" : "Enter an amount") : "Pick a date"} onClick={() => setStep(1)} />
                </>
              )}
            </>
          )}

          {at === 1 &&
            (!keys ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void createKey();
                }}
              >
                <p className="max-w-xl rounded-control border border-warn px-4 py-3 text-base leading-6 font-semibold text-warn">
                  {preset === "permanent" ? "Once this is locked nothing releases it, this key included." : "Lose the key file or its passphrase and these tokens never come back. Nobody can reset it, us included."}
                </p>
                <p className="mt-4 max-w-xl text-base leading-6 text-ink-2">{preset === "permanent" ? "A permanent lock still has to be signed with a post-quantum key." : "This key, not your wallet, releases the tokens."} It is made in this browser, encrypted with your passphrase, and never uploaded.</p>
                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="pass">Passphrase</Label>
                    <div className="relative">
                      <input id="pass" type={show ? "text" : "password"} autoComplete="new-password" className="field pr-12" value={pass} onChange={(e) => setPass(e.target.value)} aria-invalid={!!keyError} aria-describedby="pass-err" />
                      <button type="button" className="icon-btn !absolute top-1/2 right-2 -translate-y-1/2" aria-label={show ? "Hide passphrase" : "Show passphrase"} onClick={() => setShow(!show)}>
                        {show ? <EyeSlash size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="pass2">Repeat it</Label>
                    <input id="pass2" type={show ? "text" : "password"} autoComplete="new-password" className="field" value={pass2} onChange={(e) => setPass2(e.target.value)} aria-invalid={!!keyError} aria-describedby="pass-err" />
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
                <button type="submit" disabled={keyBusy} data-busy={keyBusy} className="btn btn-primary btn-lg mt-6 w-full">
                  <DownloadSimple size={18} weight="bold" aria-hidden="true" /> {keyBusy ? "Making your key" : "Make my key and save the file"}
                </button>
              </form>
            ) : verified ? (
              <>
                <p className="flex gap-2">
                  <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-up" aria-hidden="true" /> Your saved file opens with your passphrase. Put a second copy somewhere else before you lock.
                </p>
                {file && <SaveAgain file={file} />}
                <Next ready label="Continue" missing="" onClick={() => setStep(2)} />
              </>
            ) : (
              <>
                <p className="max-w-xl text-base leading-6 text-ink-2">
                  <span className="font-mono text-xs break-all text-ink">{file?.name}</span> should be in your downloads. No file there? Copy it as text into a password manager. File and text are both encrypted, and useless without your passphrase.
                </p>
                {file && <SaveAgain file={file} />}
                <div className="mt-6 border-t border-line pt-6">
                  <p className="mb-4 max-w-xl text-ink-2">Open your saved copy here. The lock button stays off until it opens, because a key you cannot open is a lock nobody can open.</p>
                  <KeyOpener
                    label="Check my copy"
                    check={(k) => {
                      if (k.mlDsa !== keys.mlDsa || k.slhDsa !== keys.slhDsa) throw new Error("This is a different key file, not the one you just made.");
                    }}
                    onOpen={({ seeds }) => {
                      wipe(seeds);
                      setVerified(true);
                    }}
                  />
                </div>
              </>
            ))}

          {at === 2 && lockToken && lockAmount !== null && (
            <>
              <dl className="divide-y divide-line">
                <Line k="You lock">{what}</Line>
                {kind === "token" && token && (
                  <Line k="Share of supply">
                    {fmtPercent(percentOf(lockAmount, token.supply))}
                    {quote?.priceUsd ? `, ${fmtUsd(quote.priceUsd * Number(formatUnits(lockAmount, token.decimals)))}` : ""}
                  </Line>
                )}
                <Line k="Opens">{preset === "permanent" ? "Never" : fmtDate(isoOf(preview!))}</Line>
                <Line k="Opens with">{preset === "permanent" ? "Nothing" : "Your key file only"}</Line>
                <Line k="Key fingerprint">
                  <span className="font-mono text-xs">{shortAddress(keccak256(keys!.mlDsa))}</span>
                </Line>
                <Line k="Q-Lock fee">{fee === null ? "Shown in your wallet" : fee === 0n ? "Free, you pay network gas" : `${formatUnits(fee, 18)} OKB plus network gas`}</Line>
              </dl>
              <p className="mt-4 text-sm leading-5 text-ink-2">
                Two wallet prompts: approve, then lock. Once locked, nobody can undo it before the date.{kind === "position" && " Trading fees the position earns stay in it until release."}
              </p>
              <p className="mt-3 text-sm leading-5 font-semibold text-warn">
                {preset === "permanent" ? "These tokens never come back, whatever key anyone holds." : "Lose the key file or its passphrase and these tokens never come back. Nobody can recover them for you."}
              </p>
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
              <Err>{lockError}</Err>
              {wallet || !vaultReady ? (
                <button type="button" onClick={lock} disabled={phase !== null || !ready} data-busy={phase !== null} className="btn btn-primary btn-lg mt-6 w-full">
                  {phase !== null ? "Locking" : vaultReady ? `Lock ${what}` : "Opens with the vault"}
                </button>
              ) : (
                <ConnectButton className="btn btn-primary btn-lg mt-6 w-full" label="Connect wallet to lock" full="Connect wallet to lock" />
              )}
            </>
          )}
        </section>
      </div>

      <aside aria-label="Your lock" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <h2 className="mb-3 font-semibold">{share !== null && share > 0 && share < MIN_PERCENT ? "How it will look on your proof page" : "How it will look on the board"}</h2>
        <div className="rounded-panel bg-ice-panel p-5">
          <div className="flex items-center gap-5">
            <LockedToken address={face?.address ?? null} symbol={face?.symbol} kind="quantum" state={at === 2 ? "locked" : "not_locked"} size={88} empty={<Plus size={32} weight="bold" className="text-ice" />} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base leading-5 font-semibold">{face?.symbol ?? "Your token"}</p>
              <p className="mt-1 text-[40px] leading-11 font-bold tracking-[-0.02em] text-ice">{share === null ? (kind === "position" && what ? "LP" : "Your %") : fmtPercent(share)}</p>
              <p className="truncate text-xs leading-4 text-ink-2">{what ?? (face ? "No amount yet" : "Pick a token to start")}</p>
            </div>
          </div>
          <div className="mt-5">
            <SupplyBar quantum={share ?? 0} wallet={0} held={0} />
            <p className="mt-3 flex justify-between gap-3 text-sm leading-5">
              <span>{opens === "Never" ? "Locked for good" : opens ? `Until ${opens}` : "No date yet"}</span>
              {quote?.priceUsd && amount !== null && token ? <span className="text-ink-2">{fmtUsd(quote.priceUsd * Number(formatUnits(amount, token.decimals)))}</span> : null}
            </p>
          </div>
          <p className="mt-4 flex justify-between gap-3 border-t border-line-strong pt-4 text-sm leading-5">
            <span className="font-semibold text-ice">{preset === "permanent" ? "Nothing opens it" : "Opens with your key file"}</span>
            <span className="text-ink-2">{verified ? "Saved and tested" : keys ? "Not tested yet" : "Made in step 2"}</span>
          </p>
        </div>
      </aside>
    </div>
  );
}

const SaveAgain = ({ file }: { file: { name: string; text: string } }) => (
  <div className="mt-4 flex flex-wrap gap-2">
    <button type="button" className="btn btn-secondary" onClick={() => downloadText(file.name, file.text)}>
      <DownloadSimple size={16} aria-hidden="true" /> Save the file again
    </button>
    <button type="button" className="btn btn-secondary" onClick={() => copyText(file.text, "Key file text")}>
      <Copy size={16} aria-hidden="true" /> Copy as text
    </button>
  </div>
);

function Locked({ done, file }: { done: Done; file: { name: string; text: string } | null }) {
  const { what, face, proofPath, text } = done;
  // the lock's own page, so the card people see is the one shown here
  const url = `${window.location.origin}/lock/${done.id}`;
  return (
    <section className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_368px]" role="status">
      <div className="self-start rounded-panel bg-ice-panel p-5 md:p-8">
        <div className="flex items-center gap-5 md:gap-8">
          <LockedToken address={face?.address ?? null} symbol={face?.symbol} kind="quantum" state="locked" size={104} />
          <div className="min-w-0">
            <h2 className="text-[28px] leading-8 font-bold tracking-[-0.02em] text-ice md:text-[40px] md:leading-11">Locked</h2>
            <p className="mt-2 text-base leading-6">
              {what}, {done.unlockTime === PERMANENT ? "for good" : `until ${fmtDate(isoOf(done.unlockTime))}`}.
            </p>
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- the real share image, drawn by our own route */}
        <img src={`/lock/${done.id}/opengraph-image`} alt="The card that shows up when you share this lock" width={1200} height={630} className="mt-6 aspect-[1200/630] h-auto w-full rounded-control bg-ground" />
      </div>
      <div>
      {done.tax && <p className="mb-4 text-warn">{done.tax}</p>}
      <p className="text-base leading-6 font-semibold">Show your holders. That is what the lock is for.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <a className="btn btn-primary btn-lg" href={postUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <XLogo size={18} weight="bold" aria-hidden="true" /> Post on X
        </a>
        <a className="btn btn-secondary btn-lg" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <TelegramLogo size={18} weight="fill" aria-hidden="true" /> Telegram
        </a>
        <Link className="btn btn-secondary" href={proofPath}>
          Public proof
        </Link>
        <a className="btn btn-secondary" href={txUrl(done.tx)} target="_blank" rel="noopener noreferrer">
          Transaction <ArrowSquareOut size={16} aria-hidden="true" />
        </a>
      </div>
      <div className="mt-8 border-t border-line pt-6 text-ink-2">
        {done.unlockTime === PERMANENT ? (
          <p>
            <strong className="text-ink">This lock is permanent.</strong> No key opens lock {done.id.toString()}, so there is nothing to keep.
          </p>
        ) : (
          <>
            <p>
              <strong className="text-ink">Keep the key file and its passphrase.</strong> They are the only way to open lock {done.id.toString()}, and there is no recovery. When the date comes, release it from <Link className="link" href="/locks">My locks</Link>.
            </p>
            {file && <SaveAgain file={file} />}
          </>
        )}
      </div>
      </div>
    </section>
  );
}
