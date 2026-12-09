export default function Logo({ className = "" }: { className?: string }) {
  return (
    <span
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center border border-cyan/35 bg-coal/80 shadow-cyan ${className}`}
      aria-hidden="true"
    >
      <span className="absolute left-0 top-0 h-2 w-px bg-cyan/60" />
      <span className="absolute left-0 top-0 h-px w-2 bg-cyan/60" />
      <span className="absolute bottom-0 right-0 h-2 w-px bg-ember/60" />
      <span className="absolute bottom-0 right-0 h-px w-2 bg-ember/60" />
      <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none">
        <path d="M8 23 16 15l8-7" stroke="#7d8ea9" strokeWidth="1" strokeDasharray="2 3" />
        <path d="M8 23 22 22" stroke="#7d8ea9" strokeWidth="1" strokeDasharray="2 3" />
        <circle cx="8" cy="23" r="3" fill="#f5a524" />
        <circle cx="16" cy="15" r="2.2" fill="#101a2c" stroke="#38d6d0" strokeWidth="1.2" />
        <circle cx="24" cy="8" r="3" fill="#38d6d0" />
      </svg>
    </span>
  );
}
