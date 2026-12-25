// '요금 추천' 탭의 화면. 계산은 logic.js에 있다. 기준은 이 브라우저에만 저장하고 어디로도 보내지 않는다.
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const won = v => Math.round(v * 10000).toLocaleString('ko-KR') + '원';
const short = v => v.toLocaleString('ko-KR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const num = (v, max = 9999) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return isFinite(n) ? Math.min(n, max) : 0; };
const nums = (v, max) => String(v ?? '').split(/[,/\s]+/).map(x => num(x, max)).filter(Boolean);
const WEEK = '일월화수목금토', wd = d => WEEK[Logic.weekday(d)], md = d => `${+d.slice(5, 7)}.${+d.slice(8)}.(${wd(d)})`;
const NAMES = { a: '에어비앤비', b: '부킹닷컴', g: '아고다' };
const KEY = 'oedomin.rates', today = () => new Date(Date.now() + 324e5).toISOString().slice(0, 10); // 한국 날짜

// 저장된 것이나 붙여 넣은 것을 정해진 모양으로 맞춘다
const clean = (r = {}) => ({
  v: 1,
  seasons: ['성수기', '보통', '비수기'].map((name, i) => { const s = r.seasons?.[i] || {}; return { name, low: num(s.low), high: num(s.high), lowMin: num(s.lowMin), highMin: num(s.highMin) }; }),
  months: Array.from({ length: 12 }, (_, i) => [0, 1, 2].includes(r.months?.[i]) ? r.months[i] : [2, 2, 2, 0, 0, 1, 1, 1, 0, 0, 0, 2][i]),
  platforms: Object.fromEntries(Object.keys(NAMES).map(k => {
    const p = r.platforms?.[k] || {}, list = v => (Array.isArray(v) ? v : []).map(x => num(x, 80)).filter(Boolean).slice(0, 6), offs = list(p.offs);
    const old = v => num(v, 80) ? [...offs, num(v, 80)] : []; // 처음 판에서는 장기 할인이 플랫폼 공통이었다
    return [k, { fee: num(p.fee ?? (k === 'a' ? 15.5 : 0), 60), clean: num(p.clean), low: num(p.low), high: num(p.high), offs, week: p.week ? list(p.week) : old(r.week), month: p.month ? list(p.month) : old(r.month), people: num(p.people ?? (r.extra ? r.guests : 0), 30), less: list(p.less), extra: num(p.extra ?? r.extra) }];
  })),
  lead: num(r.lead ?? 14, 120), guests: num(r.guests ?? 2, 30) || 2,
  special: (Array.isArray(r.special) ? r.special : []).filter(x => /^\d{4}-\d\d-\d\d$/.test(x?.from) && /^\d{4}-\d\d-\d\d$/.test(x?.to)).slice(0, 60).map(x => ({ from: x.from, to: x.to, name: String(x.name || '').slice(0, 40), pct: num(x.pct, 300) })),
  comps: { low: String(r.comps?.low || '').slice(0, 200), high: String(r.comps?.high || '').slice(0, 200) },
});
let R = clean((() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(R)); } catch { $('r-say').textContent = '이 브라우저에 저장할 수 없습니다. 시크릿 창이면 일반 창에서 열어 주세요.'; } };
let month = today().slice(0, 7), who = 'a', pick = { from: today(), n: 2, g: 0 };
const on = () => Object.keys(NAMES).filter(k => R.platforms[k].fee);
const ready = () => R.seasons.some(s => s.low || s.high) && on().length > 0;
const night = d => Logic.night(R, d, today());
const price = (target, k) => Logic.price(target, R.platforms[k], R.guests); // 넣을 요금은 '보통 오는 인원'으로 맞춘다
const shown = x => who === 'me' ? Math.round(x.target * 10) / 10 : price(x.target, who);
const reason = x => [x.season, x.high ? (wd(x.date) === '금' || wd(x.date) === '토' ? '금·토' : '연휴 전날') : '평일', x.special && `${x.special.name || '특별한 날'} +${x.special.pct}%`, x.step && `${x.left < 1 ? '오늘' : x.left + '일 전'}이라 ${x.step === 1 ? '최저까지 내림' : `최저 쪽으로 ${x.step < .5 ? '1/3' : '2/3'} 내림`}`].filter(Boolean).join(', ');

