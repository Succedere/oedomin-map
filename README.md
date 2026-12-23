# 서울 외도민 분석

서울시가 공개하는 외국인관광도시민박업 인허가 정보를 매일 받아 지도와 표로 보여 주는 사이트입니다.

- **시장**: 서울 → 구 → 동 순서로 영업 중인 곳, 최근 1년 신규와 폐업을 봅니다.
- **2호점 후보**: 지도에 후보를 놓으면 반경 200·300·500m 안의 숙소를 세고, 역·관광지 거리와 경쟁 정도를 서울 전체와 비교합니다. 월세로 빌렸을 때의 수익을 계산하고, 잰 값을 담은 AI 조사 문구를 만들어 줍니다.
- **등록 요건**: 계약 전에 확인할 것을 후보마다 표시합니다.

## 처음 설정하기 (한 번만)

화면 메뉴가 영어라서 눌러야 할 글자를 그대로 적었습니다.

1. **저장소 만들기.** 깃허브 오른쪽 위 `+` → `New repository`. 이름은 `oedomin-map`, `Public` 선택, `Add README` 켜기 → `Create repository`
2. **웹사이트 켜기.** 저장소의 `Settings` → 왼쪽 `Pages` → `Source`를 `GitHub Actions`로 변경
3. **인증키 넣기.** `Settings` → `Secrets and variables` → `Actions` → `New repository secret`. 이름은 `SEOUL_API_KEY`, 값은 [서울 열린데이터광장](https://data.seoul.go.kr/together/mypage/actkeyMain.do)에서 받은 인증키
4. **코드 올리기.** 이 폴더의 파일을 저장소에 올립니다. 클로드에 깃허브를 연결했다면 클로드가 대신 합니다.
5. **첫 실행.** 저장소의 `Actions` → `자료 갱신과 배포` → `Run workflow` → 초록색 `Run workflow`
6. 초록색 체크가 나오면 `https://내아이디.github.io/oedomin-map/`에서 열립니다.

그 뒤로는 매일 오전 6시 17분쯤 저절로 갱신됩니다.

### 지도 위치가 어긋나 보이면

좌표계는 `EPSG:5174`로 맞춰 두었고, 2026년 12월 23일 자료로 한강대로와 강남대로의 건물 위치가 맞는 것을 확인했습니다. 나중에 모든 점이 동서로 250m쯤 어긋나 보이면 서울시가 좌표 기준을 바꾼 것일 수 있습니다. 그때는 `scripts/fetch.py`의 `EPSG:5174`를 `EPSG:2097`로 바꾸고 다시 실행합니다.

## 낯선 말

| 깃허브 말 | 뜻 | 오라클로 치면 |
| --- | --- | --- |
| Repository (저장소) | 파일과 바뀐 기록을 함께 두는 곳 | 스키마 |
| Commit | 바뀐 내용을 한 묶음으로 확정한 것. 지난 상태가 모두 남음 | `COMMIT` + 플래시백 |
| Push | 내 쪽의 커밋을 깃허브로 보내기 | 운영 DB에 반영 |
| Actions | 정해진 시간이나 버튼으로 돌아가는 작업 | `DBMS_SCHEDULER` |
| Secrets | 작업만 읽을 수 있는 암호 보관함 | Oracle Wallet |
| Pages | 파일을 웹사이트로 보여 주는 기능 | 정적 웹 서버 |

## 무엇이 어디에 있나

| 파일 | 하는 일 |
| --- | --- |
| `scripts/fetch.py` | 서울시 API 호출, 좌표 변환, 정제 (ETL) |
| `site/data/places.json` | 결과 자료. 한 줄에 숙소 한 곳 |
| `site/data/stations.json` | 지하철역 위치 |
| `site/logic.js` | 집계, 거리, 수익 계산 |
| `site/app.js`, `style.css`, `index.html` | 화면 |
| `.github/workflows/update.yml` | 매일 실행하는 작업 |
| `scripts/to_sqlite.py`, `queries.sql` | SQL로 조회할 파일과 예시 쿼리 |
| `tests/test_fetch.py` | 가짜 서버로 수집 프로그램 시험 |

## SQL로 직접 조회하기

`Actions` → 가장 최근 실행 → 맨 아래 `Artifacts`에서 `oedomin-sqlite`를 받아 압축을 풉니다. DBeaver에서 SQLite로 열면 `places` 테이블 하나가 있습니다. 예시 쿼리는 `scripts/queries.sql`에 있습니다.

## 문제가 생기면

실패하면 깃허브가 메일을 보내고, 사이트는 마지막으로 성공한 자료를 그대로 보여 줍니다. `Actions`에서 빨간 표시를 누르면 이유가 한국어로 나옵니다.

| 이유 | 할 일 |
| --- | --- |
| 인증키가 없습니다 / 올바르지 않습니다 | 3번을 다시 합니다 |
| 서울시 서버에 연결하지 못했습니다 | 몇 시간 뒤 `Run workflow`를 다시 누릅니다 |
| API 칸 이름이 달라졌습니다 | 메시지를 클로드에게 붙여 넣고 고쳐 달라고 합니다 |
| 건수가 갑자기 줄었습니다 | 서울시 쪽 문제일 수 있어 하루 기다립니다. 진짜로 줄었다면 클로드에게 말합니다 |
| `configure-pages`에서 실패 | 2번을 했는지 확인합니다 |
| `deploy`에서 실패 | 자료는 이미 저장된 상태입니다. 실행 화면의 `Re-run failed jobs`를 누릅니다 |

## 화면 코드를 고칠 때

커밋을 올리면 사이트가 바로 다시 배포됩니다. 커밋 메시지에 `[자료]`를 넣으면 서울시 자료도 새로 받습니다.

## 알아 둘 것

- 저장소와 사이트는 누구나 볼 수 있습니다. 숙소 주소는 건물까지만 남기고 층·호와 전화번호는 뺐습니다.
- 후보와 금액은 내 브라우저에만 저장되고 저장소에는 올라가지 않습니다.
- 인허가 자료라서 실제 예약률과 요금은 알 수 없습니다. 에어비앤비와 네이버 부동산 자료는 자동으로 모으지 않습니다.
- 자료 출처: 서울 열린데이터광장 [서울시 외국인관광도시민박업 인허가 정보](https://data.seoul.go.kr/dataList/OA-16045/S/1/datasetView.do) , [서울시 역사마스터 정보](https://data.seoul.go.kr/dataList/OA-21232/S/1/datasetView.do) (공공누리 1유형). 지도: OpenStreetMap.
