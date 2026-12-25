"use client";
import { useRouter } from "next/navigation";
import { LANGS, type Lang } from "@/lib/i18n";
import { useLang } from "./i18n";

// Its own file so pages that only need the language switch (the landing page) don't load the sign-in library

export function setCookie(k: string, v: string) {
  document.cookie = `${k}=${encodeURIComponent(v)}; path=/; max-age=31536000; samesite=lax`;
}

export function LanguagePicker({ compact }: { compact?: boolean }) {
  const lang = useLang();
  const router = useRouter();
  const choose = (l: Lang) => {
    setCookie("lang", l);
    document.documentElement.lang = l;
    router.refresh();
  };
  if (compact)
    return (
      <select
        value={lang}
        onChange={(e) => choose(e.target.value as Lang)}
        className="rounded-full bg-sunk px-4 py-2 text-base font-semibold outline-none"
        aria-label="Language"
      >
        {LANGS.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    );
  return (
    <div className="grid grid-cols-2 gap-2">
      {LANGS.map((l) => (
        <button key={l.code} type="button" className="chip" aria-pressed={lang === l.code} onClick={() => choose(l.code)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
