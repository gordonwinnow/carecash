import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { SiteFooter, SiteHeader } from "../../landing";
import { RelatedArticles } from "../related";
import { ShareArticle } from "../share";
import { AppPreview } from "../app-preview";

const A = {
  slug: "salary-disputes-cash-pay-records",
  title: "薪資糾紛怎麼避免：1955 申訴常見原因，與現金發薪怎麼留紀錄",
  description:
    "家裡請看護、幫傭，最容易走到申訴的往往是薪水。整理 1955 申訴常見的五種原因、一套固定日期加明細的發薪方式，以及現金發薪怎麼留下雙方都認的紀錄。",
  published: "2026-12-16",
};

export const metadata: Metadata = {
  title: `${A.title}｜CareCash 家用金`,
  description: A.description,
  alternates: { canonical: `/guide/${A.slug}` },
  openGraph: { title: A.title, description: A.description, type: "article", locale: "zh_TW", publishedTime: A.published, images: [{ url: "/icon-1024.png" }] },
};

const H2 = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <h2 id={id} className="mt-12 scroll-mt-6 text-2xl font-extrabold">{children}</h2>
);
const P = ({ children }: { children: React.ReactNode }) => <p className="mt-4 text-lg leading-8">{children}</p>;
const A_ = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="font-bold text-accent-ink underline underline-offset-4">{children}</Link>
);

const CAUSES = [
  ["少給、晚給，或日期不固定", "這個月 5 號、下個月 12 號，金額也沒說清楚怎麼算。時間一久，雙方記憶不同，就變成「我明明給了」對「我沒有拿到」。"],
  ["扣錢的理由說不清楚", "健保自付額、借支、加班費，有沒有扣、扣多少，口頭講過就算了，沒有寫下來。"],
  ["休息日出勤沒有算", "休息日請她幫忙，卻沒有依約定給工資或補休，也沒有紀錄。"],
  ["現金發薪，沒有任何紀錄", "多數家庭用現金發薪。當面給完就結束，沒有簽收、沒有明細，出事時誰都拿不出證據。"],
  ["把家用金和薪水混在一起", "家用金對不上，就從薪水扣；或者薪水先「幫她保管」。這兩種做法都很容易變成申訴。"],
];

const STEPS = [
  ["固定一天發薪", "每個月同一天，例如 5 號。遇到假日提前一天。固定下來，雙方都不用猜。"],
  ["每次都有一張明細", "本薪、休息日出勤工資、其他給付，扣了什麼（例如依規定由她負擔的健保自付額）、實領多少，一項一項列出來。給她一份，你自己留一份。"],
  ["中文加她的母語", "明細用中文和她看得懂的語言（例如印尼文）並列，她才真的知道每一項是什麼。"],
  ["現金：當面點清，請她簽收", "兩個人一起點一次金額，請她在明細上簽名，或在 App 上簽名確認。"],
  ["轉帳：留下轉帳紀錄", "轉帳成功的畫面截圖存起來，並在明細上註明轉帳日期。"],
  ["家用金另外算", "家用金是家裡的錢，薪水是她的錢。家用金對不上就一起對帳、找原因，不從薪水扣。"],
];

const FAQ = [
  {
    q: "家庭看護、家庭幫傭的薪水最低是多少？",
    a: "目前規定新聘、續聘的外籍家庭看護工與家庭幫傭，每月薪資不得低於新台幣 2 萬元，加班、休息日出勤的工資另計。金額與規定以勞動部最新公告、你們的勞動契約為準。",
  },
  {
    q: "可以先幫她保管薪水，等她回國再一起給嗎？",
    a: "不建議，也可能違反規定。薪水應該按時全額交給她本人；她想存錢，可以由她自己開戶或使用匯款服務。替她保管薪水、證件，都是常見的申訴原因。",
  },
  {
    q: "家用金對不上，可以從薪水扣嗎？",
    a: "不可以這樣做。家用金和薪水是兩回事。對不上時，先一起看收據和紀錄，找出原因；需要調整的是家用金的給法和記帳方式，而不是扣她的薪水。",
  },
  {
    q: "現金發薪，一定要簽收嗎？",
    a: "法律上沒有規定非簽名不可，但簽收對雙方都是保護：你證明有給，她證明拿到的金額。紙本明細簽名，或用 App 讓她簽名確認都可以，重點是每個月都有。",
  },
  {
    q: "對薪資有疑問，可以問誰？",
    a: "可以先問你的仲介，或撥勞動部 1955 專線。1955 免費、24 小時，有中文與多種外語服務，雇主和移工都可以打。",
  },
];

