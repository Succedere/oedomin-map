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
const KIND = { alive: '1년 넘게 영업', fresh: '최근 1년 신규', gone: '최근 1년 폐업' };
const kindOf = p => p.status === 0 ? (p.isNew ? 'fresh' : 'alive') : p.isGone ? 'gone' : null;
const layers = { gone: L.layerGroup(), alive: L.layerGroup().addTo(map), fresh: L.layerGroup().addTo(map) };

let D = null, area = { gu: '', dong: '' }, metric = 'alive', all = false;
let C = null, pin = null, ring = null;
const fresh = () => ({ id: null, name: '', lat: null, lng: null, radius: 300, calc: {}, checks: {} });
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
const CALC = [['deposit', '보증금', '만 원'], ['setup', '가구·공사·인허가', '만 원'], ['rent', '월세', '만 원'], ['fixed', '관리비·공과금(월)', '만 원'], ['revenue', '예상 월 매출', '만 원'], ['variable', '청소·소모품·수수료', '%']];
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
};
const drawCalc = () => {
  const c = C.calc, ready = c.revenue > 0 && (c.rent > 0 || c.fixed > 0), r = Logic.profit(c);
  $('out').innerHTML = !ready ? '<p class="soft">월세와 예상 월 매출을 넣으면 계산합니다.</p>' : `<strong>한 달에 ${r.net >= 0 ? `${man(r.net)} 남습니다` : `${man(-r.net)} 손해입니다`}</strong><p>${r.payback ? `들인 돈 ${man(c.setup)}은 약 ${Math.ceil(r.payback)}개월이면 회수합니다. ` : ''}처음에 ${man(r.cash)}이 필요합니다${c.deposit ? '(보증금 포함)' : ''}.</p><p>매출이 20% 줄면 한 달에 ${r.low >= 0 ? `${man(r.low)} 남고` : `${man(-r.low)} 손해이고`}, 월 매출이 ${r.breakEven == null ? '얼마여도 이익이 나지 않습니다' : `${man(r.breakEven)}보다 적으면 손해입니다`}.</p><p class="soft">세금과 본인 인건비는 빼지 않았습니다.</p>`;
};
const fill = () => {
  for (const [k] of CALC) $('c-' + k).value = C.calc[k] ? n0x(C.calc[k]) : '';
  $('cname').value = C.name; $('save').textContent = C.id ? '바뀐 내용 저장' : '후보 저장';
  if (C.lat != null) place(C.lat, C.lng); else { pin?.remove(); ring?.remove(); pin = ring = null; drawNear(); }
  drawCalc(); drawRules();
};
const n0x = v => v.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const KEY = 'oedomin.candidates';
const store = { get() { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } } };
const drawSaved = () => {
  const list = store.get().map(c => ({ c, r: Logic.profit(c.calc || {}), a: D && c.lat != null ? Logic.around(D.places, c, c.radius) : null })).sort((x, y) => y.r.net - x.r.net);
  $('saved').innerHTML = list.map(({ c, r, a }) => `<li><b>${esc(c.name)}</b><p class="soft">${c.calc?.revenue ? `월 ${man(r.net)}${r.payback ? `, 회수 ${Math.ceil(r.payback)}개월` : ''}` : '수익 계산 전'} · ${a ? `반경 ${c.radius}m에 ${n0(a.alive)}곳 (1년 신규 ${n0(a.fresh)})` : '위치 없음'} · 요건 ${Object.values(c.checks || {}).filter(Boolean).length}/${RULES.length}</p><div class="row"><button type="button" data-o="${esc(c.id)}">열기</button><button type="button" data-x="${esc(c.id)}">삭제</button></div></li>`).join('') || '<li class="soft">아직 없습니다.</li>';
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
const TABS = ['market', 'spot', 'rule'];
let tab = 'market';
const show = t => { tab = t; for (const x of TABS) { $(x).hidden = x !== t; $('t-' + x).setAttribute('aria-selected', x === t); } if (t === 'market' && D) drawMarket(); if (t === 'spot') { drawNear(); drawSaved(); } };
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
  const g = new Map();
  for (const p of D.places) if (p.lat != null) for (const t of [`${p.gu} ${p.dong}`, p.addr.replace(/ [\d-]+$/, '')]) if (t.includes(q)) { const v = g.get(t) || [0, 0, 0]; v[0] += p.lat; v[1] += p.lng; v[2]++; g.set(t, v); }
  $('hits').innerHTML = [...g].sort((a, b) => b[1][2] - a[1][2]).slice(0, 6).map(([t, [a, b, c]]) => `<li><button type="button" data-at="${a / c},${b / c}">${esc(t)} <span class="soft">${c}곳</span></button></li>`).join('') || '<li class="soft">등록된 숙소 주소에서 찾지 못했습니다. 지도를 직접 옮겨 주세요.</li>';
};
$('hits').onclick = e => { const at = e.target.closest('button')?.dataset.at; if (at) { map.setView(at.split(',').map(Number), 17); $('hits').innerHTML = ''; } };
$('calc').innerHTML = CALC.map(([k, t, u]) => `<div><label for="c-${k}">${t}</label><input id="c-${k}" data-k="${k}" inputmode="decimal"><span>${u}</span></div>`).join('');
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
  if (o) { C = { ...fresh(), ...store.get().find(c => c.id === o) }; fill(); if (C.lat != null) map.setView([C.lat, C.lng], 16); $('say').textContent = `‘${C.name}’ 열었습니다.`; $('panel').scrollTo?.({ top: 0 }); }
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
    D = Logic.parse(await res.json());
  } catch { $('asof').textContent = '자료를 불러오지 못했습니다. 새로고침해 주세요.'; return; }
  const c = Logic.count(D.places), late = (Date.now() - new Date(D.generated.replace(' ', 'T') + ':00+09:00')) / 864e5;
  $('asof').textContent = `${D.generated}에 받은 자료${c.rest ? ` · 휴업 ${n0(c.rest)}곳은 세지 않음` : ''}${late > 4 ? ' · 며칠째 갱신되지 않았습니다. Actions를 확인해 주세요.' : ''}`;
  drawMap(); drawMarket(); drawSaved(); drawNear();
})();
}
