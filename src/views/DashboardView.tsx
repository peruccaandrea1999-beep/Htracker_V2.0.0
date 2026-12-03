import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Plane,
  Plus,
  Upload,
  Zap,
} from 'lucide-react';
import type { Giorno, GiornoInput, TariffaTrasferta, UserSettings } from '../types/htracker';
import {
  calcExtra,
  calculateBenchmark,
  computeMonth,
  DAYS_SHORT,
  fmtEur,
  fmtHours,
  getMonday,
  getMoodMessage,
  getTodayISO,
  isFestivo,
  MONTHS_IT,
  pad,
  toLocalISO,
} from '../utils/calculations';
import { DistributionDonutChart, MonthlyBarChart, RecentDaysChart } from '../components/Charts';

interface DashboardViewProps {
  giorni: Giorno[];
  giorniByDate: Map<string, Giorno>;
  settings: UserSettings;
  obiettivi: number[];
  curYear: number;
  curMonth: number;
  onChangeMonth: (delta: number) => void;
  onJumpTodayMonth: () => void;
  onSaveGoal: (month1Based: number, val: number) => void;
  onOpenEdit: (g: Giorno) => void;
  onGoAddDate: (iso: string) => void;
  onQuickLogToday: (input: GiornoInput) => Promise<void>;
  onOpenExport: () => void;
  onOpenImport: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  giorni,
  giorniByDate,
  settings,
  obiettivi,
  curYear,
  curMonth,
  onChangeMonth,
  onJumpTodayMonth,
  onSaveGoal,
  onOpenEdit,
  onGoAddDate,
  onQuickLogToday,
  onOpenExport,
  onOpenImport,
}) => {
  const todayIso = getTodayISO();
  const todayDate = useMemo(() => new Date(), []);
  const isCurrentCalendarMonth =
    todayDate.getFullYear() === curYear && todayDate.getMonth() + 1 === curMonth;

  const [weekStart, setWeekStart] = useState<Date>(() => getMonday(new Date()));
  const [goalDraft, setGoalDraft] = useState<string>(String(obiettivi[curMonth - 1] ?? 120));
  const [planTrasferta, setPlanTrasferta] = useState(false);
  const [planTrasGiorni, setPlanTrasGiorni] = useState('1');
  const [planTrasTipo, setPlanTrasTipo] = useState<Exclude<TariffaTrasferta, ''>>('italia');
  const [planSabato, setPlanSabato] = useState(false);
  const [planSabNum, setPlanSabNum] = useState('1');
  const [quickBusy, setQuickBusy] = useState<number | null>(null);

  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setGoalDraft(String(obiettivi[curMonth - 1] ?? 120));
  }, [curMonth, obiettivi]);

  const handleGoalChange = (raw: string) => {
    setGoalDraft(raw);
    const val = parseFloat(raw) || 0;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      onSaveGoal(curMonth, val);
    }, 700);
  };

  const cur = useMemo(
    () => computeMonth(giorni, curYear, curMonth, settings),
    [giorni, curYear, curMonth, settings]
  );

  const pm = useMemo(() => {
    const prevY = curMonth === 1 ? curYear - 1 : curYear;
    const prevM = curMonth === 1 ? 12 : curMonth - 1;
    return computeMonth(giorni, prevY, prevM, settings);
  }, [giorni, curYear, curMonth, settings]);

  const bench = useMemo(
    () => calculateBenchmark(giorni, curYear, curMonth, settings, 12),
    [giorni, curYear, curMonth, settings]
  );

  const mood = useMemo(
    () => getMoodMessage(cur, pm, bench, curYear, curMonth),
    [cur, pm, bench, curYear, curMonth]
  );

  const benchDiff = cur.totale - bench.avgRicavi;
  const benchPct =
    bench.avgRicavi > 0 ? Math.round((benchDiff / bench.avgRicavi) * 100) : null;
  const benchBarWidth =
    bench.avgRicavi > 0 ? Math.min(100, Math.round((cur.totale / bench.avgRicavi) * 100)) : 0;

  const diffRicavi = cur.totale - pm.totale;
  const diffExtra = cur.extra - pm.extra;
  const diffOrd = cur.ord - pm.ord;

  const ferieHours = cur.ferie * Number(settings.ore_ordinarie || 8);
  const ordWorkHours = Math.max(0, cur.ord - ferieHours);

  // Check if today can be 1-tap quick logged
  const todayIsSunday = todayDate.getDay() === 0;
  const todayLogged = giorniByDate.has(todayIso);
  const showQuickTodayBar = !todayLogged && !todayIsSunday && !isFestivo(todayIso);

  const handleQuickHour = async (h: number) => {
    setQuickBusy(h);
    try {
      await onQuickLogToday({
        data: todayIso,
        ore_totali: h,
        note: '',
        is_trasferta: false,
        tariffa_trasferta: '',
        is_ferie: false,
      });
    } finally {
      setQuickBusy(null);
    }
  };

  // Week strip dates
  const weekDays = useMemo(() => {
    const arr: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(
        weekStart.getFullYear(),
        weekStart.getMonth(),
        weekStart.getDate() + i,
        12,
        0,
        0
      );
      arr.push(d);
    }
    return arr;
  }, [weekStart]);

  const weekMonthLabel = useMemo(() => {
    const m1 = MONTHS_IT[weekDays[0].getMonth()];
    const m2 = MONTHS_IT[weekDays[6].getMonth()];
    return m1 === m2 ? `${m1} ${weekDays[0].getFullYear()}` : `${m1.slice(0, 3)} / ${m2.slice(0, 3)} ${weekDays[6].getFullYear()}`;
  }, [weekDays]);

  // Smart Planner Calculation (accurate for past, current, and future months!)
  const planResult = useMemo(() => {
    const goalVal = parseFloat(goalDraft) || 0;
    const tariffaExtra = Number(settings.tariffa_straordinario || 12);
    let entrateFisse = 0;
    const riepilogoFisse: string[] = [];

    if (planTrasferta) {
      const ggTr = Math.max(0, parseInt(planTrasGiorni, 10) || 0);
      const rate =
        planTrasTipo === 'europa'
          ? settings.trasferta_europa
          : planTrasTipo === 'extra_ue'
            ? settings.trasferta_extra_ue
            : settings.trasferta_italia;
      const totTr = ggTr * rate;
      entrateFisse += totTr;
      if (totTr > 0) riepilogoFisse.push(`${ggTr}gg trasferta (€${fmtEur(totTr)})`);
    }

    if (planSabato) {
      const numSab = Math.max(0, parseInt(planSabNum, 10) || 0);
      const oreSabExtra = Math.max(0, 8 - Number(settings.ore_ordinarie_sabato || 0));
      const totSab = numSab * oreSabExtra * tariffaExtra;
      entrateFisse += totSab;
      if (totSab > 0) riepilogoFisse.push(`${numSab} sabati (€${fmtEur(totSab)})`);
    }

    const goalRimanente = Math.round((goalVal - cur.totale - entrateFisse) * 100) / 100;

    // Count remaining weekdays based on whether viewing past, current, or future month
    const nowY = todayDate.getFullYear();
    const nowM = todayDate.getMonth() + 1;
    const lastDayOfMonth = new Date(curYear, curMonth, 0).getDate();
    let startDay = 1;
    if (curYear < nowY || (curYear === nowY && curMonth < nowM)) {
      startDay = lastDayOfMonth + 1; // Past month: 0 remaining days
    } else if (curYear === nowY && curMonth === nowM) {
      startDay = todayDate.getDate() + 1;
    }

    let giorniRimanenti = 0;
    for (let d = startDay; d <= lastDayOfMonth; d++) {
      const checkDate = new Date(curYear, curMonth - 1, d, 12, 0, 0);
      const iso = `${curYear}-${pad(curMonth)}-${pad(d)}`;
      const existing = giorniByDate.get(iso);
      const isFerie = Boolean(existing?.is_ferie);
      if (checkDate.getDay() !== 0 && checkDate.getDay() !== 6 && !isFestivo(iso) && !isFerie) {
        giorniRimanenti++;
      }
    }

    if (goalRimanente <= 0) {
      const surplus = Math.abs(goalRimanente);
      const bonus = giorniRimanenti > 0 ? giorniRimanenti * 0.5 * tariffaExtra : 0;
      return {
        reached: true,
        headline: 'Obiettivo raggiunto!',
        detail: `Con i ricavi attuali${riepilogoFisse.length ? ` e ${riepilogoFisse.join(' + ')}` : ''} arrivi a € ${fmtEur(goalVal + surplus)}.`,
        extraTip:
          giorniRimanenti > 0
            ? `Facendo 0,5h extra nei ${giorniRimanenti} giorni utili rimanenti aggiungi altri € ${fmtEur(bonus)}.`
            : null,
      };
    }

    const rawHours = tariffaExtra > 0 ? goalRimanente / tariffaExtra : 0;
    let oreNecessarie = Math.ceil((Math.round(rawHours * 100) / 100) * 2) / 2;
    if (oreNecessarie < 0.5) oreNecessarie = 0.5;
    const totaleFinale = cur.totale + entrateFisse + oreNecessarie * tariffaExtra;

    let schema = '';
    if (giorniRimanenti > 0) {
      const oreAlGiorno = oreNecessarie / giorniRimanenti;
      const baseOre = Math.floor((oreAlGiorno + 0.001) * 2) / 2;
      const oreResidue = Math.round((oreNecessarie - baseOre * giorniRimanenti) * 10) / 10;
      const giorniConPiuOre = Math.round(oreResidue / 0.5);

      if (baseOre === 0) {
        const ggNorm = giorniRimanenti - giorniConPiuOre;
        schema = `Ti basta fare ${giorniConPiuOre} ${giorniConPiuOre === 1 ? 'giorno' : 'giorni'} da +0,5h extra${ggNorm > 0 ? ` (e i restanti ${ggNorm}gg in orario standard).` : '.'}`;
      } else if (giorniConPiuOre > 0) {
        const ggNorm = giorniRimanenti - giorniConPiuOre;
        schema = `Fai ${giorniConPiuOre}gg da +${fmtHours(baseOre + 0.5)}h${ggNorm > 0 ? ` e ${ggNorm}gg da +${fmtHours(baseOre)}h.` : '.'}`;
      } else {
        schema = `Fai +${fmtHours(baseOre)}h extra in ciascuno dei ${giorniRimanenti} giorni lavorativi rimanenti.`;
      }
    } else {
      schema = 'Non restano giorni feriali utili in questo mese per distribuire nuove ore.';
    }

    return {
      reached: false,
      headline: `Mancano ${fmtHours(oreNecessarie)}h straordinarie (€ ${fmtEur(goalRimanente)}).`,
      detail: `${schema} Totale stimato: € ${fmtEur(totaleFinale)}.`,
      extraTip:
        giorniRimanenti > 0 ? `Giorni lavorativi utili rimanenti: ${giorniRimanenti}` : null,
    };
  }, [
    goalDraft,
    settings,
    planTrasferta,
    planTrasGiorni,
    planTrasTipo,
    planSabato,
    planSabNum,
    cur,
    curYear,
    curMonth,
    todayDate,
    giorniByDate,
  ]);

  return (
    <div className="space-y-5">
      {/* First-time onboarding banner if no data yet */}
      {giorni.length === 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-blue-600/15 to-emerald-500/10 border border-blue-500/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Vieni dalla vecchia app hTracker?
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Carica <strong className="text-emerald-300">hTracker_migrazione.csv</strong> per
              importare insieme giorni, pagamenti, tariffe e obiettivi mensili in un click.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenImport}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Importa Migrazione
            </button>
            <button
              type="button"
              onClick={() => onGoAddDate(todayIso)}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#1c2640] hover:bg-[#243154] border border-[#1e2d47] text-slate-200 text-xs font-semibold px-4 py-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Registra Oggi
            </button>
          </div>
        </div>
      )}

      {/* Top Desktop 2-Column Split: Hero + Big Earnings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Hero Welcome & Month Selector */}
        <div className="lg:col-span-7 rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs text-slate-400">Bentornato</div>
              <h1 className="font-display text-2xl font-extrabold text-white tracking-tight truncate">
                {settings.nome_utente || 'Utente'}
              </h1>
              <div className="text-xs text-slate-400 capitalize mt-0.5">
                {todayDate.toLocaleDateString('it-IT', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </div>
            </div>

            <div className="text-right shrink-0 rounded-xl bg-[#0b0f1a] border border-[#1e2d47] px-3.5 py-2">
              <div className="text-[11px] text-slate-400">vs media 12m</div>
              <div
                className={`font-num text-lg font-bold leading-tight mt-0.5 ${
                  benchPct === null
                    ? 'text-slate-400'
                    : benchPct >= 0
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                }`}
              >
                {benchPct === null ? '—' : `${benchPct >= 0 ? '+' : ''}${benchPct}%`}
              </div>
            </div>
          </div>

          <p className="mt-4 text-xs text-slate-300 leading-relaxed flex items-start gap-2">
            <span aria-hidden="true" className="text-sm leading-none mt-0.5">
              {mood.icon}
            </span>
            <span>{mood.text}</span>
          </p>

          <div className="mt-4 pt-3.5 border-t border-[#1e2d47] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            {/* Month Navigation Row */}
            <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => onChangeMonth(-1)}
                aria-label="Mese precedente"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#1c2640] hover:bg-[#243154] border border-[#1e2d47] text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="font-display text-base font-bold text-white flex-1 sm:flex-none sm:min-w-[140px] text-center truncate px-1">
                {MONTHS_IT[curMonth - 1]} {curYear}
              </div>
              <button
                type="button"
                onClick={() => onChangeMonth(1)}
                aria-label="Mese successivo"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#1c2640] hover:bg-[#243154] border border-[#1e2d47] text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Secondary Actions Row (below month selector on mobile, right-aligned on desktop) */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {!isCurrentCalendarMonth && (
                <button
                  type="button"
                  onClick={onJumpTodayMonth}
                  className="flex-1 sm:flex-none min-h-[38px] px-3.5 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/25 text-blue-400 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Oggi
                </button>
              )}

              <button
                type="button"
                onClick={onOpenExport}
                className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-400 text-xs font-semibold px-3.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Esporta</span>
              </button>
            </div>
          </div>
        </div>

        {/* Big Total Earnings Card */)
        <div className="lg:col-span-5 rounded-2xl bg-gradient-to-br from-[#75b3a3] via-[#a3d1c5] to-[#528f80] border border-emerald-300/40 p-5 flex flex-col justify-between shadow-lg">
          <div>
            {/* Titolo */}
            <div className="text-xs font-semibold text-[#152420]/75">
              Guadagni Totali del Mese
            </div>
        
            {/* Cifra Principale */}
            <div className="font-num text-4xl sm:text-[42px] font-bold tracking-tight text-[#152420] mt-2">
              € {fmtEur(cur.totale)}
            </div>
        
            {/* Straordinari e Trasferte */}
            <div className="mt-2.5 text-xs text-[#152420]/80 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Straordinari{' '}
                <strong className="font-num font-bold text-[#152420]">
                  € {fmtEur(cur.ricavi)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#152420]/40 font-bold">
                ·
              </span>
              <span>
                Trasferte{' '}
                <strong className="font-num font-bold text-[#152420]">
                  € {fmtEur(cur.trasferta)}
                </strong>
              </span>
            </div>
          </div>
        
          {/* Confronto mese precedente */}
          <div className="mt-4 pt-3.5 border-t border-[#152420]/15 flex items-center justify-between text-xs">
            <span className="font-medium text-[#152420]/80">
              Confronto mese precedente
            </span>
            <span
              className={`font-num font-bold px-2 py-0.5 rounded-md ${
                diffRicavi >= 0
                  ? 'text-emerald-950 bg-emerald-950/10'
                  : 'text-rose-950 bg-rose-950/10'
              }`}
            >
              {diffRicavi >= 0 ? '+' : ''}€ {fmtEur(diffRicavi)}
            </span>
          </div>
        </div>


      {/* 1-Tap Quick Log for Today (Pain point reduction) */}
      {showQuickTodayBar && (
        <div className="rounded-2xl bg-[#151d2e] border border-[#1e2d47] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <Zap className="h-4 w-4 text-amber-400 shrink-0" />
            <span className="font-medium text-slate-200">
              Registra oggi rapidamente ({todayDate.getDate()} {MONTHS_IT[todayDate.getMonth()].slice(0, 3)})
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[8, 8.5, 9, 9.5].map((h) => (
              <button
                key={h}
                type="button"
                disabled={quickBusy !== null}
                onClick={() => handleQuickHour(h)}
                className="min-h-[40px] min-w-[52px] rounded-xl bg-[#1c2640] hover:bg-blue-600 border border-[#1e2d47] hover:border-blue-500 text-xs font-num font-bold text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {quickBusy === h ? '…' : `${h}h`}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onGoAddDate(todayIso)}
              className="min-h-[40px] px-3 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 text-xs font-semibold transition-colors cursor-pointer"
            >
              Altro…
            </button>
          </div>
        </div>
      )}

      {/* 6 KPI Metric Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-[#151d2e] border border-blue-500/25 p-4">
          <div className="text-xs text-slate-400">Ore Ordinarie</div>
          <div className="font-num text-xl font-bold text-blue-400 mt-1.5">
            {fmtHours(cur.ord)}h
          </div>
          <div
            className={`font-num text-[11px] font-semibold mt-1 ${
              diffOrd >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {diffOrd >= 0 ? '+' : ''}
            {fmtHours(diffOrd)}h vs prec.
          </div>
        </div>

        <div className="rounded-2xl bg-[#151d2e] border border-amber-500/25 p-4">
          <div className="text-xs text-slate-400">Ore Extra</div>
          <div className="font-num text-xl font-bold text-amber-400 mt-1.5">
            {fmtHours(cur.extra)}h
          </div>
          <div
            className={`font-num text-[11px] font-semibold mt-1 ${
              diffExtra >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {diffExtra >= 0 ? '+' : ''}
            {fmtHours(diffExtra)}h vs prec.
          </div>
        </div>

        <div className="rounded-2xl bg-[#151d2e] border border-emerald-500/25 p-4">
          <div className="text-xs text-slate-400">Straordinari</div>
          <div className="font-num text-xl font-bold text-emerald-400 mt-1.5">
            € {fmtEur(cur.ricavi)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            €{settings.tariffa_straordinario}/ora
          </div>
        </div>

        <div className="rounded-2xl bg-[#151d2e] border border-emerald-500/25 p-4">
          <div className="text-xs text-slate-400">Trasferte</div>
          <div className="font-num text-xl font-bold text-emerald-400 mt-1.5">
            € {fmtEur(cur.trasferta)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {cur.gg.filter((g) => g.is_trasferta && !g.is_ferie).length} giorni
          </div>
        </div>

        <div className="rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-4">
          <div className="text-xs text-slate-400">Giorni Registrati</div>
          <div className="font-num text-xl font-bold text-white mt-1.5">{cur.gg.length}</div>
          <div className="text-[11px] text-cyan-400 mt-1">
            {cur.ferie > 0 ? `${cur.ferie} gg ferie` : 'Nessuna ferie'}
          </div>
        </div>

        <div className="rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-4">
          <div className="text-xs text-slate-400">Media Extra / gg</div>
          <div className="font-num text-xl font-bold text-slate-200 mt-1.5">
            {cur.gg.length > 0 ? `${fmtHours(cur.extra / cur.gg.length)}h` : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Media mensile</div>
        </div>
      </div>

      {/* Middle 2-Column Split: Weekly Strip + Unified Finance & Smart Planner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Weekly Strip */}
        <div className="lg:col-span-6 rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="font-display text-base font-bold text-white">Vista Settimanale</h2>
                <div className="text-xs text-blue-400 font-medium capitalize">{weekMonthLabel}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekStart(getMonday(new Date()))}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#1c2640] hover:bg-[#243154] text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                >
                  Oggi
                </button>
                <button
                  type="button"
                  aria-label="Settimana precedente"
                  onClick={() =>
                    setWeekStart(
                      new Date(
                        weekStart.getFullYear(),
                        weekStart.getMonth(),
                        weekStart.getDate() - 7,
                        12,
                        0,
                        0
                      )
                    )
                  }
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-[#1c2640] hover:bg-[#243154] border border-[#1e2d47] text-slate-200 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Settimana successiva"
                  onClick={() =>
                    setWeekStart(
                      new Date(
                        weekStart.getFullYear(),
                        weekStart.getMonth(),
                        weekStart.getDate() + 7,
                        12,
                        0,
                        0
                      )
                    )
                  }
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-[#1c2640] hover:bg-[#243154] border border-[#1e2d47] text-slate-200 cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {weekDays.map((d) => {
                const iso = toLocalISO(d);
                const isToday = iso === todayIso;
                const isFuture = iso > todayIso;
                const isSun = d.getDay() === 0;
                const isHol = isFestivo(iso);
                const rec = giorniByDate.get(iso);

                let dotClass = 'bg-white/10';
                if (isHol) dotClass = 'bg-purple-500';
                else if (isSun) dotClass = 'bg-emerald-500';
                else if (rec) {
                  if (rec.is_ferie) dotClass = 'bg-cyan-400';
                  else {
                    const c = calcExtra(rec.ore_totali, rec.is_sabato, false, settings);
                    dotClass = c.straordinarie > 0 ? 'bg-amber-400' : 'bg-blue-500';
                  }
                }

                const clickable = !isFuture && !isHol;

                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={!clickable}
                    onClick={() => (rec ? onOpenEdit(rec) : onGoAddDate(iso))}
                    className={`min-h-[76px] flex flex-col items-center justify-center gap-1.5 rounded-xl border transition-all p-1.5 ${
                      isToday
                        ? 'border-blue-400 bg-blue-500/15'
                        : 'border-[#1e2d47] bg-[#0b0f1a]/70'
                    } ${
                      clickable
                        ? 'hover:border-blue-500/60 hover:bg-[#1c2640] cursor-pointer'
                        : 'opacity-40 cursor-not-allowed'
                    }`}
                  >
                    <span className="text-[10px] font-semibold text-slate-400">
                      {DAYS_SHORT[d.getDay()]}
                    </span>
                    <div className="relative flex items-center justify-center">
                      <span
                        className={`font-num text-base font-bold ${
                          isHol ? 'text-purple-400' : 'text-white'
                        }`}
                      >
                        {d.getDate()}
                      </span>
                      {rec?.is_trasferta && !rec.is_ferie && (
                        <Plane className="h-2.5 w-2.5 text-blue-400 absolute -top-1 -right-3" />
                      )}
                    </div>
                    <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[#1e2d47] space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-400" /> Ferie
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Domenica
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-purple-500" /> Festivo
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-500" /> Standard
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> Extra
              </span>
            </div>
            <p className="text-center text-[11px] text-slate-500">
              Tocca un giorno per visualizzare, modificare o aggiungere le ore
            </p>
          </div>
        </div>

        {/* Unified Finance Benchmark & Smart Planner */}
        <div className="lg:col-span-6 rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-5 flex flex-col justify-between space-y-4">
          {/* Benchmark bar */}
          <div className="pb-4 border-b border-[#1e2d47]">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">Media Storica (12 mesi)</div>
                <div className="font-num text-xl font-bold text-white mt-0.5">
                  € {fmtEur(bench.avgRicavi)}
                </div>
              </div>
              <div className="text-right">
                <div
                  className={`text-xs font-semibold ${
                    benchDiff >= 0 ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {bench.avgRicavi > 0
                    ? benchDiff >= 0
                      ? 'Sopra media'
                      : 'Sotto media'
                    : 'Dati in raccolta'}
                </div>
                {bench.avgRicavi > 0 && (
                  <div className="font-num text-xs text-slate-300 mt-0.5">
                    {benchDiff >= 0 ? '+' : '-'}€ {fmtEur(Math.abs(benchDiff))}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-[#0b0f1a] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  benchDiff >= 0 ? 'bg-emerald-500' : 'bg-blue-500'
                }`}
                style={{ width: `${benchBarWidth}%` }}
              />
            </div>
          </div>

          {/* Smart Planner */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <label
                  htmlFor="smart-goal-input"
                  className="block text-xs font-semibold text-blue-400"
                >
                  Obiettivo {MONTHS_IT[curMonth - 1]}
                </label>
                <div className="flex items-baseline gap-1.5 mt-1">
                  <span className="font-num text-xl font-bold text-blue-400">€</span>
                  <input
                    id="smart-goal-input"
                    type="number"
                    step="10"
                    min="0"
                    max="100000"
                    value={goalDraft}
                    onChange={(e) => handleGoalChange(e.target.value)}
                    className="w-28 bg-transparent border-b-2 border-blue-500/40 focus:border-blue-400 font-num text-2xl font-bold text-white outline-none pb-0.5"
                  />
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-emerald-400 font-medium">Accumulati</div>
                <div className="font-num text-lg font-bold text-emerald-400 mt-0.5">
                  € {fmtEur(cur.totale)}
                </div>
              </div>
            </div>

            {/* Simulators */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#0b0f1a] border border-[#1e2d47] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">Simula Trasf.</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={planTrasferta}
                    onClick={() => setPlanTrasferta(!planTrasferta)}
                    className={`relative inline-flex h-6 w-10 items-center rounded-full transition-colors cursor-pointer ${
                      planTrasferta ? 'bg-blue-600' : 'bg-[#1c2640]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        planTrasferta ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                {planTrasferta && (
                  <div className="mt-2.5 flex gap-1.5">
                    <input
                      type="number"
                      min="0"
                      value={planTrasGiorni}
                      onChange={(e) => setPlanTrasGiorni(e.target.value)}
                      placeholder="Gg"
                      className="w-14 min-h-[34px] rounded-lg bg-[#151d2e] border border-[#1e2d47] text-center text-xs font-num text-white"
                    />
                    <select
                      value={planTrasTipo}
                      onChange={(e) =>
                        setPlanTrasTipo(e.target.value as Exclude<TariffaTrasferta, ''>)
                      }
                      className="flex-1 min-h-[34px] rounded-lg bg-[#151d2e] border border-[#1e2d47] px-2 text-xs text-white"
                    >
                      <option value="italia">ITA (€{settings.trasferta_italia})</option>
                      <option value="europa">EU (€{settings.trasferta_europa})</option>
                      <option value="extra_ue">Extra (€{settings.trasferta_extra_ue})</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#0b0f1a] border border-[#1e2d47] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">Simula Sabati</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={planSabato}
                    onClick={() => setPlanSabato(!planSabato)}
                    className={`relative inline-flex h-6 w-10 items-center rounded-full transition-colors cursor-pointer ${
                      planSabato ? 'bg-blue-600' : 'bg-[#1c2640]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        planSabato ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                {planSabato && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      value={planSabNum}
                      onChange={(e) => setPlanSabNum(e.target.value)}
                      className="w-full min-h-[34px] rounded-lg bg-[#151d2e] border border-[#1e2d47] text-center text-xs font-num text-white"
                    />
                    <span className="text-[11px] text-slate-400 shrink-0">sabati</span>
                  </div>
                )}
              </div>
            </div>

            {/* Smart Advice Output */}
            <div
              className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
                planResult.reached
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-blue-500/10 border-blue-500/25 text-slate-200'
              }`}
            >
              <div className="font-semibold text-white">{planResult.headline}</div>
              <div className="mt-1 text-slate-300">{planResult.detail}</div>
              {planResult.extraTip && (
                <div className="mt-1.5 text-[11px] text-slate-400">{planResult.extraTip}</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-semibold text-white">Ultimi 5 giorni</h3>
              <p className="text-[11px] text-slate-400">
                Soglia ordinaria {fmtHours(settings.ore_ordinarie)}h
              </p>
            </div>
            <Calendar className="h-4 w-4 text-blue-400/70 shrink-0" />
          </div>
          <RecentDaysChart giorniByDate={giorniByDate} settings={settings} />
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-semibold text-white">
                Andamento ore · {MONTHS_IT[curMonth - 1]}
              </h3>
              <p className="text-[11px] text-slate-400">
                {cur.gg.length} giorni registrati nel mese
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                Ord.
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Extra
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-cyan-400" />
                Ferie
              </span>
            </div>
          </div>
          <MonthlyBarChart
            year={curYear}
            month={curMonth}
            monthGiorni={cur.gg}
            settings={settings}
          />
        </div>

       <div className="lg:col-span-3 min-w-0 overflow-hidden rounded-2xl bg-[#151d2e] border border-[#1e2d47] p-5 flex flex-col justify-between">
          <div className="mb-3">
            <h3 className="text-xs font-semibold text-white">Distribuzione ore</h3>
            <p className="text-[11px] text-slate-400">Ripartizione percentuale</p>
          </div>
          <DistributionDonutChart
            ordWork={ordWorkHours}
            extra={cur.extra}
            ferieHours={ferieHours}
          />
        </div>
      </div>
    </div>
  );
};
