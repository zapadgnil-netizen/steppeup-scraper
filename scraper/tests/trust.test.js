/**
 * Trust screening tests.
 *
 * The BLOCKED cases are the fraud shapes Kazakh authorities and hh itself have
 * publicly warned about: pay-to-be-hired, document harvesting, and dropper /
 * card work advertised as "courier, no experience". The LEGIT cases are real
 * listing shapes from the live board. False positives here quietly delete
 * honest vacancies, so both directions are asserted.
 */

const test = require('node:test');
const assert = require('node:assert');

const { assessTrust, isBlocked, hasNamedEmployer, sourceTier } = require('../lib/trust');

// ── Must be blocked outright ────────────────────────────────────────────────
const SCAMS = {
  'paid training': {
    source: 'telegram_career', company: 'Компания',
    title: 'Менеджер по продажам',
    description: 'Стажировка платная — 25 000 тг за обучение. После обучения гарантируем трудоустройство.',
    expect: 'upfront-payment',
  },
  'registration fee': {
    source: 'telegram_career', company: 'ТОО Альфа',
    title: 'Оператор склада',
    description: 'Для оформления необходимо внести вступительный взнос. Форма и инструмент - платно от 10000 тг.',
    expect: 'upfront-payment',
  },
  'pay for placement': {
    source: 'community', company: 'Кадровое агентство',
    title: 'Помощник администратора',
    description: 'Оплата за трудоустройство 15000 тенге, после первой зарплаты вернём.',
    expect: 'upfront-payment',
  },
  'starter kit purchase': {
    source: 'telegram_career', company: 'ИП Ержанов',
    title: 'Консультант',
    description: 'Нужно приобрести стартовый набор за 30000 тг, далее чистый доход.',
    expect: 'upfront-payment',
  },
  'passport before interview': {
    source: 'telegram_career', company: 'ТОО Бета',
    title: 'Курьер',
    description: 'Отправьте фото удостоверения личности в личку для оформления.',
    expect: 'document-harvest',
  },
  'card details': {
    source: 'community', company: 'Магнум',
    title: 'Кассир',
    description: 'Для начисления зарплаты пришлите реквизиты карты и код из смс.',
    expect: 'document-harvest',
  },
  'egov credentials': {
    source: 'telegram_career', company: 'ТОО Гамма',
    title: 'Специалист по документам',
    description: 'Понадобится доступ к egov для оформления, пароль пришлите менеджеру.',
    expect: 'document-harvest',
  },
  'dropper work': {
    source: 'telegram_career', company: 'Компания',
    title: 'Курьер по городу',
    description: 'Требуются дропы, оплата сразу. Работа с закладками, товар без вопросов.',
    expect: 'money-mule',
  },
  'card rental': {
    source: 'telegram_career', company: 'ИП Смагулов',
    title: 'Финансовый помощник',
    description: 'Нужно оформить банковскую карту на себя за вознаграждение. Обнал, быстро.',
    expect: 'money-mule',
  },
  'nominal director': {
    source: 'community', company: 'ТОО Дельта',
    title: 'Помощник юриста',
    description: 'Оформим как номинальное лицо учредителя, ничего делать не нужно.',
    expect: 'money-mule',
  },
  'transit through your account': {
    source: 'telegram_career', company: 'Компания',
    title: 'Оператор платежей',
    description: 'Перевод средств через свою карту, комиссия ваша.',
    expect: 'money-mule',
  },
  'fake hh bot': {
    source: 'telegram_career', company: 'HeadHunter',
    title: 'Менеджер',
    description: 'Откликнуться через официальный бот hh, подтвердите данные.',
    expect: 'brand-impersonation',
  },
};

for (const [label, job] of Object.entries(SCAMS)) {
  test(`blocks ${label}`, () => {
    const res = assessTrust(job);
    assert.equal(res.level, 'blocked', `"${label}" should be blocked, got ${res.level} (${res.flags})`);
    assert.ok(res.flags.includes(job.expect), `expected flag ${job.expect}, got ${res.flags.join(',')}`);
    assert.equal(isBlocked(job), true);
  });
}

test('two independent soft signals block the post', () => {
  const res = assessTrust({
    source: 'telegram_career', company: 'ТОО Омега', title: 'Менеджер',
    description: 'Пассивный доход и финансовая свобода. Доход от 50 000 тг в день. Писать в личку.',
  });
  assert.equal(res.level, 'blocked');
  assert.ok(res.flags.length >= 2);
});

// ── Soft signals: warn, do not delete ───────────────────────────────────────
test('a single income promise is caution, not a block', () => {
  const res = assessTrust({
    source: 'telegram_career', company: 'ТОО Кафе Астана', title: 'Официант',
    description: 'Оплата 12 000 тг в день, смены по графику. Адрес: Астана, Кабанбай батыра.',
  });
  assert.equal(res.level, 'caution');
  assert.deepEqual(res.flags, ['unrealistic-pay']);
});

test('network marketing copy is flagged but not deleted', () => {
  // MLM is legal, so it gets a badge and the student decides. Two *different*
  // soft signals would block it; this post only trips the one.
  const res = assessTrust({
    source: 'telegram_career', company: 'ТОО Визион', title: 'Консультант',
    description: 'Ищем бизнес-партнёра в команду. Сетевой маркетинг, обучение бесплатно.',
  });
  assert.equal(res.level, 'caution');
  assert.deepEqual(res.flags, ['network-marketing']);
});

test('contact-only-in-DM is a caution flag', () => {
  const res = assessTrust({
    source: 'telegram_career', company: 'ТОО Строй', title: 'Помощник прораба',
    description: 'Обязанности: помощь на участке. Обращаться в whatsapp по номеру +7 701 000 00 00.',
  });
  assert.equal(res.level, 'caution');
  assert.ok(res.flags.includes('off-platform-only'));
});

