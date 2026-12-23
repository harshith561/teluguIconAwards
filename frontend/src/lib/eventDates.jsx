import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api';

const IST = 'Asia/Kolkata';

export const EVENT_DATE_KEYS = [
  'nominations_open_date',
  'voting_open_date',
  'vote_display_off_date',
  'nominations_close_date',
  'voting_close_date',
  'event_date',
];

export const DEFAULT_EVENT_DATES = {
  nominations_open_date: '2026-12-25T00:00:00+05:30',
  voting_open_date: '2027-02-01T00:00:00+05:30',
  vote_display_off_date: '2027-04-03T00:00:00+05:30',
  nominations_close_date: '2027-04-05T23:59:59+05:30',
  voting_close_date: '2027-04-09T23:59:59+05:30',
  event_date: '2027-04-11 10:00:00',
};

export function parseEventDate(raw, fallbackIso) {
  const tryParse = (value) => {
    if (!value) return null;
    const s = String(value).trim();
    if (!s) return null;
    let normalized = s;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      normalized = `${s}T00:00:00+05:30`;
    } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) {
      normalized = `${s.replace(' ', 'T')}:00+05:30`;
    } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) {
      normalized = `${s.replace(' ', 'T')}+05:30`;
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
      normalized = `${s}:00+05:30`;
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) {
      normalized = `${s}+05:30`;
    }
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  return tryParse(raw) || tryParse(fallbackIso) || new Date();
}

function partsInIst(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === '24' ? '00' : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

export function toDatetimeLocal(raw, fallbackIso) {
  const d = parseEventDate(raw, fallbackIso);
  const p = partsInIst(d);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function toIstIso(datetimeLocal, seconds = '00') {
  if (!datetimeLocal) return '';
  const s = String(datetimeLocal).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
    return `${s}:${seconds}+05:30`;
  }
  const d = parseEventDate(s, s);
  const p = partsInIst(d);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${seconds}+05:30`;
}

export function toMysqlDatetime(datetimeLocal, seconds = '00') {
  if (!datetimeLocal) return '';
  const s = String(datetimeLocal).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
    return `${s.replace('T', ' ')}:${seconds}`;
  }
  const d = parseEventDate(s, s);
  const p = partsInIst(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${seconds}`;
}

const fmtDate = (date, options) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: IST, ...options }).format(date);

const fmtDateUS = (date, options) =>
  new Intl.DateTimeFormat('en-US', { timeZone: IST, ...options }).format(date);

const addDays = (date, days) => new Date(date.getTime() + days * 86400000);

