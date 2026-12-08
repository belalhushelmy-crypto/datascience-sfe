"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const SHOW_DELAY_MS = 300;
const MIN_VISIBLE_MS = 500;
const FADE_MS = 200;

const DEFAULT_LINES = {
  en: [
    "initializing environment...",
    "loading session data...",
    "compiling dashboard...",
    "ready.",
  ],
  ar: [
    "جارٍ تهيئة البيئة...",
    "تحميل بيانات الجلسات...",
    "تجهيز لوحة التحكم...",
    "جاهز.",
  ],
} as const;

/*
 * A tiny external store keeps the persistent loader host in the app layout in
 * sync with the route-level `loading.tsx` fallbacks. Fallbacks mount a
 * `TerminalLoaderSignal`, so the overlay survives their unmount and can honour
 * the minimum display time plus its fade-out.
 */
let activeCount = 0;
let immediateCount = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function startTerminalLoader(options?: { immediate?: boolean }) {
  activeCount += 1;
  if (options?.immediate) immediateCount += 1;
  emit();
}

export function stopTerminalLoader(options?: { immediate?: boolean }) {
  activeCount = Math.max(0, activeCount - 1);
  if (options?.immediate) immediateCount = Math.max(0, immediateCount - 1);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return activeCount > 0;
}

function getImmediateSnapshot() {
  return immediateCount > 0;
}

function getServerSnapshot() {
  return false;
}

/** Mounted by `loading.tsx`; reports the pending navigation to the loader host. */
export function TerminalLoaderSignal() {
  useEffect(() => {
    startTerminalLoader();
    return () => stopTerminalLoader();
  }, []);

  return null;
}

/**
 * Starts the loader on every in-app link click (and back/forward), so fast or
 * prefetched tabs show the same feedback instead of only routes that suspend.
 */
