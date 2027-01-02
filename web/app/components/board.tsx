import { ArrowSquareOut, Plus, ShieldCheck, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { bytesToHex, type Hex } from "viem";
import { keygenFromSeed } from "xlayer-pqc/ml-dsa";
import { txUrl } from "./address";
import { BoardGrid } from "./board-grid";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtUsd } from "./format";
import { KeyChip } from "./key-chip";
import { bytesOf, KeyPlate } from "./key-plate";
import { isoOf, MIN_PERCENT } from "./proof";
import { LockedToken, PairIcon, TokenIcon } from "./token-icon";
import { readBoard, vaultOrNull, type Board as BoardData, type PositionRow, type VaultRow } from "./vault-data";
import { VaultLine } from "./vault-line";

/** A wallet's public key is 33 bytes. This is the best known one: the curve's own base point, the key of secret number 1. */
const WALLET_KEY = "0x0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
/** Shown until the vault holds a lock: a real ML-DSA-65 key, made from the seed 0, 1, 2 to 31. */
const SAMPLE_KEY = bytesToHex(keygenFromSeed(Uint8Array.from({ length: 32 }, (_, i) => i)).publicKey);

const KeyLine = ({ name, hex, tone, what }: { name: string; hex: Hex; tone: "quantum" | "wallet"; what: string }) => (
  <div>
    <p className="mb-2 flex justify-between gap-4 text-sm leading-5">
      <span className={`font-semibold ${tone === "quantum" ? "text-ice" : "text-steel"}`}>{name}</span>
      <span className="text-ink-2">{bytesOf(hex)} bytes</span>
    </p>
    <KeyPlate hex={hex} tone={tone} label={what} />
  </div>
);

/** The argument of the whole product, in the first tile of the board. */
function Lead({ board }: { board: BoardData }) {
  const key = board.vault?.key ?? null;
  // a read with holes in it cannot say that nobody was first
  const open = board.complete && !board.rows.some((r) => r.quantum >= MIN_PERCENT);
  const live = vaultOrNull() !== null;
  return (
    <div className="flex h-full flex-col rounded-panel bg-ice-panel p-4 md:p-6">
      <div className="flex items-start gap-6">
        <span className="max-md:hidden">
        <LockedToken address={null} kind="quantum" state="not_locked" size={72} empty={<Plus size={28} weight="bold" className="text-ice" />} />
        </span>
        <div className="min-w-0">
          <h3 className="text-xl leading-6 font-bold text-ice md:text-[32px] md:leading-9 md:tracking-[-0.02em]">{!open ? "Lock yours with a post-quantum key" : live ? "The first post-quantum spot is open" : "Be the first post-quantum lock"}</h3>
          <p className="mt-2 text-ink-2 md:text-base md:leading-6">Steal the dev&apos;s wallet and an ordinary lock is yours on the day it opens. A Q-Lock opens only with the dev&apos;s key file, and that kind of key is made to withstand quantum computers.</p>
        </div>
      </div>
      <div className="my-auto grid gap-4 py-6 max-md:hidden">
        <KeyLine name="Public key of a wallet" hex={WALLET_KEY} tone="wallet" what="A wallet's public key, 33 bytes drawn as 33 cells" />
        <KeyLine name={key ? `Public key of the ${key.name} Q-Lock` : "Public key of a Q-Lock"} hex={key?.publicKey ?? SAMPLE_KEY} tone="quantum" what="An ML-DSA-65 public key, 1,952 bytes drawn as 1,952 cells" />
      </div>
      <Link href="/lock" className="btn btn-primary btn-lg w-full max-md:mt-4">
        <ShieldCheck size={18} weight="fill" aria-hidden="true" /> {live ? "Lock your supply" : "Prepare your lock"}
      </Link>
    </div>
  );
}

/** What the whole list adds up to and how fresh it is, in one line over it. */
export async function Stats() {
  const { rows, block } = await readBoard();
  if (!rows.length) return null;
  const priced = rows.flatMap((r) => (r.value === null ? [] : [r.value]));
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-2">
      <span>
        <strong className="font-semibold text-ink">{rows.length}</strong> coins locked
      </span>
      {priced.length > 0 && (
        <span>
          <strong className="font-semibold text-ink">{fmtUsd(priced.reduce((a, b) => a + b, 0))}</strong> behind locks{priced.length < rows.length && `, ${priced.length} of ${rows.length} priced`}
        </span>
      )}
      {block !== null && (
        <span className="flex items-center gap-2 lg:hidden">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-up" /> Block {block.toLocaleString("en-US")}
        </span>
      )}
    </p>
  );
}

