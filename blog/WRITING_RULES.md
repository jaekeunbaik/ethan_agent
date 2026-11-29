# EDOHAN 블로그·카드뉴스 작성 규칙

브랜드: EDOHAN (이도한, "마감도 서류도, 이 또한 지나가리"). 독자: 바쁜 직장인·사업자. 톤: 친절한 존댓말, 짧은 문장, 체크리스트 중심.

## 정확성 (가장 중요)
- 날짜·금액·대상·신청처는 **공식 출처(.go.kr / .or.kr 공공기관, 정책브리핑)에서 그 해 기준으로 확인한 것만** 쓴다.
- 문장마다 근거가 될 공식 URL을 sources에 남긴다. 블로그·카페·뉴스 요약만으로 확인한 사실은 쓰지 않는다.
- 확인 못 한 항목은 본문에서 빼고, meta.json의 unverified 배열에 적는다. 추측·"아마"·지어낸 숫자 금지.
- 법·세금 해석을 단정하지 않는다. 개인 상황이 다를 수 있으면 "홈택스/관할 기관에서 확인" 안내를 붙인다.
- 저작권: 기관 문서·기사 문장을 복사하지 않는다. 사실만 가져와 직접 쓴다.
- 날짜·금액마다 담당 기관의 1차 출처(보도자료·공고·안내 페이지 원문)를 1개 이상 둔다. **사이트 첫 화면 URL(예: https://www.hometax.go.kr)은 출처로 치지 않는다.** 정책브리핑 요약 1건뿐인 사실은 unverified로 보낸다.
- 금액·날짜가 나오는 표·목록 바로 아래에 그 근거 링크를 한 번 더 단다(맨 아래 출처 목록만으로는 부족).
- "무조건 / 100% 환급 / 반드시 받는다" 같은 단정·과장 표현 금지.
- 날짜·요일 계산은 모두 한국 시간 기준(`TZ=Asia/Seoul date`). 폴더 날짜도 한국 날짜.

## 블로그 글 (blog_queue/<YYYY-MM-DD>_<topicId>/post.html)
- Blogger API로 그대로 올라가는 본문 HTML만 (`<html>`/`<head>`/`<style>`/스크립트 없음). 사용 태그: h3, p, ul, ol, li, strong, table/thead/tbody/tr/th/td, br, a.
- 링크는 `<a href="https://...">설명 문구</a>` 형태로, 링크 글자는 URL이 아닌 설명(예: "복지로 공지 바로가기")으로 쓴다.
- **첫 `<p>`는 80~150자의 완결된 한 문장**: 핵심 검색어·기한·대상을 담는다. "한 줄 요약:" 같은 라벨은 붙이지 않는다(이 문장이 검색 결과 설명·공유 미리보기로 쓰인다). 새 소식이면 "11월 25일 발표 기준"처럼 기준일을 넣는다.
- 첫 `<p>` 바로 다음 줄: `<p>기준: <a href="공식 공지 URL">기관명 공지(YYYY.MM.DD 게시)</a> · 확인일 YYYY-MM-DD</p>`.
- 구성: 첫 문장 → 기준 → 누가 해당되나 → 언제까지 → 방법(번호 단계) → 자주 하는 실수 → 체크리스트 → 함께 보면 좋은 글 → 출처 목록. 소제목은 h3.
- 1,500~2,500자. **본문에 제목(h2)을 넣지 않는다** (Blogger 제목과 중복). meta.title은 검색어를 앞에 (예: "2027 연말정산 간소화 서비스, 회사 내기 전 체크 5가지"), 40자 안팎. 매주 반복되는 글(금시세)은 제목에 기준 기간을 넣어 매번 달라지게 한다 (예: "금시세 11월 넷째 주(11.23~11.27) 1돈 가격 정리").
- 표: `<table><thead><tr><th>…</th></tr></thead><tbody>…</tbody></table>` 구조, 2~3열까지만(모바일).
- 체크리스트에 □·✓ 같은 기호를 넣지 않는다(목록 기호로 충분).
- 함께 보면 좋은 글: `<h3>함께 보면 좋은 글</h3>` 아래 같은 category의 기존 EDOHAN 글 1~2개를 `local-blogger/state.json`의 posts[*] 중 category가 같고 status가 LIVE 또는 SCHEDULED이며 url이 있는 것으로 링크한다(없으면 이 절 생략).
- 대표 이미지는 카드뉴스 표지로 자동으로 붙는다. 본문에 이미지를 넣지 않는다.
- 이 블로그는 자동 발행된다(사람 검수 없음). 그래서 확인 못 한 내용은 본문에 절대 넣지 않는 것이 유일한 안전장치다. 자동 검사(본문 1,000자 이상, 공식 출처 링크, 과장 표현 없음)에 걸리면 공개되지 않고 초안으로 남는다.
- edenbid 주제(calendar의 "edenbid": true)는 끝에 "입찰 공고를 키워드로 매일 받아보고 싶다면 프로필 링크에서 무료 알림 신청" 한 줄.

## 카드뉴스 (sns_queue/<YYYY-MM-DD>_<topicId>/card.json) — 렌더러 제약, 어기면 게시가 거부됨
- 스키마: `{ topic, approved:false, sources:[https...], tags:[...], thread_text, insta_caption, slides:[...] }`.
- tags: 표지 해시태그 3~5개, 주제에 맞게 (예: `["#에너지바우처", "#정부지원금", "#신청마감", "#생활정보"]`). 각 `#` 포함 10자 이하, 이모지 금지. **approved는 항상 false** (사람이 검수 후 true로 바꿈).
- slides 3~5장, 1번 COVER, 마지막 CTA, 나머지 BODY. slideNumber는 1부터 순서대로.
- BODY: title ≤20자, contentLines ≤4줄, 각 줄 ≤26자. 이모지 쓰지 않는다(□로 깨짐).
- COVER: title(줄바꿈 됨) + subtitle 한 줄. CTA: title, subtitle, contentLines 정확히 3개(블로그에서 볼 수 있는 내용 3가지).
- 블로그 주소: https://e-dohan.blogspot.com (Blogger "EDOHAN"). 글 주소는 /YYYY/MM/<topicId를 띄어쓴 영문>.html 형태로 정해진다.
- thread_text ≤500자 (스레드), 마지막 줄 "자세한 일정과 방법은 블로그에 정리했어요 → e-dohan.blogspot.com". insta_caption은 요약 + 해시태그 5~8개.
- 카드의 사실도 블로그와 같은 출처 기준. 블로그에 없는 사실을 카드에 넣지 않는다.

## 메타 (blog_queue/<YYYY-MM-DD>_<topicId>/meta.json)
`{ "topicId", "title", "category", "createdAt", "deadline": "YYYY-MM-DD 또는 null", "sources": [...], "unverified": [...], "selfCheck": "통과 항목 요약" }`
- category: calendar.json `_categories` 중 하나(calendar 주제면 그 주제의 category). Blogger 라벨·메뉴로 쓰인다.
- deadline: 신청 마감일. 지나면 발행 스크립트가 글 맨 위에 "마감되었습니다" 안내를 자동으로 붙인다.
- 원고를 고쳐 push하면 이미 올라간 Blogger 글도 자동으로 갱신된다(품질 검사 통과 시, Blogger 앱에서 직접 고친 글은 제외).
- **해마다 돌아오는 calendar 주제**를 다시 쓸 때, state.json posts에 같은 topicId로 끝나는 폴더가 있으면 새 폴더를 만들지 말고 그 폴더의 post.html·meta.json(연도·날짜·deadline·sources)을 새 내용으로 고친다. 주소와 검색 순위가 유지된다.
