/**
 * Above each article's sign-up card: what the app actually looks like, so "both sides confirm" or "signed as received"
 * is clear at a glance. `salary` shows the three steps of a signed salary; the default shows both sides of household cash.
 */
export function AppPreview({ variant = "cash" }: { variant?: "cash" | "salary" }) {
  if (variant === "salary") {
    const steps = [
      { src: "/screens/sign-1-pending.jpg", cap: "1. 雇主記下薪資（現金或轉帳），看護手機上出現待確認" },
      { src: "/screens/sign-2-signing.jpg", cap: "2. 看護用手指簽名，確認收到（也可以設定成按一下就好）" },
      { src: "/screens/sign-3-signed.jpg", cap: "3. 雇主這邊顯示「已簽收」和簽名，之後隨時查得到" },
    ];
    return (
      <section className="mt-12">
        <h2 className="text-2xl font-extrabold">在 App 裡，簽收長這樣</h2>
        <div className="mt-4 grid gap-5 sm:grid-cols-3 sm:gap-3">
          {steps.map((s) => (
            <figure key={s.src} className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.src} alt={s.cap} loading="lazy" className="w-full rounded-2xl bg-card [box-shadow:var(--shadow)]" />
              <figcaption className="text-base leading-6 text-muted sm:text-sm">{s.cap}</figcaption>
            </figure>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-extrabold">在 App 裡長這樣</h2>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/app-screens.jpg"
        alt="雇主的畫面（中文，餘額與每筆支出）和看護的畫面（印尼文，記帳與確認收到）"
        width={1200}
        height={1240}
        loading="lazy"
        className="mt-4 w-full rounded-3xl"
      />
    </section>
  );
}