// ── Genuine listings must survive untouched ─────────────────────────────────
const LEGIT = [
  {
    label: 'enbek state listing with legal entity',
    job: {
      source: 'enbek_kz', company: 'ТОО "Даму Консалтинг"', title: 'Помощник бухгалтера',
      description: 'Обязанности: ведение первичной документации, работа в 1С. Требования: студент 3-4 курса, без опыта. Условия: неполный день, оплата 150 000 тг.',
    },
    level: 'verified',
  },
  {
    label: 'hh listing with named employer',
    job: {
      source: 'hh_kz', company: 'Банк ЦентрКредит', title: 'Специалист по ипотеке',
      description: 'Обязанности: консультирование клиентов. Мы предлагаем обучение с нуля, график 5/2, оформление по ТК РК.',
    },
    level: 'moderated',
  },
  {
    label: 'hh listing with a brand name and no legal form',
    job: {
      source: 'hh_kz', company: 'Kaspi.kz', title: 'Стажёр в поддержку',
      description: 'Стажировка для студентов, гибкий график, оплачиваемая.',
    },
    level: 'moderated',
  },
  {
    label: 'telegram post from a university career channel',
    job: {
      source: 'telegram_career', company: 'KBTU Career Center', source_channel: 'kbtucareer',
      title: 'Стажировка в отдел маркетинга',
      description: 'Приглашаем студентов на оплачиваемую стажировку. Обязанности: ведение соцсетей, аналитика. Отправляйте резюме на career@kbtu.kz.',
    },
    level: 'unverified',
  },
  {
    label: 'moderated listing with no employer name',
    job: {
      source: 'hh_kz', company: 'Компания', title: 'Оператор колл-центра',
      description: 'График 5/2, обучение за счёт компании, оплата 200 000 тг.',
    },
    level: 'unverified',
  },
  {
    label: 'student submission',
    job: {
      source: 'community', company: 'Coffee Boom', title: 'Бариста',
      description: 'Подработка для студентов, смены вечером, обучение на месте.',
    },
    level: 'community',
  },
];

for (const { label, job, level } of LEGIT) {
  test(`keeps ${label} (${level})`, () => {
    const res = assessTrust(job);
    assert.equal(res.level, level, `expected ${level}, got ${res.level} (${res.flags.join(',')})`);
    assert.equal(isBlocked(job), false);
  });
}

test('legitimate "no experience, we will train" copy is not fraud', () => {
  // The exact phrasing real entry-level ads use. Blocking this would gut the board.
  const res = assessTrust({
    source: 'hh_kz', company: 'ТОО Ритейл Групп', title: 'Продавец-консультант',
    description: 'Опыт не требуется, всему научим. Обязанности: консультация покупателей, работа с кассой. Зарплата 180 000 тг в месяц.',
  });
  assert.notEqual(res.level, 'blocked');
});

test('a salary quoted per month is not an income promise', () => {
  const res = assessTrust({
    source: 'hh_kz', company: 'ТОО Логистика', title: 'Кладовщик',
    description: 'Заработная плата от 250 000 тг в месяц, официальное трудоустройство.',
  });
  assert.equal(res.level, 'moderated');
  assert.deepEqual(res.flags, []);
});

test('paid internship wording survives the upfront-payment rule', () => {
  // "оплачиваемая стажировка" means *they* pay *you* — the opposite of the scam.
  const res = assessTrust({
    source: 'hh_kz', company: 'Halyk Bank', title: 'Оплачиваемая стажировка в IT',
    description: 'Оплачиваемая стажировка 6 месяцев, стипендия 200 000 тг. Требования: студент 3 курса.',
  });
  assert.notEqual(res.level, 'blocked');
});

// ── Helper behaviour ────────────────────────────────────────────────────────
test('hasNamedEmployer rejects normalize.js placeholders', () => {
  assert.equal(hasNamedEmployer('Компания'), false);
  assert.equal(hasNamedEmployer(''), false);
  assert.equal(hasNamedEmployer('не указано'), false);
  assert.equal(hasNamedEmployer('ТОО "Астана Строй"'), true);
  assert.equal(hasNamedEmployer('ЖШС Қазақстан'), true);
  assert.equal(hasNamedEmployer('Magnum'), true);
});

test('a moderated board is never reported as verified', () => {
  // 99% of the live board is hh.kz with a company name. If that counted as
  // "verified" the badge would be on everything and inform nobody — and it
  // would claim a check nobody ran.
  const hh = assessTrust({ source: 'hh_kz', company: 'ТОО Ритейл', title: 'Продавец', description: 'График 5/2.' });
  const enbek = assessTrust({ source: 'enbek_kz', company: 'ТОО Ритейл', title: 'Продавец', description: 'График 5/2.' });
  assert.equal(hh.level, 'moderated');
  assert.equal(enbek.level, 'verified');
});

test('source tiers map to the right trust ceiling', () => {
  assert.equal(sourceTier('enbek_kz'), 'official');
  assert.equal(sourceTier('hh_kz'), 'moderated');
  assert.equal(sourceTier('telegram_career'), 'open');
  assert.equal(sourceTier('community'), 'community');
  assert.equal(sourceTier('something_new'), 'open');
});

test('assessTrust tolerates a bare DB row with missing fields', () => {
  assert.doesNotThrow(() => assessTrust({}));
  assert.doesNotThrow(() => assessTrust(null));
  assert.equal(assessTrust({ source: 'hh_kz', company: 'ТОО Тест', title: 'Менеджер' }).level, 'moderated');
});
