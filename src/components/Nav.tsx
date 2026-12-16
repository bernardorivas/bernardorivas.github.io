"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { navCurrent } from "@/lib/nav";
import { profile } from "@/data/profile";
import { publicNavItems } from "@/data/routes";
import ThemeToggle from "@/components/ThemeToggle";

const LINKS = [
  ...publicNavItems,
  { label: "CV", href: profile.cvHref },
];

export default function Nav() {
  const pathname = usePathname();
  return (
    <header className="site-nav">
      <div className="wrap">
        <Link className="brand" href="/" aria-current={pathname === "/" ? "page" : undefined}>Bernardo Rivas</Link>
        <nav className="nav-links" aria-label="Primary">
          {LINKS.map(({ href, label }) => {
            // Vite handles Studio's entire document. Skip Next.js prefetch and client routing.
            if (href === "/dsgrn" || href.endsWith(".pdf")) {
              return <a key={href} href={href === "/dsgrn" ? "/dsgrn/" : href}>{label}</a>;
            }
            return <Link key={href} href={href} aria-current={navCurrent(pathname, href) ? "page" : undefined}>{label}</Link>;
          })}
        </nav>
        <ThemeToggle />
      </div>
    </header>
  );
}
