export default function Logo() {
  return (
    <span
      aria-hidden="true"
      className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-magenta via-violet to-cyan p-[1.5px] shadow-[0_0_26px_rgba(255,47,168,0.4)]"
    >
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[12px] bg-[#0a0718]">
        <span className="absolute h-px w-6 -rotate-45 bg-gradient-to-r from-transparent via-magenta to-transparent" />
        <span className="absolute h-px w-6 rotate-45 bg-gradient-to-r from-transparent via-cyan to-transparent" />
        <span className="absolute h-6 w-6 rounded-full border border-white/10" />
        <span className="relative h-2 w-2 rounded-full bg-lime shadow-[0_0_12px_rgba(198,255,74,0.9)]" />
      </span>
    </span>
  );
}
