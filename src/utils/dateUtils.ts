export const ROME_TZ = 'Europe/Rome';
export const MIN_DAY_OFFSET = -60;
export const MAX_DAY_OFFSET = 60;

export function getDateKeyFromEpochMsRome(epochMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ROME_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));

  const yyyy = parts.find((p) => p.type === 'year')?.value || '2026';
  const mm = parts.find((p) => p.type === 'month')?.value || '01';
  const dd = parts.find((p) => p.type === 'day')?.value || '01';
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayDateKeyRome(): string {
  return getDateKeyFromEpochMsRome(Date.now());
}

export function parseIsoDateParts(
  dateKey: string
): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [yStr, mStr, dStr] = dateKey.split('-');
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10);
  const day = Number.parseInt(dStr, 10);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function shiftIsoDateKey(dateKey: string, deltaDays: number): string {
  const parsed = parseIsoDateParts(dateKey);
  if (!parsed) return getTodayDateKeyRome();
  const dt = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays, 12, 0, 0)
  );
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function diffIsoDateKeys(targetDateKey: string, baseDateKey: string): number {
  const t = parseIsoDateParts(targetDateKey);
  const b = parseIsoDateParts(baseDateKey);
  if (!t || !b) return 0;
  const tMs = Date.UTC(t.year, t.month - 1, t.day);
  const bMs = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((tMs - bMs) / 86_400_000);
}

export function clampDateKeyAroundToday(
  dateKey: string,
  todayKey = getTodayDateKeyRome()
): string {
  if (!parseIsoDateParts(dateKey)) return todayKey;
  const diff = diffIsoDateKeys(dateKey, todayKey);
  if (diff < MIN_DAY_OFFSET) return shiftIsoDateKey(todayKey, MIN_DAY_OFFSET);
  if (diff > MAX_DAY_OFFSET) return shiftIsoDateKey(todayKey, MAX_DAY_OFFSET);
  return dateKey;
}

export function formatFullItalianDate(dateKey: string): string {
  const parsed = parseIsoDateParts(dateKey);
  if (!parsed) return '';
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: ROME_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function formatHeaderDateBadge(
  dateKey: string,
  todayKey: string
): {
  prefix: string | null;
  shortDate: string;
  fullLabel: string;
  dayOffset: number;
} {
  const parsed = parseIsoDateParts(dateKey);
  const todayParsed = parseIsoDateParts(todayKey);
  if (!parsed) {
    return {
      prefix: 'Oggi',
      shortDate: '',
      fullLabel: '',
      dayOffset: 0,
    };
  }

  const dayOffset = diffIsoDateKeys(dateKey, todayKey);
  const prefix =
    dayOffset === 0
      ? 'Oggi'
      : dayOffset === -1
        ? 'Ieri'
        : dayOffset === -2
          ? '2gg fa'
          : dayOffset === -3
            ? '3gg fa'
            : dayOffset === 1
              ? 'Domani'
              : null;

  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  const sameYear = !todayParsed || parsed.year === todayParsed.year;

  const rawShort = new Intl.DateTimeFormat('it-IT', {
    timeZone: ROME_TZ,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    ...(sameYear ? {} : { year: '2-digit' }),
  }).format(dt);

  const cleanedShort = rawShort
    .replace(/\./g, '')
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');

  return {
    prefix,
    shortDate: cleanedShort,
    fullLabel: formatFullItalianDate(dateKey),
    dayOffset,
  };
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  isDisabled: boolean;
  isFullFeedRange: boolean;
}

export function buildCalendarMonthGrid(params: {
  year: number;
  month: number; // 1-12
  selectedDateKey: string;
  todayKey: string;
}): CalendarCell[] {
  const { year, month, selectedDateKey, todayKey } = params;
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startDowMondayFirst = (firstOfMonth.getUTCDay() + 6) % 7;

  const gridStartDateKey = shiftIsoDateKey(
    `${year}-${String(month).padStart(2, '0')}-01`,
    -startDowMondayFirst
  );

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const cellKey = shiftIsoDateKey(gridStartDateKey, i);
    const parts = parseIsoDateParts(cellKey)!;
    const diffFromToday = diffIsoDateKeys(cellKey, todayKey);
    cells.push({
      dateKey: cellKey,
      dayNumber: parts.day,
      inCurrentMonth: parts.year === year && parts.month === month,
      isToday: cellKey === todayKey,
      isSelected: cellKey === selectedDateKey,
      isDisabled: diffFromToday < MIN_DAY_OFFSET || diffFromToday > MAX_DAY_OFFSET,
      isFullFeedRange: diffFromToday >= -7 && diffFromToday <= 7,
    });
  }

  return cells;
}

export function formatMonthYearItalian(year: number, month: number): string {
  const dt = new Date(Date.UTC(year, month - 1, 15, 12, 0, 0));
  const raw = new Intl.DateTimeFormat('it-IT', {
    timeZone: ROME_TZ,
    month: 'long',
    year: 'numeric',
  }).format(dt);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}
