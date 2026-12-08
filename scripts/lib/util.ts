export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

export function eraFromYear(year: number | null): string {
  if (!year) return "";
  return `${Math.floor(year / 10) * 10}s`;
}

/** Pulls the first year out of curated era strings such as "1980s–90s". */
export function firstYear(value: string): number | null {
  const match = value.match(/(1[89]\d{2}|20\d{2})/);
  if (match) return Number(match[1]);
  const short = value.match(/\b(\d{2})s\b/);
  if (short) {
    const two = Number(short[1]);
    return two >= 30 ? 1900 + two : 2000 + two;
  }
  return null;
}

export function yearDistance(a: number | null, b: number | null): number {
  if (!a || !b) return 1000;
  return Math.abs(a - b);
}

export function progress(label: string, done: number, total: number): void {
  if (done % 25 !== 0 && done !== total) return;
  process.stdout.write(`\r${label}: ${done}/${total}`);
  if (done === total) process.stdout.write("\n");
}
