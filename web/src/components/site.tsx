import Link from "next/link";
import { REPO } from "@/lib/site";
import { Mark } from "./ui";

/** Top and bottom of the public pages. */
export function SiteHeader({ hiring = false }: { hiring?: boolean }) {
  return (
    <header className="site-head mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-5">
      <Link href="/" className="flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
      <nav aria-label="Main" className="flex items-center gap-1">
        {!hiring&&<><Link href="/#openings" className="btn btn-quiet hidden md:inline-flex">Find jobs</Link><Link href="/#how" className="btn btn-quiet hidden lg:inline-flex">How it works</Link></>}
        {hiring ? <Link href="/" className="btn btn-quiet px-2.5 sm:px-4">Find jobs</Link> : <Link href="/employers" className="btn btn-quiet px-2.5 sm:px-4">For employers</Link>}
        <Link href={hiring ? "/auth/sign-in?next=/hire" : "/auth/sign-in"} className="btn btn-quiet px-2.5 sm:px-4">Sign in</Link>
        <Link href={hiring ? "/hire" : "/auth/sign-up"} prefetch={false} className="btn btn-main ml-2 hidden sm:inline-flex">{hiring ? "Post a job" : "Create account"}</Link>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-8 gap-y-2 px-5 py-8 text-stone">
        <p>Names and icons of companies on outside job boards belong to them. They are not connected to Ascend.</p>
        <p className="flex flex-wrap gap-x-6 gap-y-1"><Link className="link" href="/employers">For employers</Link><Link className="link" href="/privacy">Privacy</Link><a className="link" href={REPO}>Source code</a></p>
      </div>
    </footer>
  );
}
