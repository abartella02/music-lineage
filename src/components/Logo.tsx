export default function Logo({ size = "md" }: { size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-8 w-8" : "h-10 w-10";
  return (
    <span
      aria-hidden="true"
      className={`relative flex ${box} shrink-0 items-center justify-center overflow-hidden rounded-[13px] border border-white/70 bg-gradient-to-br from-azure-soft via-white to-lavender-soft shadow-soft`}
    >
      <span className="absolute h-px w-5 -rotate-45 rounded-full bg-azure/70" />
      <span className="absolute h-px w-5 rotate-45 rounded-full bg-teal/60" />
      <span className="absolute h-1.5 w-1.5 rounded-full bg-lavender/80" />
      <span className="absolute -right-2 -top-2 h-5 w-5 rounded-full bg-azure/[0.08] blur-[1px]" />
    </span>
  );
}
