"use client";

import { DownloadSimple, LinkSimple, TelegramLogo, XLogo } from "@phosphor-icons/react";
import { copyText } from "./copy";
import { postUrl, telegramUrl } from "./share";

/** The card people will see, and the four ways to send it. */
export function SharePanel({ text, url, image, file, title }: { text: string; url: string; image: string; file: string; title: string }) {
  return (
    <section aria-labelledby="share" className="p-4 xl:px-6">
      <h2 id="share" className="text-sm font-semibold">
        {title}
      </h2>
      {/* eslint-disable-next-line @next/next/no-img-element -- the real share image, drawn by our own route */}
      <img src={image} alt="The card that shows up when this page is shared" width={1200} height={630} loading="lazy" className="mt-3 aspect-[1200/630] h-auto w-full rounded-control border border-line bg-raised" />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <a className="btn btn-secondary" href={postUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <XLogo size={16} weight="bold" aria-hidden="true" /> Post on X
        </a>
        <a className="btn btn-secondary" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer">
          <TelegramLogo size={16} weight="fill" aria-hidden="true" /> Telegram
        </a>
        <button type="button" className="btn btn-secondary" onClick={() => copyText(url, "Link")}>
          <LinkSimple size={16} aria-hidden="true" /> Copy link
        </button>
        <a className="btn btn-secondary" href={image} download={file}>
          <DownloadSimple size={16} aria-hidden="true" /> Save image
        </a>
      </div>
    </section>
  );
}
