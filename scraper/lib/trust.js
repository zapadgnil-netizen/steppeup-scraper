/**
 * lib/trust.js — is this listing safe to put in front of a student?
 *
 * assessTrust(job) → { level, flags, reasons }
 *
 * Levels, worst to best:
 *   blocked      never stored, never shown — the post asks for money, documents,
 *                or card/dropper work. Non-negotiable.
 *   caution      shown with a warning — soft fraud signals (income promises,
 *                MLM copy, contact only in a private chat).
 *   community    a student submitted it; nobody has checked the employer.
 *   unverified   real source, but we cannot name a registered employer.
 *   moderated    commercial board with employer accounts, and the employer is
 *                named. That is all we actually know — hh warns about fake
 *                employers on its own platform, so this is NOT "verified".
 *   verified     state exchange or a partner we curated by hand, where the
 *                employer is a registered entity.
 *
 * WHY THIS FILE EXISTS: students are the demographic fraudsters aim at, and
 * this board aggregates two things fraudsters already use — open Telegram
 * channels and a public submit form. The Prosecutor General's office warns
 * about fake vacancies harvesting documents; the Interior Ministry found
 * "courier, no experience" ads recruiting students into a drug network; hh
 * warns about fake hh bots. A board that reprints those posts is worse than no
 * board, so fraud screening is a write-path gate, not a display nicety.
 *
 * Kazakh labour law gives us the single sharpest rule: a real employer never
 * charges the candidate. Anything demanding payment to be hired is blocked
 * outright, no scoring, no benefit of the doubt.
 *
 * Mirrored in index.html (assessTrust) so cards can badge rows that predate
 * this module — keep the two in sync, same as lib/filter.js.
 */

// Two JS regex traps bite hard here, and both silently pass everything:
//   1. \b does not work next to Cyrillic — emulate boundaries with lookarounds.
//   2. \w is [A-Za-z0-9_], so `предоплат\w*` never matches "предоплату".
// Hence the explicit letter class below. Use S for "any word ending", never \w.
const LET = 'a-zа-яёәіңғүұқөһ';
const B = `(?<![${LET}])`;   // left word boundary
const S = `[${LET}]*`;       // any word ending, Cyrillic included
const w = (alts) => new RegExp(`${B}(?:${alts})(?![${LET}])`, 'i');
const rx = (pattern) => new RegExp(pattern, 'i');

/**
 * HARD — one match blocks the listing.
 * Each of these is a demand made *of the candidate*, which no legitimate
 * employer makes. False positives here cost us one vacancy; false negatives
 * cost a student their documents or their money.
 */
const HARD = [
  {
    flag: 'upfront-payment',
    why: 'asks the candidate to pay to be hired',
    re: [
      w(`предоплат${S}|залог|задаток|депозит`),
      rx(`(?:внести|оплатит[ьe]|перевести|скинуть)\\s+(?:\\S+\\s+){0,2}?(?:\\d[\\d\\s]*|сумм|взнос|деньги|оплат)`),
      // "платная стажировка" and "стажировка платная" both occur.
      rx(`(?:платн${S}|за\\s+свой\\s+сч[её]т)\\s+(?:обучени|стажировк|курс|тренинг|практик)`),
      rx(`(?:обучени|стажировк|курс|практик|форм|спецодежд|инструмент)${S}\\s*[-–—:]?\\s*(?:платн${S}|стоит|цена)\\s*[-–—:]?\\s*(?:от\\s*)?\\d`),
      rx(`(?:вступительн|страхов|регистрационн|организационн)${S}\\s+(?:взнос|плат)`),
      rx(`оплат${S}\\s+за\\s+(?:трудоустройств|оформлени|собеседовани|место)`),
      rx(`(?:купить|приобрест[иь])\\s+(?:\\S+\\s+){0,2}?(?:набор|стартов|пакет|товар)${S}\\s+(?:за|на)\\s*\\d`),
    ],
  },
  {
    flag: 'document-harvest',
    why: 'wants identity documents or card details before any interview',
    re: [
      rx(`(?:паспорт|удостоверени)${S}(?:\\s+личности)?\\s*(?:\\S+\\s+){0,2}?(?:сраз|сейчас|срочно|до\\s+собеседовани|в\\s+(?:личк|лс|whatsapp|ватсап|telegram|телеграм))`),
      rx(`(?:фото|копи|скан|селфи)${S}\\s+(?:с\\s+)?(?:паспорт|удостоверени|документ|иин|карт)${S}`),
      rx(`(?:данные|реквизиты|номер)\\s+(?:банковской\\s+)?карт${S}`),
      rx(`(?:код\\s+из\\s+смс|смс-?код|одноразов${S}\\s+код|sms\\s*код)`),
      rx(`(?:доступ|логин|пароль)\\s+(?:\\S+\\s+){0,2}?(?:egov|екгов|банк|каспи|kaspi)`),
    ],
  },
  {
    flag: 'money-mule',
    why: 'card, cash-out or dropper work — criminal, and aimed at students',
    re: [
      w(`дроп${S}|обнал${S}`),
      rx(`(?:оформит[ьe]|открыт[ьe]|сдать|предоставит[ьe])\\s+(?:банковск${S}\\s+)?карт${S}\\s+(?:на\\s+себя|за\\s+вознагражд|в\\s+аренд)`),
      rx(`карт${S}\\s+на\\s+сво[ёе]\\s+имя`),
      rx(`(?:подставн|номинальн)${S}\\s+(?:лицо|директор|учредител)`),
      rx(`(?:транзит|перевод|прогон)${S}\\s+(?:денежных\\s+)?(?:средств)?${S}\\s*(?:через|по)\\s+(?:свою|сво[йю]|ваш|карт|сч[её]т)`),
      rx(`(?:p2p|п2п)\\s*(?:перевод|обмен|трейд)${S}\\s*(?:через|на)\\s+(?:свою|ваш|личн)`),
      rx(`(?:курьер|закладк)${S}\\s+(?:по\\s+)?(?:закладк|товар${S}\\s+без\\s+вопрос)`),
    ],
  },
  {
    flag: 'brand-impersonation',
    why: 'pretends to be an official bot or HR of a known brand',
    re: [
      rx(`(?:официальн${S}\\s+)?(?:бот|bot)\\s*(?:hh|headhunter|kaspi|каспи|halyk|халык|enbek|енбек)`),
      rx(`(?:hh|headhunter|kaspi|каспи|halyk|халык)\\s*[-_. ]?(?:официальн${S}\\s+)?(?:бот|bot|поддержк)`),
    ],
  },
];

