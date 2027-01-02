import { ArrowLeft, ArrowRight, ArrowSquareOut, FileLock, Vault, Wallet } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AskChain } from "../components/ask-chain";
import { FeeLine } from "../components/fee-line";
import { SiteFooter, SiteHeader } from "../components/header";
import { KeyCompare } from "../components/key-compare";
import { VaultNote, vaultOpen } from "../components/vault-note";

export const metadata: Metadata = { title: "How it works", description: "How a Q-Lock is made, checked and opened, and why a stolen wallet cannot open it." };

const REPO = "https://github.com/kamalbuilds/q-lock";
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="link inline-flex items-center gap-1" href={href} target="_blank" rel="noopener noreferrer">
    {children} <ArrowSquareOut size={14} aria-hidden="true" />
    <span className="sr-only">(opens in a new tab)</span>
  </a>
);

const ASKED: [string, ReactNode][] = [
  ["The dev's wallet gets stolen. What happens?", "The locked tokens stay where they are. The thief has the wallet but not the key file, and the vault does not listen to wallets."],
  ["The dev loses the key file. What happens?", "The tokens stay locked for good. Nobody can reset the key, which is also why nobody can be talked into opening a lock early."],
  ["What exactly has to sign?", "Two keys from the one file: ML-DSA-65 and SLH-DSA. They rest on different mathematics, so a break in one leaves the other standing. X Layer checks both before a single token moves."],
  ["How do I check a lock?", "Open the coin's page. It shows the share, the date and what the locking wallet still holds, and your own browser asks X Layer whether the lock's signatures are real."],
  ["Why not a normal signature?", "A lock can run for years. Quantum computers are expected to break the signatures wallets use today, so a long lock should not depend on one."],
  ["Does a lock make a coin safe?", "It settles one question: this share cannot be sold before this date. We also show what the locking wallet holds outside the lock. Other wallets are not checked. For linked wallets and bundlers, see the coin's page on OKX."],
  [
    "What if this site is gone?",
    <>
      The tokens sit in the contract, not here. The whole app is open, so anyone can <Out href={REPO}>run their own copy</Out> and release with the same key file.
    </>,
  ],
];

const Part = ({ n, icon, title, text, ice = false }: { n: number; icon: ReactNode; title: string; text: string; ice?: boolean }) => (
  <div className={`flex-1 rounded-panel p-5 ${ice ? "bg-ice-panel" : "bg-panel"}`}>
    <div className={`flex items-center gap-3 ${ice ? "text-ice" : "text-steel"}`}>
      <span className="text-3xl leading-9 font-bold">{n}</span>
      {icon}
    </div>
    <p className="mt-3 text-lg leading-6 font-bold">{title}</p>
    <p className="mt-1 text-base leading-6 text-ink-2">{text}</p>
  </div>
);

/** What joins two parts: it points down on a phone and sideways on a desktop. */
const Join = ({ icon, text }: { icon: ReactNode; text: string }) => (
  <div className="flex items-center justify-center gap-2 text-sm leading-5 text-ink-2 md:w-28 md:flex-col md:text-center">
    <span className="max-md:rotate-90" aria-hidden="true">
      {icon}
    </span>
    {text}
  </div>
);

export default function How() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">A lock that the dev&apos;s wallet can&apos;t open</h1>

        <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-stretch">
          <Part n={1} icon={<Wallet size={32} weight="fill" aria-hidden="true" />} title="The dev's wallet" text="Puts the tokens in, once. After that it can't touch them, and neither can a thief who steals it." />
          <Join icon={<ArrowRight size={24} weight="bold" />} text="tokens go in" />
          <Part n={2} icon={<Vault size={32} weight="fill" aria-hidden="true" />} title="The vault on X Layer" text="Holds them until the date. Before it nobody can move them: not the dev, not us. The contract can't be upgraded and its admin can't reach locked tokens." ice />
          <Join icon={<ArrowLeft size={24} weight="bold" />} text="opens it, after the date" />
          <Part n={3} icon={<FileLock size={32} weight="fill" aria-hidden="true" />} title="The key file" text="Made in the dev's browser, behind a passphrase, never uploaded. After the date it signs where the tokens go. Any wallet can send that, so losing the first one loses nothing." ice />
        </div>

        <div className="mt-12 grid items-start gap-3 lg:grid-cols-2">
          <section aria-labelledby="two" className="rounded-panel bg-ice-panel p-4 md:p-6">
            <h2 id="two" className="mb-4 text-xl leading-7 font-bold">
              Two kinds of key
            </h2>
            <KeyCompare />
          </section>
          <section aria-labelledby="try" className="rounded-panel bg-ice-panel p-4 md:p-6">
            <h2 id="try" className="mb-2 text-xl leading-7 font-bold">
              Watch X Layer check one
            </h2>
            <p className="mb-4 text-ink-2">The check is built into the chain. Your browser makes the two kinds of key a Q-Lock needs, signs with both, then changes one bit and asks again. Nobody uses these keys.</p>
            <AskChain />
          </section>
        </div>

        <section aria-labelledby="cost" className="mt-12">
          <h2 id="cost" className="mb-3 text-xl font-bold md:text-[28px] md:leading-9">
            What it costs
          </h2>
          <FeeLine />
        </section>

        <section aria-labelledby="asked" className="mt-12">
          <h2 id="asked" className="text-xl font-bold md:text-[28px] md:leading-9">
            What people ask
          </h2>
          <dl className="mt-4 grid gap-x-14 border-b border-line md:grid-cols-2">
            {ASKED.map(([q, a]) => (
              <div key={q} className="border-t border-line py-5">
                <dt className="text-base leading-6 font-semibold">{q}</dt>
                <dd className="mt-1 max-w-xl text-base leading-6 text-ink-2">{a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link href="/lock" className="btn btn-primary btn-lg max-sm:w-full">
            {vaultOpen() ? "Lock my supply" : "Prepare a lock"}
          </Link>
          <VaultNote />
          <Out href={`${REPO}/blob/master/docs/ARCHITECTURE.md`}>What each signature covers</Out>
          <Out href={`${REPO}/blob/master/src/PQLockVault.sol`}>Read the contract</Out>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
