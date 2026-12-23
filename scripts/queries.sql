-- oedomin.sqlite 예시 쿼리. DBeaver에서 SQLite 연결로 파일을 열어 실행한다.
-- 오라클과 다른 점: 날짜는 'YYYY-MM-DD' 문자열, SYSDATE 대신 date('now'), ROWNUM 대신 LIMIT.

-- 1. 구별 영업 중, 최근 1년 신규, 최근 1년 폐업
SELECT gu,
       SUM(status = '영업')                         AS 영업중,
       SUM(open_date  > date('now', '-1 year'))     AS 신규1년,
       SUM(close_date > date('now', '-1 year'))     AS 폐업1년
  FROM places
 GROUP BY gu
 ORDER BY 영업중 DESC;

-- 2. 동별 증가 속도: 영업 중인 곳 가운데 1년 안에 생긴 비율 (30곳 이상인 동만)
SELECT gu, dong, COUNT(*) AS 영업중,
       ROUND(100.0 * SUM(open_date > date('now', '-1 year')) / COUNT(*), 1) AS 신규비율
  FROM places
 WHERE status = '영업'
 GROUP BY gu, dong
HAVING COUNT(*) >= 30
 ORDER BY 신규비율 DESC;

-- 3. 등록 연도별로 지금까지 살아남은 비율
SELECT substr(open_date, 1, 4) AS 등록연도, COUNT(*) AS 등록,
       ROUND(100.0 * SUM(status = '영업') / COUNT(*), 1) AS 영업중비율
  FROM places
 WHERE open_date IS NOT NULL
 GROUP BY 1
 ORDER BY 1;

-- 4. 폐업까지 걸린 기간: 구별 평균 개월 수
SELECT gu, COUNT(*) AS 폐업,
       ROUND(AVG(julianday(close_date) - julianday(open_date)) / 30.4, 1) AS 평균개월
  FROM places
 WHERE close_date IS NOT NULL AND open_date IS NOT NULL
 GROUP BY gu
 ORDER BY 폐업 DESC;
