"""월세 시세 수집을 가짜 서버로 시험한다. 실행: python tests/test_rent.py"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODE = {"now": "ok"}


def item(kind, i):
    # 10건마다: 전세 2, 갱신 1, 준전세 1, 면적 없음 1, 쓸 수 있는 월세 5
    k = i % 10
    dep, rent, ctype, area = 1000 + (i % 7) * 500, 50 + i % 40, "신규" if i % 2 else "", 20 + i % 45
    if k in (0, 1):
        rent = 0
    if k == 2:
        ctype = "갱신"
    if k == 3:
        dep, rent = 30000, 10
    if k == 4:
        area = ""
    name = "excluUseAr" if kind == "RH" else "totalFloorAr"
    if MODE["now"] == "칸":
        name = "AREA"
    return (f"<item><buildYear>2001</buildYear><contractType>{ctype}</contractType><deposit>{dep:,}</deposit>"
            f"<monthlyRent>{rent}</monthlyRent><umdNm>{'연남동' if i % 3 else '명륜2가'}</umdNm><{name}>{area}</{name}></item>")


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))
        kind, status, total = "RH" if "RHRent" in self.path else "SH", 200, 1500 if q["LAWD_CD"] == "11440" else 30
        size, page = int(q["numOfRows"]), int(q["pageNo"])
        if MODE["now"] == "키" or q["serviceKey"] != "a+b/c==":
            body = "<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>"
        elif MODE["now"] == "401":
            body, status = "Unauthorized", 401
        else:
            stop = min(page * size, total) if MODE["now"] != "일부" or page == 1 else 0
            body = f"<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>{''.join(item(kind, i) for i in range((page - 1) * size, stop))}</items><numOfRows>{size}</numOfRows><pageNo>{page}</pageNo><totalCount>{total}</totalCount></body></response>"
        self.send_response(status)
        self.end_headers()
        self.wfile.write(body.encode())


srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory() as tmp:
    (Path(tmp) / "scripts").mkdir()
    (Path(tmp) / "site" / "data").mkdir(parents=True)
    (Path(tmp) / "scripts" / "rent.py").write_text((ROOT / "scripts" / "rent.py").read_text("utf-8"), "utf-8")
    out = Path(tmp) / "site" / "data" / "rent.json"

    def run(mode, key="a+b/c==", force="true"):
        MODE["now"] = mode
        r = subprocess.run([sys.executable, str(Path(tmp) / "scripts" / "rent.py")], capture_output=True, text=True,
                           env={**os.environ, "DATA_GO_KR_KEY": key, "RENT_FORCE": force, "DATA_GO_KR_BASE": f"http://127.0.0.1:{srv.server_port}"})
        assert r.returncode == 0, r.stderr
        assert "a+b" not in r.stdout and "a%2Bb" not in r.stdout, "키가 출력됨"
        return r.stdout.strip()

    assert "아직 알아보지 못합니다" in run("키") and not out.exists()
    assert "아직 알아보지 못합니다" in run("401") and not out.exists()
    assert "AREA" in run("칸") and not out.exists()
    assert "다 받지 못했습니다" in run("일부") and not out.exists()
    assert "DATA_GO_KR_KEY가 없어" in run("ok", key="")
    print(run("ok"))
    d = json.loads(out.read_text("utf-8"))
    n = lambda total: sum(i % 10 > 4 for i in range(total))  # noqa: E731
    assert d["deals"] == 2 * 12 * (n(1500) + 24 * n(30)), d["deals"]
    rows = {tuple(r[:4]): r[4:] for r in d["rows"]}
    # 마포구 연남동 빌라 30㎡ 미만을 따로 계산해 대조
    pick = [(1000 + (i % 7) * 500, 50 + i % 40) for i in range(1500) if i % 10 > 4 and i % 3 and 20 + i % 45 < 30] * 12
    even = sorted(r + dep / 200 for dep, r in pick)
    mine = rows[("마포구", "연남동", "v", 0)]
    assert mine[0] == len(pick) and abs(mine[4] - (even[len(even) // 2] + even[(len(even) - 1) // 2]) / 2) <= .5, (mine, len(pick))
    assert rows[("마포구", "", "a", 1)][0] == 2 * rows[("마포구", "", "v", 1)][0]
    assert "건너뜁니다" in run("ok", force="")
    assert "만들었습니다" in run("ok", key=urllib.parse.quote("a+b/c==", safe=""))  # Encoding 키
    before = out.read_text("utf-8")
    run("일부")
    assert out.read_text("utf-8") == before
print("모두 통과")
