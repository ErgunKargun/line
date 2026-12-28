import type { NotebookEntry } from '../db/store';
import { flippedDirection, learningLangOf } from '../core/language';
import { directionPrefs, type Settings } from '../core/settings';
import type { CardModel, Definition, Direction, Encounter, Sense, SenseOption } from '../core/types';
import { findInGlossary, rankByContext, suggestPhrase, supportsGlossary } from '../providers/glossary';
import type { GlossaryEntry } from '../data/glossary';

export const glossaryTranslation = (g: GlossaryEntry, sourceLang: string): string => (sourceLang === 'en' ? g.tr : g.en);

/** One-line hint that tells two meanings apart. */
const cueFor = (s: Pick<Sense, 'domain' | 'definitions'>): string => s.domain ?? s.definitions[0]?.text ?? '';

export function senseOptions(dir: Direction, surface: string, sentence: string | null, senses: readonly Sense[], current: Sense | null): SenseOption[] {
  const options: SenseOption[] = [];
  for (const s of senses) {
    if (s.id === current?.id || !(s.translation || s.definitions.length)) continue;
    options.push({ ref: `s:${s.id}`, translation: s.translation ?? s.definitions[0]!.text, cue: cueFor(s), origin: 'notebook' });
  }
  const known = new Set(senses.map((s) => s.senseKey));
  const hit = supportsGlossary(dir) ? findInGlossary(surface, dir.sourceLang) : null;
  if (hit) {
    for (const g of rankByContext(hit.entries, surface, sentence, dir.sourceLang).ranked) {
      if (!known.has(`g:${g.id}`)) options.push({ ref: `g:${g.id}`, translation: glossaryTranslation(g, dir.sourceLang), cue: g.domain, origin: 'glossary' });
    }
  }
  const seen = new Set(options.map((o) => o.translation).concat(current?.translation ?? []));
  current?.alternatives.forEach((a, i) => {
    if (!seen.has(a.translation)) options.push({ ref: `a:${i}`, translation: a.translation, cue: a.cue, origin: 'provider' });
  });
  return options;
}

/** One meaning among the others that the main one does not name already. */
export function otherMeaning(main: string, others: readonly string[]): string | null {
  const terms = (text: string) => text.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  const said = new Set(terms(main).map((x) => x.toLowerCase()));
  return others.flatMap(terms).find((x) => !said.has(x.toLowerCase())) ?? null;
}

export interface CardParts {
  dir: Direction;
  surface: string;
  lemma: string;
  sentence: string | null;
  sense: Sense | null;
  senses: readonly Sense[];
}

export function composeCard(parts: CardParts, settings: Settings): Pick<
  CardModel,
  'sourceLang' | 'targetLang' | 'surface' | 'lemma' | 'partOfSpeech' | 'domain' | 'translation' | 'learningDefinition' | 'moreDefinitions' | 'sourceExplanation' | 'example' | 'options' | 'flipped' | 'suggestedPhrase'
> {
  const { dir, sense } = parts;
  const prefs = directionPrefs(settings);
  const learning = learningLangOf(dir, prefs);
  const definitions: Definition[] = sense?.definitions ?? [];
  const inLearning = definitions.filter((d) => d.lang === learning);
  return {
    ...dir,
    surface: parts.surface,
    lemma: parts.lemma,
    partOfSpeech: sense?.partOfSpeech ?? null,
    domain: sense?.domain ?? null,
    translation: sense?.translation && dir.sourceLang !== dir.targetLang ? { text: sense.translation, source: sense.translationSource ?? 'manual' } : null,
    learningDefinition: inLearning[0] ?? null,
    moreDefinitions: inLearning.slice(1),
    sourceExplanation: learning === dir.sourceLang ? null : (definitions.find((d) => d.lang === dir.sourceLang) ?? null),
    example: parts.sentence,
    options: senseOptions(dir, parts.surface, parts.sentence, parts.senses, sense),
    flipped: flippedDirection(dir, prefs),
    suggestedPhrase: suggestPhrase(parts.surface, parts.sentence, dir.sourceLang),
  };
}

export function savedCard(entry: NotebookEntry, encounter: Encounter | null, settings: Settings, liveSentence: string | null = null): CardModel {
  const shown = encounter ?? entry.encounters.find((enc) => enc.senseId) ?? entry.encounters[0] ?? null;
  const sense = entry.senses.find((s) => s.id === shown?.senseId) ?? null;
  const unconfirmed = shown?.senseStatus === 'general' || shown?.senseStatus === 'ambiguous';
  const elsewhere = Boolean(sense) && entry.encounters.some((enc) => enc.id !== shown?.id && enc.senseId === sense!.id);
  return {
    ...composeCard({
      dir: entry.word, surface: shown?.surface ?? entry.word.surface, lemma: entry.word.lemma,
      sentence: encounter ? (encounter.sentence ?? liveSentence) : null, sense, senses: entry.senses,
    }, settings),
    wordId: entry.word.id,
    encounterId: encounter?.id ?? null,
    saved: true,
    surfaceTranslation: encounter?.surfaceTranslation ?? null,
    contextNote: encounter?.contextNote ?? null,
    senseStatus: shown?.senseStatus ?? 'unresolved',
    selectionCount: entry.encounters.reduce((n, enc) => n + enc.selectionCount, 0),
    enrichment: encounter ? { state: encounter.enrichment.state, error: encounter.enrichment.error } : { state: 'done', error: null },
    fromOtherContext: !encounter || (unconfirmed && elsewhere),
  };
}
