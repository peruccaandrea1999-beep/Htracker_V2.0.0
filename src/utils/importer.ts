import type {
  GiornoInput,
  PagamentoInput,
  ParsedImportResult,
  TariffaTrasferta,
  UserSettings,
} from '../types/htracker';
import { pad } from './calculations';

/**
 * RFC-4180 compliant CSV parser supporting comma or semicolon delimiters,
 * quoted values with embedded commas (e.g. "8,5"), and CRLF/LF line endings.
 */
function detectDelimiter(headerLine: string): ',' | ';' {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
    }
  }
  return semis > commas ? ';' : ',';
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  const firstNewline = clean.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? clean : clean.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        // wait for \n or push row
        if (clean[i + 1] === '\n') i++;
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

function parseItalianNumber(val: string | number | undefined): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  let s = String(val).trim().replace(/[€h\s]/gi, '');
  // Handle Italian format "1.234,50" or "8,5"
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function parseBool(val: string | boolean | number | undefined): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (!val) return false;
  const s = String(val).trim().toUpperCase();
  return s === 'TRUE' || s === 'SI' || s === 'SÌ' || s === '1' || s === 'YES';
}

function parseDateToISO(val: string | undefined): string | null {
  if (!val) return null;
  const s = String(val).trim();
  // YYYY-MM-DD (optionally followed by T...)
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const itMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (itMatch) {
    const d = parseInt(itMatch[1], 10);
    const m = parseInt(itMatch[2], 10);
    const y = parseInt(itMatch[3], 10);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }
  return null;
}

function parseTimestampScore(val: string | undefined, rowIndex: number): number {
  if (!val) return rowIndex;
  const s = String(val).trim();
  // ISO timestamp
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) return parsed;
  // Italian DD/MM/YYYY [HH.MM.SS or HH:MM:SS]
  const m = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})[.:](\d{1,2})(?:[.:](\d{1,2}))?)?/
  );
  if (m) {
    const dt = new Date(
      parseInt(m[3], 10),
      parseInt(m[2], 10) - 1,
      parseInt(m[1], 10),
      parseInt(m[4] || '0', 10),
      parseInt(m[5] || '0', 10),
      parseInt(m[6] || '0', 10)
    );
    if (!Number.isNaN(dt.getTime())) return dt.getTime();
  }
  return rowIndex;
}

function normalizeTariffa(raw: string | undefined, isTrasferta: boolean): TariffaTrasferta {
  if (!isTrasferta) return '';
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (s === 'europa' || s === 'eu') return 'europa';
  if (s === 'extra_ue' || s === 'extraue' || s === 'extra') return 'extra_ue';
  return 'italia';
}

