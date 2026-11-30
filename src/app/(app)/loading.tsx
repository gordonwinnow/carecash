/** Shown at once on any tap whose page is not already on the phone, while the server renders it. */
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4 pt-2" aria-busy="true">
      <div className="h-8 w-40 rounded-xl bg-sunk" />
      <div className="card h-28" />
      <div className="card space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-[14px] bg-sunk" />
            <div className="h-4 flex-1 rounded bg-sunk" />
            <div className="h-4 w-16 rounded bg-sunk" />
          </div>
        ))}
      </div>
    </div>
  );
}
