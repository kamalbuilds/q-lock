export function CardSkeleton({ label = "Reading X Layer. This takes a few seconds." }: { label?: string }) {
  return (
    <div role="status" aria-busy="true" className="motion-safe:animate-pulse">
      <p className="sr-only">{label}</p>
      <div className="skeleton h-9 w-40" />
      <div className="skeleton mt-2 h-4 w-56" />
      <div className="mt-6 grid gap-4 md:grid-cols-[5fr_7fr]">
        <div className="skeleton h-56 rounded-panel md:h-80" />
        <div className="skeleton h-64 rounded-panel" />
      </div>
    </div>
  );
}
