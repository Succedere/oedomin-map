// 화면과 상관없는 계산만 모아 둔 파일. 숫자가 이상하면 여기부터 본다.
const Logic = {
  // 파일 한 줄 → 다루기 쉬운 모양
  parse(file) {
    const ref = +file.generated.slice(0, 10).replaceAll('-', '');
    const yearAgo = ref - 10000; // 20261223 → 20251223
    const places = file.rows.map(([id, name, gu, dong, addr, lat, lng, open, close, status]) => ({
      id, name, gu, dong: dong || '동 모름', addr, lat, lng, open, close, status,
      isNew: open > yearAgo, isGone: close > yearAgo,
    }));
    return { ref, yearAgo, places, generated: file.generated };
  },
  count(places) {
    let alive = 0, fresh = 0, gone = 0, rest = 0;
    for (const p of places) {
      if (p.status === 0) alive++;
      if (p.status === 1) rest++;
      if (p.isNew) fresh++;
      if (p.isGone) gone++;
    }
    return { alive, fresh, gone, rest };
  },
  byYear(places, ref) {
    const last = Math.floor(ref / 10000), out = [];
    for (let y = 2012; y <= last; y++) out.push({ label: String(y), fresh: 0, gone: 0 });
    for (const p of places) {
      const a = out[Math.floor(p.open / 10000) - 2012], b = out[Math.floor(p.close / 10000) - 2012];
      if (a) a.fresh++;
      if (b) b.gone++;
    }
    return out;
  },
  byMonth(places, ref) {
    const out = [];
    let y = Math.floor(ref / 10000), m = Math.floor(ref / 100) % 100;
    for (let i = 0; i < 12; i++) {
      out.unshift({ key: y * 100 + m, label: `${m}월`, full: `${y}년 ${m}월`, fresh: 0, gone: 0 });
      if (--m === 0) { m = 12; y--; }
    }
    const at = new Map(out.map(o => [o.key, o]));
    for (const p of places) {
      const a = at.get(Math.floor(p.open / 100)), b = at.get(Math.floor(p.close / 100));
      if (a) a.fresh++;
      if (b) b.gone++;
    }
    return out;
  },
  groupBy(places, key) {
    const m = new Map();
    for (const p of places) {
      if (!m.has(p[key])) m.set(p[key], []);
      m.get(p[key]).push(p);
    }
    return [...m].map(([name, list]) => ({ name, ...Logic.count(list) }));
  },
  // 두 지점 사이 거리(m). 서울 안에서는 오차가 1m 이하
  meters(a, b) {
    const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
    return Math.hypot(x, y) * 6371008.8;
  },
  around(places, spot, radius) {
    const inside = [];
    for (const p of places) {
      if (p.lat == null) continue;
      const d = Logic.meters(spot, p);
      if (d <= radius) inside.push({ ...p, d });
    }
    inside.sort((a, b) => a.d - b.d);
    const lived = inside.filter(p => p.close && p.open).map(p => Logic.months(p.open, p.close)).sort((a, b) => a - b);
    return { ...Logic.count(inside), inside, closedAll: lived.length, median: lived.length ? lived[Math.floor(lived.length / 2)] : null };
  },
  // 동네 월세 시세. 그 동의 계약이 10건보다 적으면 구 전체로 넓힌다
  rentAt(file, gu, dong, band) {
    const get = (d, t) => { const r = file.rows.find(x => x[0] === gu && x[1] === d && x[2] === t && x[3] === band); return r && { n: r[4], deposit: r[5], rent: r[6], low: r[7], mid: r[8], high: r[9] }; };
    const wide = !((get(dong, 'a')?.n || 0) >= 10), d = wide ? '' : dong, all = get(d, 'a');
    return all ? { gu, dong, wide, found: get(dong, 'a')?.n || 0, all, v: get(d, 'v'), h: get(d, 'h') } : null;
  },
  // 보증금 1,000만 원 = 월세 5만 원으로 바꿔 합친 값(만 원)
  even(deposit, rent) { return (rent || 0) + (deposit || 0) / 200; },
  months(from, to) {
    return (Math.floor(to / 10000) - Math.floor(from / 10000)) * 12 + (Math.floor(to / 100) % 100) - (Math.floor(from / 100) % 100);
  },
  // 역 이름마다 가장 가까운 지점. 호선은 모아서 보여 준다
  stationsNear(stations, spot, n = 3) {
    const m = new Map();
    for (const [raw, route, lat, lng] of stations) {
      const name = raw === '서울' ? '서울역' : raw, d = Logic.meters(spot, { lat, lng }), s = m.get(name) || { name, d, routes: [] };
      s.d = Math.min(s.d, d); s.routes.push(route); m.set(name, s);
    }
    return [...m.values()].sort((a, b) => a.d - b.d).slice(0, n);
  },
  // 걷는 시간: 길은 직선보다 1.3배 길고 1분에 67m 걷는다고 봄
  walk: d => Math.max(1, Math.round(d * 1.3 / 67)),
  // 서울에서 영업 중인 숙소마다 반경 안의 다른 숙소 수. 후보지가 얼마나 붐비는지 비교하는 기준
  crowd(places, radius) {
    const live = places.filter(p => p.status === 0 && p.lat != null), size = radius / 111000, grid = new Map(), cell = p => [Math.floor(p.lat / size), Math.floor(p.lng * 0.79 / size)];
    for (const p of live) { const k = cell(p).join(); grid.has(k) ? grid.get(k).push(p) : grid.set(k, [p]); }
    return live.map(p => {
      const [a, b] = cell(p); let c = -1;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(`${a + i},${b + j}`) || []) if (Logic.meters(p, q) <= radius) c++;
      return c;
    }).sort((a, b) => a - b);
  },
  below(sorted, v) { let i = 0; while (i < sorted.length && sorted[i] < v) i++; return sorted.length ? i / sorted.length * 100 : 0; },
  middle: a => a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null,
  // 등록하고 3년 넘은 곳 가운데 지금도 영업 중인 비율
  survive(places, ref) {
    const old = places.filter(p => p.open && p.open < ref - 30000);
    return { n: old.length, rate: old.length ? old.filter(p => p.status === 0).length / old.length * 100 : null };
  },
  // 1박 요금으로 월 입금액 계산. 30일 중 금·토 8.7박, 나머지 21.3박
  income({ wk = 0, we = 0, occ = 0, fee = 0 }) { return (wk * 21.3 + we * 8.7) * occ / 100 * (1 - fee / 100); },
  // 청소·세탁비(만 원). 1박 요금으로 계산할 때만: 30일 중 찬 날을 평균 숙박일수로 나눈 횟수만큼 든다
  cleaning({ byRate, clean = 0, stay = 0 }, occ) { return byRate && clean > 0 && stay > 0 ? 30 * occ / 100 / Math.max(stay, 1) * clean : 0; },
  // 금액은 모두 만 원, 비율은 %. revenue는 플랫폼 수수료를 뺀 월 입금액
  profit(c) {
    const { deposit = 0, setup = 0, rent = 0, fixed = 0, variable = 0, occ = 0 } = c, revenue = c.byRate ? Logic.income(c) : c.revenue || 0;
    const keep = 1 - variable / 100, cost = rent + fixed, wash = Logic.cleaning(c, occ), at = (rev, w = wash) => rev * keep - cost - w, net = at(revenue);
    const breakEven = keep > 0 ? (cost + wash) / keep : null;
    // 예약률 1%p마다 늘어나는 입금액과 청소비. 둘 다 예약률에 비례해서 본전 예약률을 바로 구한다
    const per = c.byRate ? Logic.income({ ...c, occ: 1 }) * keep - Logic.cleaning(c, 1) : 0;
    const payback = net > 0 && setup > 0 ? setup / net : null, breakOcc = c.byRate ? (per > 0 ? cost / per : Infinity) : null;
    return { revenue, net, wash, low: at(revenue * 0.8), cash: deposit + setup, breakEven, payback, breakOcc, margin: revenue > 0 ? net / revenue * 100 : null, atOcc: o => at(Logic.income({ ...c, occ: o }), Logic.cleaning(c, o)) };
  },
  // 계약 전에 볼 기준 네 가지. 본전 예약률은 1박 요금으로 계산할 때만 본다
  gates(c, r) {
    const out = [
      ['순이익률', r.margin == null ? '—' : `${Math.round(r.margin)}%`, '입금액의 30% 이상 남음', r.margin != null && r.margin >= 30],
      ['들인 돈 회수', c.setup > 0 ? (r.payback ? `${Math.ceil(r.payback)}개월` : '회수 못 함') : '들인 돈 없음', '12개월 안에 회수', !(c.setup > 0) || (r.payback != null && r.payback <= 12)],
      ['입금 20% 줄 때', r.low >= 0 ? '흑자' : '적자', '그래도 손해가 아님', r.low >= 0],
    ];
    if (c.byRate) out.splice(2, 0, ['본전 예약률', isFinite(r.breakOcc) && r.breakOcc <= 100 ? `${Math.ceil(r.breakOcc)}%` : '다 차도 손해', '60% 이하', r.breakOcc <= 60]);
    return out;
  },
  // 입지 점수: 1점에서 시작해 맞는 조건마다 1점. 자료로 잴 수 있는 것만 본다
  spotScore({ walkMin, sightM, oldRate, seoulOld }) {
    const checks = [
      ['가까운 역까지 걸어서 15분 이내', walkMin != null && walkMin <= 15],
      ['가까운 역까지 걸어서 10분 이내', walkMin != null && walkMin <= 10],
      ['관광지가 3km 안(대중교통 30분 안팎)', sightM != null && sightM <= 3000],
      ['3년 넘게 버틴 주변 숙소 비율이 서울 평균 이상', oldRate != null && seoulOld != null && oldRate >= seoulOld],
    ];
    return { score: 1 + checks.filter(x => x[1]).length, checks };
  },
  // ---- 요금 추천 ----
  // 날짜는 '2027-01-08' 같은 글자, 금액은 만 원. 요금은 모두 '하룻밤'을 단위로 계산한다
  addDays(date, n) { return new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); },
  daysTo: (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5),
  weekday: date => new Date(date + 'T00:00:00Z').getUTCDay(),
  isOff: date => [0, 6].includes(Logic.weekday(date)) || date in HOLIDAYS,
  // 아직 비어 있을 때 목표에서 최저 쪽으로 얼마나 내려왔나 (0 = 목표, 1 = 최저)
  step: (left, lead) => !lead || left >= lead ? 0 : left >= lead / 2 ? 1 / 3 : left >= 3 ? 2 / 3 : 1,
  // 그날 밤의 목표 입금액. 다음 날이 쉬는 날이면 주말 요금을 받는다
  night(rule, date, today) {
    const s = rule.seasons[rule.months[+date.slice(5, 7) - 1]], high = Logic.isOff(Logic.addDays(date, 1)), left = Logic.daysTo(today, date);
    const goal = high ? s.high : s.low, min = high ? s.highMin : s.lowMin, special = rule.special.find(x => x.from <= date && date <= x.to);
    if (!goal) return null;
    const step = min && min < goal ? Logic.step(left, rule.lead) : 0, up = 1 + (special?.pct || 0) / 100;
    return { date, left, high, season: s.name, step, special, goal: goal * up, target: (goal - (goal - (min || goal)) * step) * up };
  },
  // 할인은 하나씩 차례로 곱한다. 10%와 10%면 20%가 아니라 19%
  after: offs => offs.reduce((v, o) => v * (1 - o / 100), 1),
  // 인원에 따른 요금: 요금에 든 인원보다 적으면 할인(부킹닷컴 방식), 많으면 추가 요금(에어비앤비 방식). [곱할 값, 더할 값]
  byGuests(p, guests) {
    if (!p.people || guests === p.people) return [1, 0];
    return guests > p.people ? [1, (guests - p.people) * p.extra] : [1 - (p.less[p.people - guests - 1] ?? p.less.at(-1) ?? 0) / 100, 0];
  },
  // 목표 입금액을 받으려면 플랫폼에 넣을 1박 요금. 1,000원 단위
  price(target, p, guests) { const [x, more] = Logic.byGuests(p, guests); return Math.round((target / (1 - p.fee / 100) / Logic.after(p.offs) - more) / x * 10) / 10; },
  // 예약 한 건: 게스트가 내는 돈과 내 통장에 들어올 돈
  stay(p, prices, guests) {
    const n = prices.length, offs = n >= 28 && p.month.length ? p.month : n >= 7 && p.week.length ? p.week : p.offs, [x, more] = Logic.byGuests(p, guests);
    const pays = prices.reduce((a, v) => a + (v * x + more) * Logic.after(offs), 0) + p.clean;
    return { offs, long: offs !== p.offs, pays, gets: pays * (1 - p.fee / 100) };
  },
  // 같은 요금이 이어지는 날끼리 묶기
  runs(list) {
    const out = [];
    for (const x of list) { const a = out.at(-1); a && a.price === x.price && Logic.addDays(a.to, 1) === x.date ? a.to = x.date : out.push({ from: x.date, to: x.date, price: x.price }); }
    return out;
  },
};
// 관공서 공휴일과 대체공휴일 (우주항공청 2027년 월력요항). 임시공휴일이 생기거나 해가 바뀌면 여기에 더한다
const HOLIDAYS = {
  '2026-12-25': '성탄절', '2027-01-01': '신정', '2027-02-06': '설 연휴', '2027-02-07': '설날', '2027-02-08': '설 연휴', '2027-02-09': '설 대체공휴일', '2027-03-01': '삼일절',
  '2027-05-01': '노동절', '2027-05-03': '노동절 대체공휴일', '2027-05-05': '어린이날', '2027-05-13': '부처님오신날', '2027-06-06': '현충일', '2027-07-17': '제헌절', '2027-07-19': '제헌절 대체공휴일',
  '2027-08-15': '광복절', '2027-08-16': '광복절 대체공휴일', '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴', '2027-10-03': '개천절', '2027-10-04': '개천절 대체공휴일',
  '2027-10-09': '한글날', '2027-10-11': '한글날 대체공휴일', '2027-12-25': '성탄절', '2027-12-27': '성탄절 대체공휴일', '2028-01-01': '신정',
};
if (typeof module !== 'undefined') module.exports = Object.assign(Logic, { HOLIDAYS });
