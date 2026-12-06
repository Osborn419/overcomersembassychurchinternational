import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";

/**
 * Root not-found page.
 *
 * This sits at the root of the app router, above the (site) group, so it is
 * used for every unmatched URL — public, portal, and admin alike. It therefore
 * cannot assume the site header or the area shell is present, and it renders
 * its own `main` landmark so the root skip link still resolves.
 */
export default function NotFound() {
  return (
    <main
      id="main"
      className="flex min-h-svh flex-col items-center justify-center bg-canvas px-6 py-20 text-center"
    >
      <LogoMark size={48} className="text-fg" />
      <p className="eyebrow mt-8">Page not found</p>
      <h1 className="mt-3 font-display text-3xl text-fg sm:text-4xl">
        We could not find that page
      </h1>
      <p className="mt-4 max-w-md text-[14.5px] leading-relaxed text-muted">
        The address may have changed, or the link that brought you here may be
        out of date. You are welcome to start again from the home page.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link href="/" className="btn btn-primary">
          Go to the home page
        </Link>
        <Link href="/contact" className="btn btn-outline">
          Contact the church
        </Link>
      </div>
    </main>
  );
}
