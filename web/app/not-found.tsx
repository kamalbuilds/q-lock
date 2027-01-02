import Link from "next/link";
import { SiteFooter, SiteHeader } from "./components/header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="gut py-16 text-center">
        <h1 className="text-2xl font-bold">Nothing at this address</h1>
        <p className="mx-auto mt-2 max-w-lg text-ink-2">Search a coin above, or go back to the live locks.</p>
        <Link href="/" className="btn btn-primary mt-6">
          See live locks
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
