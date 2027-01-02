import type { KeyCopy } from "./wizard-done";

/** The key file as a phone may hand it over. Browsers share text files and refuse JSON, some of them only after saying they can. It opens like the file that was saved. */
export const sharedFile = (f: KeyCopy) => new File([f.text], `${f.name.replace(/\.json$/, "")}.txt`, { type: "text/plain" });

/** Hands the copy to the share sheet. closed: the person changed their mind. refused: nothing left this device, and they have to be told. */
export const sendCopy = (f: KeyCopy, share: (d: { files: File[] }) => Promise<void>): Promise<"sent" | "closed" | "refused"> =>
  share({ files: [sharedFile(f)] }).then(
    () => "sent",
    (e: unknown) => ((e as { name?: string } | null)?.name === "AbortError" ? "closed" : "refused"),
  );
