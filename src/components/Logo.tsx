export default function Logo() {
  return (
    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-bone/20 bg-ash">
      <span className="absolute h-px w-5 -rotate-45 bg-ember/80" />
      <span className="absolute h-px w-5 rotate-45 bg-parchment/50" />
      <span className="h-1.5 w-1.5 rounded-full bg-bone" />
    </span>
  );
}
