import { hash } from '../core/hash';
import { detectSource, learningLangOf, targetFor } from '../core/language';
import type { ProviderId } from '../core/online-providers';
import { directionPrefs, modelsFor, type Settings } from '../core/settings';
import { normalize, tokenize } from '../core/text';
import type { CardModel, Definition, Direction, Encounter, Lookup, SelectionInput, Sense, SenseStatus } from '../core/types';
import { cleanUrl } from '../core/url';
import { manualSenseKey, type EncounterPatch, type NotebookEntry, type SenseInput, type Store } from '../db/store';
import type { GlossaryEntry } from '../data/glossary';
import { findInGlossary, glossaryById, rankByContext, supportsGlossary } from '../providers/glossary';
import { estimateCost, estimateTokens, ProviderError, type Usage } from '../providers/chat';
import { LOOKUP_SCHEMA_VERSION, lookupPayload, lookupWord, type LookupRequest } from '../providers/lookup';
import { definitionsFor, dictionaryPhrase, findInDictionary, orderSenses, supportsDictionary, type DictionaryHit, type DictionarySense } from '../providers/dictionary';
import { findInWordNet } from '../providers/wordnet';
import { composeCard, glossaryTranslation, savedCard } from '../cards/card';

export interface NotebookDeps {
  store: Store;
  settings: () => Promise<Settings>;
  apiKey: (provider: ProviderId) => Promise<string>;
  onlineAllowed: (provider: ProviderId) => Promise<boolean>;
  /** Tells open pages that a word changed; `word` is null after deletion. */
  changed: (wordId: string) => void;
  fetchFn?: typeof fetch;
}

interface Local {
  sense: SenseInput | null;
  status: SenseStatus;
  contextNote: Encounter['contextNote'];
  surfaceTranslation: string | null;
}

const emptySense = (senseKey: string): SenseInput => ({
  senseKey, translation: null, translationSource: null, definitions: [], partOfSpeech: null, domain: null, alternatives: [], metaSource: null,
});

/** One dictionary meaning, with the remaining ones kept as choices. */
async function dictionarySense(hit: DictionaryHit, ordered: readonly DictionarySense[], pick: DictionarySense, dir: Direction): Promise<{ sense: SenseInput; sure: boolean }> {
  const english = dir.sourceLang === 'en' ? hit.lemma : pick.translation;
  const { definitions, sure } = await definitionsFor(pick, english, dir.sourceLang);
  const sense: SenseInput = {
    ...emptySense(`b:${pick.partOfSpeech}:${pick.translation}`),
    translation: pick.translation, translationSource: 'dictionary',
    definitions: definitions.map((d): Definition => ({ lang: 'en', ...d })),
    partOfSpeech: pick.partOfSpeech || null, metaSource: 'dictionary',
    alternatives: ordered.filter((s) => s !== pick).map((s) => ({ translation: s.translation, cue: s.gloss ?? s.partOfSpeech })),
  };
  return { sense, sure };
}

function glossarySense(g: GlossaryEntry, dir: Direction): SenseInput {
  const translated = supportsGlossary(dir);
  return {
    ...emptySense(`g:${g.id}`),
    translation: translated ? glossaryTranslation(g, dir.sourceLang) : null,
    translationSource: translated ? 'glossary' : null,
    definitions: [
      { lang: 'en', text: g.enDef, source: 'glossary' },
      { lang: 'tr', text: g.trDef, source: 'glossary' },
    ],
    partOfSpeech: g.pos, domain: g.domain, metaSource: 'glossary',
  };
}

export class Notebook {
  private readonly inflight = new Map<string, Promise<Lookup>>();
  private readonly aborts = new Map<string, AbortController>();

  constructor(private readonly deps: NotebookDeps) {}

  // ---- direction & identity ------------------------------------------------

  direction(input: SelectionInput, settings: Settings): Direction {
    if (input.direction) return input.direction;
    const prefs = directionPrefs(settings);
    const site = settings.siteDirections[new URL(input.url).hostname];
    const sourceLang =
      settings.sourceMode === 'manual' ? settings.manualSource
      : (detectSource({ surface: input.surface, sentence: input.sentence, declared: input.declaredLang, detected: input.detectedLang }) ??
        site?.sourceLang ?? prefs.activeLearning);
    const targetLang = site?.sourceLang === sourceLang ? site.targetLang : targetFor(sourceLang, prefs);
    return { sourceLang, targetLang };
  }

