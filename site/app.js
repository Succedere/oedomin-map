{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const n0 = v => Math.round(v).toLocaleString('ko-KR');
const man = v => { // 만 원 단위 숫자 → '1억 2,000만 원'
  const n = Math.round(Math.abs(v)), e = Math.floor(n / 10000), m = n % 10000;
  return n ? (v < 0 ? '−' : '') + [e ? n0(e) + '억' : '', m ? n0(m) + '만' : ''].filter(Boolean).join(' ') + ' 원' : '0원';
};
const day = d => d ? `${Math.floor(d / 10000)}.${Math.floor(d / 100) % 100}.${d % 100}.` : '모름';
const color = k => { const s = document.createElement('i'); s.style.color = `var(--${k})`; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };

// 지도
const map = L.map('map', { preferCanvas: true, zoomControl: false }).setView([37.5665, 126.978], 12);
L.control.zoom({ position: 'topright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
// 브이월드(국토교통부 공간정보): 용도지역 그림, 후보지의 용도지역 이름, 주소 찾기
const VW = window.CONFIG?.vworld || '';
const vworld = (path, params) => new Promise((ok, no) => { // 다른 주소의 자료라서 script 태그로 받는 방식(JSONP)을 쓴다
  const cb = 'vw' + Math.random().toString(36).slice(2), s = document.createElement('script'), end = f => v => { clearTimeout(t); delete window[cb]; s.remove(); f(v); };
  const t = setTimeout(() => end(no)(new Error('시간 초과')), 10000);
  window[cb] = end(ok); s.onerror = end(no);
  s.src = `https://api.vworld.kr/req/${path}?${new URLSearchParams({ ...params, format: 'json', key: VW, domain: location.origin, callback: cb })}`;
  document.head.append(s);
});
// 실패하면 연결 문제인지 키 문제인지 알 수 있게 이유를 담아 던진다
const askVworld = async (path, params) => {
  const { response: r } = await vworld(path, params).catch(() => { throw Object.assign(new Error('브이월드에 연결하지 못했습니다. 해외이거나 회사 망이면 막힐 수 있습니다.'), { offline: true }); });
  if (r?.status === 'ERROR') throw new Error(`브이월드 답변: ${r.error?.text || r.error?.code || '이유 없음'}`);
  return r;
};
let zoneLayer = null;
if (VW) {
  $('zone').hidden = false;
  map.createPane('zone').style.zIndex = 250;
  zoneLayer = L.tileLayer.wms('https://api.vworld.kr/req/wms', { pane: 'zone', layers: 'lt_c_uq111', styles: 'lt_c_uq111', format: 'image/png', transparent: true, version: '1.3.0', opacity: .5, key: VW, domain: location.origin, attribution: '용도지역 © 브이월드' });
  let got = 0, bad = 0;
  const say = t => { $('zonemsg').textContent = t; $('zonemsg').hidden = !t; };
  zoneLayer.on('loading', () => { got = bad = 0; }).on('tileload', () => { got++; say(''); }).on('tileerror', () => { bad++; }).on('load', async () => {
    if (got || !bad) return;
    say('색을 불러오지 못했습니다. 이유를 확인하는 중입니다.');
    const why = await zoneAt(37.5665, 126.978).then(() => '브이월드 지도 그림만 응답하지 않습니다. 잠시 뒤 다시 켜 보세요.', e => e.message);
    if (!got && $('zoneon').checked) say(why);
  });
  $('zoneon').onchange = e => { say(''); e.target.checked ? zoneLayer.addTo(map) : zoneLayer.remove(); $('zonekey').hidden = !e.target.checked; };
}
const zoneAt = (lat, lng) => askVworld('data', { service: 'data', request: 'GetFeature', data: 'LT_C_UQ111', geomFilter: `POINT(${lng} ${lat})`, geometry: 'false', crs: 'EPSG:4326', size: '10' });
const zones = new Map(); // '위도,경도' → 용도지역 이름
let zoneFail = null; // 마지막 실패 { at, why }
const askZone = async () => {
  const at = `${C.lat},${C.lng}`;
  if (!VW || C.lat == null || zones.has(at)) return;
  zones.set(at, '확인 중'); zoneFail = null;
  try {
    const r = await zoneAt(C.lat, C.lng), names = (r?.result?.featureCollection?.features || []).map(f => f.properties?.uname).filter(Boolean);
    zones.set(at, names.length ? [...new Set(names)].join(', ') : '정보 없음');
  } catch (e) { zones.delete(at); zoneFail = { at, why: e.message }; }
  if (at === `${C.lat},${C.lng}`) drawSite();
};
const findAddress = async q => { // 못 찾으면 null, 물어보지도 못했으면 오류
  const address = /서울/.test(q) ? q : '서울특별시 ' + q;
  let failed = null, answered = false;
  for (const type of ['road', 'parcel']) {
    try {
      const r = await askVworld('address', { service: 'address', request: 'getcoord', version: '2.0', crs: 'epsg:4326', address, refine: 'true', type });
      if (r?.status === 'OK') return [+r.result.point.y, +r.result.point.x];
      answered = true;
    } catch (e) { if (e.offline) throw e; failed = e; }
  }
  if (failed && !answered) throw failed;
  return null;
};
// 후보지가 있는 동. 브이월드로 정확히 묻고, 못 물으면 가장 가까운 숙소의 동을 쓴다
const spots = new Map();
const askDong = async () => {
  const at = `${C.lat},${C.lng}`;
  if (!VW || C.lat == null || spots.has(at)) return;
  spots.set(at, null);
  try {
    const r = await askVworld('address', { service: 'address', request: 'getAddress', version: '2.0', crs: 'epsg:4326', point: `${C.lng},${C.lat}`, type: 'PARCEL', zipcode: 'false', simple: 'false' });
    const s = [].concat(r?.result || [])[0]?.structure;
    if (s?.level2 && s.level4L) spots.set(at, { gu: s.level2, dong: s.level4L });
  } catch { return; }
  if (at === `${C.lat},${C.lng}`) { drawRent(); drawPrompt(); }
};
const whereIs = () => spots.get(`${C.lat},${C.lng}`) || Logic.around(D.places, C, 3000).inside[0] || null;
const KIND = { alive: '1년 넘게 영업', fresh: '최근 1년 신규', gone: '최근 1년 폐업' };
const kindOf = p => p.status === 0 ? (p.isNew ? 'fresh' : 'alive') : p.isGone ? 'gone' : null;
const layers = { gone: L.layerGroup(), alive: L.layerGroup().addTo(map), fresh: L.layerGroup().addTo(map) };

let ST = [], D = null, RENT = null, area = { gu: '', dong: '' }, metric = 'alive', all = false;
let C = null, pin = null, ring = null;
const fresh = () => ({ id: null, name: '', lat: null, lng: null, radius: 300, calc: { byRate: true, fee: 15.5 }, checks: {}, home: {} });
C = fresh();

const scope = () => D.places.filter(p => (!area.gu || p.gu === area.gu) && (!area.dong || p.dong === area.dong));
const figs = (el, c) => { el.innerHTML = Object.entries({ alive: '영업 중', fresh: '1년 신규', gone: '1년 폐업' }).map(([k, t]) => `<div><dt>${t}</dt><dd>${n0(c[k])}</dd></div>`).join(''); };

const drawMap = () => {
  const col = Object.fromEntries(Object.keys(KIND).map(k => [k, color(k)])), edge = color('bg');
  for (const l of Object.values(layers)) l.clearLayers();
  for (const p of D.places) {
    const k = kindOf(p);
    if (!k || p.lat == null) continue;
    L.circleMarker([p.lat, p.lng], { radius: 5, weight: 1, color: edge, fillColor: col[k], fillOpacity: .9, bubblingMouseEvents: false })
      .on('click', () => {
        const q = encodeURIComponent(p.name.replaceAll(',', ' '));
        L.popup().setLatLng([p.lat, p.lng]).setContent(`<b>${esc(p.name)}</b><br>${esc(p.addr)}<br>${KIND[k]} · 등록 ${day(p.open)}${p.close ? ` · 폐업 ${day(p.close)}` : ''}<br><a target="_blank" rel="noopener" href="https://map.kakao.com/link/map/${q},${p.lat},${p.lng}">카카오맵에서 보기</a>`).openOn(map);
      }).addTo(layers[k]);
  }
};

// 막대그림 (신규와 폐업)
const chart = (el, rows) => {
  const w = el.clientWidth || 380, H = 170, L0 = 40, B = 24, T = 8, max = Math.max(4, ...rows.flatMap(r => [r.fresh, r.gone]));
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(s => max / s <= 4) || 10000, top = Math.ceil(max / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top), band = (w - L0) / rows.length, bw = Math.min(12, (band - 6) / 2), gap = band < 34 ? 2 : 1;
  const bar = (x, v, k) => { const h = y(0) - y(v), r = Math.min(4, h, bw / 2); return v ? `<path fill="var(--${k})" d="M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z"/>` : ''; };
  let s = '';
  for (let v = 0; v <= top; v += step) s += `<line x1="${L0}" x2="${w}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L0 - 6}" y="${y(v) + 4}" text-anchor="end">${n0(v)}</text>`;
  rows.forEach((r, i) => {
    const x = L0 + band * i, c = x + band / 2, tip = `${r.full || r.label + '년'}\n신규 ${n0(r.fresh)} · 폐업 ${n0(r.gone)}`;
    s += `<g tabindex="0" data-tip="${tip}" aria-label="${tip.replace('\n', ' ')}"><rect class="hit" x="${x}" y="${T}" width="${band}" height="${H - T - B}"/>${bar(c - bw - 1, r.fresh, 'fresh')}${bar(c + 1, r.gone, 'gone')}</g>`;
    if ((rows.length - 1 - i) % gap === 0) s += `<text x="${c}" y="${H - 6}" text-anchor="middle">${r.label.length === 4 && band < 40 ? '’' + r.label.slice(2) : r.label}</text>`;
  });
  el.innerHTML = `<div class="legend"><span><i class="dot" style="background:var(--fresh)"></i>신규</span><span><i class="dot" style="background:var(--gone)"></i>폐업</span></div><svg viewBox="0 0 ${w} ${H}">${s}</svg><details><summary>표로 보기</summary><table><tr><th>기간</th><th>신규</th><th>폐업</th></tr>${rows.map(r => `<tr><td>${r.full || r.label + '년'}</td><td>${n0(r.fresh)}</td><td>${n0(r.gone)}</td></tr>`).join('')}</table></details>`;
};

const drawMarket = () => {
  const list = scope(), c = Logic.count(list);
  $('crumb').innerHTML = [['', '', '서울'], ...(area.gu ? [[area.gu, '', area.gu]] : []), ...(area.dong ? [[area.gu, area.dong, area.dong]] : [])]
    .map(([g, d, t], i, a) => i < a.length - 1 ? `<button type="button" data-g="${esc(g)}" data-d="${esc(d)}">${esc(t)}</button><span>›</span>` : `<span>${esc(t)}</span>`).join('');
  figs($('figs'), c);
  chart($('years'), Logic.byYear(list, D.ref));
  chart($('months'), Logic.byMonth(list, D.ref));
  const key = area.gu ? 'dong' : 'gu', rows = Logic.groupBy(D.places.filter(p => !area.gu || p.gu === area.gu), key).sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name, 'ko'));
  const max = Math.max(1, ...rows.map(r => r[metric])), shown = all ? rows : rows.slice(0, 12);
  $('rankh').textContent = area.gu ? `${area.gu}의 동` : '구별 순서';
  $('rank').innerHTML = shown.map(r => `<li><button type="button" data-n="${esc(r.name)}" data-tip="영업 중 ${n0(r.alive)}\n1년 신규 ${n0(r.fresh)} · 1년 폐업 ${n0(r.gone)}"><span>${esc(r.name)}</span><i style="width:${r[metric] / max * 100}%;background:var(--${metric})"></i><em>${n0(r[metric])}</em></button></li>`).join('');
  $('more').hidden = rows.length <= 12;
  $('more').textContent = all ? '줄여 보기' : `${rows.length}개 모두 보기`;
};
const go = (gu, dong) => {
  area = { gu, dong }; all = false; drawMarket();
  const pts = scope().filter(p => p.lat != null && kindOf(p)).map(p => [p.lat, p.lng]);
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 17 });
};

