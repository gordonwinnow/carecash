/** These pages are written in one language whatever the visitor's browser language is, so the page says so (screen readers pick the voice from it). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <div lang="zh-Hant">{children}</div>;
}
