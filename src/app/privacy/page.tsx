export const metadata = { title: "Privacy · CareCash" };

/** Plain privacy policy, linked from the Google and LINE sign-in consent screens. */
export default function Privacy() {
  return (
    <main lang="en" className="mx-auto max-w-2xl space-y-5 px-5 py-10 text-lg leading-relaxed">
      <h1 className="text-3xl font-extrabold">CareCash Privacy Policy <span lang="zh-Hant">隱私權政策</span></h1>
      <p className="text-muted">Last updated 25 December 2026</p>

      <h2 className="text-xl font-bold">What we store</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Your name, and the email or phone number you sign in with. From Google, Apple or LINE we only receive your name, email and profile picture.</li>
        <li>What you enter: families, members, cash given and received, expenses, receipt photos, and salary or healthcare records.</li>
        <li>A sign-in cookie, plus your language and color choices.</li>
      </ul>

      <h2 className="text-xl font-bold">Who can see it</h2>
      <p>
        Only members of your own family in CareCash. Everyone in your family sees all of its household cash and expenses, with their history. Salary, healthcare and other
        records are visible to employers only, unless an employer shares a record with the caretaker. We do not sell or share
        your data, and we show no ads.
      </p>

      <h2 className="text-xl font-bold">Where it is kept</h2>
      <p>On a server run by Fly.io in Tokyo, Japan, with a backup copy at Tigris (a storage service offered through Fly.io) that keeps the last 7 days of changes. Deleted data is gone from the backup within 8 days. Demo (guest) data is deleted automatically after 3 days.</p>

      <h2 className="text-xl font-bold">Deleting your data</h2>
      <p>Ask the family employer to remove you, or contact us to delete your account and everything in it.</p>

      <hr className="border-line" />
      <p lang="zh-Hant">
        我們只儲存你登入用的名字、電子郵件或電話，以及你輸入的家庭、家用金、花費、收據照片和薪資醫療紀錄。資料只有同一個家庭的成員看得到；家用金和花費，同一個家庭的成員都看得到，包括修改紀錄；薪資與醫療紀錄預設只有雇主看得到。我們不販售、不分享資料，也沒有廣告。資料存放在 Fly.io 日本東京的伺服器，並備份在 Tigris（透過 Fly.io 提供的儲存服務），備份保留最近 7 天的變更；刪除的資料最多 8 天後也會從備份中消失。試用資料 3 天後自動刪除。如需刪除帳號，請聯絡我們。
      </p>
    </main>
  );
}
