/**
 * Wikitext helpers for `graph:discover`: split an article into sections,
 * classify "influences" vs "legacy" headings, and pull candidate artist links
 * from sentences that actually talk about influence.
 *
 * Kept dependency-free so it can be reasoned about (and tested) on its own.
 */

export type SectionKind = "influences" | "legacy";

export type Section = {
  heading: string;
  level: number;
  kind: SectionKind;
  text: string;
};

export type CandidateLink = {
  /** Raw wiki link target, e.g. "The Beatles". */
  target: string;
  /** Display text, falling back to the target. */
  display: string;
};

/** A wiki link plus where it sits in the raw chunk, used for cue anchoring. */
export type RawLink = CandidateLink & { index: number };

export type Candidate = CandidateLink & {
  direction: "b-to-a" | "a-to-b";
  heading: string;
  /** Clean sentence or list line that contains the link. */
  quote: string;
  /** True when an explicit influence cue anchored the sentence. */
  cue: boolean;
};

const LEGACY_HEADING =
  /\b(?:legacy|impact|influence on|influenced artists|artists? (?:who were )?influenced|acts (?:they )?influenced|bands influenced)\b/i;

/**
 * Headings that name the relationship outright ("Artists influenced by Zappa").
 * These sections are usually long lists with the cue stated once at the top, so
 * every link in them counts without a sentence-level cue.
 */
const STRONG_LEGACY_HEADING =
  /\b(?:artists? (?:who (?:were|are) )?influenced|influenced (?:artists|acts|bands|musicians)|acts (?:they )?influenced|bands influenced|musicians influenced)\b/i;

const INFLUENCE_HEADING =
  /\b(?:influences|influenced by|musical style|musical development|style and influenc\w*|influences and style|artistry|musical approach|musical style and influenc\w*)\b/i;

/** Sentences that say "this artist was influenced by X". */
const INFLUENCE_CUE =
  /\b(?:influenced|inspired|shaped)\s+by\b|\b(?:drew|draws|drawing|borrowed|borrows|derived|derives|took|takes)\b[^.!?]{0,80}?\bfrom\b|\binfluences?\b[^.!?]{0,160}?\b(?:include|includes|included|including)\b|\b(?:cited|named|credited|described)\b[^.!?]{0,80}?\bas\b[^.!?]{0,60}?\b(?:influence|inspiration)\b|\b(?:idolized|admired)\b/i;

/** Sentences that say "this artist influenced X" (no "by" after the verb). */
const LEGACY_CUE =
  /\b(?:influenced|inspired|shaped|mentored)\b(?!\s+by)|\bpaved the way for\b|\bindebted to\b|\bcredited with influencing\b|\binfluence on\b|\b(?:cite|cited|cites|citing|name|named|names|naming|acknowledge|acknowledged|acknowledges|consider|considers|considered)\b[^.!?]{0,80}?\b(?:influence|inspiration)\b/i;

export function isStrongLegacyHeading(heading: string): boolean {
  return STRONG_LEGACY_HEADING.test(heading.replace(/<[^>]*>/g, " ").trim());
}

export function classifyHeading(heading: string): SectionKind | null {
  const clean = heading.replace(/<[^>]*>/g, " ").trim();
  if (!clean) return null;
  if (LEGACY_HEADING.test(clean)) return "legacy";
  // A bare "Influence" heading is about the artist's influence on others.
  // "Influences", and "Musical style and influence", are about what shaped them.
  if (/^influence\b/i.test(clean)) return "legacy";
  if (INFLUENCE_HEADING.test(clean)) return "influences";
  return null;
}

const SECTION_RE = /^(={2,6})[ \t]*(.+?)[ \t]*\1[ \t]*$/gm;

export function splitSections(wikitext: string): { heading: string; level: number; text: string }[] {
  const matches = [...wikitext.matchAll(SECTION_RE)];
  const sections: { heading: string; level: number; text: string }[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? wikitext.length;
    sections.push({
      heading: (match[2] ?? "").trim(),
      level: (match[1] ?? "==").length,
      text: wikitext.slice(start, end),
    });
  }
  return sections;
}

/**
 * Removes references, templates, tables and files while preserving article
 * text and wiki links, so the result can be split into clean sentences.
 */
export function stripBlocks(raw: string): string {
  let text = raw;
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<ref\b[^>]*\/>/gi, " ");
  text = text.replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, " ");
  text = text.replace(/<gallery\b[^>]*>[\s\S]*?<\/gallery>/gi, " ");
  text = text.replace(/<[^>]+>/g, " ");
  text = text.replace(/\{\|[\s\S]*?\|\}/g, " ");
  for (let i = 0; i < 8; i += 1) {
    const next = text.replace(/\{\{[^{}]*\}\}/g, " ");
    if (next === text) break;
    text = next;
  }
  text = text.replace(/\[\[(?:File|Image|Media):[^\]]*\]\]/gi, " ");
  return text;
}