/**
 * SOFT — a warning on its own; two or more and we stop showing it.
 * These describe posts that are *usually* fraud or junk but have honest
 * lookalikes (a real café really does pay daily), so they get a badge rather
 * than a delete.
 */
const SOFT = [
  {
    flag: 'unrealistic-pay',
    why: 'promises unusually high pay per day or week',
    re: [
      // Per-DAY/shift money is the tell. A monthly salary is normal and must not match.
      rx(`(?:доход|заработок|зарплат|получай|оплат|платим)${S}\\s*(?:от|до)?\\s*\\d[\\d\\s]{3,}\\s*(?:тг|₸|тенге|kzt)?\\s*(?:в|за|\\/)\\s*(?:день|сутки|смену)`),
      rx(`(?:от|до)\\s*\\d[\\d\\s]{4,}\\s*(?:тг|₸|тенге)\\s*(?:в|за|\\/)\\s*(?:день|сутки|смену|неделю)`),
      rx(`(?:быстр|л[её]гк|высок)${S}\\s+(?:деньги|доход|заработок)`),
      rx(`заработ${S}\\s+(?:без|с)\\s+(?:вложений|нуля)\\s*(?:от\\s*)?\\d`),
    ],
  },
  {
    flag: 'network-marketing',
    why: 'network marketing or "financial freedom" pitch, not a real vacancy',
    re: [
      w(`млм|mlm`),
      rx(`${B}сетев${S}\\s+маркетинг`),
      rx(`(?:финансов${S}\\s+(?:свобод|независим))|(?:пассивн${S}\\s+(?:доход|заработок))`),
      rx(`бизнес-?партн[её]р${S}|партн[её]р${S}\\s+в\\s+бизнес`),
      rx(`команд${S}\\s+лидеров|стан[ьи]\\s+лидером|построй\\s+(?:свою\\s+)?команду`),
      rx(`работа\\s+на\\s+себя|сам\\s+себе\\s+начальник`),
    ],
  },
  {
    flag: 'off-platform-only',
    why: 'only route in is a private chat, where scams move to hide',
    re: [
      rx(`(?:только|исключительно|писат[ьe]|пишите|обращаться|обращайтесь)\\s*(?:в|на|—|-|:)?\\s*(?:личк${S}|лс|whatsapp|ватсап|вотсап|telegram|телеграм|тг)(?![${LET}])`),
      rx(`(?:в|на)\\s+(?:whatsapp|ватсап|telegram|телеграм)\\s*(?:по\\s+номеру|\\+7|8\\s*7)`),
      rx(`(?:жми|переходи|нажми)\\s+(?:на\\s+)?(?:ссылк|кнопк|бот)`),
    ],
  },
  {
    flag: 'no-substance',
    why: 'income promise with no duties, employer or location',
    re: [
      rx(`работа\\s+(?:на\\s+дому|из\\s+дома|в\\s+телефоне)|подработка\\s+в\\s+телефоне`),
      rx(`(?:2|два)\\s*[-–]\\s*3\\s*часа\\s+в\\s+день`),
      rx(`(?:всему\\s+научим|опыт\\s+не\\s+нужен),?\\s*(?:доход|заработок)`),
    ],
  },
];