export default function ArticlePage() {
  const url = `${SITE_URL}/guide/${A.slug}`;
  return (
    <div className="min-h-dvh bg-bg">
      <SiteHeader />
      <main className="mx-auto max-w-2xl px-4 pb-12 pt-4">
        <nav className="text-sm text-muted">
          <Link href="/guide" className="underline-offset-4 hover:underline">家用金指南</Link>
        </nav>
        <article>
          <h1 className="mt-3 text-3xl font-extrabold leading-tight sm:text-4xl">{A.title}</h1>
          <p className="mt-3 text-sm text-muted">發布於 {A.published}・約 6 分鐘閱讀</p>

          <P>
            很多雇主以為，跟看護、幫傭最容易吵的是菜錢。菜錢確實常吵，但真正會走到申訴的，往往是<strong>薪水</strong>。依勞動部 1955 專線的公開統計整理，每年有約 20 萬通來電；在申訴案件中，薪資相關的問題約占一到兩成，而家庭看護工歷年來一直是來電最多的族群之一。
          </P>
          <P>
            大部分糾紛不是因為誰想占誰便宜，而是<strong>沒有留下紀錄</strong>：現金當面給完就結束，扣了什麼只用嘴巴講，幾個月後雙方記得的不一樣。下面整理最常見的五種原因，以及一套簡單的發薪方式，讓雙方都有紀錄可以對。
          </P>

          <H2 id="causes">薪資糾紛最常見的五種原因</H2>
          <div className="mt-4 space-y-3">
            {CAUSES.map(([t, d]) => (
              <div key={t} className="card">
                <p className="text-lg font-bold">{t}</p>
                <p className="mt-2 text-[17px] leading-7 text-muted">{d}</p>
              </div>
            ))}
          </div>

          <H2 id="how">一套不容易吵的發薪方式</H2>
          <P>不管你用現金還是轉帳，照這六點做，每個月都會留下雙方都認的紀錄：</P>
          <div className="mt-4 space-y-3">
            {STEPS.map(([t, d]) => (
              <div key={t} className="card">
                <p className="text-lg font-bold">{t}</p>
                <p className="mt-2 text-[17px] leading-7 text-muted">{d}</p>
              </div>
            ))}
          </div>

          <P>
            家用金和薪水分開管理的做法，請看{" "}
            <A_ href="/guide/caregiver-food-and-household-cash-per-month">外籍看護伙食費、家用金一個月多少？三種錢分清楚</A_>。
          </P>

          <H2 id="cash">現金發薪，特別要注意</H2>
          <P>
            多數家庭用現金發薪，最大的風險就是<strong>沒有證據</strong>。現金當面點清以後，請她在明細上簽名，你保留一份。如果之後有疑問，雙方拿出同一張簽過名的明細，就知道當時給了多少、扣了什麼。
          </P>
          <P>
            另外，請不要在她剛發薪時順便「收回」借支或家用金的差額，除非事先在明細上寫清楚、她也同意。發薪和家用金對帳，分開兩個時間做，比較不容易誤會。
          </P>

          <H2 id="talk">怎麼開口談，比較不尷尬</H2>
          <P>
            第一次發薪時，花五分鐘一起看明細，一項一項講清楚；之後每個月照同樣的方式。語言不通的話，可以參考{" "}
            <A_ href="/guide/talking-about-money-with-caregiver">跟看護談錢不尷尬：10 句中印對照常用句</A_>。
          </P>

          <H2 id="faq">常見問題</H2>
          <div className="mt-4 space-y-3">
            {FAQ.map((f) => (
              <div key={f.q} className="card">
                <p className="text-lg font-bold">{f.q}</p>
                <p className="mt-2 text-[17px] leading-7 text-muted">{f.a}</p>
              </div>
            ))}
          </div>

          <AppPreview variant="salary" />

          <div className="card mt-12 p-6 text-center">
            <p className="text-2xl font-extrabold">現金發薪，也有簽收紀錄</p>
            <p className="mt-3 text-lg text-muted">
              CareCash 家用金：每次發薪記下現金或轉帳，她按「我收到了」，或在手機上簽名確認；家用金也是雙方確認、收據拍照，一本帳兩邊都看得到。
            </p>
            <div className="mx-auto mt-5 max-w-xs">
              <Link href="/sign-in?mode=signup&ref=guide-salary" className="btn-primary">免費開始使用</Link>
            </div>
            <Link href="/sign-in#demo" className="mt-3 inline-block text-base font-semibold text-accent-ink underline underline-offset-4">先不註冊，試用範例家庭</Link>
          </div>

          <ShareArticle url={`${SITE_URL}/guide/${A.slug}?ref=share`} title={A.title} />

          <RelatedArticles current={A.slug} />

          <p className="mt-10 text-sm text-muted">
            本文為一般性的建議，不構成法律意見；薪資、工時、休息日與扣款的規定，請以勞動契約、勞動部最新公告及您的仲介說明為準，不確定時可撥 1955 專線詢問。
          </p>
        </article>
      </main>
      <SiteFooter />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([
            {
              "@context": "https://schema.org",
              "@type": "Article",
              headline: A.title,
              description: A.description,
              datePublished: A.published,
              dateModified: A.published,
              inLanguage: "zh-TW",
              mainEntityOfPage: url,
              publisher: { "@type": "Organization", name: "CareCash 家用金", logo: { "@type": "ImageObject", url: `${SITE_URL}/icon-512.png` } },
            },
            {
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
            },
          ]),
        }}
      />
    </div>
  );
}