  /** Dictionary form used as the word's identity. Local data only; falls back to the text as written. */
  private async identify(surface: string, dir: Direction): Promise<{ normalized: string; lemma: string }> {
    const written = normalize(surface, dir.sourceLang);
    const hit = findInGlossary(surface, dir.sourceLang);
    if (hit) return { normalized: normalize(hit.lemma, dir.sourceLang), lemma: hit.lemma };
    const general = supportsDictionary(dir) ? await findInDictionary(surface, dir.sourceLang) : null;
    if (general?.trust) return { normalized: normalize(general.lemma, dir.sourceLang), lemma: general.lemma };
    if (dir.sourceLang === 'en') {
      const wn = await findInWordNet(surface).catch(() => null);
      if (wn) return { normalized: wn.lemma, lemma: wn.lemma };
    }
    // Acronyms keep their case: Turkish lower-casing would show "API" as "apı".
    const isAcronym = surface === surface.toUpperCase() && surface.length <= 6;
    return { normalized: written, lemma: isAcronym ? surface : written };
  }

  private async local(surface: string, sentence: string | null, dir: Direction, settings: Settings, known: readonly Sense[] = []): Promise<Local> {
    const none: Local = { sense: null, status: 'unresolved', contextNote: null, surfaceTranslation: null };
    const hit = findInGlossary(surface, dir.sourceLang);
    const technical = hit && rankByContext(hit.entries, surface, sentence, dir.sourceLang).matched;
    // A technical meaning needs evidence: this sentence, or the reader having met it before. Otherwise the everyday meaning leads.
    const familiar = hit && known.some((s) => s.senseKey.startsWith('g:'));
    const general = !technical && !familiar && supportsDictionary(dir) ? await findInDictionary(surface, dir.sourceLang) : null;
    if (general && (general.trust || !hit)) {
      const ordered = orderSenses(general, surface, sentence, dir.sourceLang);
      const { sense, sure } = await dictionarySense(general, ordered, ordered[0]!, dir);
      return {
        ...none, sense,
        status: ordered.length > 1 || hit || !sure ? 'ambiguous' : 'general',
      };
    }
    if (hit && (supportsGlossary(dir) || dir.sourceLang === 'en')) {
      const { ranked, matched } = rankByContext(hit.entries, surface, sentence, dir.sourceLang);
      const best = ranked[0]!;
      return {
        sense: glossarySense(best, dir),
        status: matched ? 'matched' : ranked.length > 1 ? 'ambiguous' : 'general',
        contextNote: matched && best.note && settings.nativeLang === 'tr' ? { text: best.note, source: 'glossary' } : null,
        surfaceTranslation: supportsGlossary(dir) ? hit.surfaceTranslation : null,
      };
    }
    if (dir.sourceLang === 'en') {
      const wn = await findInWordNet(surface).catch(() => null);
      if (wn) {
        const definitions = wn.definitions.map((text): Definition => ({ lang: 'en', text, source: 'wordnet' }));
        return { ...none, status: wn.ambiguous ? 'ambiguous' : 'general', sense: { ...emptySense(`w:${wn.lemma}`), definitions, partOfSpeech: wn.partOfSpeech, metaSource: 'wordnet' } };
      }
    }
    return none;
  }

  // ---- reading flow --------------------------------------------------------

  async preview(input: SelectionInput): Promise<CardModel> {
    const settings = await this.deps.settings();
    const dir = this.direction(input, settings);
    const { normalized, lemma } = await this.identify(input.surface, dir);
    const word = await this.deps.store.findWord(dir, normalized);
    const entry = word && (await this.deps.store.entry(word.id));
    const local = await this.local(input.surface, input.sentence, dir, settings, entry?.senses);
    const sense: Sense | null = local.sense && { ...local.sense, id: '', wordId: '', createdAt: 0, updatedAt: 0 };
    return this.withPhrase({
      ...composeCard({ dir, surface: input.surface, lemma, sentence: input.sentence, sense, senses: entry?.senses ?? [] }, settings),
      wordId: null, encounterId: null, saved: false, surfaceTranslation: local.surfaceTranslation, contextNote: local.contextNote,
      senseStatus: local.status, selectionCount: 0, enrichment: { state: 'done', error: null }, fromOtherContext: false,
    }, input.sentence);
  }

