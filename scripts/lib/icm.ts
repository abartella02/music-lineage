import { readFile } from "node:fs/promises";

/**
 * Parser for the 2021 ICM Problem D `influence_data.csv` file.
 *
 * The file is AllMusic-derived, so it is used only for candidate discovery.
 * Nothing here redistributes the dataset; it is read from a local, gitignored
 * path and projected into the database for review.
 */

export type IcmArtist = {
  allmusicId: string;
  name: string;
  genre: string;
  startYear: number | null;
};

export type IcmEdge = {
  fromAllmusicId: string;
  toAllmusicId: string;
};

export type IcmDataset = {
  artists: IcmArtist[];
  edges: IcmEdge[];
  malformed: number;
};

export function cleanGenre(value: string): string {
  const cleaned = value
    .replace(/&;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Unknown";
  return cleaned;
}

/**
 * The distributed CSV is UTF-8 that was once decoded as Windows-1252, so "ö"
 * arrives as "Ã¶" and "É" as "Ã‰". Reverse the 0x80–0x9F mapping, repair the
 * bytes, and bail out if the result is not valid UTF-8.
 */
const CP1252_BYTES: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  "ƒ": 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  "ˆ": 0x88,
  "‰": 0x89,
  "Š": 0x8a,
  "‹": 0x8b,
  "Œ": 0x8c,
  "Ž": 0x8e,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  "š": 0x9a,
  "›": 0x9b,
  "œ": 0x9c,
  "ž": 0x9e,
  "Ÿ": 0x9f,
};

export function fixMojibake(value: string): string {
  if (!/[ÃÂ]/.test(value)) return value;
  const bytes: number[] = [];
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0xff) {
      bytes.push(code);
      continue;
    }
    const mapped = CP1252_BYTES[char];
    if (mapped === undefined) return value;
    bytes.push(mapped);
  }
  const repaired = Buffer.from(bytes).toString("utf8");
  return repaired.includes("\uFFFD") ? value : repaired;
}

export function parseStartYear(value: string): number | null {
  const match = value.match(/\b(1[89]\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

/** Splits one CSV line, supporting quoted fields and doubled quotes. */
function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

export function parseIcmCsv(text: string): IcmDataset {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (!lines.length) throw new Error("The influence CSV is empty");

  const header = lines[0];
  const expected = [
    "influencer_id",
    "influencer_name",
    "influencer_main_genre",
    "influencer_active_start",
    "follower_id",
    "follower_name",
    "follower_main_genre",
    "follower_active_start",
  ];
  if (!expected.every((name) => header.includes(name))) {
    throw new Error(`Unexpected influence CSV header: ${header}`);
  }

  const artists = new Map<string, IcmArtist>();
  const edges = new Map<string, IcmEdge>();
  let malformed = 0;

  const remember = (
    id: string,
    name: string,
    genre: string,
    start: string,
  ): void => {
    if (!id || !name) return;
    if (!artists.has(id)) {
      artists.set(id, {
        allmusicId: id,
        name: fixMojibake(name.trim()),
        genre: cleanGenre(fixMojibake(genre)),
        startYear: parseStartYear(start),
      });
    }
  };

  for (let index = 1; index < lines.length; index += 1) {
    const fields = splitCsvLine(lines[index] as string);
    if (fields.length !== expected.length) {
      malformed += 1;
      continue;
    }
    const [fromId, fromName, fromGenre, fromStart, toId, toName, toGenre, toStart] =
      fields as [string, string, string, string, string, string, string, string];
    if (!fromId || !toId || fromId === toId) {
      malformed += 1;
      continue;
    }
    remember(fromId, fromName, fromGenre, fromStart);
    remember(toId, toName, toGenre, toStart);
    edges.set(`${fromId}::${toId}`, {
      fromAllmusicId: fromId,
      toAllmusicId: toId,
    });
  }

  return {
    artists: [...artists.values()].sort((a, b) =>
      a.allmusicId.localeCompare(b.allmusicId, "en", { numeric: true }),
    ),
    edges: [...edges.values()],
    malformed,
  };
}

export async function readIcmCsv(path: string): Promise<IcmDataset> {
  return parseIcmCsv(await readFile(path, "utf8"));
}
