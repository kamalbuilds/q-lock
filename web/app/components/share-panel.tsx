"use client";

import { DownloadSimple, LinkSimple, TelegramLogo, XLogo } from "@phosphor-icons/react";
import { copyText } from "./copy";
import { postUrl, telegramUrl } from "./share";

/** The card people will see, and the four ways to send it. */
export function SharePanel({ text, url, image, file, title, lead }: { text: string; url: string; image: string; file: string; title: string; lead: boolean }) {
  return (
    <section aria-labelledby="share" className="panel p-4 md:p-6">
      <h2 id="share" className="text-base font-bold">
        {title}
      </h2>
      {/* eslint-disable-next-line @next/next/no-img-element -- the real share image, drawn by our own route */}
      <img src={image} alt="The card that shows up when this page is shared" width={1200} height={630} loading="lazy" className="mt-3 aspect-[1200/630] h-auto w-full rounded-control border border-line bg-raised" />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <a className={`btn btn-sm ${lead ? "btn-primary" : "btn-secondary"}`} href={postUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <XLogo size={18} weight="bold" aria-hidden="true" /> Post on X
        </a>
        <a className="btn btn-secondary btn-sm" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <TelegramLogo size={18} weight="fill" aria-hidden="true" /> Telegram
        </a>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyText(url, "Link")}>
          <LinkSimple size={18} aria-hidden="true" /> Copy link
        </button>
        <a className="btn btn-secondary btn-sm" href={image} download={file}>
          <DownloadSimple size={18} aria-hidden="true" /> Save image
        </a>
      </div>
    </section>
  );
}
