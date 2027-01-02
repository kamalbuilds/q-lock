import { ArrowSquareOut, FileLock, LockKey, SealCheck, Vault } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { FeeLine } from "../components/fee-line";
import { SiteFooter, SiteHeader } from "../components/header";
import { KeyCompare } from "../components/key-compare";

export const metadata: Metadata = { title: "How it works", description: "How a Q-Lock is made, checked and opened, and why a stolen wallet cannot open it." };

const STEPS = [
  { icon: FileLock, title: "The dev makes a key file", text: "Coin, amount, date. Then the browser makes a post-quantum key and encrypts it with a passphrase. The lock button stays off until the dev has opened the saved file once." },
  { icon: Vault, title: "The vault takes the tokens", text: "Before the date nobody can move them: not the dev, not us. The contract cannot be upgraded. Its admin sets the fee for new locks and has no way to reach locked tokens." },
  { icon: SealCheck, title: "Anyone can check", text: "Every coin gets a proof page. Your own browser asks X Layer whether the dev's signature is real, and the chain answers, not this site." },
  { icon: LockKey, title: "Only the key file opens it", text: "After the date the dev signs with the key file. The signature names where the tokens go, so nobody can redirect them. Any wallet can send it, even if the first one is lost." },
];

const ASKED: [string, string][] = [
  ["The dev's wallet gets stolen. What happens?", "Nothing, to the locked tokens. The thief has the wallet but not the key file, and the vault does not listen to wallets."],
  ["The dev loses the key file. What happens?", "The tokens stay locked for good. Nobody can reset the key, which is also why nobody can be talked into opening a lock."],
  ["Why not a normal signature?", "A lock can run for years. Quantum computers are expected to break the signatures wallets use today, so a long lock should not depend on one."],
  ["Does a lock make a coin safe?", "It settles one question: this share cannot be sold before this date. The proof page also shows what the same wallet holds outside the lock. Other wallets are not something anyone can see."],
];

export default function How() {
  const out = "link inline-flex min-h-11 items-center gap-1 font-semibold";
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <h1 className="max-w-3xl text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">A lock that the dev&apos;s wallet can&apos;t open</h1>
        <div className="mt-8 grid items-start gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_480px]">
          <ol className="grid gap-7">
            {STEPS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <Icon size={28} weight="fill" className="mt-0.5 shrink-0 text-ice" aria-hidden="true" />
                <div>
                  <h2 className="text-xl leading-7 font-bold">{title}</h2>
                  <p className="mt-1 max-w-xl text-base leading-6 text-ink-2">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <section aria-labelledby="two" className="rounded-panel bg-ice-panel p-4 md:p-6">
            <h2 id="two" className="mb-5 text-xl leading-7 font-bold">
              Two kinds of key
            </h2>
            <KeyCompare />
          </section>
        </div>
        <section aria-labelledby="asked" className="mt-12">
          <h2 id="asked" className="text-xl font-bold md:text-[28px] md:leading-9">
            What people ask
          </h2>
          <dl className="mt-4 grid gap-x-14 md:grid-cols-2">
            {[...ASKED, ["What does it cost?", ""] as [string, string]].map(([q, a]) => (
              <div key={q} className="border-t border-line py-5">
                <dt className="text-base leading-6 font-semibold">{q}</dt>
                <dd className="mt-1 max-w-xl text-base leading-6 text-ink-2">{a || <FeeLine />}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/lock" className="btn btn-primary btn-lg">
            Lock your supply
          </Link>
          <a className={out} href="https://github.com/kamalbuilds/q-lock/blob/master/docs/ARCHITECTURE.md" target="_blank" rel="noopener noreferrer">
            What each signature covers <ArrowSquareOut size={14} aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <a className={out} href="https://github.com/kamalbuilds/q-lock/blob/master/src/PQLockVault.sol" target="_blank" rel="noopener noreferrer">
            Read the contract <ArrowSquareOut size={14} aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
