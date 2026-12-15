import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { SiteFooter, SiteHeader } from "../../landing";
import { RelatedArticles } from "../related";
import { ShareArticle } from "../share";
import { AppPreview } from "../app-preview";

const A = {
  slug: "helper-first-week-household-cash",
  title: "有小孩後請幫傭：第一週，家用金、採買和規矩怎麼一開始就講好",
  description:
    "有了小孩請幫傭或阿姨，第一週最容易卡在錢：家用金怎麼給、尿布奶粉誰買、收據要不要、她先墊錢怎麼辦。整理三種給法、第一週每天做什麼，與雙薪家庭常見問題。",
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

const MODELS = [
  ["一筆錢（定額或月給）", "先給一筆固定金額，例如一週 3,000 元，快用完再補。適合她要常常幫忙買菜、買小孩用品的家庭。"],
  ["單次給", "每次要買東西才給現金，回來找零和收據一起交回。適合採買不多、你常在家的家庭。"],
  ["雇主自己買", "主要由你們網購或自己買，她只負責收貨、整理。適合已經習慣網購尿布奶粉的家庭。"],
];

const DAYS = [
  ["來之前", "列一張採買清單：常買的菜、尿布的品牌和尺寸、奶粉的品牌和段數、小孩不能吃的東西。拍照存在手機裡，到時候直接給她看。"],
  ["第 1 天", "介紹家裡、小孩的作息。用你選的方式交第一筆家用金，兩個人一起點清，講清楚「這是買家裡東西的錢，不是薪水」，買東西請拿收據。"],
  ["第 2～3 天", "帶她走一次常去的超市、藥局和市場，告訴她哪些東西在哪裡買、大概多少錢。"],
  ["第 4～5 天", "讓她自己去採買一次。回來後不用逐張檢查，看一下收據和剩下的錢對不對就好。"],
  ["第 7 天", "花五分鐘一起看這一週的帳：花了多少、哪些東西比想像中貴、家用金要不要調整。之後每週固定一天這樣做。"],
];

const FAQ = [
  {
    q: "尿布、奶粉一次買大包裝，錢不夠怎麼辦？",
    a: "大包裝通常比較划算，但一次就會用掉大半家用金。可以約定：大包裝由你們網購或另外給錢，家用金只負責日常的菜和小東西。這樣家用金不會一下子見底，她也不用先墊錢。",
  },
  {
    q: "可以請她先墊錢，之後再還嗎？",
    a: "最好不要讓這變成習慣。她的薪水不多，先墊錢對她是負擔，也容易忘記還。錢快用完時，請她直接告訴你，先補家用金就好。",
  },
  {
    q: "夫妻兩個人都會給她錢，怎麼不亂？",
    a: "約定一個人負責補家用金，或兩個人都給但都記下來。重點是同一本帳，誰給了多少、她花了多少，兩個人都看得到，才不會各說各話。",
  },
  {
    q: "小孩的東西和她自己的東西怎麼分？",
    a: "家用金用在家裡和小孩的生活所需；她自己的日用品、零食由她自己出，或依契約另外約定伙食費。第一週就講清楚，之後比較不會有誤會。",
  },
  {
    q: "我們請的是本地的阿姨或保母，也適用嗎？",
    a: "適用。不論是外籍家庭幫傭，還是本地的阿姨、保母，只要她會用家裡的錢買菜、買小孩用品，這套第一週的做法都一樣有用。",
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
            有了小孩之後請幫傭，大家最擔心的通常是小孩照顧得好不好。真的開始以後才發現，常卡住的反而是<strong>錢</strong>：一週給多少？尿布奶粉誰買？收據要不要？她先墊了錢怎麼辦？
          </P>
          <P>
            第一週是最好的時機。習慣還沒養成，這時候講清楚，比之後再改容易很多。下面整理<strong>家用金的三種給法、第一週每天做什麼</strong>，以及雙薪家庭最常遇到的問題。不論是外籍家庭幫傭，還是本地的阿姨、保母，都可以用。
          </P>

          <H2 id="models">先決定：家用金用哪一種給法</H2>
          <P>大部分家庭用的是下面三種之一，先選一種，第一天就照這個方式開始：</P>
          <div className="mt-4 space-y-3">
            {MODELS.map(([t, d]) => (
              <div key={t} className="card">
                <p className="text-lg font-bold">{t}</p>
                <p className="mt-2 text-[17px] leading-7 text-muted">{d}</p>
              </div>
            ))}
          </div>

          <P>
            三種給法的比較和記帳方法，請看{" "}
            <A_ href="/guide/how-employers-give-grocery-money">家庭移工買菜怎麼給錢？常見方式比較</A_>。
          </P>

          <H2 id="week">第一週，每天做什麼</H2>
          <div className="mt-4 space-y-3">
            {DAYS.map(([t, d]) => (
              <div key={t} className="card">
                <p className="text-lg font-bold">{t}</p>
                <p className="mt-2 text-[17px] leading-7 text-muted">{d}</p>
              </div>
            ))}
          </div>

          <H2 id="rules">跟小孩有關的規矩，第一週就講</H2>
          <ul className="mt-3 list-disc space-y-2 pl-6 text-lg leading-8">
            <li><strong>奶粉、尿布不要自己換牌子：</strong>品牌、段數、尺寸固定，要換先問你。</li>
            <li><strong>過敏和不能吃的東西：</strong>寫下來貼在冰箱，買東西時才不會買錯。</li>
            <li><strong>零食和飲料：</strong>小孩可以吃什麼、一天多少，講清楚，也避免用家用金買太多零食。</li>
            <li><strong>拍照和手機：</strong>可不可以拍小孩、照片能不能傳給別人，事先約定。</li>
          </ul>
          <P>
            工作內容和休息時間，依勞動契約與相關規定；有疑問可以問仲介，或撥 1955 專線。
          </P>

          <H2 id="talk">語言不通，也講得清楚</H2>
          <P>
            給錢、拿收據、錢快用完要說，這幾句最重要。可以參考{" "}
            <A_ href="/guide/talking-about-money-with-caregiver">跟看護談錢不尷尬：10 句中印對照常用句</A_>，用她的語言說一次，比比手畫腳清楚很多。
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

          <AppPreview />

          <div className="card mt-12 p-6 text-center">
            <p className="text-2xl font-extrabold">她記帳，你有空看一眼就好</p>
            <p className="mt-3 text-lg text-muted">
              CareCash 家用金：交錢雙方確認，她拍收據記帳、用自己的語言操作；夫妻兩個人看同一本帳，誰給了多少一目了然。
            </p>
            <div className="mx-auto mt-5 max-w-xs">
              <Link href="/sign-in?mode=signup&ref=guide-helper-week" className="btn-primary">免費開始使用</Link>
            </div>
            <Link href="/sign-in#demo" className="mt-3 inline-block text-base font-semibold text-accent-ink underline underline-offset-4">先不註冊，試用範例家庭</Link>
          </div>

          <ShareArticle url={`${SITE_URL}/guide/${A.slug}?ref=share`} title={A.title} />

          <RelatedArticles current={A.slug} />

          <p className="mt-10 text-sm text-muted">
            本文為一般性的生活建議，不構成法律意見；聘僱資格、工作內容、休息與薪資的規定，請以勞動契約、勞動部規定及您的仲介說明為準，不確定時可撥 1955 專線詢問。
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
