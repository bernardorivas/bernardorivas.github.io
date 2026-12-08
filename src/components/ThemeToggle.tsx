"use client";
import { useCallback, useEffect, useState } from "react";
import { MoonIcon, SunIcon } from "@/components/icons";

function systemTheme(): "dark" | "light" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function currentTheme(): "dark" | "light" {
  const t = document.documentElement.getAttribute("data-theme");
  return t === "dark" || t === "light" ? t : systemTheme();
}
function applyMeta(theme: "dark" | "light") {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#14171c" : "#faf9f5");
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light" | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe hydration: state must start at the server-rendered default and sync to browser state after mount
    setTheme(currentTheme());
    applyMeta(currentTheme());
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (!document.documentElement.getAttribute("data-theme")) {
        setTheme(systemTheme()); applyMeta(systemTheme());
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const toggle = useCallback(() => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    if (next === systemTheme()) {
      // Choosing the theme the system already uses hands control back to the
      // system: nothing is stored, and later system changes apply again.
      document.documentElement.removeAttribute("data-theme");
      try { localStorage.removeItem("br-theme"); } catch {}
    } else {
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("br-theme", next); } catch {}
    }
    setTheme(next); applyMeta(next);
  }, []);
  const dark = theme === "dark";
  // The label names what a click does, so the button carries no pressed state:
  // "Use light theme" announced as pressed would contradict itself.
  const label = dark ? "Use light theme" : "Use dark theme";
  return (
    <button
      type="button"
      className="theme-toggle"
      data-theme-toggle
      aria-label={label}
      title={label}
      onClick={toggle}
      // Invisible until the browser's theme is known: before that the label
      // could be wrong, and without JavaScript the button cannot work. The
      // space stays reserved, so the nav does not shift when it appears.
      style={theme === null ? { visibility: "hidden" } : undefined}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