// Registered legal forms — RU, KZ and EN. A named legal entity is the cheapest
// real signal that somebody can be held responsible for the posting.
const LEGAL_FORM = /(?:^|\s|")(?:тоо|ао|ип|зао|оао|пк|тдо|жшс|ақ|жк|шжқ|мкқк|ксм|llp|llc|ltd|inc|jsc|gmbh)(?:\s|\.|,|"|$)/i;

// Placeholders normalize.js falls back to when a source gave us nothing.
const ANONYMOUS_COMPANY = rx(`^(?:компани${S}|организаци${S}|работодател${S}|employer|company|unknown|неизвестно|не\\s*указан${S})\\.?$`);

/**
 * Source trust tiers.
 *   official  — state exchange; employers post as registered entities and are
 *               legally obliged to be there (enbek.kz).
 *   moderated — commercial board with employer accounts and moderation (hh.kz).
 *   open      — public channel, anyone can post (Telegram).
 *   community — our own submit form.
 */
const SOURCE_TIER = {
  enbek_kz: 'official',
  enbek: 'official',
  hh_kz: 'moderated',
  hh: 'moderated',
  partner: 'official',    // paid / hand-curated direct employers
  telegram_career: 'open',
  telegram: 'open',
  community: 'community',
  user: 'community',
};

function sourceTier(source) {
  return SOURCE_TIER[String(source || '').toLowerCase()] || 'open';
}

/** Does the employer name look like somebody we could actually hold to account? */
function hasNamedEmployer(company) {
  const c = String(company || '').trim();
  if (!c || ANONYMOUS_COMPANY.test(c)) return false;
  if (LEGAL_FORM.test(c)) return true;
  // A plain brand name ("Kaspi", "Magnum") still names somebody; a bare word
  // shorter than three characters does not.
  return c.replace(/[^\p{L}\p{N}]/gu, '').length >= 3;
}

/**
 * Assess one listing. Accepts either a scraper Job or a DB row: it only reads
 * source, title, company, description, raw_text and source_channel.
 */
function assessTrust(job) {
  const j = job || {};
  const haystack = [j.title, j.description, j.raw_text].filter(Boolean).join('\n');
  const flags = [];
  const reasons = [];

  for (const rule of HARD) {
    if (rule.re.some((re) => re.test(haystack))) { flags.push(rule.flag); reasons.push(rule.why); }
  }
  if (flags.length) return { level: 'blocked', flags, reasons };

  const soft = [];
  for (const rule of SOFT) {
    if (rule.re.some((re) => re.test(haystack))) { soft.push(rule.flag); reasons.push(rule.why); }
  }
  // One soft signal is a warning a student can weigh. Two independent ones is a
  // pattern, and the post stops being worth the risk.
  if (soft.length >= 2) return { level: 'blocked', flags: soft, reasons };
  if (soft.length === 1) return { level: 'caution', flags: soft, reasons };

  const tier = sourceTier(j.source);
  const named = hasNamedEmployer(j.company);

  if (tier === 'community') {
    return { level: 'community', flags: [], reasons: ['submitted by a student, employer not checked yet'] };
  }
  if (!named) {
    return { level: 'unverified', flags: ['no-employer-name'], reasons: ['no identifiable employer on the posting'] };
  }
  if (tier === 'official') {
    return { level: 'verified', flags: [], reasons: ['state employment exchange, employer is a registered entity'] };
  }
  if (tier === 'moderated') {
    // Deliberately NOT 'verified'. 99% of this board is hh.kz with a company
    // name, so calling that verified would badge everything and mean nothing —
    // and would claim a check we never ran.
    return { level: 'moderated', flags: [], reasons: ['moderated job board, employer is named but not independently checked'] };
  }
  return { level: 'unverified', flags: [], reasons: ['open channel post; employer not independently confirmed'] };
}

/** Convenience gate for the write path. */
function isBlocked(job) {
  return assessTrust(job).level === 'blocked';
}

const TRUST_LEVELS = ['blocked', 'caution', 'community', 'unverified', 'moderated', 'verified'];

/** Levels where somebody identifiable stands behind the listing. */
const TRUSTED_LEVELS = ['moderated', 'verified'];

module.exports = {
  assessTrust, isBlocked, hasNamedEmployer, sourceTier,
  TRUST_LEVELS, TRUSTED_LEVELS, HARD, SOFT,
};
