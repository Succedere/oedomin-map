// 요금 추천 계산 시험: node tests/test_rates.js
const assert = require('node:assert/strict'), L = require('../site/logic.js');
const rule = { seasons: [{ name: '성수기', low: 10, high: 20, lowMin: 0, highMin: 14 }, { name: '보통', low: 9, high: 15 }, { name: '비수기', low: 8, high: 12, highMin: 9 }], months: [2, 2, 2, 0, 0, 1, 1, 1, 0, 0, 0, 2], lead: 14, week: 20, month: 40, guests: 2, extra: 2, special: [{ from: '2027-04-10', to: '2027-04-11', name: '축제', pct: 50 }] };
const at = (d, today = '2026-12-25') => L.night(rule, d, today);
// 공휴일 요일: 설날·광복절·개천절은 일요일, 추석은 수요일, 대체공휴일은 모두 평일
for (const [d, w] of [['2027-02-07', 0], ['2027-08-15', 0], ['2027-10-03', 0], ['2027-06-06', 0], ['2027-09-15', 3], ['2027-05-13', 4]]) assert.equal(L.weekday(d), w, d);
for (const [d, n] of Object.entries(L.HOLIDAYS)) if (n.includes('대체')) assert.ok(![0, 6].includes(L.weekday(d)), d);
assert.equal(Object.keys(L.HOLIDAYS).filter(d => d.startsWith('2027')).length, 24);
// 주말 요금은 다음 날이 쉬는 날인 밤에만
for (const [d, high] of [['2027-01-07', 0], ['2027-01-08', 1], ['2027-01-09', 1], ['2027-01-10', 0], ['2026-12-31', 1], ['2027-02-08', 1], ['2027-02-09', 0], ['2027-02-28', 1], ['2027-05-04', 1], ['2027-05-12', 1], ['2027-09-13', 1], ['2027-09-16', 0], ['2027-10-10', 1]]) assert.equal(at(d).high, !!high, d);
assert.equal(at('2027-04-07').target, 10); assert.equal(at('2027-04-09').target, 20); assert.equal(at('2027-04-10').target, 30);
// 다가와도 비어 있으면 세 번에 나눠 최저까지
const fri = '2027-05-21', gap = n => at(fri, L.addDays(fri, -n)).target;
assert.deepEqual([20, 14, 13, 7, 6, 3, 2, 0].map(n => +gap(n).toFixed(2)), [20, 20, 18, 18, 16, 16, 14, 14]);
assert.equal(L.night(rule, '2027-05-19', '2027-05-18').target, 10); // 최저를 비우면 내리지 않음
// 플랫폼 요금: 목표 20만 원, 수수료 15.5% → 23.7만 원
const plain = { offs: [], week: [], month: [], people: 0, less: [], extra: 0, clean: 0 };
const a = { ...plain, fee: 15.5, week: [20], month: [40] }, b = { ...plain, fee: 17.5, offs: [10, 10], clean: 4 };
assert.equal(L.price(20, a, 2), 23.7); assert.equal(L.price(10, a, 2), 11.8); assert.equal(L.price(10, b, 2), 15);
assert.equal(+L.after([10, 10]).toFixed(4), .81);
// 21만 원, 10%씩 두 번 할인, 청소비 4만 원, 1박: 21×0.81+4 = 21.01만 원, 수수료 17.5%를 빼면 17.33만 원
let s = L.stay(b, [21], 2); assert.equal(+s.pays.toFixed(2), 21.01); assert.equal(+s.gets.toFixed(3), 17.333);
s = L.stay({ ...b, people: 2, extra: 2 }, [21], 4); assert.equal(+s.pays.toFixed(2), 24.25); // 두 명 추가
assert.equal(+L.stay(a, Array(6).fill(10), 2).pays.toFixed(2), 60); assert.equal(+L.stay(a, Array(7).fill(10), 2).pays.toFixed(2), 56); assert.equal(+L.stay(a, Array(28).fill(10), 2).pays.toFixed(2), 168);
// 4명 기준 요금에서 3명 5%, 2명 10%, 1명 20%를 빼는 방식
const c = { ...plain, fee: 20, offs: [10], week: [15, 10], people: 4, less: [5, 10, 20] };
assert.deepEqual([4, 3, 2, 1].map(g => +L.stay(c, [20], g).pays.toFixed(2)), [18, 17.1, 16.2, 14.4]);
assert.equal(+L.stay(c, Array(8).fill(20), 3).pays.toFixed(2), +(160 * .95 * .85 * .9).toFixed(2));
for (const g of [1, 2, 3, 4]) assert.ok(Math.abs(L.stay(c, [L.price(12, c, g)], g).gets - 12) < .05, `${g}명`);
assert.deepEqual(L.runs([{ date: '2027-01-31', price: 1 }, { date: '2027-02-01', price: 1 }, { date: '2027-02-02', price: 2 }, { date: '2027-02-04', price: 2 }]).map(r => [r.from, r.to]), [['2027-01-31', '2027-02-01'], ['2027-02-02', '2027-02-02'], ['2027-02-04', '2027-02-04']]);
console.log('요금 추천 계산 이상 없음');