export function buildEventDatesModel(rawMap = {}) {
  const raw = { ...DEFAULT_EVENT_DATES };
  for (const key of EVENT_DATE_KEYS) {
    if (rawMap[key]) raw[key] = rawMap[key];
  }

  const venue = (rawMap.event_venue || 'Hyderabad').trim() || 'Hyderabad';

  const d = {
    nominationsOpen: parseEventDate(raw.nominations_open_date, DEFAULT_EVENT_DATES.nominations_open_date),
    votingOpen: parseEventDate(raw.voting_open_date, DEFAULT_EVENT_DATES.voting_open_date),
    voteDisplayOff: parseEventDate(raw.vote_display_off_date, DEFAULT_EVENT_DATES.vote_display_off_date),
    nominationsClose: parseEventDate(raw.nominations_close_date, DEFAULT_EVENT_DATES.nominations_close_date),
    votingClose: parseEventDate(raw.voting_close_date, DEFAULT_EVENT_DATES.voting_close_date),
    eventDay: parseEventDate(raw.event_date, DEFAULT_EVENT_DATES.event_date),
  };

  const isSameDay = (a, b) =>
    fmtDate(a, { year: 'numeric', month: '2-digit', day: '2-digit' }) ===
    fmtDate(b, { year: 'numeric', month: '2-digit', day: '2-digit' });

  const voteOffParts = partsInIst(d.voteDisplayOff);
  const voteOffAtMidnight = voteOffParts.hour === '00' && voteOffParts.minute === '00';
  const voteDisplayLastDay = voteOffAtMidnight ? addDays(d.voteDisplayOff, -1) : d.voteDisplayOff;
  const acquisitionEnd = isSameDay(d.votingOpen, d.nominationsOpen) || d.votingOpen < d.nominationsOpen
    ? d.nominationsOpen
    : addDays(d.votingOpen, -1);

  const dmyLong = (dt) => fmtDate(dt, { day: 'numeric', month: 'long', year: 'numeric' });
  const dmyUpper = (dt) => dmyLong(dt).toUpperCase();
  const dmyPaddedUpper = (dt) => fmtDate(dt, { day: '2-digit', month: 'long', year: 'numeric' }).toUpperCase();
  const mdyLong = (dt) => fmtDateUS(dt, { month: 'long', day: 'numeric', year: 'numeric' });
  const mdyShort = (dt) => fmtDateUS(dt, { month: 'long', day: 'numeric' });
  const dmShort = (dt) => fmtDate(dt, { day: '2-digit', month: 'short' });
  const dmShortUpper = (dt) => dmShort(dt).toUpperCase();
  const dmYearShortUpper = (dt) => fmtDate(dt, { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  const time12 = (dt) =>
    fmtDateUS(dt, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();

  const fmt = {
    // Event day
    eventDmyLong: dmyLong(d.eventDay),            // 11 April 2027
    eventDmyUpper: dmyUpper(d.eventDay),          // 11 APRIL 2027
    eventMdyLong: mdyLong(d.eventDay),            // April 11, 2027
    eventMdyShort: mdyShort(d.eventDay),          // April 11
    eventDmShortUpper: dmShortUpper(d.eventDay),  // 11 APR
    eventDmYearShortUpper: dmYearShortUpper(d.eventDay), // 11 APR 2027
    eventTime: time12(d.eventDay),                // 10:00 AM

    // Nominations
    nomOpenDmyUpper: dmyPaddedUpper(d.nominationsOpen),
    nomOpenMdyLong: mdyLong(d.nominationsOpen),
    nomOpenDmShortUpper: dmShortUpper(d.nominationsOpen),
    nomOpenDmYearShortUpper: dmYearShortUpper(d.nominationsOpen),

    nomCloseDmyUpper: dmyPaddedUpper(d.nominationsClose),
    nomCloseMdyLong: mdyLong(d.nominationsClose),
    nomCloseDmShortUpper: dmShortUpper(d.nominationsClose),
    nomCloseDmYearShortUpper: dmYearShortUpper(d.nominationsClose),
    nomCloseTime: time12(d.nominationsClose),

    // Acquisition window (nominations open -> day before voting opens)
    acquisitionRangeUpper: isSameDay(d.nominationsOpen, acquisitionEnd)
      ? dmShortUpper(d.nominationsOpen)
      : `${dmShortUpper(d.nominationsOpen)} – ${dmShortUpper(acquisitionEnd)}`,

    // Voting
    voteOpenMdyLong: mdyLong(d.votingOpen),
    voteOpenMdyShort: mdyShort(d.votingOpen),
    voteOpenDmyLong: dmyLong(d.votingOpen),
    voteOpenDmShortUpper: dmShortUpper(d.votingOpen),
    voteOpenDmYearShortUpper: dmYearShortUpper(d.votingOpen),

    voteCloseMdyLong: mdyLong(d.votingClose),
    voteCloseMdyShort: mdyShort(d.votingClose),
    voteCloseDmyLong: dmyLong(d.votingClose),
    voteCloseDmShortUpper: dmShortUpper(d.votingClose),
    voteCloseDmYearShortUpper: dmYearShortUpper(d.votingClose),
    voteCloseTime: time12(d.votingClose),

    // Public vote display off
    voteOffDmyUpper: dmyPaddedUpper(d.voteDisplayOff),
    voteOffMdyShort: mdyShort(d.voteDisplayOff),
    voteOffDmShort: dmShort(d.voteDisplayOff),
    voteOffDmShortUpper: dmShortUpper(d.voteDisplayOff),
    voteOffDmYearShortUpper: dmYearShortUpper(d.voteDisplayOff),
    voteOffTime: time12(d.voteDisplayOff),
    voteOffAtMidnight,
    voteLastVisibleMdyShort: mdyShort(voteDisplayLastDay),
    voteLastVisibleDmShortUpper: dmShortUpper(voteDisplayLastDay),

    // Convenience ranges
    nomRangeShort: `${dmShort(d.nominationsOpen)} – ${dmShort(d.nominationsClose)}`,
    nomRangeUpper: `${dmyPaddedUpper(d.nominationsOpen)} – ${dmyPaddedUpper(d.nominationsClose)}`,
    voteRangeShort: `${dmShort(d.votingOpen)} – ${dmShort(d.votingClose)}`,
    voteRangeLong: `${dmyLong(d.votingOpen)} – ${dmyLong(d.votingClose)}`,
    voteLiveRangeUpper: `${dmShortUpper(d.votingOpen)} – ${dmShortUpper(voteDisplayLastDay)}`,
  };

  const milestones = [
    {
      key: 'nominations_open',
      target: d.nominationsOpen.toISOString(),
      label: 'NOMINATIONS OPEN IN',
      name: `NOMINATIONS OPEN · ${fmt.nomOpenDmyUpper}`,
      date: fmt.nomOpenDmYearShortUpper,
      t: 'Nominations Open',
      d: 'Self-nominations open for all 50 public-voting categories. Maximum 3 relevant categories per creator.',
    },
    {
      key: 'voting_open',
      target: d.votingOpen.toISOString(),
      label: 'VOTING OPENS IN',
      name: `VOTING OPENS · ${dmyPaddedUpper(d.votingOpen)}`,
      date: fmt.voteOpenDmYearShortUpper,
      t: 'Voting Opens',
      d: 'Public voting begins for approved nominees across all 50 eligible categories.',
    },
    {
      key: 'vote_display_off',
      target: d.voteDisplayOff.toISOString(),
      label: 'PUBLIC VOTE DISPLAY OFF IN',
      name: `PUBLIC VOTE DISPLAY OFF · ${fmt.voteOffDmyUpper}`,
      date: voteOffAtMidnight
        ? fmt.voteOffDmYearShortUpper
        : `${fmt.voteOffDmYearShortUpper} · ${fmt.voteOffTime}`,
      t: 'Public Vote Display Off',
      d: 'Live vote totals and public rankings are hidden. Voting remains open and the secure backend continues recording valid votes.',
    },
    {
      key: 'nominations_close',
      target: d.nominationsClose.toISOString(),
      label: 'NOMINATIONS CLOSE IN',
      name: `NOMINATIONS CLOSE · ${fmt.nomCloseDmyUpper}`,
      date: `${fmt.nomCloseDmYearShortUpper} · ${fmt.nomCloseTime}`,
      t: 'Nominations Close',
      d: 'New self-nominations stop. Verification and shortlisting continue.',
    },
    {
      key: 'voting_close',
      target: d.votingClose.toISOString(),
      label: 'VOTING CLOSES IN',
      name: `VOTING CLOSES · ${dmyPaddedUpper(d.votingClose)}`,
      date: `${fmt.voteCloseDmYearShortUpper} · ${fmt.voteCloseTime}`,
      t: 'Voting Closes',
      d: 'Voting stops. Final verification, duplicate checks, suspicious-activity review and vote reconciliation begin.',
    },
    {
      key: 'event_day',
      target: d.eventDay.toISOString(),
      label: 'THE ICONS ARE REVEALED IN',
      name: `EVENT DAY · ${fmt.eventDmyUpper}`,
      date: `${fmt.eventDmYearShortUpper} · ${fmt.eventTime}`,
      t: 'Winners Announced Live',
      d: `Winners are announced at ${venue}. No winner is displayed on the website before the official announcement.`,
    },
  ].sort((a, b) => new Date(a.target).getTime() - new Date(b.target).getTime());

  return { raw, dates: d, venue, fmt, milestones };
}

const DEFAULT_MODEL = buildEventDatesModel(DEFAULT_EVENT_DATES);

const EventDatesContext = createContext({
  ...DEFAULT_MODEL,
  loaded: false,
  refresh: async () => {},
});

export function EventDatesProvider({ children }) {
  const [settingsMap, setSettingsMap] = useState(DEFAULT_EVENT_DATES);
  const [loaded, setLoaded] = useState(false);

  const loadDates = useCallback(async (force = false) => {
    try {
      const data = await api.get('/settings', { force });
      if (Array.isArray(data)) {
        const next = { ...DEFAULT_EVENT_DATES };
        data.forEach((row) => {
          if (row?.setting_key && (EVENT_DATE_KEYS.includes(row.setting_key) || row.setting_key === 'event_venue')) {
            if (row.setting_value) next[row.setting_key] = row.setting_value;
          }
        });
        setSettingsMap(next);
      }
    } catch (_) {
      // Keep default fallback dates on error
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadDates(false);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadDates(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadDates]);

  const model = useMemo(() => buildEventDatesModel(settingsMap), [settingsMap]);

  const value = useMemo(
    () => ({
      ...model,
      loaded,
      refresh: () => loadDates(true),
    }),
    [model, loaded, loadDates]
  );

  return (
    <EventDatesContext.Provider value={value}>
      {children}
    </EventDatesContext.Provider>
  );
}

export function useEventDates() {
  return useContext(EventDatesContext);
}
