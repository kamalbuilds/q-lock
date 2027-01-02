/** "2 Apr 2027, 08:23 UTC": built from parts, so no browser words the joint its own way. */
export function fmtWhen(sec: number, timeZone = "UTC"): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone, timeZoneName: "short" })
      .formatToParts(sec * 1000)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.timeZoneName}`;
}

/** The same moment on the visitor's own clock, null when that clock reads the same as UTC. */
export function localWhen(sec: number, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string | null {
  const here = fmtWhen(sec, timeZone);
  const clock = (s: string) => s.slice(0, s.lastIndexOf(" "));
  return clock(here) === clock(fmtWhen(sec)) ? null : here;
}

const stamp = (sec: number) => new Date(sec * 1000).toISOString().replace(/[-:]|\.\d{3}/g, "");
// a token picks its own symbol, so nothing in it may start a new calendar line
const escape = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
/** RFC 5545 lines stop at 75 bytes and carry on after a space. */
function fold(line: string): string {
  let out = "";
  let bytes = 0;
  for (const c of line) {
    const n = new TextEncoder().encode(c).length;
    if (bytes + n > 75) {
      out += "\r\n ";
      bytes = 1;
    }
    out += c;
    bytes += n;
  }
  return out;
}

/** A calendar file with one event at the moment a lock opens. Times are UTC. */
export function icsText(e: { uid: string; at: number; made: number; title: string; url: string; note: string }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Q-Lock//Lock dates//EN", "BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp(e.made)}`, `DTSTART:${stamp(e.at)}`, `SUMMARY:${escape(e.title)}`, `DESCRIPTION:${escape(`${e.note}\n${e.url}`)}`, `URL:${e.url}`, "END:VEVENT", "END:VCALENDAR"];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