const drawCal = () => {
  const [y, m] = month.split('-').map(Number), first = `${month}-01`, days = new Date(Date.UTC(y, m, 0)).getUTCDate(), end = Logic.addDays(pick.from, pick.n), list = [];
  $('r-month').textContent = `${y}년 ${m}월`;
  $('r-prev').disabled = month <= today().slice(0, 7);
  $('r-who').innerHTML = [...on().map(k => [k, NAMES[k]]), ['me', '내 입금액']].map(([k, t]) => `<button type="button" data-v="${k}" aria-pressed="${k === who}">${t}</button>`).join('');
  let html = `<tr>${[...WEEK].map(t => `<th scope="col">${t}</th>`).join('')}</tr><tr>${'<td></td>'.repeat(Logic.weekday(first))}`;
  for (let i = 1; i <= days; i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`, past = d < today(), x = past ? null : night(d), v = x && shown(x), off = HOLIDAYS[d];
    if (x) list.push({ date: d, price: v });
    if (i > 1 && Logic.weekday(d) === 0) html += '</tr><tr>';
    html += `<td><button type="button" ${past ? 'disabled' : `data-d="${d}"`} class="${x?.high ? 'high' : ''}${d >= pick.from && d < end ? ' on' : ''}" aria-label="${m}월 ${i}일 ${wd(d)}요일${off ? ` ${off}` : ''}${x ? ` ${won(v)}` : ''}"${x ? ` data-tip="${esc(`${md(d)} ${won(v)}\n${reason(x)}${off ? `\n${off}` : ''}`)}"` : ''}><small${off || Logic.weekday(d) === 0 ? ' class="off"' : ''}>${i}${x?.special ? '★' : ''}</small><b>${x ? short(v) : ''}</b>${x?.step ? '<i>↓</i>' : ''}</button></td>`;
  }
  $('r-cal').innerHTML = html + '</tr>';
  const last = Object.keys(HOLIDAYS).at(-1);
  $('r-key').textContent = `단위 만 원. 색이 있는 날은 다음 날이 쉬는 날이라 주말 요금입니다.${R.lead ? ` ↓는 ${R.lead}일 안으로 다가와 내린 요금입니다.` : ''}${R.special.length ? ' ★는 특별한 날입니다.' : ''} 날짜를 누르면 체크인 날로 고릅니다.${first > last.slice(0, 7) ? ` ${y}년 공휴일은 아직 넣지 않았습니다.` : ''}`;
  $('r-runs').innerHTML = Logic.runs(list).map(r => `<li><span>${md(r.from)}${r.from === r.to ? '' : `~${md(r.to)}`}</span><b>${won(r.price)}</b></li>`).join('');
};
const nights = () => Array.from({ length: pick.n }, (_, i) => night(Logic.addDays(pick.from, i))).filter(Boolean);
const drawStay = () => {
  const list = nights(), g = pick.g || R.guests;
  $('r-in').value = pick.from; $('r-in').min = today();
  if (list.length < pick.n) { $('r-out').innerHTML = '<p class="soft">이 날짜의 시기에 목표 입금액이 없습니다. 내 기준에서 채워 주세요.</p>'; $('r-diff').innerHTML = $('r-nights').innerHTML = ''; $('r-nowh').hidden = true; return; }
  const rows = on().map(k => { const p = R.platforms[k], prices = list.map(x => price(x.target, k)); return { k, p, prices, avg: prices.reduce((a, b) => a + b, 0) / prices.length, ...Logic.stay(p, prices, g) }; });
  const why = new Set(list.map(reason)), top = rows[0], goal = list.reduce((a, x) => a + x.target, 0);
  $('r-out').innerHTML = `<strong>${NAMES[top.k]}에 1박 ${won(Math.round(top.avg * 10) / 10)}</strong><p>${md(pick.from)}부터 ${pick.n}박, ${g}명. ${why.size > 1 ? '날마다 요금이 달라 평균으로 보여 줍니다. 플랫폼에는 아래 ‘하룻밤씩 보기’의 요금을 넣으세요.' : `${esc([...why][0])} 요금입니다.`}</p>
<table><tr><th scope="col">플랫폼</th><th scope="col">넣을 1박 요금</th><th scope="col">게스트가 냄</th><th scope="col">내 입금액</th></tr>${rows.map(r => `<tr><th scope="row">${NAMES[r.k]}</th><td><b>${won(Math.round(r.avg * 10) / 10)}</b></td><td>${won(r.pays)}</td><td>${won(r.gets)}</td></tr>`).join('')}</table>
<p class="soft">방값 목표는 ${won(goal)}입니다. ${rows.some(r => r.long) ? `${pick.n}박이라 장기 할인이 들어가 목표보다 적게 들어옵니다. ` : ''}${g !== R.guests && rows.some(r => r.p.people) ? `넣을 요금은 보통 오는 ${R.guests}명으로 맞췄고, 게스트가 내는 돈은 ${g}명으로 계산했습니다. ` : ''}${rows.some(r => r.p.clean) ? '게스트가 내는 돈에는 청소비가 들어 있습니다.' : ''}</p>`;
  const mine = rows.filter(r => r.p.low && r.p.high);
  $('r-nowh').hidden = !mine.length;
  $('r-diff').innerHTML = mine.map(r => {
    const { gets } = Logic.stay(r.p, list.map(x => x.high ? r.p.high : r.p.low), g), gap = gets - r.gets;
    return `<li><b>${NAMES[r.k]}</b> ${won(gets)}이 들어옵니다. ${Math.abs(gap) < r.gets * .03 ? '추천과 거의 같습니다.' : `추천보다 <b>${won(Math.abs(gap))} ${gap < 0 ? '적습니다' : '많습니다'}</b>.`}</li>`;
  }).join('');
  $('r-nights').innerHTML = `<tr><th scope="col">날짜</th><th scope="col">이유</th>${rows.map(r => `<th scope="col">${NAMES[r.k]}</th>`).join('')}</tr>${list.map((x, i) => `<tr><th scope="row">${md(x.date)}</th><td>${esc(reason(x))}</td>${rows.map(r => `<td>${short(r.prices[i])}</td>`).join('')}</tr>`).join('')}`;
};
// 시기별 요금표: 추천과 지금 요금의 차이
const drawTable = () => {
  const cell = (goal, k, f) => {
    const v = price(goal, k), now = R.platforms[k][f], gap = now && Math.round((v - now) * 10) / 10;
    return `<td><b>${short(v)}</b>${now ? `<small>${Math.abs(gap) < now * .05 ? `지금 ${now} 적당` : `지금 ${now} ${gap > 0 ? '▲' : '▼'}${short(Math.abs(gap))}`}</small>` : ''}</td>`;
  };
  $('r-table').innerHTML = `<tr><th scope="col">시기</th><th scope="col">목표</th>${on().map(k => `<th scope="col">${NAMES[k]}</th>`).join('')}</tr>${R.seasons.map((s, i) => [['low', '평일'], ['high', '금·토']].filter(([f]) => s[f]).map(([f, t], j) => `<tr><th scope="row">${s.name} ${t}${j ? '' : `<small>${R.months.map((v, m) => v === i ? m + 1 : 0).filter(Boolean).join('·')}월</small>`}</th><td>${short(s[f])}</td>${on().map(k => cell(s[f], k, f)).join('')}</tr>`).join('')).join('')}`;
};
const drawComp = () => {
  const s = R.seasons[R.months[+month.slice(5) - 1]], k = on()[0], out = [];
  if (k) for (const [f, t] of [['low', '평일'], ['high', '금·토']]) {
    const c = nums(R.comps[f]).sort((a, b) => a - b), goal = s[f];
    if (!c.length || !goal) continue;
    const p = R.platforms[k], [x, more] = Logic.byGuests(p, R.guests), mine = (price(goal, k) * x + more) * Logic.after(p.offs), mid = c.length % 2 ? c[(c.length - 1) / 2] : (c[c.length / 2 - 1] + c[c.length / 2]) / 2, gap = Math.round((mine / mid - 1) * 100);
    out.push(`${+month.slice(5)}월 ${t} 추천 <b>${won(mine)}</b>은 주변 ${c.length}곳의 가운데 값 ${won(mid)}${Math.abs(gap) < 3 ? '과 비슷합니다' : `보다 <b>${Math.abs(gap)}% ${gap > 0 ? '비쌉니다' : '쌉니다'}</b>`}. ${c.filter(v => v > mine).length}곳이 더 비쌉니다.${gap > 25 ? ' 후기나 시설이 더 낫지 않다면 목표를 낮춰 보세요.' : gap < -25 ? ' 목표를 올려도 되는지 살펴보세요.' : ''}`);
  }
  $('r-comp').innerHTML = out.join('<br>');
};
const box = (id, v, label, mode = 'decimal') => `<input id="${id}" inputmode="${mode}" aria-label="${label}" value="${esc(v || '')}">`;
const drawSet = () => {
  const cols = [['low', '일~목'], ['high', '금·토·연휴 전날'], ['lowMin', '일~목 최저'], ['highMin', '주말 최저']];
  $('r-goal').innerHTML = `<tr><th></th>${cols.map(c => `<th scope="col">${c[1]}</th>`).join('')}</tr>${R.seasons.map((s, i) => `<tr><th scope="row">${s.name}</th>${cols.map(([k, t]) => `<td>${box(`g-${i}-${k}`, s[k], `${s.name} ${t}`)}</td>`).join('')}</tr>`).join('')}`;
  $('r-months').innerHTML = R.months.map((v, i) => `<div><label for="m-${i}">${i + 1}월</label><select id="m-${i}">${R.seasons.map((s, j) => `<option value="${j}" ${j === v ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>`).join('');
  const fields = [['fee', '수수료', '%'], ['clean', '청소비', '만 원'], ['low', '지금 평일 요금', '만 원'], ['high', '지금 금·토 요금', '만 원'], ['offs', '보통 붙는 할인', '%'], ['week', '7박 이상일 때 할인', '%'], ['month', '28박 이상일 때 할인', '%'], ['people', '요금에 든 인원', '명'], ['less', '1명씩 적을 때 할인', '%'], ['extra', '1명 더 올 때 (1박)', '만 원']];
  $('r-plat').innerHTML = Object.entries(NAMES).map(([k, t]) => `<fieldset><legend>${t}</legend><div class="form">${fields.map(([f, l, u]) => { const v = R.platforms[k][f]; return `<div><label for="p-${k}-${f}">${l}</label><input id="p-${k}-${f}" inputmode="${Array.isArray(v) ? 'text' : 'decimal'}" value="${esc(Array.isArray(v) ? v.join(', ') : v || '')}"><span>${u}</span></div>`; }).join('')}</div></fieldset>`).join('');
  $('r-etc').innerHTML = [['lead', '비어 있으면 며칠 전부터 내릴지', '일'], ['guests', '보통 오는 인원', '명']].map(([k, t, u]) => `<div><label for="e-${k}">${t}</label><input id="e-${k}" inputmode="decimal" value="${R[k] || ''}"><span>${u}</span></div>`).join('');
  $('r-special').innerHTML = R.special.map((x, i) => `<li><input type="date" id="s-${i}-from" aria-label="시작" value="${x.from}"><input type="date" id="s-${i}-to" aria-label="끝" value="${x.to}"><input id="s-${i}-name" aria-label="이름" placeholder="이름" value="${esc(x.name)}"><span><input id="s-${i}-pct" aria-label="올릴 비율" inputmode="decimal" value="${x.pct || ''}">%</span><button type="button" data-x="${i}">삭제</button></li>`).join('');
  $('r-low').value = R.comps.low; $('r-high').value = R.comps.high;
};
const draw = () => {
  const ok = ready();
  if (who !== 'me' && !on().includes(who)) who = on()[0] || 'me';
  $('r-empty').hidden = ok; $('r-main').hidden = $('r-policy').hidden = $('r-send').hidden = !ok;
  if (ok) { drawCal(); drawStay(); drawTable(); }
  drawComp();
};
$('r-prev').onclick = $('r-next').onclick = e => { const [y, m] = month.split('-').map(Number); month = new Date(Date.UTC(y, m - 1 + (e.target.id === 'r-next' ? 1 : -1), 1)).toISOString().slice(0, 7); drawCal(); drawComp(); };
$('r-who').onclick = e => { if (e.target.dataset.v) { who = e.target.dataset.v; drawCal(); } };
$('r-cal').onclick = e => { const d = e.target.closest('button')?.dataset.d; if (d) { pick.from = d; drawCal(); drawStay(); $('r-cal').querySelector(`[data-d="${d}"]`)?.focus(); } };
$('r-in').onchange = e => { if (e.target.value >= today()) { pick.from = e.target.value; month = pick.from.slice(0, 7); drawCal(); drawComp(); } drawStay(); };
$('r-n').oninput = e => { pick.n = Math.max(1, Math.round(num(e.target.value, 90))); drawCal(); drawStay(); };
$('r-g').oninput = e => { pick.g = Math.round(num(e.target.value, 30)); drawStay(); };
$('r-n').onblur = $('r-g').onblur = () => { $('r-n').value = pick.n; $('r-g').value = pick.g || R.guests; };
$('r-low').oninput = $('r-high').oninput = e => { R.comps[e.target.id.slice(2)] = e.target.value.slice(0, 200); save(); drawComp(); };
$('r-set').oninput = e => {
  const [t, a, b] = e.target.id.split('-'), v = e.target.value;
  if (t === 'g') R.seasons[a][b] = num(v);
  if (t === 'm') R.months[a] = +v;
  if (t === 'p') R.platforms[a][b] = Array.isArray(R.platforms[a][b]) ? nums(v, 80).slice(0, 6) : num(v, b === 'fee' ? 60 : 9999);
  if (t === 'e') R[a] = a === 'guests' ? num(v, 30) || 2 : num(v, 120);
  if (t === 's') { const s = R.special[a]; if (b === 'pct') s.pct = num(v, 300); else if (b === 'name') s.name = v.slice(0, 40); else if (v) { s[b] = v; if (s.to < s.from) s[b === 'from' ? 'to' : 'from'] = v; } }
  save(); draw();
};
$('r-set').addEventListener('change', e => { if (/^s-\d+-(from|to)$/.test(e.target.id)) { const [, i] = e.target.id.split('-'); for (const k of ['from', 'to']) $(`s-${i}-${k}`).value = R.special[i][k]; } });
$('r-add').onclick = () => { R.special.push({ from: pick.from, to: pick.from, name: '', pct: 20 }); save(); drawSet(); draw(); $(`s-${R.special.length - 1}-name`).focus(); };
$('r-special').onclick = e => { if (e.target.dataset.x) { R.special.splice(+e.target.dataset.x, 1); save(); drawSet(); draw(); } };
$('r-copy').onclick = async () => {
  const t = JSON.stringify(R);
  try { await navigator.clipboard.writeText(t); $('r-say').textContent = '복사했습니다. 다른 기기에서 ‘기준 붙여넣기’에 넣으세요.'; } catch { $('r-box').hidden = false; $('r-text').value = t; $('r-box').scrollIntoView({ block: 'center' }); $('r-text').select(); $('r-say').textContent = '위쪽 칸의 글을 직접 복사해 주세요.'; }
};
$('r-paste').onclick = $('r-first').onclick = () => { $('r-box').hidden = false; $('r-text').value = ''; $('r-box').scrollIntoView({ block: 'center' }); $('r-text').focus({ preventScroll: true }); };
$('r-use').onclick = () => {
  try {
    const v = JSON.parse($('r-text').value.trim().replace(/[“”]/g, '"'));
    if (!Array.isArray(v?.seasons)) throw 0;
    R = clean(v); save(); drawSet(); draw(); $('r-g').value = pick.g || R.guests; $('r-box').hidden = true; $('r-set').open = !ready(); $('r-say').textContent = '기준을 넣었습니다.'; $('panel').scrollTo?.({ top: 0 }); scrollTo({ top: 0 });
  } catch { $('r-say').textContent = '기준을 읽지 못했습니다. { 부터 } 까지 모두 복사했는지 확인해 주세요.'; }
};
// 앞으로 1년의 평일·금토 평균 요금(할인까지 뺀 값)을 2호점 수익 계산으로 보낸다. 체크인이 다가와 내리는 것은 넣지 않는다
$('r-send').onclick = () => {
  const k = on()[0], p = R.platforms[k], [f, more] = Logic.byGuests(p, R.guests), sum = { wk: [0, 0], we: [0, 0] };
  for (let i = 0; i < 365; i++) { const x = night(Logic.addDays(today(), i)); if (x) { const s = sum[[5, 6].includes(Logic.weekday(x.date)) ? 'we' : 'wk']; s[0] += (price(x.goal, k) * f + more) * Logic.after(p.offs); s[1]++; } }
  const avg = ([a, n]) => n ? Math.round(a / n * 10) / 10 : 0;
  document.dispatchEvent(new CustomEvent('rates:average', { detail: { wk: avg(sum.wk), we: avg(sum.we), fee: p.fee } }));
};
drawSet(); $('r-n').value = pick.n; $('r-g').value = R.guests; $('r-set').open = !ready(); draw();
}