  /** Stores the selection first, then fills in the meaning. Resolves as soon as local data is in place. */
  async save(input: SelectionInput): Promise<CardModel> {
    const settings = await this.deps.settings();
    const dir = this.direction(input, settings);
    const { normalized, lemma } = await this.identify(input.surface, dir);
    const url = cleanUrl(input.url);
    const context = input.sentence ? normalize(input.sentence, dir.sourceLang) : '';
    const { encounter, word } = await this.deps.store.capture({
      ...dir, normalized, lemma, surface: input.surface, docKey: url, docTitle: input.title, host: new URL(url).hostname,
      contextKey: hash(`${normalized}\n${context}`),
      sentence: settings.storeSentences ? input.sentence : null,
      quote: settings.storeSentences ? input.quote : null,
    });
    if (encounter.enrichment.state === 'pending') await this.enrich(encounter.id, input.sentence);
    this.deps.changed(word.id);
    return (await this.card(encounter.id, input.sentence))!;
  }

  async card(encounterId: string, liveSentence: string | null = null): Promise<CardModel | null> {
    const entry = await this.deps.store.entryByEncounter(encounterId);
    if (!entry) return null;
    return this.withPhrase(savedCard(entry, entry.encounter, await this.deps.settings(), liveSentence), entry.encounter.sentence ?? liveSentence);
  }

  private async withPhrase(card: CardModel, sentence: string | null): Promise<CardModel> {
    return card.suggestedPhrase ? card : { ...card, suggestedPhrase: await dictionaryPhrase(card.surface, sentence, card.sourceLang) };
  }

  async cardForWord(wordId: string): Promise<CardModel | null> {
    const entry = await this.deps.store.entry(wordId);
    return entry && savedCard(entry, null, await this.deps.settings());
  }

  // ---- enrichment ----------------------------------------------------------

  /** Local sources are awaited. A permitted remote request continues in the background and reports through `changed`. */
  async enrich(encounterId: string, liveSentence: string | null, forceRemote = false): Promise<void> {
    const entry = await this.deps.store.entryByEncounter(encounterId);
    if (!entry || entry.encounter.senseStatus === 'chosen') return;
    const settings = await this.deps.settings();
    const { word, encounter } = entry;
    const sentence = encounter.sentence ?? liveSentence;
    const local = await this.local(encounter.surface, sentence, word, settings, entry.senses);
    const learning = learningLangOf(word, directionPrefs(settings));
    const complete = Boolean(local.sense && (local.sense.translation || word.sourceLang === word.targetLang) && local.sense.definitions.some((d) => d.lang === learning));
    const patch: EncounterPatch = {
      status: local.status, contextNote: local.contextNote, surfaceTranslation: local.surfaceTranslation, state: complete ? 'done' : 'partial',
    };
    if (!(await this.deps.store.applySense(encounterId, local.sense, patch))) return;
    if (!settings.online.enabled || (local.status === 'matched' && complete && !forceRemote)) return;

    const request: LookupRequest = {
      surface: encounter.surface, sourceLang: word.sourceLang, targetLang: word.targetLang, learningLang: learning, nativeLang: settings.nativeLang,
      sentence: settings.online.sendSentence ? sentence : null,
    };
    const { provider } = settings.online;
    const cacheKey = `lookup:${LOOKUP_SCHEMA_VERSION}:${provider}:${modelsFor(settings.online).word}:${hash(JSON.stringify(lookupPayload(request)))}`;
    const cached = (await this.deps.store.cached(cacheKey)) as Lookup | undefined;
    if (cached) {
      await this.applyLookup(entry, cached, null);
      return;
    }
    const attemptId = crypto.randomUUID();
    if (!(await this.deps.store.markSent(encounterId, attemptId))) return;
    void this.remote(entry, request, cacheKey, attemptId, settings);
  }

  private async remote(entry: NotebookEntry & { encounter: Encounter }, request: LookupRequest, cacheKey: string, attemptId: string, settings: Settings): Promise<void> {
    const { store } = this.deps;
    try {
      let job = this.inflight.get(cacheKey);
      if (!job) {
        const abort = new AbortController();
        this.aborts.set(entry.encounter.id, abort);
        job = this.request(request, settings, abort.signal).finally(() => {
          this.inflight.delete(cacheKey);
          this.aborts.delete(entry.encounter.id);
        });
        this.inflight.set(cacheKey, job);
      }
      const lookup = await job;
      if (await this.applyLookup(entry, lookup, attemptId)) await store.cache(cacheKey, lookup);
    } catch (error) {
      const failure = error instanceof ProviderError ? error : new ProviderError('provider_down', true);
      const uncertain = failure.maybeBilled && failure.code !== 'invalid_schema';
      await store.finishAttempt(entry.encounter.id, attemptId, uncertain ? 'uncertain' : 'failed', failure.code);
    }
    this.deps.changed(entry.word.id);
  }