// 후보지
const CALC = [['deposit', '보증금', '만 원'], ['setup', '가구·공사·인허가', '만 원'], ['rent', '월세', '만 원'], ['fixed', '관리비·공과금(월)', '만 원'],
  ['wk', '평일 1박 요금', '만 원', 1], ['we', '금·토 1박 요금', '만 원', 1], ['occ', '예약률', '%', 1], ['fee', '플랫폼 수수료', '%', 1], ['clean', '청소·세탁 1회', '만 원', 1], ['stay', '평균 숙박', '박', 1], ['revenue', '월 입금액(수수료 뺀 뒤)', '만 원', 0], ['variable', '소모품 등(입금액의)', '%']];
// 외국인 여행자가 많이 찾는 곳. 위치는 대표 지점 하나로 잡음
const SIGHTS = [['명동', 37.5636, 126.985], ['경복궁', 37.576, 126.9769], ['인사동', 37.574, 126.9858], ['북촌한옥마을', 37.5826, 126.9836], ['익선동', 37.5742, 126.9895], ['광장시장', 37.5701, 126.9996], ['동대문디자인플라자', 37.5665, 127.0092], ['대학로', 37.5805, 127.0028], ['남산서울타워', 37.5512, 126.9882], ['이태원', 37.5345, 126.9946], ['홍대거리', 37.5551, 126.9236], ['연남동 경의선숲길', 37.561, 126.925], ['망원시장', 37.5561, 126.9062], ['신촌·이대', 37.5588, 126.9425], ['성수동 연무장길', 37.5427, 127.056], ['강남역', 37.4979, 127.0276], ['코엑스', 37.5118, 127.0592], ['잠실 롯데월드', 37.5111, 127.098], ['여의도한강공원', 37.5284, 126.933]];
const km = d => d < 950 ? `${Math.round(d / 10) * 10}m` : `${(d / 1000).toFixed(1)}km`;
const cache = {}, seoul = () => cache.seoul ||= (() => { const live = D.places.filter(p => p.status === 0 && p.lat != null), c = Logic.count(D.places); return { station: ST.length ? Logic.middle(live.map(p => Logic.stationsNear(ST, p, 1)[0].d)) : null, fresh: D.places.filter(p => kindOf(p) === 'fresh').length / c.alive * 100, gone: c.gone / (c.alive + c.gone) * 100, old: Logic.survive(D.places, D.ref).rate }; })();
// 후보지를 자료로 잰 결과. 화면과 조사 문구가 함께 쓴다
const measure = () => {
  const a = Logic.around(D.places, C, C.radius), s = seoul(), out = [], at = whereIs();
  if (ST.length) {
    const near = Logic.stationsNear(ST, C, 3), air = Logic.stationsNear(ST.filter(x => /공항/.test(x[1])), C, 1)[0];
    out.push(['가까운 역', near.map(n => `${n.name}역`.replace('역역', '역') + ` ${km(n.d)}`).join(', '), `가장 가까운 역까지 걸어서 약 ${Logic.walk(near[0].d)}분. 서울 숙소의 가운데 값은 ${km(s.station)}`]);
    if (air) out.push(['공항철도', `${`${air.name}역`.replace('역역', '역')} ${km(air.d)}`, '']);
  }
  const zone = zones.get(`${C.lat},${C.lng}`);
  if (zone) out.push(['용도지역', zone, /상업/.test(zone) ? '가게와 유동 인구가 많은 편. 밤 소음을 확인하세요' : /주거/.test(zone) ? '이웃 민원과 소음 관리가 중요합니다' : '']);
  out.push(['관광지', SIGHTS.map(([n, lat, lng]) => [n, Logic.meters(C, { lat, lng })]).sort((x, y) => x[1] - y[1]).slice(0, 3).map(([n, d]) => `${n} ${km(d)}`).join(', '), '']);
  const pc = Math.round(Logic.below(cache['c' + C.radius] ||= Logic.crowd(D.places, C.radius), a.alive));
  out.push(['경쟁', `반경 ${C.radius}m에 ${n0(a.alive)}곳`, pc < 1 ? '서울에서 영업 중인 숙소들보다 한산한 자리' : `서울에서 영업 중인 숙소의 ${pc}%보다 주변이 붐빔`]);
  if (a.alive >= 5) {
    const f = a.inside.filter(p => kindOf(p) === 'fresh').length / a.alive * 100;
    out.push(['늘어나는 속도', `1년 안에 생긴 곳이 ${Math.round(f)}%`, `서울 전체는 ${Math.round(s.fresh)}%`]);
    out.push(['최근 폐업', `1년 사이 ${n0(a.gone)}곳 (${(a.gone / (a.alive + a.gone) * 100).toFixed(1)}%)`, `서울 전체는 ${s.gone.toFixed(1)}%`]);
  }
  const old = Logic.survive(a.inside, D.ref);
  if (old.n >= 10) out.push(['오래 버틴 비율', `3년 넘은 ${n0(old.n)}곳 중 ${Math.round(old.rate)}%가 영업 중`, `서울 전체는 ${Math.round(s.old)}%`]);
  const near1 = ST.length ? Logic.stationsNear(ST, C, 1)[0] : null, sight = Math.min(...SIGHTS.map(([, lat, lng]) => Logic.meters(C, { lat, lng })));
  const sc = Logic.spotScore({ walkMin: near1 && Logic.walk(near1.d), sightM: sight, oldRate: old.n >= 10 ? old.rate : null, seoulOld: s.old });
  out.unshift(['입지 점수', `${sc.score}점 / 5점`, sc.checks.map(([t, y]) => `${y ? '○' : '×'} ${t}`).join(' · ')]);
  return { rows: out, area: at ? `서울 ${at.gu} ${at.dong}` : '서울', score: sc };
};
const rentLine = () => {
  const r = rentHere();
  return r ? `\n- 월세 시세: ${r.gu}${r.wide ? ' 전체' : ` ${r.dong}`}, ${BAND[C.home.band ?? 1]}, 보증금 가운데 값 ${man(r.all.deposit)}, 월세 가운데 값 ${man(r.all.rent)} (국토교통부 실거래가, 최근 1년 새 월세 계약 ${n0(r.all.n)}건. 보증금 1,000만 원을 월세 5만 원으로 바꿔 더하면 보통 ${n0(r.all.low)}~${man(r.all.high)})` : '';
};
const makePrompt = () => {
  if (!D || C.lat == null) return '';
  const m = measure(), c = C.calc, r = Logic.profit(c), h = C.home, has = r.revenue > 0 && (c.rent > 0 || c.fixed > 0);
  const money = [c.deposit && `보증금 ${man(c.deposit)}`, c.setup && `가구·공사·인허가 ${man(c.setup)}`, c.rent && `월세 ${man(c.rent)}`, c.fixed && `관리비·공과금 월 ${man(c.fixed)}`, c.byRate && c.clean && c.stay && `청소·세탁 1회 ${man(c.clean)}, 평균 ${c.stay}박`, c.variable && `소모품 등은 입금액의 ${c.variable}%`].filter(Boolean);
  return `서울에서 외국인관광도시민박업 숙소를 새로 낼지 판단하려고 해. 에어비앤비, 부킹닷컴, 아고다에서 손님을 받을 거야. 아래 [확인된 자료]를 바탕으로 웹을 검색해서 이 자리의 입지를 분석해 줘.

[후보]
- 위치: ${m.area} 부근 (위도 ${C.lat}, 경도 ${C.lng})
- 숙소: ${[h.type || '형태 모름', h.guests && `최대 ${h.guests}명`, h.memo].filter(Boolean).join(', ')}

[확인된 자료] 서울시 공개 자료 ${D.generated.slice(0, 10)} 기준, 거리는 직선
${m.rows.map(([k, v, w]) => `- ${k}: ${v}${w ? ` (${w})` : ''}`).join('\n')}${rentLine()}

[돈]
${money.length ? money.map(t => '- ' + t).join('\n') : '- 아직 정하지 않음. 월세는 추정하지 말고 "입력 필요"로 적어 줘'}${has ? `\n- 내 계산: 월 입금액 ${man(r.revenue)}일 때 한 달에 ${r.net >= 0 ? `${man(r.net)} 남음` : `${man(-r.net)} 손해`}. 월 입금액이 ${man(r.breakEven)}보다 적으면 손해` : ''}

[조사할 것]
1. 이 동네에 누가 왜 묵는지, 몰리는 달과 비는 달
2. 1km 안에서 크기가 비슷한 숙소 5곳 이상의 평일·주말·성수기 1박 요금. 숙소마다 링크와 조회한 날짜
3. 역에서 걸어오는 길의 언덕, 계단, 밤길, 캐리어 끌기
4. 민원, 단속, 재개발처럼 이 동네에서 조심할 일
5. 서울시와 관할 구청의 외국인관광도시민박업 등록 요건 중 이 후보에서 걸릴 만한 것

[지킬 것]
- [확인된 자료]의 숫자는 바꾸거나 다시 추정하지 마.
- 찾지 못한 것은 "확인 못 함", 추정은 "추정"이라고 쓰고 근거를 적어 줘. 점수는 매기지 마.
- 예약률은 공개된 근거가 없으면 정하지 말고 40%, 55%, 70% 세 경우로 계산해 줘.
- 에어비앤비 수수료는 호스트 부담 15.5%로 계산해 줘(2026년 5월 25일부터). 다른 플랫폼은 찾아서 출처를 적어 줘.
- 나쁜 점을 먼저 말해 줘. 자리가 별로면 하지 말라고 분명히 말해 줘.

[답하는 순서]
1. 결론: "추진", "조건부", "보류" 중 하나와 이유 세 문장
2. 주변 숙소 요금 표
3. 예약률 40%, 55%, 70%일 때 월 입금액과 남는 돈 표
4. 나쁜 점 3개와 좋은 점 3개, 각각의 근거
5. 계약 전에 현장에서 확인할 것 5개
6. 출처 링크`;
};
const drawPrompt = () => { if ($('pv').open) $('prompt').textContent = makePrompt() || '지도에 후보를 먼저 놓아 주세요.'; };
const place = (lat, lng) => {
  C.lat = +lat.toFixed(6); C.lng = +lng.toFixed(6);
  if (!pin) {
    pin = L.marker([lat, lng], { draggable: true, icon: L.icon({ iconUrl: 'vendor/leaflet/images/marker-icon.png', iconRetinaUrl: 'vendor/leaflet/images/marker-icon-2x.png', shadowUrl: 'vendor/leaflet/images/marker-shadow.png', iconSize: [25, 41], iconAnchor: [12, 41], shadowSize: [41, 41] }) }).addTo(map).on('drag', e => ring.setLatLng(e.latlng)).on('dragend', () => { const p = pin.getLatLng(); place(p.lat, p.lng); });
    ring = L.circle([lat, lng], { radius: C.radius, color: color('ink'), weight: 2, fill: false, interactive: false }).addTo(map);
  }
  pin.setLatLng([lat, lng]); ring.setLatLng([lat, lng]).setRadius(C.radius);
  drawNear();
};
const drawNear = () => {
  $('near').hidden = C.lat == null; $('how').hidden = C.lat != null;
  if (C.lat == null || !D) return;
  const a = Logic.around(D.places, C, C.radius), grow = a.fresh - a.gone;
  figs($('nfigs'), a);
  $('nnote').textContent = !a.inside.length ? '이 반경에는 등록된 적이 있는 곳이 없습니다.' : `최근 1년 사이 ${grow > 0 ? `${n0(grow)}곳 늘었습니다` : grow < 0 ? `${n0(-grow)}곳 줄었습니다` : '늘지도 줄지도 않았습니다'}.${a.median == null ? '' : ` 지금까지 문 닫은 ${n0(a.closedAll)}곳은 등록하고 ${a.median < 1 ? '한 달 안' : a.median + '개월 안팎'}에 닫은 경우가 가운데 값입니다.`}`;
  $('nlist').innerHTML = a.inside.filter(p => p.status === 0).slice(0, 10).map(p => `<li>${esc(p.name)}<b>${n0(p.d)}m</b><span>${esc(p.addr)}</span><span>${day(p.open)}</span></li>`).join('') || '<li>영업 중인 곳이 없습니다.</li>';
  for (const b of $('radius').children) b.setAttribute('aria-pressed', +b.dataset.v === C.radius);
  drawSite(); askZone(); drawRent(); askDong();
};
const drawSite = () => {
  $('site').innerHTML = [...measure().rows, ...(zoneFail?.at === `${C.lat},${C.lng}` ? [['용도지역', '확인하지 못함', zoneFail.why]] : [])].map(([k, v, w]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}${w ? `<small>${esc(w)}</small>` : ''}</td></tr>`).join('');
  drawPrompt();
};
const BAND = ['30㎡ 미만', '30~50㎡', '50㎡ 이상'];
const rentHere = () => { const w = RENT && D && C.lat != null && whereIs(); return w ? Logic.rentAt(RENT, w.gu, w.dong, C.home.band ?? 1) : null; };
const drawRent = () => {
  $('rentbox').hidden = !RENT || C.lat == null;
  if ($('rentbox').hidden) return;
  const r = rentHere(), band = C.home.band ?? 1, c = C.calc;
  $('band').innerHTML = BAND.map((t, i) => `<button type="button" data-v="${i}" aria-pressed="${i === band}">${t}</button>`).join('');
  $('userent').hidden = !r;
  if (!r) { $('rent').innerHTML = $('rverdict').textContent = ''; $('rnote').textContent = '이 크기의 월세 계약이 없습니다.'; return; }
  const row = (t, f, none = '-') => `<tr><th scope="row">${t}</th>${[r.v, r.h].map(x => `<td>${x ? f(x) : none}</td>`).join('')}</tr>`;
  $('rent').innerHTML = `<tr><th></th><th scope="col">빌라</th><th scope="col">단독·다가구</th></tr>${row('보증금', x => man(x.deposit))}${row('월세', x => man(x.rent))}${row('보통 범위', x => `${n0(x.low)}~${man(x.high)}`)}${row('계약', x => `${n0(x.n)}건`, '3건 미만')}`;
  const mine = Logic.even(c.deposit, c.rent), a = r.all;
  $('rverdict').innerHTML = !c.rent ? '' : `후보는 보증금까지 월세로 바꾸면 <b>${man(mine)}</b>입니다. ${mine > a.high ? `<b>비싼 편</b>입니다. 비슷한 계약 넷 중 셋은 ${man(a.high)} 이하입니다.` : mine < a.low ? `<b>싼 편</b>입니다. 비슷한 계약 넷 중 셋은 ${man(a.low)} 이상이니 싼 이유를 확인하세요.` : `보통 범위(${n0(a.low)}~${man(a.high)}) 안입니다.`}`;
  $('rnote').textContent = `${r.wide ? `${r.dong}은 이 크기 계약이 ${n0(r.found)}건뿐이라 ${r.gu} 전체로 보여 줍니다. ` : `${r.gu} ${r.dong}. `}${period()}에 새로 맺은 월세 계약이고, 보증금과 월세는 가운데 값입니다. ‘보통 범위’는 보증금 1,000만 원을 월세 5만 원으로 바꿔 더했을 때 가운데 절반입니다. 면적은 빌라가 전용면적, 단독·다가구가 계약면적입니다. 공공임대처럼 싼 계약이 섞여 낮게 나올 수 있습니다.`;
};
const period = () => { const [a, b] = [RENT.from, RENT.to].map(v => [v.slice(0, 4), +v.slice(4)]); return a[0] === b[0] ? `${a[0]}년 ${a[1]}~${b[1]}월` : `${a[0]}년 ${a[1]}월~${b[0]}년 ${b[1]}월`; };
const drawCalc = () => {
  drawRent();
  const c = C.calc, r = Logic.profit(c), ready = r.revenue > 0 && (c.rent > 0 || c.fixed > 0);
  for (const [k, , , by] of CALC) if (by !== undefined) $('c-' + k).parentElement.hidden = !!by !== !!c.byRate;
  for (const b of $('mode').children) b.setAttribute('aria-pressed', !!b.dataset.v === !!c.byRate);
  drawPrompt();
  $('out').innerHTML = !ready ? `<p class="soft">월세와 ${c.byRate ? '1박 요금, 예약률' : '월 입금액'}을 넣으면 계산합니다.</p>` : `<strong>한 달에 ${r.net >= 0 ? `${man(r.net)} 남습니다` : `${man(-r.net)} 손해입니다`}</strong><p>${r.payback ? `들인 돈 ${man(c.setup)}은 약 ${Math.ceil(r.payback)}개월이면 회수합니다. ` : ''}처음에 ${man(r.cash)}이 필요합니다${c.deposit ? '(보증금 포함)' : ''}.</p>${c.byRate ? `<p>수수료를 뺀 월 입금액은 ${man(r.revenue)}입니다. ${r.wash ? `청소·세탁은 한 달 약 ${(30 * c.occ / 100 / c.stay).toFixed(1)}회, ${man(r.wash)}입니다. ` : ''}${r.breakOcc > 100 ? '이 요금으로는 방이 다 차도 손해입니다' : `예약률이 ${Math.ceil(r.breakOcc)}%보다 낮으면 손해입니다`}.</p><table><tr><th>예약률</th>${[40, 55, 70].map(o => `<th>${o}%</th>`).join('')}</tr><tr><td>한 달에 남는 돈</td>${[40, 55, 70].map(o => `<td>${man(r.atOcc(o))}</td>`).join('')}</tr></table>` : `<p>입금액이 20% 줄면 한 달에 ${r.low >= 0 ? `${man(r.low)} 남고` : `${man(-r.low)} 손해이고`}, 월 입금액이 ${r.breakEven == null ? '얼마여도 이익이 나지 않습니다' : `${man(r.breakEven)}보다 적으면 손해입니다`}.</p>`}${gatesHTML(c, r)}<p class="soft">세금과 본인 인건비는 빼지 않았습니다.${c.byRate && !(c.clean && c.stay) ? ' 청소·세탁 1회 비용과 평균 숙박을 넣으면 예약률에 맞춰 청소비를 셉니다.' : ''}</p>`;
};
const gatesHTML = (c, r) => { const g = Logic.gates(c, r), n = g.filter(x => x[3]).length; return `<h3 class="gh">계약 전 기준 ${g.length}개 중 ${n}개 통과</h3><ul class="gates">${g.map(([t, v, h, ok]) => `<li class="${ok ? 'ok' : 'no'}"><span>${t}</span><b>${v}</b><small>${ok ? '통과' : '미달'} · 기준 ${h}</small></li>`).join('')}</ul>`; };
const fill = () => {
  for (const [k] of CALC) $('c-' + k).value = C.calc[k] ? n0x(C.calc[k]) : '';
  for (const k of ['type', 'guests', 'memo']) $('a-' + k).value = C.home[k] || '';
  $('cname').value = C.name; $('save').textContent = C.id ? '바뀐 내용 저장' : '후보 저장';
  if (C.lat != null) place(C.lat, C.lng); else { pin?.remove(); ring?.remove(); pin = ring = null; drawNear(); }
  drawCalc(); drawRules();
};
const n0x = v => v.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const KEY = 'oedomin.candidates';
const store = { get() { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } } };
const drawSaved = () => {
  const list = store.get().map(c => ({ c, r: Logic.profit(c.calc || {}), a: D && c.lat != null ? Logic.around(D.places, c, c.radius) : null })).sort((x, y) => y.r.net - x.r.net);
  $('saved').innerHTML = list.map(({ c, r, a }) => `<li><b>${esc(c.name)}</b><p class="soft">${r.revenue ? `월 ${man(r.net)}${r.payback ? `, 회수 ${Math.ceil(r.payback)}개월` : ''}` : '수익 계산 전'} · ${a ? `반경 ${c.radius}m에 ${n0(a.alive)}곳 (1년 신규 ${n0(a.fresh)})` : '위치 없음'} · 요건 ${Object.values(c.checks || {}).filter(Boolean).length}/${RULES.length}</p><div class="row"><button type="button" data-o="${esc(c.id)}">열기</button><button type="button" data-x="${esc(c.id)}">삭제</button></div></li>`).join('') || '<li class="soft">아직 없습니다.</li>';
};

// 등록 요건
const RULES = [['live', '신청하는 사람이 그 집에 주민등록하고 실제로 사는지', '본인이 사는 집에서 하는 민박이라 가장 먼저 걸립니다. 2호점이면 누가 살면서 신청할지부터 정하세요.', 'https://stay.visitseoul.net/cms/registration1'],
  ['type', '단독·다가구·아파트·연립·다세대주택인지', '오피스텔, 원룸, 근린생활시설은 등록할 수 없습니다.', 'https://stay.visitseoul.net/cms/registration1'],
  ['area', '연면적이 230㎡보다 작은지', '건축물대장에서 확인합니다.', 'https://stay.visitseoul.net/cms/registration1'],
  ['illegal', '건축물대장에 위반건축물 표시가 없는지', '현장 조사에서 도면과 다르면 등록이 안 될 수 있습니다.', 'https://www.songpa.go.kr/www/selectBbsNttView.do?bbsNo=1&nttNo=19259772&pageUnit=10&key=2313&pageIndex=27'],
  ['old', '지은 지 30년이 넘었다면 안전에 문제가 없는지', '2025년 10월부터 30년이 넘은 집도 안전하면 등록할 수 있습니다. 구청이 전문가 의견을 요구할 수 있습니다.', 'https://biz.heraldcorp.com/article/10590776'],
  ['owner', '집주인이 민박 운영에 동의하는지', '빌린 집이면 계약서에 용도를 적고, 공동주택이면 관리규약과 이웃 동의도 확인하세요.'],
  ['safe', '소화기와 경보기를 달 수 있는지', '소화기 1개 이상, 객실마다 단독경보형 감지기, 개별난방이면 일산화탄소 경보기가 필요합니다.', 'https://stay.visitseoul.net/cms/registration1'],
  ['lang', '외국어 안내를 어떻게 할지', '통역 앱을 써서 안내할 수 있으면 됩니다.', 'https://m.joseilbo.com/news/view.htm?newsid=554295'],
  ['office', '구청 관광 부서에 이 주소로 물어봤는지', '담당자 이름과 날짜를 적어 두세요.']];
const drawRules = () => { $('rules').innerHTML = RULES.map(([k, t, w, u]) => `<li><label><input type="checkbox" data-r="${k}" ${C.checks[k] ? 'checked' : ''}><span>${t}<small>${w}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">근거</a>` : ''}</small></span></label></li>`).join(''); };

// 조작
const TABS = ['market', 'spot', 'rate', 'rule'];
let tab = 'market';
const show = t => { tab = t; for (const x of TABS) { $(x).hidden = x !== t; $('t-' + x).setAttribute('aria-selected', x === t); } document.body.classList.toggle('wide', t === 'rate'); map.invalidateSize(); if (t === 'market' && D) drawMarket(); if (t === 'spot') { drawNear(); drawSaved(); } };
$('tabs').onclick = e => { const t = e.target.id?.slice(2); if (TABS.includes(t)) show(t); };
$('layers').innerHTML = Object.entries(KIND).map(([k, t]) => `<label><input type="checkbox" data-l="${k}" ${k === 'gone' ? '' : 'checked'}><i class="dot" style="background:var(--${k})"></i>${t}</label>`).join('');
$('layers').onchange = e => { const l = layers[e.target.dataset.l]; e.target.checked ? l.addTo(map) : l.remove(); };
$('metric').innerHTML = Object.entries({ alive: '영업 중', fresh: '신규', gone: '폐업' }).map(([k, t]) => `<button type="button" data-m="${k}" aria-pressed="${k === metric}">${t}</button>`).join('');
$('metric').onclick = e => { if (!e.target.dataset.m || !D) return; metric = e.target.dataset.m; for (const b of $('metric').children) b.setAttribute('aria-pressed', b === e.target); drawMarket(); };
$('crumb').onclick = e => { const d = e.target.dataset; if (d.g !== undefined) go(d.g, d.d); };
$('rank').onclick = e => { const b = e.target.closest('button'); if (b) area.gu ? go(area.gu, b.dataset.n) : go(b.dataset.n, ''); };
$('more').onclick = () => { all = !all; drawMarket(); };
$('radius').innerHTML = [200, 300, 500].map(v => `<button type="button" data-v="${v}">${v}m</button>`).join('');
$('radius').onclick = e => { if (e.target.dataset.v) { C.radius = +e.target.dataset.v; place(C.lat, C.lng); } };
map.on('click', e => { if (D && tab !== 'market') { place(e.latlng.lat, e.latlng.lng); show('spot'); } });
$('q').oninput = e => {
  const q = e.target.value.replace(/\s+/g, ' ').trim(); $('hits').innerHTML = '';
  if (q.length < 2 || !D) return;
  const exact = VW && /\d/.test(q) ? `<li><button type="button" data-find="${esc(q)}">‘${esc(q)}’ 주소에 후보 놓기</button></li>` : '';
  const g = new Map();
  for (const p of D.places) if (p.lat != null) for (const t of [`${p.gu} ${p.dong}`, p.addr.replace(/ [\d-]+$/, '')]) if (t.includes(q)) { const v = g.get(t) || [0, 0, 0]; v[0] += p.lat; v[1] += p.lng; v[2]++; g.set(t, v); }
  $('hits').innerHTML = (exact + [...g].sort((a, b) => b[1][2] - a[1][2]).slice(0, 6).map(([t, [a, b, c]]) => `<li><button type="button" data-at="${a / c},${b / c}">${esc(t)} <span class="soft">${c}곳</span></button></li>`).join('')) || '<li class="soft">등록된 숙소 주소에서 찾지 못했습니다. 지도를 직접 옮겨 주세요.</li>';
};
$('hits').onclick = async e => {
  const b = e.target.closest('button'), at = b?.dataset.at;
  if (b?.dataset.find) {
    b.textContent = '주소를 찾는 중입니다';
    try {
      const p = await findAddress(b.dataset.find);
      if (p) { map.setView(p, 17); place(...p); $('hits').innerHTML = ''; } else b.textContent = '주소를 찾지 못했습니다. 도로명이나 지번을 다시 확인해 주세요.';
    } catch (err) { b.textContent = `${err.message} 지도를 눌러서도 후보를 놓을 수 있습니다.`; }
    return;
  }
  if (at) { map.setView(at.split(',').map(Number), 17); $('hits').innerHTML = ''; }
};
$('calc').innerHTML = CALC.map(([k, t, u]) => `<div><label for="c-${k}">${t}</label><input id="c-${k}" data-k="${k}" inputmode="decimal"><span>${u}</span></div>`).join('');
$('band').onclick = e => { if (e.target.dataset.v === undefined) return; C.home.band = +e.target.dataset.v; if (C.id) persist(); drawRent(); drawPrompt(); };
$('userent').onclick = () => { const r = rentHere(); if (!r) return; C.calc.deposit = r.all.deposit; C.calc.rent = r.all.rent; for (const k of ['deposit', 'rent']) $('c-' + k).value = n0x(C.calc[k]); drawCalc(); $('c-rent').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
document.addEventListener('rates:average', e => { Object.assign(C.calc, e.detail, { byRate: true }); for (const k of Object.keys(e.detail)) $('c-' + k).value = n0x(C.calc[k]); show('spot'); drawCalc(); $('mode').scrollIntoView({ block: 'center' }); }); // '요금 추천' 탭에서 보낸 평균 요금
$('mode').onclick = e => { if (e.target.dataset.v === undefined) return; C.calc.byRate = !!e.target.dataset.v; drawCalc(); };
$('ask').oninput = e => { C.home[e.target.id.slice(2)] = e.target.value.trim().slice(0, 200); if (C.id) persist(); drawPrompt(); };
$('pv').ontoggle = drawPrompt;
$('copy').onclick = async () => {
  const t = makePrompt(), b = $('copy');
  if (!t) { b.textContent = '지도에 후보를 먼저 놓아 주세요'; } else try { await navigator.clipboard.writeText(t); b.textContent = '복사했습니다'; } catch { $('pv').open = true; $('prompt').textContent = t; b.textContent = '아래에서 직접 복사해 주세요'; }
  setTimeout(() => b.textContent = '조사 문구 복사', 2500);
};
$('calc').onsubmit = () => false;
$('calc').oninput = e => { const v = parseFloat(e.target.value.replace(/[^\d.]/g, '')); C.calc[e.target.dataset.k] = isFinite(v) ? v : 0; drawCalc(); };
$('calc').addEventListener('focusout', e => { const v = C.calc[e.target.dataset.k]; if (e.target.dataset.k) e.target.value = v ? n0x(v) : ''; });
$('rules').onchange = e => { const k = e.target.dataset.r; if (!k) return; C.checks[k] = e.target.checked; if (C.id) persist(); };
const persist = () => { const l = store.get(), i = l.findIndex(x => x.id === C.id); i < 0 ? l.push(C) : l[i] = C; return store.set(l); };
$('save').onclick = () => {
  C.name = $('cname').value.trim();
  if (!C.name) { $('say').textContent = '후보 이름을 먼저 적어 주세요.'; $('cname').focus(); return; }
  const made = !C.id; C.id ||= Date.now().toString(36);
  $('say').textContent = persist() ? `‘${C.name}’ 저장했습니다.` : '이 브라우저에 저장할 수 없습니다. 시크릿 창이면 일반 창에서 열어 주세요.';
  if (made) $('save').textContent = '바뀐 내용 저장';
  drawSaved();
};
$('saved').onclick = e => {
  const { o, x } = e.target.dataset;
  if (o) { C = { ...fresh(), ...store.get().find(c => c.id === o) }; C.home ||= {}; fill(); if (C.lat != null) map.setView([C.lat, C.lng], 16); $('say').textContent = `‘${C.name}’ 열었습니다.`; $('panel').scrollTo?.({ top: 0 }); }
  if (x) { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = '한 번 더 누르면 삭제'; return; } store.set(store.get().filter(c => c.id !== x)); if (C.id === x) { C = fresh(); fill(); } drawSaved(); }
};
$('exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(store.get(), null, 1)], { type: 'application/json' })); a.download = 'oedomin-candidates.json'; a.click(); URL.revokeObjectURL(a.href); };
$('imp').onclick = () => $('impf').click();
$('impf').onchange = async e => {
  try { const v = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(v) || v.some(c => !c || !c.id || typeof c.name !== 'string')) throw 0; const m = new Map([...store.get(), ...v].map(c => [c.id, { ...fresh(), ...c, id: String(c.id) }])); store.set([...m.values()]); drawSaved(); $('say').textContent = `${v.length}개를 불러왔습니다.`; } catch { $('say').textContent = '이 프로그램에서 저장한 백업 파일이 아닙니다.'; }
  e.target.value = '';
};
const tip = $('tip'), hint = (el, x, y) => { tip.hidden = !el; if (!el) return; tip.textContent = el.dataset.tip; const r = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + 'px'; tip.style.top = Math.max(8, y - r.height - 14) + 'px'; };
document.addEventListener('pointermove', e => hint(e.target.closest?.('[data-tip]'), e.clientX, e.clientY));
document.addEventListener('focusin', e => { const el = e.target.closest?.('g[data-tip]'); if (el) { const r = el.getBoundingClientRect(); hint(el, r.x + r.width / 2, r.y); } });
document.addEventListener('focusout', () => hint(null));
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => D && drawMap());
let wide = 0; new ResizeObserver(() => { const w = $('panel').clientWidth; map.invalidateSize(); if (w !== wide && D && tab === 'market') { wide = w; drawMarket(); } }).observe($('panel'));

fill();
(async () => {
  try {
    const res = await fetch('data/places.json', { cache: 'no-cache' });
    if (res.status === 404) { $('asof').textContent = '아직 받은 자료가 없습니다. 깃허브의 Actions에서 ‘자료 갱신과 배포’를 한 번 실행해 주세요.'; return; }
    ST = await fetch('data/stations.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []).catch(() => []);
    RENT = await fetch('data/rent.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
    D = Logic.parse(await res.json());
  } catch { $('asof').textContent = '자료를 불러오지 못했습니다. 새로고침해 주세요.'; return; }
  const c = Logic.count(D.places), late = (Date.now() - new Date(D.generated.replace(' ', 'T') + ':00+09:00')) / 864e5;
  $('asof').textContent = `${D.generated}에 받은 자료${c.rest ? ` · 휴업 ${n0(c.rest)}곳은 세지 않음` : ''}${late > 4 ? ' · 며칠째 갱신되지 않았습니다. Actions를 확인해 주세요.' : ''}`;
  drawMap(); drawMarket(); drawSaved(); drawNear();
})();
}
