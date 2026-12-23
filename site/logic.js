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
  months(from, to) {
    return (Math.floor(to / 10000) - Math.floor(from / 10000)) * 12 + (Math.floor(to / 100) % 100) - (Math.floor(from / 100) % 100);
  },
  // 금액은 모두 만 원, 비율은 %
  profit({ deposit = 0, setup = 0, rent = 0, fixed = 0, revenue = 0, variable = 0 }) {
    const keep = 1 - variable / 100, cost = rent + fixed;
    const at = rev => rev * keep - cost;
    const net = at(revenue);
    return { net, low: at(revenue * 0.8), cash: deposit + setup, breakEven: keep > 0 ? cost / keep : null, payback: net > 0 && setup > 0 ? setup / net : null };
  },
};
if (typeof module !== 'undefined') module.exports = Logic;
