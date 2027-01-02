"use client";

import { CaretRight } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, formatUnits, getAddress, isAddress, type Address } from "viem";
import type { Market } from "@/lib/market";
import { erc721Abi } from "@/lib/vault/abi";
import { NFT_MANAGERS, NftNotAllowedError } from "@/lib/vault/config";
import { readPositions } from "@/lib/vault/position";
import { checkLockTarget } from "@/lib/vault/read";
import { shortAddress } from "../components/address";
import { grouped, plainAmount } from "../components/amount";
import { fmtAmount, fmtHolds, fmtPercent, fmtUsd } from "../components/format";
import { MIN_PERCENT, percentOf } from "../components/proof";
import { ConnectButton } from "../components/connect";
import { PairIcon, TokenIcon } from "../components/token-icon";
import { readHoldings, readV3Positions, type Position, type Token } from "./holdings";
import { Err, HOOK, Label } from "./ui";
import { noAnswer, publicClient } from "./wallet";

export type PickedPosition = { manager: Address; tokenId: bigint; pair: Position["pair"] | null; /** a V4 pool that runs somebody's code */ hook?: boolean };

const ROW = "flex min-h-16 w-full cursor-pointer items-center gap-3 px-3 text-left transition-colors hover:bg-raised";
const Loading = ({ label }: { label: string }) => (
  <div role="status" className="divide-y divide-line">
    <p className="sr-only">{label}</p>
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex h-16 items-center gap-3 px-3">
        <div className="skeleton h-9 w-9" />
        <div className="skeleton h-4 w-28" />
      </div>
    ))}
  </div>
);

