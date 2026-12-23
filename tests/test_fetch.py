"""가짜 서울시 서버를 띄워 수집 프로그램을 시험한다. 실행: python tests/test_fetch.py"""
import json
import os
import random
import subprocess
import sys
import threading
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site/data/places.json"
SVC = "LOCALDATA_031104"
AREAS = {"종로구": (37.582, 127.000, ["동숭동", "명륜3가", "혜화동", "창신동"], 900), "중구": (37.562, 126.995, ["을지로3가", "필동2가", "신당동"], 1500),
         "마포구": (37.556, 126.915, ["연남동", "서교동", "망원동", "합정동"], 4200), "서대문구": (37.572, 126.940, ["창천동", "연희동", "홍은동"], 900), "용산구": (37.535, 126.990, ["이태원동", "한남동", "후암동"], 2582)}
to_tm = Transformer.from_crs("EPSG:4326", "EPSG:5174", always_xy=True)


def make(n=None):
    rnd, rows, today = random.Random(7), [], date.today()
    for gi, (gu, (la, lo, dongs, cnt)) in enumerate(AREAS.items()):
        for i in range(cnt):
            x, y = to_tm.transform(lo + rnd.gauss(0, .008), la + rnd.gauss(0, .006))
            o = today - timedelta(days=int(rnd.random() ** 2.2 * 4700))
            shut = rnd.random() < .3
            c = min(today, o + timedelta(days=rnd.randint(20, 1500))) if shut else None
            dong = rnd.choice(dongs)
            rows.append({"OPNSFTEAMCODE": str(3000000 + gi * 10000), "MGTNO": f"CDFI{i:06d}", "APVPERMYMD": o.isoformat(), "APVCANCELYMD": "        ",
                         "TRDSTATEGBN": "03" if shut else "02" if rnd.random() < .01 else "01", "DCBYMD": c.isoformat() if c else "",
                         "SITEWHLADDR": "" if i % 50 == 0 else f"서울특별시 {gu} {dong} {rnd.randint(1, 400)}-{rnd.randint(1, 60)}  {rnd.randint(1, 4)}층 {rnd.randint(101, 404)}호",
                         "RDNWHLADDR": f"서울특별시 {gu} 가상로{rnd.randint(1, 60)}길 {rnd.randint(1, 90)}, {rnd.randint(1, 4)}층 ({dong}, 가상빌라)", "BPLCNM": f"가짜숙소 {gu[:2]}{i}",
                         "X": "" if i % 97 == 0 else f"{x:.6f}    ", "Y": "" if i % 97 == 0 else f"{y:.6f}    ", "SITETEL": "02 0000 0000"})
    rows[0]["APVPERMYMD"], rows[1]["APVPERMYMD"], rows[2]["BPLCNM"] = "1500-01-01", "9000-12-31", "<b>꺾쇠</b> & 이름"
    return rows[:n]


class Server(BaseHTTPRequestHandler):
    rows, total, fail = [], None, {}
    stations = [{"BLDN_ID": str(i), "BLDN_NM": f"가짜{i // 2}(부역명)", "ROUTE": "공항철도1호선" if i % 40 == 0 else f"{i % 9 + 1}호선",
                 "LAT": str(37.45 + i % 25 * .01), "LOT": str(126.85 + i // 25 * .016)} for i in range(400)]

    def do_GET(self):
        _, key, _, service, a, b, *_ = self.path.split("/")
        if service == "subwayStationMaster":
            rows = Server.stations
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps({service: {"list_total_count": len(rows), "RESULT": {"CODE": "INFO-000", "MESSAGE": ""}, "row": rows}}).encode())
            return
        if Server.fail.get(a, 0) > 0:
            Server.fail[a] -= 1
            self.send_error(502)
            return
        if key != "good":
            body = "<RESULT><CODE>INFO-100</CODE><MESSAGE><![CDATA[인증키가 유효하지 않습니다.]]></MESSAGE></RESULT>"
        else:
            part = Server.rows[int(a) - 1:int(b)]
            body = json.dumps({SVC: {"list_total_count": Server.total or len(Server.rows), "RESULT": {"CODE": "INFO-000", "MESSAGE": "정상"}, "row": part}})
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body.encode())

    def log_message(self, *a):
        pass


def run(key="good", **kw):
    Server.rows, Server.total, Server.fail = kw.get("rows", make()), kw.get("total"), kw.get("fail", {})
    r = subprocess.run([sys.executable, ROOT / "scripts/fetch.py"], capture_output=True, text=True,
                       env={**os.environ, "SEOUL_API_KEY": key, "SEOUL_API_BASE": f"http://127.0.0.1:{srv.server_port}"})
    assert not key or key not in r.stdout + r.stderr or key == "good", "인증키가 출력에 나옴"
    return r.returncode, r.stdout + r.stderr


if __name__ == "__main__":
    srv = HTTPServer(("127.0.0.1", 0), Server)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    keep = OUT.read_bytes() if OUT.exists() else None
    OUT.unlink(missing_ok=True)
    try:
        code, out = run("")
        assert code == 1 and "SEOUL_API_KEY를 등록" in out
        code, out = run("secret-key-123")
        assert code == 1 and "인증키가 올바르지" in out and not OUT.exists(), out
        code, out = run(fail={"2001": 1})
        assert code == 0, out
        print(out)
        d = json.loads(OUT.read_text("utf-8"))
        assert d["count"] == len(d["rows"]) == 10082
        assert {r[3] for r in d["rows"]} == {x for v in AREAS.values() for x in v[2]}, "동 이름을 잘못 읽음"
        assert not any("층" in r[4] or "호" in r[4] or "(" in r[4] for r in d["rows"]), "층·호가 남음"
        assert sum(r[7] == 0 for r in d["rows"]) == 2, "말이 안 되는 날짜가 남음"
        assert max(abs(r[5] - AREAS[r[2]][0]) for r in d["rows"] if r[5]) < .05
        st = json.loads(OUT.with_name("stations.json").read_text("utf-8"))
        assert len(st) == 400 and st[0][0] == "가짜0", st[:2]
        good = OUT.read_bytes()
        for name, kw, word in [("건수 급감", {"rows": make(5000)}, "갑자기 줄었습니다"), ("일부만 옴", {"total": 12000}, "다 받지 못했습니다"),
                               ("칸 이름 변경", {"rows": [{("NEWX" if k == "X" else k): v for k, v in r.items()} for r in make()]}, "칸 이름이 달라졌습니다")]:
            code, out = run(**kw)
            assert code == 1 and word in out and OUT.read_bytes() == good, (name, out)
            print("통과:", name)
        keep_st, Server.stations = OUT.with_name("stations.json").read_bytes(), [{"NAME": "?"}]
        code, out = run()
        assert code == 0 and "::warning" in out and OUT.with_name("stations.json").read_bytes() == keep_st, out
        print("통과: 역 자료가 깨져도 숙소 자료는 갱신")
        print("모두 통과")
    finally:
        if "--keep" not in sys.argv:
            OUT.unlink(missing_ok=True)
            if keep:
                OUT.write_bytes(keep)
