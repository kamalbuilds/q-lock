import { diagnoseAddress } from "../components/address";

// No-JS fallback for the paste form: GET /t?ca=0x... lands on the card, which explains a bad address in words.
export function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("ca") ?? "";
  const d = diagnoseAddress(raw);
  return Response.redirect(new URL(d.ok ? `/t/${d.address}` : raw.trim() ? `/t/${encodeURIComponent(raw.trim())}` : "/", url), 303);
}
