"use client";

import { ArrowSquareOut, Copy, DownloadSimple, TelegramLogo, XLogo } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { PERMANENT } from "@/lib/vault/config";
import { txUrl } from "../components/address";
import { copyText } from "../components/copy";
import { fmtDate } from "../components/format";
import { isoOf } from "../components/proof";
import { postUrl, telegramUrl } from "../components/share";
import { downloadText } from "./wallet";

/** The key file as this page holds it. pasted: it came in as text, so there is no file name to remind anyone of. */
export type KeyCopy = { name: string; text: string; pasted?: boolean };

/** A finished lock. Everything the result shows is fixed here, so a wallet switch or a new draft cannot rename it. tax is set when the token kept a part of the transfer. */
export type Done = { id: bigint; tx: string; unlockTime: bigint; headline: string; what: string; proofPath: string; text: string; tax: string | null };

export const SaveAgain = ({ file }: { file: KeyCopy }) => (
  <div className="mt-4 flex flex-wrap gap-2">
    <button type="button" className="btn btn-secondary" onClick={() => downloadText(file.name, file.text)}>
      <DownloadSimple size={16} aria-hidden="true" /> Save the file again
    </button>
    <button type="button" className="btn btn-secondary" onClick={() => copyText(file.text, "Key file text")}>
      <Copy size={16} aria-hidden="true" /> Copy as text
    </button>
  </div>
);

export function Locked({ done, file }: { done: Done; file: KeyCopy | null }) {
  const { headline, what, proofPath, text } = done;
  // the lock's own page, so the card people see is the one shown here
  const url = `${window.location.origin}/lock/${done.id}`;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_368px]">
      <div className="min-w-0">
        <h1 ref={title} tabIndex={-1} className="text-[28px] leading-8 font-bold tracking-[-0.02em] break-words text-ice focus:outline-none md:text-[40px] md:leading-11">
          {headline}
        </h1>
        <p className="mt-1 mb-5 text-base leading-6 text-ink-2">
          {what}, {done.unlockTime === PERMANENT ? "for good" : `until ${fmtDate(isoOf(done.unlockTime))}`}.
        </p>
        {done.tax && <p className="-mt-3 mb-5 text-warn">{done.tax}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element -- the real share image, drawn by our own route */}
        <img src={`/lock/${done.id}/opengraph-image`} alt="The card that shows up when you share this lock" width={1200} height={630} className="aspect-[1200/630] h-auto w-full rounded-panel bg-panel ring-1 ring-line" />
      </div>
      <div>
        <a className="btn btn-primary btn-lg w-full" href={postUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <XLogo size={18} weight="bold" aria-hidden="true" /> Post on X
        </a>
        <div className="mt-4 text-ink-2">
          {done.unlockTime === PERMANENT ? (
            <p>
              <strong className="text-ink">This lock is permanent.</strong> No key opens lock {done.id.toString()}, so there is nothing to keep.
            </p>
          ) : (
            <>
              <p>
                <strong className="text-ink">
                  Keep {file && !file.pasted ? <span className="font-mono text-xs break-all">{file.name}</span> : "your key file"} and its passphrase.
                </strong>{" "}
                They are the only way to open lock {done.id.toString()}, and there is no recovery. When the date comes, release it from{" "}
                <Link className="link" href="/locks">
                  My locks
                </Link>
                .
              </p>
              {file && <SaveAgain file={file} />}
            </>
          )}
        </div>
        <div className="mt-6 grid gap-2 border-t border-line pt-6">
          <a className="btn btn-secondary" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer">
            <TelegramLogo size={18} weight="fill" aria-hidden="true" /> Telegram
          </a>
          <Link className="btn btn-secondary" href={proofPath}>
            Public proof
          </Link>
          <a className="btn btn-secondary" href={txUrl(done.tx)} target="_blank" rel="noopener noreferrer">
            Transaction <ArrowSquareOut size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