export function parseImportFileContent(content: string): ParsedImportResult {
  const trimmed = content.trim();

  // 1. JSON Backup format
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const rawGiorni: unknown[] = Array.isArray(parsed) ? parsed : parsed.giorni || [];
    const rawPagamenti: unknown[] = Array.isArray(parsed) ? [] : parsed.pagamenti || [];

    const dedupMap = new Map<string, GiornoInput>();
    let duplicatesMerged = 0;
    let skippedRows = 0;

    for (const item of rawGiorni) {
      const r = item as Record<string, unknown>;
      const iso = parseDateToISO(String(r.data || ''));
      if (!iso) {
        skippedRows++;
        continue;
      }
      const isFerie = parseBool(r.is_ferie as string | boolean | undefined);
      const isTrasferta = isFerie
        ? false
        : parseBool(r.is_trasferta as string | boolean | undefined);
      const ore = Math.min(24, Math.max(0, parseItalianNumber(r.ore_totali as string | number)));

      if (dedupMap.has(iso)) duplicatesMerged++;
      dedupMap.set(iso, {
        data: iso,
        ore_totali: isFerie ? (ore > 0 ? ore : 8) : ore,
        note: String(r.note || '').slice(0, 500),
        is_trasferta: isTrasferta,
        tariffa_trasferta: normalizeTariffa(String(r.tariffa_trasferta || ''), isTrasferta),
        is_ferie: isFerie,
      });
    }

    const pagamenti: PagamentoInput[] = [];
    for (const item of rawPagamenti) {
      const r = item as Record<string, unknown>;
      const iso = parseDateToISO(String(r.data || ''));
      const importo = parseItalianNumber(r.importo as string | number);
      if (!iso || importo <= 0) continue;
      pagamenti.push({
        data: iso,
        importo: Math.min(1000000, importo),
        note: String(r.note || '').slice(0, 300),
      });
    }

    const giorni = Array.from(dedupMap.values()).sort((a, b) => a.data.localeCompare(b.data));
    const dateRange =
      giorni.length > 0 ? { min: giorni[0].data, max: giorni[giorni.length - 1].data } : undefined;

    let settings: Partial<UserSettings> | undefined;
    if (!Array.isArray(parsed) && parsed.settings && typeof parsed.settings === 'object') {
      const s = parsed.settings as Record<string, unknown>;
      settings = {
        ...(s.nome_utente !== undefined ? { nome_utente: String(s.nome_utente).slice(0, 80) } : {}),
        ...(s.full_nome !== undefined ? { full_nome: String(s.full_nome).slice(0, 80) } : {}),
        ...(s.cognome_utente !== undefined
          ? { cognome_utente: String(s.cognome_utente).slice(0, 80) }
          : {}),
        ...(s.email_report !== undefined
          ? { email_report: String(s.email_report).slice(0, 160) }
          : {}),
        ...(s.ore_ordinarie !== undefined
          ? { ore_ordinarie: parseItalianNumber(s.ore_ordinarie as number) }
          : {}),
        ...(s.ore_ordinarie_sabato !== undefined
          ? { ore_ordinarie_sabato: parseItalianNumber(s.ore_ordinarie_sabato as number) }
          : {}),
        ...(s.tariffa_straordinario !== undefined
          ? { tariffa_straordinario: parseItalianNumber(s.tariffa_straordinario as number) }
          : {}),
        ...(s.trasferta_italia !== undefined
          ? { trasferta_italia: parseItalianNumber(s.trasferta_italia as number) }
          : {}),
        ...(s.trasferta_europa !== undefined
          ? { trasferta_europa: parseItalianNumber(s.trasferta_europa as number) }
          : {}),
        ...(s.trasferta_extra_ue !== undefined
          ? { trasferta_extra_ue: parseItalianNumber(s.trasferta_extra_ue as number) }
          : {}),
      };
    }

    let obiettivi: number[] | undefined;
    if (!Array.isArray(parsed) && Array.isArray(parsed.obiettivi) && parsed.obiettivi.length === 12) {
      obiettivi = parsed.obiettivi.map((v: unknown) =>
        Math.min(100000, Math.max(0, parseItalianNumber(v as number)))
      );
    }

    return {
      kind: 'json_backup',
      giorni,
      pagamenti,
      settings,
      obiettivi,
      rawRowCount: rawGiorni.length + rawPagamenti.length,
      duplicatesMerged,
      skippedRows,
      warnings: [],
      dateRange,
    };
  }

  // 2. CSV format
  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) {
    throw new Error('Il file non contiene abbastanza righe valide da importare.');
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const dataRows = rows.slice(1);
  const warnings: string[] = [];

  // 2A. Unified hTracker Migration CSV (exportMigrazioneCsv from updated Apps Script):
  // Headers: tipo,id,data,ore_totali,is_sabato,is_trasferta,tariffa_trasferta,is_ferie,note,importo,chiave,valore,mese,created_at
  const isUnifiedMigration =
    headers.includes('tipo') && headers.includes('chiave') && headers.includes('valore');

  if (isUnifiedMigration) {
    const col = (name: string, fallback: number) => {
      const i = headers.indexOf(name);
      return i !== -1 ? i : fallback;
    };

    const idxTipo = col('tipo', 0);
    const idxData = col('data', 2);
    const idxOre = col('ore_totali', 3);
    const idxTrasferta = col('is_trasferta', 5);
    const idxTariffa = col('tariffa_trasferta', 6);
    const idxFerie = col('is_ferie', 7);
    const idxNote = col('note', 8);
    const idxImporto = col('importo', 9);
    const idxChiave = col('chiave', 10);
    const idxValore = col('valore', 11);
    const idxMese = col('mese', 12);
    const idxCreatedAt = col('created_at', 13);

    const dedupGiorni = new Map<string, { score: number; record: GiornoInput }>();
    const pagamenti: PagamentoInput[] = [];
    const seenPayments = new Set<string>();
    const parsedSettings: Partial<UserSettings> = {};
    let hasSettings = false;
    const parsedObiettivi = new Array<number>(12).fill(120);
    let hasObiettivi = false;
    let duplicatesMerged = 0;
    let skippedRows = 0;

    dataRows.forEach((r, idx) => {
      const kind = String(r[idxTipo] || '')
        .trim()
        .toLowerCase();

      if (kind === 'giorno') {
        const iso = parseDateToISO(r[idxData]);
        if (!iso) {
          skippedRows++;
          return;
        }
        const isFerie = parseBool(r[idxFerie]);
        const isTrasferta = isFerie ? false : parseBool(r[idxTrasferta]);
        const oreRaw = parseItalianNumber(r[idxOre]);
        const oreTotali = Math.min(24, Math.max(0, isFerie ? (oreRaw > 0 ? oreRaw : 8) : oreRaw));
        const tariffa = normalizeTariffa(r[idxTariffa], isTrasferta);
        const note = String(r[idxNote] || '').slice(0, 500);
        const score = parseTimestampScore(r[idxCreatedAt], idx);

        const candidate: GiornoInput = {
          data: iso,
          ore_totali: oreTotali,
          note,
          is_trasferta: isTrasferta,
          tariffa_trasferta: tariffa,
          is_ferie: isFerie,
        };

        const existing = dedupGiorni.get(iso);
        if (existing) {
          duplicatesMerged++;
          if (score >= existing.score) {
            dedupGiorni.set(iso, { score, record: candidate });
          }
        } else {
          dedupGiorni.set(iso, { score, record: candidate });
        }
        return;
      }

      if (kind === 'pagamento') {
        const iso = parseDateToISO(r[idxData]);
        const importo = parseItalianNumber(r[idxImporto]);
        if (!iso || importo <= 0) {
          skippedRows++;
          return;
        }
        const note = String(r[idxNote] || '').trim().slice(0, 300);
        const capped = Math.min(1000000, importo);
        const dedupKey = `${iso}|${capped.toFixed(2)}|${note.toLowerCase()}`;
        if (!seenPayments.has(dedupKey)) {
          seenPayments.add(dedupKey);
          pagamenti.push({ data: iso, importo: capped, note });
        }
        return;
      }

      if (kind === 'impostazione') {
        const k = String(r[idxChiave] || '').trim();
        const v = String(r[idxValore] ?? '').trim();
        if (!k) return;
        switch (k) {
          case 'nome_utente':
            parsedSettings.nome_utente = v.slice(0, 80);
            hasSettings = true;
            break;
          case 'full_nome':
            parsedSettings.full_nome = v.slice(0, 80);
            hasSettings = true;
            break;
          case 'cognome_utente':
            parsedSettings.cognome_utente = v.slice(0, 80);
            hasSettings = true;
            break;
          case 'email_report':
            parsedSettings.email_report = v.slice(0, 160);
            hasSettings = true;
            break;
          case 'ore_ordinarie':
            parsedSettings.ore_ordinarie = Math.min(24, Math.max(0, parseItalianNumber(v)));
            hasSettings = true;
            break;
          case 'ore_ordinarie_sabato':
            parsedSettings.ore_ordinarie_sabato = Math.min(24, Math.max(0, parseItalianNumber(v)));
            hasSettings = true;
            break;
          case 'tariffa_straordinario':
            parsedSettings.tariffa_straordinario = Math.min(
              10000,
              Math.max(0, parseItalianNumber(v))
            );
            hasSettings = true;
            break;
          case 'trasferta_italia':
            parsedSettings.trasferta_italia = Math.min(10000, Math.max(0, parseItalianNumber(v)));
            hasSettings = true;
            break;
          case 'trasferta_europa':
            parsedSettings.trasferta_europa = Math.min(10000, Math.max(0, parseItalianNumber(v)));
            hasSettings = true;
            break;
          case 'trasferta_extra_ue':
            parsedSettings.trasferta_extra_ue = Math.min(10000, Math.max(0, parseItalianNumber(v)));
            hasSettings = true;
            break;
          default:
            break;
        }
        return;
      }

      if (kind === 'obiettivo') {
        const m = parseInt(String(r[idxMese] || ''), 10);
        if (m >= 1 && m <= 12) {
          parsedObiettivi[m - 1] = Math.min(100000, Math.max(0, parseItalianNumber(r[idxValore])));
          hasObiettivi = true;
        }
        return;
      }

      skippedRows++;
    });

    if (duplicatesMerged > 0) {
      warnings.push(
        `Unificati automaticamente ${duplicatesMerged} giorni duplicati (mantenuta la versione più recente).`
      );
    }

    const giorni = Array.from(dedupGiorni.values())
      .map((x) => x.record)
      .sort((a, b) => a.data.localeCompare(b.data));

    if (giorni.length === 0 && pagamenti.length === 0 && !hasSettings && !hasObiettivi) {
      throw new Error('Nessun dato valido trovato nel file di migrazione hTracker.');
    }

    return {
      kind: 'migrazione_csv',
      giorni,
      pagamenti,
      settings: hasSettings ? parsedSettings : undefined,
      obiettivi: hasObiettivi ? parsedObiettivi : undefined,
      rawRowCount: dataRows.length,
      duplicatesMerged,
      skippedRows,
      warnings,
      dateRange:
        giorni.length > 0 ? { min: giorni[0].data, max: giorni[giorni.length - 1].data } : undefined,
    };
  }

  // 2B. Detect Pagamenti-only CSV: contains "importo"
  const importoIdx = headers.findIndex((h) => h === 'importo' || h === 'amount');
  if (importoIdx !== -1) {
    const dataIdx = headers.findIndex((h) => h === 'data' || h === 'date');
    const noteIdx = headers.findIndex((h) => h === 'note' || h === 'notes');
    const pagamenti: PagamentoInput[] = [];
    let skippedRows = 0;

    for (const r of dataRows) {
      const iso = parseDateToISO(r[dataIdx >= 0 ? dataIdx : 1]);
      const importo = parseItalianNumber(r[importoIdx]);
      if (!iso || importo <= 0) {
        skippedRows++;
        continue;
      }
      pagamenti.push({
        data: iso,
        importo: Math.min(1000000, importo),
        note: (noteIdx >= 0 ? r[noteIdx] || '' : '').slice(0, 300),
      });
    }

    return {
      kind: 'pagamenti_csv',
      giorni: [],
      pagamenti,
      rawRowCount: dataRows.length,
      duplicatesMerged: 0,
      skippedRows,
      warnings,
    };
  }

  // Detect Report CSV vs Raw Google Sheets "giorni" CSV
  const isReportCsv = headers[0] === 'data' && headers.includes('tipo') && headers.includes('ore');

  // Column indices for raw Google Sheets "giorni" CSV:
  // Supports both complete headers AND empty headers at indices 9 & 10
  // e.g. id,data,anno,mese,giorno,ore_totali,is_sabato,note,created_at,,,is_ferie
  const idxData = headers.indexOf('data') !== -1 ? headers.indexOf('data') : 1;
  const idxOre =
    headers.indexOf('ore_totali') !== -1
      ? headers.indexOf('ore_totali')
      : headers.indexOf('ore') !== -1
        ? headers.indexOf('ore')
        : 5;
  const idxNote = headers.indexOf('note') !== -1 ? headers.indexOf('note') : isReportCsv ? 6 : 7;
  const idxCreatedAt = headers.indexOf('created_at') !== -1 ? headers.indexOf('created_at') : 8;
  const idxTrasferta =
    headers.indexOf('is_trasferta') !== -1
      ? headers.indexOf('is_trasferta')
      : headers.indexOf('trasferta') !== -1
        ? headers.indexOf('trasferta')
        : 9;
  const idxTariffa =
    headers.indexOf('tariffa_trasferta') !== -1 ? headers.indexOf('tariffa_trasferta') : 10;
  const idxFerie = headers.indexOf('is_ferie') !== -1 ? headers.indexOf('is_ferie') : 11;
  const idxTipo = headers.indexOf('tipo');

  if (!isReportCsv && headers.indexOf('is_trasferta') === -1 && headers.length >= 12) {
    warnings.push(
      'Rilevate intestazioni mancanti nelle colonne trasferta (formato Google Sheets V1): mappate automaticamente per posizione.'
    );
  }

  const dedupMap = new Map<string, { score: number; record: GiornoInput }>();
  let duplicatesMerged = 0;
  let skippedRows = 0;

  dataRows.forEach((r, idx) => {
    const iso = parseDateToISO(r[idxData]);
    if (!iso) {
      skippedRows++;
      return;
    }

    const oreRaw = parseItalianNumber(r[idxOre]);
    const isFerie = isReportCsv
      ? String(r[idxTipo] || '').toUpperCase().includes('FERIE')
      : parseBool(r[idxFerie]);
    const isTrasferta = isFerie ? false : parseBool(r[idxTrasferta]);
    const tariffa = isReportCsv
      ? isTrasferta
        ? 'italia'
        : ''
      : normalizeTariffa(r[idxTariffa], isTrasferta);
    const note = (r[idxNote] || '').slice(0, 500);
    const oreTotali = Math.min(24, Math.max(0, isFerie ? (oreRaw > 0 ? oreRaw : 8) : oreRaw));

    const score = isReportCsv ? idx : parseTimestampScore(r[idxCreatedAt], idx);
    const candidate: GiornoInput = {
      data: iso,
      ore_totali: oreTotali,
      note,
      is_trasferta: isTrasferta,
      tariffa_trasferta: tariffa,
      is_ferie: isFerie,
    };

    const existing = dedupMap.get(iso);
    if (existing) {
      duplicatesMerged++;
      // Keep whichever record has the newer timestamp (or appears later in CSV if equal)
      if (score >= existing.score) {
        dedupMap.set(iso, { score, record: candidate });
      }
    } else {
      dedupMap.set(iso, { score, record: candidate });
    }
  });

  if (duplicatesMerged > 0) {
    warnings.push(
      `Rilevati e unificati automaticamente ${duplicatesMerged} giorni duplicati (mantenuta la versione più recente per data).`
    );
  }

  const giorni = Array.from(dedupMap.values())
    .map((x) => x.record)
    .sort((a, b) => a.data.localeCompare(b.data));

  if (giorni.length === 0) {
    throw new Error('Nessun giorno lavorativo valido trovato nel file CSV.');
  }

  return {
    kind: 'giorni_csv',
    giorni,
    pagamenti: [],
    rawRowCount: dataRows.length,
    duplicatesMerged,
    skippedRows,
    warnings,
    dateRange: { min: giorni[0].data, max: giorni[giorni.length - 1].data },
  };
}