const Opens = ({ permanent, unlockTime, released }: { permanent: boolean; unlockTime: bigint; released?: boolean }) =>
  released ? (
    <>Released to its owner</>
  ) : permanent ? (
    <>Locked for good</>
  ) : (
    <>
      <TimeLeft until={Number(unlockTime)} /> · {fmtDate(isoOf(unlockTime))}
    </>
  );

const TxLink = ({ tx }: { tx: string }) => (
  <a className="relative z-1 inline-flex min-h-11 items-center gap-1 text-sm text-ink-2 hover:text-ink" href={txUrl(tx)} target="_blank" rel="noopener noreferrer">
    Transaction <ArrowSquareOut size={14} aria-hidden="true" />
    <span className="sr-only">(opens in a new tab)</span>
  </a>
);

const LINE = "relative flex min-h-18 items-center gap-3 rounded-control px-3 transition-colors hover:bg-panel";
const STRETCH = "after:absolute after:inset-0";

export function PositionLine({ p }: { p: PositionRow }) {
  return (
    <li className={LINE}>
      {p.pair && <PairIcon a={p.pair[0]} b={p.pair[1]} />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base leading-5 font-semibold">
          <Link href={`/lock/${p.id}`} className={STRETCH}>
            {p.pair ? `${p.pair[0].symbol} / ${p.pair[1].symbol}` : `Position #${p.tokenId}`}
          </Link>
        </p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
          {p.kind} liquidity · <Opens permanent={p.permanent} unlockTime={p.unlockTime} />
        </p>
      </div>
      <span className="hidden sm:block">
        <KeyChip quantum />
      </span>
      {p.tx && <TxLink tx={p.tx} />}
    </li>
  );
}

function VaultLock({ r }: { r: VaultRow }) {
  return (
    <li className={LINE}>
      {!r.isNFT && <TokenIcon address={r.token} symbol={r.symbol} size={36} />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base leading-5 font-semibold">
          <Link href={`/lock/${r.id}`} className={STRETCH}>
            {r.what}
          </Link>
        </p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
          <Opens permanent={r.permanent} unlockTime={r.unlockTime} released={r.released} />
          {r.ours && " · by the Q-Lock team"}
        </p>
      </div>
      <span className="hidden sm:block">
        <KeyChip quantum />
      </span>
      <TxLink tx={r.tx} />
    </li>
  );
}

export async function Board() {
  const board = await readBoard();
  const { rows, positions, vault, complete } = board;
  return (
    <>
      {!complete && rows.length > 0 && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-control bg-panel px-4 py-3 text-ink-2">
          <WarningCircle size={16} className="shrink-0 text-warn" aria-hidden="true" />
          One of the lock sources did not answer, so this list may be missing locks. Reload in a minute.
        </p>
      )}
      <BoardGrid rows={rows} failed={!complete} lead={<Lead board={board} />} />
      {vault && vault.rows.length > 0 && (
        <section aria-labelledby="own" className="mt-10">
          <div className="mb-2 flex flex-wrap items-center gap-x-4">
            <h2 id="own" className="text-base font-semibold">
              Latest Q-Locks
            </h2>
            <p className="text-sm text-ink-3">
              {vault.total.toString()} made so far, read at block {vault.block.toLocaleString("en-US")}
            </p>
            <div className="md:ml-auto">
              <VaultLine vault={vault.address} />
            </div>
          </div>
          <ul className="-mx-3">
            {vault.rows.map((r) => (
              <VaultLock key={r.id.toString()} r={r} />
            ))}
          </ul>
        </section>
      )}
      {positions.length > 0 && (
        <section aria-labelledby="positions" className="mt-10">
          <h2 id="positions" className="mb-2 text-base font-semibold">
            Locked liquidity
          </h2>
          <ul className="-mx-3">
            {positions.map((p) => (
              <PositionLine key={p.key} p={p} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function BoardSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div className="mb-4 flex h-11 items-center">
        <div className="skeleton h-5 w-48" />
      </div>
      <div className="grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-4">
        <div className="skeleton min-h-44 !rounded-panel md:col-span-2 md:min-h-96 lg:row-span-2" />
        <div className="skeleton h-22 md:col-span-2 md:h-60 !rounded-panel" />
        {[0, 1].map((i) => (
          <div key={i} className="skeleton h-22 !rounded-panel md:h-60" />
        ))}
      </div>
    </div>
  );
}
