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
  // 금액은 모두 만 원, 비율은 %. revenue는 플랫폼 수수료를 뺀 월 입금액
  profit(c) {
    const { deposit = 0, setup = 0, rent = 0, fixed = 0, variable = 0 } = c, revenue = c.byRate ? Logic.income(c) : c.revenue || 0;
    const keep = 1 - variable / 100, cost = rent + fixed, at = rev => rev * keep - cost, net = at(revenue), breakEven = keep > 0 ? cost / keep : null;
    const full = c.byRate ? Logic.income({ ...c, occ: 100 }) : 0;
    return { revenue, net, low: at(revenue * 0.8), cash: deposit + setup, breakEven, payback: net > 0 && setup > 0 ? setup / net : null, breakOcc: full && breakEven != null ? breakEven / full * 100 : null, atOcc: occ => at(Logic.income({ ...c, occ })) };
  },
};
if (typeof module !== 'undefined') module.exports = Logic;