/** Pick from the wallet, or paste any address. Works before a wallet is connected, with a balance of 0. The token the page was opened for picks itself. */
export function TokenPicker({ account, wanted, onPick }: { account: Address | null; wanted: string; onPick: (t: Token) => void }) {
  const [held, setHeld] = useState<{ account: Address; tokens: Token[]; failed?: boolean } | null>(null);
  const [text, setText] = useState(wanted);
  const [res, setRes] = useState<{ key: string; token?: Token; error?: string } | null>(null);

  useEffect(() => {
    if (!account) return;
    let live = true;
    (async () => {
      try {
        const { tokens } = (await (await fetch("/api/tokens", { signal: AbortSignal.timeout(15_000) })).json()) as { tokens: Address[] };
        const list = await readHoldings(account, tokens);
        if (live) setHeld({ account, tokens: list });
      } catch {
        if (live) setHeld({ account, tokens: [], failed: true }); // pasting an address still works
      }
    })();
    return () => {
      live = false;
    };
  }, [account]);

  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  });

  const typed = text.trim();
  const key = `${account}|${typed}`;
  const valid = isAddress(typed, { strict: false });
  useEffect(() => {
    if (!valid) return;
    const address = getAddress(typed);
    let live = true;
    (async () => {
      try {
        if ((await checkLockTarget(publicClient, address)) === "nft") return live && setRes({ key, error: "That is a position manager. Use the Liquidity tab for it." });
        const read = (functionName: "symbol" | "decimals" | "totalSupply") => publicClient.readContract({ address, abi: erc20Abi, functionName });
        const [symbol, decimals, supply, balance] = await Promise.all([read("symbol"), read("decimals"), read("totalSupply"), account ? publicClient.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [account] }) : 0n]);
        if (!live) return;
        const token = { address, symbol: symbol as string, decimals: decimals as number, supply: supply as bigint, balance };
        setRes({ key, token });
        if (typed === wanted) pick.current(token);
      } catch (e) {
        if (live) setRes({ key, error: e instanceof NftNotAllowedError ? "Only tokens and Uniswap V3 or V4 positions can be locked." : noAnswer(e) ? "X Layer did not answer. Wait a few seconds and paste the address again." : "That address is not a token on X Layer." });
      }
    })();
    return () => {
      live = false;
    };
  }, [account, typed, valid, key, wanted]);
  const hit = res?.key === key ? res : null;
  const error = typed && !valid ? "A token address starts with 0x and is 42 characters long." : hit?.error;
  const list = typed ? (hit?.token ? [hit.token] : []) : held?.account === account ? held.tokens : null;

  return (
    <div>
      <Label htmlFor="token">Token address</Label>
      <input id="token" className="field font-mono" value={text} onChange={(e) => setText(e.target.value)} placeholder="0x..." autoComplete="off" spellCheck={false} aria-invalid={!!error} aria-describedby="token-err" />
      <Err id="token-err">{error}</Err>
      <p className="mt-4 mb-2 text-xs text-ink-3">{typed ? "Token found" : "In your wallet"}</p>
      <div className="overflow-hidden rounded-control border border-line">
        {!account && !typed ? (
          <div className="px-4 py-8 text-center">
            <p className="mb-4 text-ink-2">Connect to pick from the coins you hold, biggest share of supply first.</p>
            <ConnectButton className="btn btn-primary" label="Connect wallet" />
          </div>
        ) : list === null || (typed && valid && !hit) ? (
          <Loading label="Reading your tokens" />
        ) : list.length ? (
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {list.map((t) => (
              <li key={t.address}>
                <button type="button" className={ROW} onClick={() => onPick(t)}>
                  <TokenIcon address={t.address} symbol={t.symbol} size={36} />
                  <span className="min-w-0 flex-1 leading-5">
                    <span className="block truncate font-semibold">{t.symbol}</span>
                    <span className="block font-mono text-xs text-ink-3">{shortAddress(t.address)}</span>
                  </span>
                  <span className="text-right text-sm leading-5">
                    <span className="block">{fmtAmount(account ? t.balance : t.supply, t.decimals)}</span>
                    <span className="block text-xs text-ink-3">{account ? `${fmtPercent(percentOf(t.balance, t.supply))} of supply` : "total supply"}</span>
                  </span>
                  <CaretRight size={16} className="text-ink-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-4 text-sm leading-5 text-ink-2">{typed ? "Paste a full address to see the token here." : held?.failed ? "Your coins could not be listed right now. Paste your token's address above." : "None of the coins trading on X Layer are in this wallet. Paste your token's address above."}</p>
        )}
      </div>
    </div>
  );
}

export type Unit = "token" | "percent";
const UNITS: [Unit, string][] = [["token", "Tokens"], ["percent", "% of supply"]];

/** The amount, typed in tokens or as a share of supply, with what it means beneath. amount is the typed text in raw units. */
export function AmountField({ connected, token, market, text, onText, unit, onUnit, amount, error }: { connected: boolean; token: Token; market: Market | null; text: string; onText: (s: string) => void; unit: Unit; onUnit: (u: Unit) => void; amount: bigint | null; error: string | null }) {
  const [focused, setFocused] = useState(false);
  const plain = plainAmount(text);
  const value = Number(formatUnits(amount ?? 0n, token.decimals));
  const pct = percentOf(amount ?? 0n, token.supply);
  const of = connected ? "of your balance" : "of supply";
  // the buttons know an exact count of tokens, which a percent could not always spell
  const put = (raw: bigint) => {
    onUnit("token");
    onText(formatUnits(raw, token.decimals));
  };
  return (
    <div>
      <div className="seg -ml-1 mb-2" role="group" aria-label="Type the amount in">
        {UNITS.map(([u, label]) => (
          <button key={u} type="button" aria-pressed={unit === u} onClick={() => onUnit(u)}>
            {label}
          </button>
        ))}
      </div>
      <div className={`rounded-control border bg-panel p-4 focus-within:border-ice ${error ? "border-down" : "border-line-strong"}`}>
        <div className="flex items-center gap-3">
          <label htmlFor="amount" className="sr-only">
            {unit === "token" ? `Amount of ${token.symbol} to lock` : `Percent of ${token.symbol} supply to lock`}
          </label>
          <input id="amount" className="w-full min-w-0 bg-transparent text-[32px] leading-10 font-semibold placeholder:text-ink-3 focus:outline-none" inputMode="decimal" value={!focused && plain !== null ? grouped(plain) : text} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={(e) => onText(e.target.value)} placeholder="0" autoComplete="off" aria-invalid={!!error} aria-describedby="amount-note amount-err" />
          <span className="flex shrink-0 items-center gap-2 rounded-control bg-raised py-2 pr-3 pl-2 font-semibold">
            <TokenIcon address={token.address} symbol={token.symbol} size={28} />
            <span className="max-w-28 truncate">{unit === "token" ? token.symbol : "%"}</span>
          </span>
        </div>
        <p id="amount-note" className="mt-1 flex flex-wrap justify-between gap-x-4 text-sm text-ink-2">
          <span>
            {unit === "token" ? `${fmtPercent(pct)} of supply` : `${fmtAmount(amount ?? 0n, token.decimals)} ${token.symbol}`}
            {market?.priceUsd ? `, ${fmtUsd(value * market.priceUsd)}` : ""}
          </span>
          <span>{connected ? `You hold ${fmtAmount(token.balance, token.decimals)}` : `Supply ${fmtAmount(token.supply, token.decimals)}`}</span>
        </p>
      </div>
      <p className="mt-3 mb-2 text-xs text-ink-3">{connected ? "Of your balance" : "Of supply"}</p>
      <div className="grid grid-cols-4 gap-2">
        {[25n, 50n, 75n, 100n].map((p) => (
          <button key={p.toString()} type="button" className="btn btn-secondary !px-2" aria-label={`${p === 100n ? "All" : `${p}%`} ${of}`} onClick={() => put(((connected ? token.balance : token.supply) * p) / 100n)}>
            {p === 100n ? "All" : `${p}%`}
          </button>
        ))}
      </div>
      <Err id="amount-err">{error}</Err>
      {!error && value > 0 && pct < MIN_PERCENT && (
        <p className="mt-2 text-sm leading-5 text-warn">
          Under {MIN_PERCENT}% of supply does not rank on the board.{" "}
          {(!connected || token.balance * 100n >= token.supply * BigInt(MIN_PERCENT)) && (
            <button type="button" className="hit cursor-pointer font-semibold underline underline-offset-4" onClick={() => put((token.supply * BigInt(MIN_PERCENT) + 99n) / 100n)}>
              Lock {MIN_PERCENT}% to rank
            </button>
          )}
        </p>
      )}
    </div>
  );
}

/** V3 positions come from the wallet. V4 positions are entered by number. */
export function PositionPicker({ account, picked, onPick }: { account: Address; picked: PickedPosition | null; onPick: (p: PickedPosition | null) => void }) {
  const [found, setFound] = useState<{ account: Address; list: Position[]; failed?: boolean } | null>(null);
  const [manager, setManager] = useState<Address>(NFT_MANAGERS.uniswapV4);
  const [idText, setIdText] = useState("");
  const [tries, setTries] = useState(0);
  const [res, setRes] = useState<{ key: string; error?: string; /** the chain was silent, so the same question may get an answer */ again?: boolean; found?: { pair: Position["pair"]; holds: string | null; hook: boolean } } | null>(null);

  useEffect(() => {
    let live = true;
    readV3Positions(account)
      .then((list) => live && setFound({ account, list }))
      .catch(() => live && setFound({ account, list: [], failed: true }));
    return () => {
      live = false;
    };
  }, [account]);

  const typed = idText.trim();
  const tokenId = /^\d{1,30}$/.test(typed) ? BigInt(typed) : null;
  const key = `${account}|${manager}|${typed}|${tries}`;
  useEffect(() => {
    if (tokenId === null) return;
    let live = true;
    publicClient
      .readContract({ address: manager, abi: erc721Abi, functionName: "ownerOf", args: [tokenId] })
      .then(async (owner) => {
        if (owner !== account) return live && setRes({ key, error: `This wallet does not own position ${tokenId}. ${shortAddress(owner)} does.` });
        const [p] = await readPositions(publicClient, [{ manager, tokenId }], await publicClient.getBlockNumber());
        if (!live) return;
        if (!p) setRes({ key, again: true, error: "What is in this position could not be read." });
        else if (p.empty) setRes({ key, error: `Position ${tokenId} holds no liquidity, so there is nothing to lock.` });
        else setRes({ key, found: { pair: p.pair, holds: fmtHolds(p.pair), hook: p.hook !== null } });
      })
      .catch((e) => live && setRes({ key, again: noAnswer(e), error: noAnswer(e) ? "X Layer did not answer." : `There is no position ${tokenId} on this manager.` }));
    return () => {
      live = false;
    };
  }, [account, manager, tokenId, key]);
  const hit = res?.key === key ? res : null;
  const error = typed && tokenId === null ? "A position number is digits only." : hit?.error;
  const list = found?.account === account ? found.list : null;

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-2 text-xs text-ink-3">Uniswap V3 positions in your wallet</p>
        <div className="overflow-hidden rounded-control border border-line">
          {list === null ? (
            <Loading label="Reading your positions" />
          ) : list.length ? (
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {list.map((p) => {
                const on = picked?.manager === NFT_MANAGERS.uniswapV3 && picked.tokenId === p.tokenId;
                return (
                  <li key={p.tokenId.toString()}>
                    <button type="button" aria-pressed={on} className={`${ROW} ${on ? "bg-raised" : ""}`} onClick={() => onPick({ manager: NFT_MANAGERS.uniswapV3, tokenId: p.tokenId, pair: p.pair })}>
                      <PairIcon a={p.pair[0]} b={p.pair[1]} />
                      <span className="min-w-0 flex-1 leading-5">
                        <span className="block truncate font-semibold">
                          {p.pair[0].symbol} / {p.pair[1].symbol}
                        </span>
                        <span className="block text-sm text-ink-2">
                          {p.fee / 10_000}% fee tier, position {p.tokenId.toString()}
                        </span>
                      </span>
                      <span className="text-sm font-semibold text-ice">{on ? "Picked" : ""}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="p-4 text-sm leading-5 text-ink-2">{found?.failed ? "Your positions could not be listed right now." : "No open V3 positions in this wallet."} Enter a position number below.</p>
          )}
        </div>
      </div>
      <div>
        <Label htmlFor="posid">Or enter a position number</Label>
        <div className="flex gap-2">
          <select aria-label="Uniswap version" className="field !w-36 shrink-0 !px-3" value={manager} onChange={(e) => setManager(e.target.value as Address)}>
            <option value={NFT_MANAGERS.uniswapV4}>Uniswap V4</option>
            <option value={NFT_MANAGERS.uniswapV3}>Uniswap V3</option>
          </select>
          <input id="posid" className="field min-w-0" inputMode="numeric" value={idText} onChange={(e) => setIdText(e.target.value)} placeholder="12345" autoComplete="off" aria-invalid={!!error} aria-describedby="posid-err" />
        </div>
        <Err id="posid-err">{error}</Err>
        {hit?.again && (
          <button type="button" className="btn btn-secondary mt-3" onClick={() => setTries(tries + 1)}>
            Try again
          </button>
        )}
        {hit?.found && <p className="mt-2 text-sm leading-5 text-ink-2">{hit.found.holds ? `It holds ${hit.found.holds}.` : "Its amounts could not be read."}</p>}
        {hit?.found?.hook && <p className="mt-1 text-sm leading-5 text-warn">{HOOK}</p>}
        {hit?.found && !error && tokenId !== null && (
          <button type="button" className="btn btn-secondary mt-3" onClick={() => onPick({ manager, tokenId, pair: hit.found!.pair, hook: hit.found!.hook })}>
            {picked?.manager === manager && picked.tokenId === tokenId ? `Position ${typed} picked` : `Use position ${typed}`}
          </button>
        )}
      </div>
    </div>
  );
}