/** Turns wiki links into their display text and drops leftover markup. */
export function flattenLinks(raw: string): string {
  let text = raw;
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  text = text.replace(/\[\[([^\]]+)\]\]/g, "$1");
  text = text.replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1");
  text = text.replace(/\[https?:\/\/[^\]]+\]/g, " ");
  text = text.replace(/'''?/g, "");
  text = text.replace(/&nbsp;/g, " ");
  text = text.replace(/&amp;/g, "&");
  return text.replace(/\s+/g, " ").trim();
}

/** Removes references, templates, tables and files, then flattens links. */
export function stripWikitext(raw: string): string {
  return flattenLinks(stripBlocks(raw));
}

const LINK_RE = /\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|([^\]]*))?\]\]/g;

const SKIP_TARGET =
  /^(?:file|image|media|category|template|help|portal|wikipedia|special|talk|user|draft|module):/i;

export function extractLinks(rawChunk: string): RawLink[] {
  const links: RawLink[] = [];
  for (const match of rawChunk.matchAll(LINK_RE)) {
    const target = (match[1] ?? "").trim();
    if (!target || SKIP_TARGET.test(target)) continue;
    if (/^list of\b/i.test(target) || /\(disambiguation\)$/i.test(target)) continue;
    // Award names ("Oscar Wilde: Honouring Irish Writing in Film") and
    // disambiguated non-band pages are never influence targets.
    if (target.includes(":")) continue;
    if (/\((?:award|prize|film|magazine|novel|book|album|song|tv series|miniseries)\)$/i.test(target)) {
      continue;
    }
    if (/^\d{3,4}$/.test(target)) continue;
    links.push({
      target,
      display: (match[2] ?? target).trim() || target,
      index: match.index ?? 0,
    });
  }
  return links;
}

/**
 * Flattens links to display text while recording where each link lands, so a
 * cue phrase and its object can be compared in the same coordinate space.
 */
function flattenWithPositions(raw: string): {
  text: string;
  links: (CandidateLink & { start: number; end: number })[];
} {
  let text = "";
  let cursor = 0;
  const links: (CandidateLink & { start: number; end: number })[] = [];
  for (const match of raw.matchAll(LINK_RE)) {
    const index = match.index ?? 0;
    text += raw.slice(cursor, index).replace(/\s+/g, " ");
    const target = (match[1] ?? "").trim();
    const display = (match[2] ?? target).trim() || target;
    const start = text.length;
    text += display;
    links.push({ target, display, start, end: text.length });
    cursor = index + match[0].length;
  }
  text += raw.slice(cursor).replace(/\s+/g, " ");
  return { text, links };
}

/**
 * A cue only counts when it is the verb of the sentence, not an adjective
 * ("punk-influenced") and, in legacy sections, not passive ("was influenced by"
 * already fails the regex lookahead, but "was influenced" may still slip in).
 */
function usableCue(
  text: string,
  match: RegExpExecArray,
  kind: SectionKind,
): boolean {
  const before = text.slice(Math.max(0, match.index - 24), match.index);
  if (before.endsWith("-")) return false;
  if (kind === "legacy" && /\b(?:is|was|were|are|been|being|be)\s+$/i.test(before)) {
    return false;
  }
  return true;
}

const CHUNK_SPLIT = /\n+|(?<=[.!?])\s+/;

/** Cover/tribute wording that marks a list item as a performance, not an influence. */
const COVER_LIST =
  /\b(?:cover(?:ed|s| version)?|tribute album|recorded (?:a|an|his|her|their|the)|version of|rendition)\b/i;

export function sectionCandidates(
  section: { heading: string; kind: SectionKind; text: string },
  selfNames: Set<string>,
): Candidate[] {
  const out: Candidate[] = [];
  const blocks = stripBlocks(section.text);
  const chunks = blocks.split(CHUNK_SPLIT);
  for (const rawChunk of chunks) {
    const cleaned = rawChunk
      .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1")
      .replace(/\[https?:\/\/[^\]]+\]/g, " ")
      .replace(/'''?/g, "");
    const { text, links } = flattenWithPositions(cleaned);
    if (!links.length || !text.trim()) continue;

    const isList = /^\s*[*#]/.test(rawChunk);
    const strong = section.kind === "legacy" && isStrongLegacyHeading(section.heading);
    const cuePattern = section.kind === "influences" ? INFLUENCE_CUE : LEGACY_CUE;
    const match = cuePattern.exec(text);
    const cue = match ? usableCue(text, match, section.kind) : false;
    if (!cue && !isList && !strong) continue;
    // Legacy bullet lists often list covers and tribute albums. A cover is a
    // connection, not an influence, and it would point the arrow at a performer.
    if (!cue && isList && COVER_LIST.test(text)) continue;

    // Only links after the cue count: "influenced by [[A]] and [[B]]". A
    // critic, award or label named earlier in the sentence is not an influence.
    // Legacy sections are noisier, so their objects must follow closely, while
    // an explicit "Artists influenced by X" heading covers the whole section.
    const cueEnd = cue && match ? match.index + match[0].length : 0;
    const maxGap = section.kind === "legacy" ? 80 : 140;
    const quote = text.trim().slice(0, 500);
    for (const link of links) {
      if (cue && !strong) {
        if (link.start < cueEnd) continue;
        if (link.start - cueEnd > maxGap) continue;
      }
      if (selfNames.has(link.target.toLowerCase())) continue;
      if (selfNames.has(link.display.toLowerCase())) continue;
      out.push({
        target: link.target,
        display: link.display,
        direction: section.kind === "influences" ? "b-to-a" : "a-to-b",
        heading: section.heading,
        quote,
        cue,
      });
    }
  }
  return out;
}

/** Self-reference set: the article's own name and title, normalized. */
export function selfNameSet(name: string, title: string): Set<string> {
  const values = [name, title]
    .flatMap((value) => [value, value.replace(/^the /i, "")])
    .map((value) => value.toLowerCase().trim())
    .filter(Boolean);
  return new Set(values);
}