  private async request(request: LookupRequest, settings: Settings, signal: AbortSignal): Promise<Lookup> {
    const { online } = settings;
    const { provider } = online;
    const model = modelsFor(online).word;
    const promptTokens = 500 + estimateTokens(JSON.stringify(lookupPayload(request)));
    const key = await this.authorize(settings, model, promptTokens, 250);
    return this.metered('word', model, settings, () =>
      lookupWord(request, { provider, key, model, allowDataCollection: online.allowDataCollection, signal, ...(this.deps.fetchFn && { fetchFn: this.deps.fetchFn }) }));
  }

  /** Checks key, model, price, permission, budget and quota before anything leaves the device. */
  async authorize(settings: Settings, model: string, promptTokens: number, completionTokens: number): Promise<string> {
    const { online } = settings;
    const key = await this.deps.apiKey(online.provider);
    if (!online.enabled || !key) throw new ProviderError('no_key');
    const price = modelsFor(online).pricing[model];
    // Only OpenRouter reports what a request cost. Elsewhere the budget could not work without a price.
    if (!model || (!price && online.provider !== 'openrouter')) throw new ProviderError('no_model');
    if (!(await this.deps.onlineAllowed(online.provider))) throw new ProviderError('no_permission');
    const usage = await this.deps.store.usage();
    const estimate = estimateCost(price, promptTokens, completionTokens) ?? 0;
    if (usage.monthUsd >= online.monthlyBudgetUsd || usage.monthUsd + estimate > online.monthlyBudgetUsd) throw new ProviderError('budget');
    if (usage.todayRequests >= online.dailyRequests) throw new ProviderError('quota');
    return key;
  }

  /** Records usage for good and bad answers alike; both are billed. */
  async metered<T>(kind: 'word' | 'summary', model: string, settings: Settings, call: () => Promise<{ data: T; usage: Usage | null }>): Promise<T> {
    const record = async (usage: Usage | null) => {
      const promptTokens = usage?.promptTokens ?? 0;
      const completionTokens = usage?.completionTokens ?? 0;
      const costUsd = usage?.costUsd ?? (usage ? estimateCost(modelsFor(settings.online).pricing[model], promptTokens, completionTokens) : null);
      await this.deps.store.addUsage({ kind, model, promptTokens, completionTokens, costUsd });
    };
    try {
      const { data, usage } = await call();
      await record(usage);
      return data;
    } catch (error) {
      if (error instanceof ProviderError && (error.usage || error.maybeBilled)) await record(error.usage);
      throw error;
    }
  }

  private async applyLookup(entry: NotebookEntry & { encounter: Encounter }, lookup: Lookup, attemptId: string | null): Promise<boolean> {
    const { word, encounter } = entry;
    const current = await this.deps.store.entryByEncounter(encounter.id);
    const local = current?.senses.find((s) => s.id === current.encounter.senseId) ?? null;
    const answered = new Set(lookup.definitions.map((d) => d.lang));
    // The answer interprets this sentence. Local text only fills what the answer left empty.
    const sense: SenseInput = {
      senseKey: lookup.translation ? manualSenseKey(lookup.translation, word.targetLang) : `d:${hash(lookup.definitions[0]?.text ?? '')}`,
      translation: lookup.translation ?? local?.translation ?? null,
      translationSource: lookup.translation ? 'openrouter' : (local?.translationSource ?? null),
      definitions: [
        ...lookup.definitions.map((d): Definition => ({ ...d, source: 'openrouter' })),
        ...(local?.definitions ?? []).filter((d) => !answered.has(d.lang)),
      ],
      partOfSpeech: lookup.partOfSpeech ?? local?.partOfSpeech ?? null,
      domain: lookup.domain ?? local?.domain ?? null,
      alternatives: lookup.alternatives,
      metaSource: 'openrouter',
    };
    const complete = (sense.translation || word.sourceLang === word.targetLang) && sense.definitions.length > 0;
    return this.deps.store.applySense(encounter.id, sense, {
      status: lookup.ambiguous ? 'ambiguous' : lookup.contextNote ? 'matched' : 'general',
      contextNote: lookup.contextNote ? { text: lookup.contextNote, source: 'openrouter' } : null,
      state: complete ? 'done' : 'partial',
    }, attemptId);
  }

  cancel(encounterId: string): void {
    this.aborts.get(encounterId)?.abort();
  }

  /** Explicit user retry; the only way an uncertain request is sent again. */
  async retry(encounterId: string, liveSentence: string | null): Promise<void> {
    const entry = await this.deps.store.entryByEncounter(encounterId);
    if (!entry || entry.encounter.enrichment.state === 'sent') return;
    await this.enrich(encounterId, liveSentence, true);
    this.deps.changed(entry.word.id);
  }