const MIGRATION_KEY = 'htracker_migrate_payload';

export function hasMigrationPayload(): boolean {
  try {
    return !!window.sessionStorage.getItem(MIGRATION_KEY);
  } catch {
    return false;
  }
}

export function consumeMigrationPayload(): string | null {
  try {
    return window.sessionStorage.getItem(MIGRATION_KEY);
  } catch {
    return null;
  }
}

export function clearMigrationPayload() {
  try {
    window.sessionStorage.removeItem(MIGRATION_KEY);
  } catch {
    /* ignore */
  }
}

// Salva il payload arrivato dal link e pulisce l'URL (da chiamare all'avvio)
export function captureMigrationHash() {
  const h = window.location.hash;
  if (!h.startsWith('#migrate=')) return;
  try {
    window.sessionStorage.setItem(MIGRATION_KEY, h.slice(9));
  } catch {
    /* ignore */
  }
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    /* ignore */
  }
}

export async function decodeMigrationPayload(raw: string): Promise<any> {
  const zipped = raw.slice(0, 2) === 'z.';
  let s = raw.slice(2).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (zipped) {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(ds).arrayBuffer());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Converte il payload nel CSV unificato e riusa il parser esistente
export function migrationPayloadToParsed(obj: any): ParsedImportResult {
  const q = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head =
    'tipo,id,data,ore_totali,is_sabato,is_trasferta,tariffa_trasferta,is_ferie,note,importo,chiave,valore,mese,created_at';
  const rows: string[] = [head];

  (obj.g || []).forEach((g: any[]) => {
    // [data, ore, is_trasferta, tariffa, is_ferie, note]
    rows.push(['giorno', '', g[0], g[1], '', g[2], g[3], g[4], g[5], '', '', '', '', ''].map(q).join(','));
  });
  (obj.p || []).forEach((p: any[]) => {
    // [data, importo, note]
    rows.push(['pagamento', '', p[0], '', '', '', '', '', p[2], p[1], '', '', '', ''].map(q).join(','));
  });
  Object.keys(obj.s || {}).forEach((k) => {
    rows.push(['impostazione', '', '', '', '', '', '', '', '', '', k, obj.s[k], '', ''].map(q).join(','));
  });
  (obj.o || []).forEach((v: number, i: number) => {
    rows.push(['obiettivo', '', '', '', '', '', '', '', '', '', '', v, i + 1, ''].map(q).join(','));
  });

  return parseImportFileContent(rows.join('\n'));
}