export function TerminalLoaderNavigation() {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const pendingRef = useRef(false);
  const safetyRef = useRef<number | undefined>(undefined);
  const settleRef = useRef<number | undefined>(undefined);

  pathnameRef.current = pathname;

  useEffect(() => {
    const clearTimers = () => {
      if (safetyRef.current) window.clearTimeout(safetyRef.current);
      if (settleRef.current) window.clearTimeout(settleRef.current);
      safetyRef.current = undefined;
      settleRef.current = undefined;
    };

    const begin = () => {
      if (pendingRef.current) return;
      pendingRef.current = true;
      clearTimers();
      startTerminalLoader({ immediate: true });
      safetyRef.current = window.setTimeout(() => {
        if (!pendingRef.current) return;
        pendingRef.current = false;
        stopTerminalLoader({ immediate: true });
      }, 10_000);
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same pathname means an in-page update, not a tab change.
      if (url.pathname === window.location.pathname) return;

      begin();
    };

    const onPopState = () => {
      const current = window.location.pathname.replace(/^\/(en|ar)(?=\/|$)/, "") || "/";
      if (current !== pathnameRef.current) begin();
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);

    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      clearTimers();
      if (pendingRef.current) {
        pendingRef.current = false;
        stopTerminalLoader({ immediate: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingRef.current) return;
    // Back/forward can update the pathname in the same tick that the loader
    // starts. Stop on the next macrotask so React commits the visible loader
    // first; the loader then enforces its own minimum display time.
    if (settleRef.current) window.clearTimeout(settleRef.current);
    settleRef.current = window.setTimeout(() => {
      settleRef.current = undefined;
      if (!pendingRef.current) return;
      pendingRef.current = false;
      if (safetyRef.current) window.clearTimeout(safetyRef.current);
      safetyRef.current = undefined;
      stopTerminalLoader({ immediate: true });
    }, 60);
  }, [pathname]);

  return null;
}

type TerminalLoaderProps = {
  /** Lines typed in sequence, then looped. Defaults to localized status lines. */
  lines?: readonly string[];
  /** Milliseconds between typed characters. */
  speed?: number;
  /** CSS color for the prompt/cursor. Defaults to the theme's terminal accent. */
  accent?: string;
};

type Phase = "hidden" | "visible" | "leaving";

export function TerminalLoader({ lines, speed = 26, accent }: TerminalLoaderProps) {
  const t = useTranslations("common");
  const locale = useLocale();
  const active = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const immediate = useSyncExternalStore(subscribe, getImmediateSnapshot, getServerSnapshot);

  const [phase, setPhase] = useState<Phase>("hidden");
  const [reduced, setReduced] = useState(false);
  const [typed, setTyped] = useState({ line: 0, char: 0 });
  const shownAtRef = useRef(0);

  const isRtl = locale === "ar";
  const linesKey = (lines ?? DEFAULT_LINES[isRtl ? "ar" : "en"]).join("\u0000");
  const linesRef = useRef<readonly string[]>(lines ?? DEFAULT_LINES[isRtl ? "ar" : "en"]);
  linesRef.current = lines ?? DEFAULT_LINES[isRtl ? "ar" : "en"];

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Show only after a short grace period so fast navigations never flash.
  useEffect(() => {
    if (!active) return;

    if (phase === "hidden") {
      const timer = window.setTimeout(() => {
        shownAtRef.current = Date.now();
        setPhase("visible");
      }, immediate ? 0 : SHOW_DELAY_MS);
      return () => window.clearTimeout(timer);
    }

    if (phase === "leaving") {
      shownAtRef.current = Date.now();
      setPhase("visible");
    }
  }, [active, immediate, phase]);

  // Once shown, keep the loader up for the minimum time, then fade it out.
  useEffect(() => {
    if (active || phase === "hidden") return;

    if (phase === "visible") {
      const elapsed = Date.now() - shownAtRef.current;
      const timer = window.setTimeout(
        () => setPhase("leaving"),
        Math.max(0, MIN_VISIBLE_MS - elapsed),
      );
      return () => window.clearTimeout(timer);
    }

    const timer = window.setTimeout(() => setPhase("hidden"), reduced ? 0 : FADE_MS);
    return () => window.clearTimeout(timer);
  }, [active, phase, reduced]);

  // Type the lines one character at a time, then loop. Reduced motion shows
  // the full block instantly instead.
  useEffect(() => {
    if (phase === "hidden") {
      setTyped({ line: 0, char: 0 });
      return;
    }
    if (reduced) return;

    const currentLines = linesRef.current;
    let line = 0;
    let char = 0;
    let cancelled = false;
    let timer: number | undefined;

    const step = () => {
      if (cancelled) return;
      const text = currentLines[line] ?? "";

      if (char < text.length) {
        char += 1;
        setTyped({ line, char });
        timer = window.setTimeout(step, speed);
        return;
      }

      if (line < currentLines.length - 1) {
        timer = window.setTimeout(() => {
          if (cancelled) return;
          line += 1;
          char = 0;
          setTyped({ line, char });
          timer = window.setTimeout(step, speed);
        }, 320);
        return;
      }

      timer = window.setTimeout(() => {
        if (cancelled) return;
        line = 0;
        char = 0;
        setTyped({ line, char });
        timer = window.setTimeout(step, speed);
      }, 900);
    };

    setTyped({ line: 0, char: 0 });
    timer = window.setTimeout(step, speed);

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [phase, reduced, speed, linesKey]);

  if (phase === "hidden") return null;

  const visibleLines = linesRef.current;
  const display = visibleLines
    .map((text, index) => {
      if (reduced) return text;
      if (index < typed.line) return text;
      if (index === typed.line) return text.slice(0, typed.char);
      return null;
    })
    .filter((text): text is string => text !== null);

  const accentStyle = accent ? ({ "--terminal-accent": accent } as CSSProperties) : undefined;

  return (
    <div
      data-terminal-loader=""
      className={cn(
        "fixed inset-0 z-[80] grid place-items-center p-4 transition-opacity duration-200 ease-out starting:opacity-0",
        phase === "visible" ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <div className="absolute inset-0 bg-[color-mix(in_srgb,var(--bg)_78%,transparent)] backdrop-blur-[2px]" />

      <div
        style={accentStyle}
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[var(--line-strong)] bg-[var(--glass)] shadow-[var(--shadow-card)] transition-[opacity,transform] duration-200 ease-out starting:translate-y-1 starting:opacity-0"
      >
        <div
          dir="ltr"
          className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5"
        >
          <span className="size-2 rounded-full bg-[var(--line-strong)]" />
          <span className="size-2 rounded-full bg-[var(--line-strong)]" />
          <span className="size-2 rounded-full bg-[var(--terminal-accent)] opacity-70" />
          <span className="ms-1 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-muted)]">
            sfe@data-science: ~
          </span>
        </div>

        <div
          dir={isRtl ? "rtl" : "ltr"}
          className={cn(
            "min-h-[8.5rem] px-4 py-3.5 text-[12px] leading-6 sm:text-[13px]",
            isRtl ? "font-[family-name:var(--font-arabic)]" : "font-mono",
          )}
        >
          {display.map((text, index) => {
            const isCurrent = index === display.length - 1;

            return (
              <div key={index} className="flex items-baseline gap-2">
                <span dir="ltr" className="shrink-0 text-[var(--ink-muted)]">
                  {">"}
                </span>
                <span
                  className={cn(
                    "min-w-0 break-words",
                    isCurrent
                      ? "text-[color:var(--terminal-accent)]"
                      : "text-[var(--ink-soft)]",
                  )}
                >
                  {text}
                  {isCurrent ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-block h-[1.05em] w-[0.55ch] translate-y-[0.15em] rounded-[1px] bg-[var(--terminal-accent)]",
                        !reduced && "animate-terminal-cursor",
                      )}
                    />
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {t("loading")}
      </div>
    </div>
  );
}
