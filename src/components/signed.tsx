/** The signature a caretaker drew when she confirmed she received the money, shown on the cash or salary page. */
export function Signed({ sig, label }: { sig: string | null; label: string }) {
  if (!sig) return null;
  return (
    <figure className="card space-y-2">
      <figcaption className="text-base font-semibold text-muted">{label}</figcaption>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={sig} alt={label} className="h-28 w-full rounded-xl bg-white object-contain" />
    </figure>
  );
}
