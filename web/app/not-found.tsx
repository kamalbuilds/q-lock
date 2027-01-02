import Link from "next/link";
import { SiteFooter, SiteHeader } from "./components/header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="wrap py-16">
        <h1 className="text-[32px] leading-10 font-extrabold tracking-[-0.02em]">Nothing at this address</h1>
        <p className="mt-2 max-w-lg text-ink-2">Search a coin above, or go back to the live locks.</p>
        <Link href="/" className="btn btn-primary mt-6">
          See live locks
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
