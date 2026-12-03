/* A small local retriever for the demo. It scores chunks the way a vector index and a cross-encoder would disagree:
 * overview text (contents pages, glossaries, intros) sits close to many questions in embedding space, while the reranker
 * rewards the chunk that actually answers. Suggested questions use hand-tuned scores; free text uses the scorer below. */
import type { KnowledgeChunk, RetrievalSettings, RetrievedChunk } from "./knowledge-base-data";

const stopwords = new Set("a an the is are was were be been am i me my we our you your it its of to in on at by for from with and or but if then so do does did can could would should will shall may might must what which who whom whose when where why how this that these those there here any some all about into over under after before than too very just not no yes get got has have had".split(" "));

/** Lowercase, drop punctuation, collapse spaces: the key for preset lookup. */
export const normalizeQuery = (query: string) => query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim().replace(/^what s /, "what is ");

/** A light suffix stripper, enough for "refunded", "refunds" and "refund" to meet. */
export function stem(word: string) {
  let w = word.toLowerCase();
  for (const suffix of ["ations", "ation", "ions", "ion", "ings", "ing", "able", "edly", "ed", "ies", "es", "s", "e", "y"]) {
    if (w.length - suffix.length >= 3 && w.endsWith(suffix)) { w = w.slice(0, -suffix.length); break; }
  }
  return w;
}

export function queryTerms(query: string) {
  const words = query.toLowerCase().match(/[a-z0-9$]+/g) ?? [];
  return [...new Set(words.filter(word => !stopwords.has(word) && (word.length > 1 || /\d/.test(word))).map(stem))];
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

const round = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

/** Splits text into plain and matched runs for highlighting. Matches whole words whose stem is a query term. */
export function highlight(text: string, terms: string[]): { text: string; hit: boolean }[] {
  if (!terms.length) return [{ text, hit: false }];
  const set = new Set(terms);
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(/[A-Za-z0-9$]+/g)) {
    const word = match[0];
    if (stopwords.has(word.toLowerCase()) || !set.has(stem(word))) continue;
    const start = match.index ?? 0;
    // Join with the previous hit when only a space separates them, so "30 days" reads as one phrase.
    const prev = parts[parts.length - 1];
    const gap = text.slice(last, start);
    if (prev?.hit && /^\s+$/.test(gap)) prev.text += gap + word;
    else { if (gap) parts.push({ text: gap, hit: false }); parts.push({ text: word, hit: true }); }
    last = start + word.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}

function neighbours(chunk: KnowledgeChunk, corpus: KnowledgeChunk[]) {
  const siblings = corpus.filter(item => item.sourceId === chunk.sourceId);
  const before = siblings.find(item => item.index === chunk.index - 1);
  const after = siblings.find(item => item.index === chunk.index + 1);
  const pick = (item?: KnowledgeChunk) => item ? { text: item.text, location: item.location, index: item.index } : undefined;
  return { before: pick(before), after: pick(after) };
}

/** Scores every chunk in `corpus` against the query. Returns candidates in vector order; the caller reranks and slices. */
export function searchLocal(query: string, corpus: KnowledgeChunk[], settings: RetrievalSettings, presets: Record<string, Record<string, [number, number]>>): RetrievedChunk[] {
  const terms = queryTerms(query);
  const preset = presets[normalizeQuery(query)];
  const scored: RetrievedChunk[] = [];
  for (const chunk of corpus) {
    const chunkTerms = new Set((chunk.text.toLowerCase().match(/[a-z0-9$]+/g) ?? []).map(stem));
    const hits = terms.filter(term => chunkTerms.has(term)).length;
    const keyword = terms.length ? hits / terms.length : 0;
    let similarity: number, relevance: number;
    if (preset) {
      const tuned = preset[chunk.id];
      if (!tuned) continue;
      [similarity, relevance] = tuned;
    } else {
      if (!hits) continue;
      const jitter = hash(chunk.id + query) * .05;
      similarity = clamp(.46 + keyword * .34 + (chunk.overview ? .07 : 0) + jitter, 0, .93);
      const logit = (keyword - .5) * 7 + (chunk.overview ? -2.2 : .6) + (hash(query + chunk.id) - .5);
      relevance = 1 / (1 + Math.exp(-logit));
    }
    // Hybrid search blends in exact keyword matches, which lifts chunks that share the query's words.
    if (settings.hybrid) similarity = clamp(similarity * .85 + keyword * .15 + .02, 0, .99);
    scored.push({ id: chunk.id, sourceId: chunk.sourceId, text: chunk.text, location: chunk.location, index: chunk.index, similarity: round(similarity), relevance: round(clamp(relevance, .01, .99)), ...neighbours(chunk, corpus) });
  }
  return scored.sort((a, b) => b.similarity - a.similarity);
}
