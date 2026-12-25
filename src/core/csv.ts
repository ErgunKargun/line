import type { NotebookEntry } from '../db/store';

/** Spreadsheet programs run cells that start with these characters as formulas. */
const FORMULA = /^[=+\-@\t\r]/;

export function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  if (typeof value === 'string' && FORMULA.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
}

const iso = (at: number | null): string => (at === null ? '' : new Date(at).toISOString());

export function toCsv(entries: readonly NotebookEntry[]): string {
  const rows: Array<Array<string | number | null>> = [[
    'word', 'lemma', 'source_lang', 'target_lang', 'translation', 'definition', 'definition_lang', 'part_of_speech', 'domain',
    'note', 'selections', 'review_step', 'due_at', 'source_title', 'source_url', 'source_sentence', 'created_at',
  ]];
  for (const { word, senses, encounters } of entries) {
    const selections = encounters.reduce((n, enc) => n + enc.selectionCount, 0);
    for (const sense of senses.length ? senses : [null]) {
      const source = encounters.find((enc) => enc.senseId === (sense?.id ?? null)) ?? encounters[0];
      const definition = sense?.definitions[0];
      rows.push([
        word.surface, word.lemma, word.sourceLang, word.targetLang, sense?.translation ?? null, definition?.text ?? null,
        definition?.lang ?? null, sense?.partOfSpeech ?? null, sense?.domain ?? null, word.note, selections, word.review.step,
        iso(word.review.dueAt), source?.docTitle ?? null, source?.docKey ?? null, source?.sentence ?? null, iso(word.createdAt),
      ]);
    }
  }
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