  /** Continues work that was saved but never looked up, e.g. when the worker stopped in between. */
  async recover(): Promise<void> {
    for (const id of await this.deps.store.recover()) await this.enrich(id, null).catch(() => undefined);
  }

  /** Gives words saved without a translation one from the bundled sources. Local only; used after an update. */
  async refill(): Promise<void> {
    const settings = await this.deps.settings();
    for (const { word, senses, encounters } of await this.deps.store.all()) {
      if (!supportsDictionary(word)) continue;
      for (const enc of encounters) {
        if (enc.senseStatus === 'chosen' || ['pending', 'sent'].includes(enc.enrichment.state) || senses.find((s) => s.id === enc.senseId)?.translation) continue;
        const local = await this.local(enc.surface, enc.sentence, word, settings);
        if (local.sense?.translation) await this.deps.store.applySense(enc.id, local.sense, { status: local.status, state: local.sense.definitions.length ? 'done' : 'partial' });
      }
    }
  }

  // ---- user decisions ------------------------------------------------------

  async choose(encounterId: string, ref: string): Promise<void> {
    const entry = await this.deps.store.entryByEncounter(encounterId);
    if (!entry) return;
    const [kind, value = ''] = [ref.slice(0, 1), ref.slice(2)];
    const current = entry.senses.find((s) => s.id === entry.encounter.senseId);
    if (kind === 's') await this.deps.store.chooseSense(encounterId, { senseId: value });
    if (kind === 'g') {
      const g = glossaryById(value);
      if (g) await this.deps.store.chooseSense(encounterId, { sense: glossarySense(g, entry.word) });
    }
    if (kind === 'a') {
      const alternative = current?.alternatives[Number(value)];
      const general = alternative && current?.metaSource === 'dictionary' ? await findInDictionary(entry.encounter.surface, entry.word.sourceLang) : null;
      const pick = general?.senses.find((s) => s.translation === alternative!.translation);
      if (general && pick) {
        await this.deps.store.chooseSense(encounterId, { sense: (await dictionarySense(general, general.senses, pick, entry.word)).sense });
      } else if (alternative) {
        await this.deps.store.chooseSense(encounterId, {
          sense: {
            ...emptySense(manualSenseKey(alternative.translation, entry.word.targetLang)), translation: alternative.translation,
            translationSource: 'openrouter', definitions: [{ lang: (await this.deps.settings()).nativeLang, text: alternative.cue, source: 'openrouter' }], metaSource: 'openrouter',
          },
        });
      }
    }
    this.deps.changed(entry.word.id);
  }

  /** Files the same selection under another language pair, keeping its count and source. */
  async redirect(encounterId: string, direction: Direction, liveSentence: string | null): Promise<CardModel | null> {
    const entry = await this.deps.store.entryByEncounter(encounterId);
    if (!entry) return null;
    const { encounter: enc, word } = entry;
    if (word.sourceLang === direction.sourceLang && word.targetLang === direction.targetLang) return this.card(encounterId, liveSentence);
    const { normalized, lemma } = await this.identify(enc.surface, direction);
    const context = enc.sentence ?? liveSentence;
    const moved = await this.deps.store.capture({
      ...direction, normalized, lemma, surface: enc.surface, docKey: enc.docKey, docTitle: enc.docTitle, host: enc.host,
      contextKey: hash(`${normalized}\n${context ? normalize(context, direction.sourceLang) : ''}`), sentence: enc.sentence, quote: enc.quote,
    });
    if (moved.encounter.enrichment.state === 'pending') await this.enrich(moved.encounter.id, liveSentence);
    if (word.note && !moved.word.note) await this.deps.store.updateWord(moved.word.id, { note: word.note });
    await this.deps.store.discard(encounterId, moved.encounter.id);
    this.deps.changed(word.id);
    this.deps.changed(moved.word.id);
    return this.card(moved.encounter.id, liveSentence);
  }

  /** Translation produced by Chrome's on-device translator in a visible extension page. */
  async fillTranslation(encounterId: string, translation: string): Promise<void> {
    const text = translation.trim();
    const entry = text ? await this.deps.store.entryByEncounter(encounterId) : null;
    if (!entry || !(await this.deps.store.fillTranslation(encounterId, text, 'chrome-translator'))) return;
    if (entry.word.targetLang === 'en' && tokenize(text).length <= 3) {
      const wn = await findInWordNet(text).catch(() => null);
      if (wn) await this.deps.store.addDefinition(encounterId, { lang: 'en', text: wn.definitions[0]!, source: 'wordnet' }, wn.partOfSpeech);
    }
    this.deps.changed(entry.word.id);
  }
}
