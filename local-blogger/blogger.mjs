// blog_queue 글을 Blogger(공식 API)에 올리고 관리한다. .github/workflows/blogger.yml 이 새 글 push 때 + 아침 보조 cron으로 실행.
//   - 새 글: 품질 검사 통과 → 그날 09:00 KST 예약 공개(지났으면 15분 뒤). 불통과 → 초안으로만 올리고 Discord "검수 필요".
//   - 올린 글: post.html/meta 수정이 push되면 Blogger 글도 갱신, meta.deadline 지나면 "마감됨" 안내를 맨 위에 붙임.
//   - 08~12시 KST에 오늘 글이 없으면 Discord 알림, 공개 글 20개+30일이면 애드센스 신청 알림(1회).
//   node blogger.mjs --login      PC에서 처음 1회/만료 시: Google 로그인 → refresh token 저장 (Windows 전용)
//   node blogger.mjs --selfcheck  순수 함수 자체 점검
//   node blogger.mjs              위 작업 실행.  옵션: --slug <폴더명>
// 필요한 .env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (Google Cloud의 "데스크톱 앱" OAuth 클라이언트)
import os from 'os';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..');
const STATE = path.join(HERE, 'state.json'); // { posts: { <slug>: { title, at, id, url, status, hash } }, failed: { <slug>: 오류 } } (커밋됨)
// 토큰은 저장소 밖(AppData)에 둔다: 커밋되면 블로그 권한이 통째로 넘어감
const TOKEN = path.join(os.homedir(), 'AppData', 'Local', 'edohan-blogger', 'token.json');
const API = 'https://www.googleapis.com/blogger/v3';
const arg = (n) => process.argv.includes(`--${n}`);
const argVal = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };

// GitHub Actions에서는 Secrets(환경변수), PC에서는 .env
function env(key) {
  if (process.env[key]) return process.env[key];
  if (!fs.existsSync(path.join(REPO, '.env'))) return '';
  const line = fs.readFileSync(path.join(REPO, '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim().replace(/^"|"$/g, '') : '';
}
async function notify(msg) {
  console.log(msg);
  const url = env('DISCORD_WEBHOOK_URL');
  if (!url) return;
  // 알림이 안 가면 워크플로를 실패로 만들어 GitHub 실패 메일이 대신 가게 한다
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: msg }) }).catch((e) => ({ ok: false, status: e.message }));
  if (!r.ok) { console.error('Discord 알림 실패:', r.status); process.exitCode = 1; }
}

async function tokenCall(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...params }),
  });
  return r.json();
}

const refreshToken = () => env('BLOGGER_REFRESH_TOKEN') || (fs.existsSync(TOKEN) ? JSON.parse(fs.readFileSync(TOKEN, 'utf8')).refresh_token : '');
class LoginError extends Error {}
let access;
async function api(method, p, body) {
  if (!access) {
    const rt = refreshToken();
    if (!rt) throw new LoginError('token 없음');
    const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: rt });
    if (t.error === 'invalid_grant') throw new LoginError(JSON.stringify(t)); // 토큰 만료/취소 → --login 다시
    if (!t.access_token) throw new Error('token: ' + JSON.stringify(t)); // 일시 장애 등
    access = t.access_token;
  }
  const r = await fetch(API + p, { method, headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.status === 404) return null;
  if (!r.ok) throw Object.assign(new Error(`${method} ${p.replace(/\/blogs\/\d+/, '/blogs/…')} → ${r.status} ${(await r.text()).slice(0, 300)}`), { status: r.status });
  return r.json();
}
// 다시 해도 안 될 오류(원고 파싱 실패, 400 등)만 영구 실패. 429·5xx·네트워크 오류는 다음 실행에서 재시도
const isPermanent = (e) => !!e.permanent || (e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status));

async function login() {
  // OOB 방식은 Google이 막아서 127.0.0.1 루프백으로 code를 받는다
  const srv = http.createServer();
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const redirect = `http://127.0.0.1:${srv.address().port}`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: redirect, response_type: 'code',
    scope: 'https://www.googleapis.com/auth/blogger', access_type: 'offline', prompt: 'consent',
  });
  console.log('브라우저에서 Google 로그인하세요. 안 열리면 이 주소를 직접 여세요:\n' + url);
  execSync(`start "" "${url}"`, { shell: 'cmd.exe' });
  const code = await new Promise((ok, no) => srv.on('request', (req, res) => {
    const q = new URL(req.url, redirect).searchParams;
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(q.get('code') ? '로그인 완료. 이 창을 닫으세요.' : `실패: ${q.get('error')}`);
    q.get('code') ? ok(q.get('code')) : no(new Error(q.get('error') || 'no code'));
  }));
  srv.close();
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect });
  if (!t.refresh_token) throw new Error('refresh_token 없음: ' + JSON.stringify(t));
  fs.mkdirSync(path.dirname(TOKEN), { recursive: true });
  fs.writeFileSync(TOKEN, JSON.stringify({ refresh_token: t.refresh_token }));
  const blogs = (await api('GET', '/users/self/blogs'))?.items || [];
  console.log('토큰 저장 완료. 내 블로그:\n' + blogs.map((b) => `  ${b.id}  ${b.name}  ${b.url}`).join('\n'));
  console.log(blogs.length ? '위 id를 .env 의 BLOGGER_BLOG_ID= 에 넣으세요.' : '⚠️ 이 Google 계정에는 관리 중인 블로그가 없습니다. 블로그 관리자 계정으로 --login 다시 하세요.');
}

function loadState() {
  const s = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
  if (s.drafted) { s.posts = { ...s.drafted, ...(s.posts || {}) }; delete s.drafted; delete s.published; } // 예전 형식 변환
  return { posts: {}, failed: {}, ...s };
}
const saveState = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 1));
const sha = (x) => crypto.createHash('sha1').update(x).digest('hex').slice(0, 12);

// 본문 정리: 주석 제거, 제목과 같은 맨 앞 <h2> 제거(Blogger 제목과 중복), 체크박스 기호 제거
function cleanHtml(html, title) {
  let c = html.replace(/<!--[\s\S]*?-->/g, '').trim();
  const m = c.match(/^<h2[^>]*>([\s\S]*?)<\/h2>\s*/i);
  if (m && (m[1].replace(/<[^>]+>/g, '').trim() === title.trim() || c.indexOf('<h2') === c.lastIndexOf('<h2'))) c = c.slice(m[0].length);
  return c.replace(/(<li[^>]*>)\s*[□☐✓✔]\s*/g, '$1');
}
// 대표 이미지: src/render_blog_cover.ts 가 만든 blog_assets/<slug>.jpg (공개 저장소 → jsDelivr CDN)
// 주소는 커밋 SHA로 고정(@master는 jsDelivr가 최대 12시간 옛 커밋을 가리켜 새 이미지가 깨질 수 있음). 한 번 정한 주소는 state에 저장해 계속 씀
// 파일명에 표지 내용 해시를 넣어 카드가 바뀌면 새 파일·새 주소가 된다 (render_blog_cover.ts 와 같은 계산)
function coverFile(slug) {
  try {
    let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(REPO, 'blog_queue', slug, 'meta.json'), 'utf8')); } catch { /* 없으면 빈 값 */ }
    let c; try { c = JSON.parse(fs.readFileSync(path.join(REPO, 'sns_queue', slug, 'card.json'), 'utf8')); } catch { /* 카드뉴스 없음 → meta.cover */ }
    // 카드뉴스가 없는 글은 meta.json 의 cover {title, subtitle, hero?} 로 (src/render_blog_cover.ts 와 같은 모양)
    c ||= meta.cover?.title ? { slides: [{ title: meta.cover.title, subtitle: meta.cover.subtitle }], tags: [], hero: meta.cover.hero } : undefined;
    if (!c?.slides?.length) return '';
    const category = meta.category || '';
    // 'v3' = src/blog_cover.ts COVER_VERSION (디자인을 바꾸면 같이 올림). render_blog_cover.ts 와 같은 계산
    return `${slug}-${crypto.createHash('sha1').update(JSON.stringify([c.slides[0], c.tags || [], 'v3', category, c.hero || ''])).digest('hex').slice(0, 8)}.jpg`;
  } catch { return ''; }
}
// 고정할 커밋은 GitHub(origin/master)에 실제로 있는 것만: 이미지 push가 실패했으면 이번엔 이미지 없이 (다음 실행에 다시)
function remoteCommitWith(file) {
  try { return execSync(`git log -1 --format=%H origin/master -- "blog_assets/${file}"`, { cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; }
}
function coverUrl(slug, pinned) {
  const f = coverFile(slug);
  if (!f || !fs.existsSync(path.join(REPO, 'blog_assets', f))) return pinned || '';
  if (pinned && pinned.endsWith('/' + encodeURIComponent(f))) return pinned;
  const sha = remoteCommitWith(f);
  return sha ? `https://cdn.jsdelivr.net/gh/jaekeunbaik/ethan_agent@${sha}/blog_assets/${encodeURIComponent(f)}` : (pinned || '');
}
function readPost(slug, pinned) {
  try {
    const dir = path.join(REPO, 'blog_queue', slug);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    const body = cleanHtml(fs.readFileSync(path.join(dir, 'post.html'), 'utf8'), meta.title || '');
    // 라벨 = 고정 카테고리 1개 (Blogger가 라벨을 가나다순 정렬해 첫 라벨을 빵부스러기로 쓰므로 하나만). 카테고리 없으면 카드 태그 1개
    let tag = '';
    try { tag = (JSON.parse(fs.readFileSync(path.join(REPO, 'sns_queue', slug, 'card.json'), 'utf8')).tags || [])[0] || ''; } catch { /* 태그 없음 */ }
    const labels = [meta.category || tag.replace(/^#/, '')].filter(Boolean);
    const img = coverUrl(slug, pinned);
    const content = (img ? `<p><img src="${img}" alt="${(meta.title || '').replace(/"/g, '&quot;')} 요약 카드" width="1080" height="1080" style="display:block;width:100%;max-width:440px;height:auto;margin:0 auto"></p>\n` : '') + body;
    return { meta, title: meta.title || '', body, content, labels, cover: img || undefined, images: img ? [{ url: img }] : undefined };
  } catch (e) { throw Object.assign(e, { permanent: true }); }
}

// 과장 표현: "무조건 받을 수 있는 건 아니에요"처럼 바로 뒤에서 부정하면 통과
function exaggerations(text) {
  const out = [];
  for (const m of text.matchAll(/(무조건|100%|반드시)\s*(받|환급|지급|돌려받)/g)) {
    const rest = text.slice(m.index + m[0].length).split(/[.!?\n]/)[0].slice(0, 20); // 같은 문장 안에서만 부정 확인
    if (!/(아니|않|없|못)/.test(rest)) out.push(m[0]);
  }
  return out;
}
// 품질 검사: 하나라도 걸리면 자동 공개하지 않는다 (사람이 봐야 하는 유일한 경우)
function lint(post, strict = false) {
  const e = [];
  const text = post.content.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  if (!post.title || post.title.length < 10) e.push('제목 없음/너무 짧음');
  if (text.length < 1000) e.push(`본문 ${text.length}자(1,000자 미만)`);
  // 공식 출처는 첫 화면이 아닌 실제 공지·안내 페이지(경로가 있는 URL)여야 한다
  if (!/href="https:\/\/[^"\/]*(\.go\.kr|\.gov\.kr|\.or\.kr|korea\.kr|krx\.co\.kr)\/[^"#?\s]+/.test(post.content)) e.push('공식 출처 링크 없음(첫 화면 URL만 있음)');
  const first = ((post.body ?? post.content).match(/^\s*<p>([\s\S]*?)<\/p>/) || [, ''])[1].replace(/<[^>]+>/g, '').trim();
  if (first.length < 60 || first.length > 180 || /요약\s*:/.test(first)) e.push(`첫 문장 규칙 위반(${first.length}자)`);
  if (!/<p>\s*기준:/.test(post.content)) e.push('"기준:" 출처 줄 없음');
  if (!(post.meta.sources || []).length) e.push('meta.sources 비어 있음');
  if (/<(script|style|iframe|h1)\b/i.test(post.content)) e.push('금지 태그(script/style/iframe/h1)');
  const ex = exaggerations(text);
  if (ex.length) e.push(`과장 표현(${ex.join(', ')})`);
  return e;
}

// 마감일 지난 글: 맨 위에 안내
let recurring;
function desiredContent(post, today) {
  const d = post.meta.deadline;
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= today) return post.content;
  // 해마다 돌아오는 calendar 주제만 "이 글을 고칩니다"(같은 글 재사용 규칙), 나머지는 공식 사이트 안내
  try { recurring ||= new Set(JSON.parse(fs.readFileSync(path.join(REPO, 'blog', 'calendar.json'), 'utf8')).topics.filter((t) => (t.window || []).length).map((t) => t.id)); } catch { recurring = new Set(); }
  const next = recurring.has(post.meta.topicId) ? '내년 일정이 공지되면 이 글을 고칩니다.' : '다음 일정은 공식 사이트에서 확인하세요.';
  return `<p><strong>안내:</strong> 이 글의 신청은 ${d}에 마감되었습니다. ${next}</p>\n` + post.content;
}
const postHash = (title, content, labels) => sha(title + '\n' + content + '\n' + labels.join(','));

// 공개 시각: 그 KST 날짜의 09:00(=00:00 UTC), 이미 지났으면 지금+15분. 이미 같은 시각에 잡힌 글이 있으면 30분씩 뒤로
const kstDate = (t) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
function publishAt(now, taken = [], fixed) {
  if (fixed && !Number.isNaN(Date.parse(fixed))) return new Date(fixed); // meta.publishAt: 글마다 공개 시각을 직접 지정
  let t = Math.max(Date.parse(`${kstDate(now)}T00:00:00Z`), now + 15 * 60000);
  while (taken.includes(new Date(t).toISOString())) t += 30 * 60000;
  return new Date(t);
}
// 폴더 날짜가 2일 넘게 지났거나 마감이 지난 글은 새 글로 공개하지 않고 초안으로 (장애 후 밀린 글 일괄 공개 방지)
const isStale = (slug, meta, now) => slug.slice(0, 10) < kstDate(now - 2 * 86400000) || (!!meta.deadline && meta.deadline < kstDate(now));
// 중복 판정: 같은 제목이라도 예약/초안이거나 2일 이내 공개된 글만 (매주 같은 제목 글을 덮어쓰지 않게)
const isDup = (x, titles, now) => titles.includes((x.title || '').trim()) && (x.status !== 'LIVE' || now - Date.parse(x.published) < 2 * 86400000);
// 주소용 영문 제목: 폴더명의 topicId (예: 2026-11-28_yearend-preview → "yearend preview" → /2026/11/yearend-preview.html)
const slugTitle = (slug) => (slug.split('_')[1] || '').replace(/[^a-z0-9-]/gi, '').replace(/-/g, ' ').trim();

function selfcheck() {
  const ok = (c, msg) => { console.log((c ? 'OK   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
  const at = (iso, taken) => publishAt(Date.parse(iso), taken).toISOString();
  ok(at('2026-11-29T21:10:00Z') === '2026-11-30T00:00:00.000Z', '06:10 KST → 당일 09:00');
  ok(at('2026-11-29T00:20:00Z') === '2026-11-29T00:35:00.000Z', '09:20 KST → 15분 뒤');
  ok(at('2026-11-29T15:30:00Z') === '2026-11-30T00:00:00.000Z', '00:30 KST → 그날 09:00');
  ok(at('2026-11-29T21:10:00Z', ['2026-11-30T00:00:00.000Z']) === '2026-11-30T00:30:00.000Z', '같은 시각이 잡혀 있으면 30분 뒤');
  ok(kstDate(Date.parse('2026-11-29T15:00:00Z')) === '2026-11-30', 'KST 자정 경계');
  ok(publishAt(Date.parse('2026-12-12T11:00:00Z'), [], '2026-12-12T14:00:00.000Z').toISOString() === '2026-12-12T14:00:00.000Z' && at('2026-11-29T21:10:00Z') === '2026-11-30T00:00:00.000Z', 'meta.publishAt 지정 시각, 없으면 기본 규칙');
  ok(cleanHtml('<h2>제목 A</h2>\n<p>본문</p><!-- x -->', '제목 A') === '<p>본문</p>', '제목 h2·주석 제거');
  ok(cleanHtml('<h2>요약</h2><p>a</p><h2>방법</h2>', '제목') === '<h2>요약</h2><p>a</p><h2>방법</h2>', '소제목 h2는 유지');
  ok(cleanHtml('<ul><li>□ 서류</li></ul>', 't') === '<ul><li>서류</li></ul>', '체크박스 기호 제거');
  ok(slugTitle('2026-11-28_yearend-preview') === 'yearend preview' && slugTitle('2026-11-28') === '', '주소용 영문 제목');
  const good = '<p>' + '가'.repeat(100) + '</p><p>기준: <a href="https://www.energyv.or.kr/info/support_info.do">공지</a></p><p>' + '나'.repeat(1100) + '</p>';
  const post = { title: '에너지바우처 신청 마감 12월 31일', meta: { sources: ['x'], deadline: '2026-12-31' }, content: good, body: good };
  ok(lint(post).length === 0, '정상 글은 검사 통과');
  ok(lint({ ...post, content: '<p>짧음</p>', body: '<p>짧음</p>' }).length === 4, '짧고 출처·첫 문장·기준 줄 없는 글은 걸림');
  ok(lint({ ...post, content: good.replace('/info/support_info.do', '') }).some((x) => x.includes('첫 화면')), '첫 화면 URL만 있으면 걸림');
  ok(lint({ ...post, body: '<p>한 줄 요약: ' + '가'.repeat(90) + '</p>' }).some((x) => x.includes('첫 문장')), '"한 줄 요약:" 라벨은 걸림');
  ok(exaggerations('무조건 받을 수 있는 건 아니에요').length === 0 && exaggerations('신청하면 무조건 받습니다').length === 1, '과장 표현: 부정문은 통과');
  ok(exaggerations('무조건 받습니다. 서류는 필요 없어요').length === 1, '과장 표현: 다음 문장의 부정은 무시');
  ok(lint({ ...post, content: good.replace('https://www.energyv.or.kr/info/support_info.do', 'https://www.korea.kr/news/x.do') }, true).length === 0, '정책브리핑 링크만 있어도 통과');
  ok(desiredContent(post, '2026-12-31') === post.content && desiredContent(post, '2027-01-01').startsWith('<p><strong>안내:'), '마감 안내는 다음 날부터');
  const now = Date.parse('2026-11-30T00:00:00Z');
  ok(!isStale('2026-11-29_a', {}, now) && isStale('2026-11-26_a', {}, now) && isStale('2026-11-30_a', { deadline: '2026-11-29' }, now), '오래된 글·마감 지난 글은 초안');
  ok(isDup({ title: 'A', status: 'SCHEDULED' }, ['A'], now) && !isDup({ title: 'A', status: 'LIVE', published: '2026-11-20T00:00:00Z' }, ['A'], now) && !isDup({ status: 'DRAFT' }, ['A'], now), '중복 판정');
  ok(isPermanent({ status: 400 }) && !isPermanent({ status: 429 }) && !isPermanent({ status: 503 }) && !isPermanent(new Error('fetch failed')), '영구/일시 오류 구분');
}

if (arg('covers-needed')) {
  // 워크플로가 폰트 설치·빌드를 할지 정할 때 씀: 렌더가 필요한 표지 수 출력
  const need = fs.readdirSync(path.join(REPO, 'blog_queue')).filter((s) => { const f = coverFile(s); return f && !fs.existsSync(path.join(REPO, 'blog_assets', f)); });
  console.log(need.length);
} else if (arg('selfcheck')) {
  selfcheck();
} else if (arg('login')) {
  await login();
} else {
  const LOGIN_MSG = 'PC의 local-blogger 에서 node blogger.mjs --login 후 GitHub Secret BLOGGER_REFRESH_TOKEN 갱신 필요 (Claude에게 "블로거 로그인 다시")';
  const BLOG = env('BLOGGER_BLOG_ID');
  if (!refreshToken() || !BLOG) {
    if (process.env.GITHUB_ACTIONS) { await notify('⚠️ Blogger 설정 누락: GitHub Secrets의 BLOGGER_REFRESH_TOKEN / BLOGGER_BLOG_ID 확인 필요'); process.exit(1); }
    console.log('아직 --login / BLOGGER_BLOG_ID 설정 전 → 아무것도 안 함'); process.exit(0);
  }
  if (!process.env.GITHUB_ACTIONS) { try { execSync('git pull --rebase --autostash -q origin master', { cwd: REPO, stdio: 'inherit' }); } catch { console.warn('git pull 실패, 로컬 상태로 진행'); } }
  const st = loadState();
  let code = 0;
  const now = Date.now();
  const today = kstDate(now);
  const q = path.join(REPO, 'blog_queue');
  const fmt = (t) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const posts = `/blogs/${BLOG}/posts`;
  try {
    // 1) 새 글 올리기
    const slugs = argVal('slug') ? [argVal('slug')] : fs.readdirSync(q).sort().filter((x) => !st.posts[x] && !st.failed[x] && fs.existsSync(path.join(q, x, 'post.html')));
    // 상태 커밋이 실패했던 경우 같은 글을 두 번 올리지 않도록 Blogger에 같은 글이 있는지 먼저 본다
    const existing = slugs.length ? ((await api('GET', `${posts}?status=live&status=scheduled&status=draft&view=ADMIN&fetchBodies=false&maxResults=100&fields=items(id,title,status,url,published)`))?.items || []) : [];
    for (const slug of slugs) {
      try {
        const post = readPost(slug);
        const content = desiredContent(post, today);
        const problems = lint(post, true);
        const stale = isStale(slug, post.meta, now);
        const tmpTitle = slugTitle(slug) || post.title; // 영문 제목으로 만들어 주소를 고정한 뒤 한글 제목으로 바꾼다
        let dup = existing.find((x) => isDup(x, [post.title.trim(), tmpTitle], now));
        // 이미 다른 폴더가 쓰는 글이면 같은 글로 보지 않는다(두 폴더가 한 글을 번갈아 덮어쓰는 것 방지) → 초안으로 따로 올리고 알림
        const clash = !!dup && Object.values(st.posts).some((d) => d.id === dup.id);
        if (clash) { dup = undefined; problems.push('같은 제목의 글이 이미 있음'); }
        const hold = problems.length > 0 || stale;
        const at = publishAt(now, Object.values(st.posts).filter((d) => !d.draft).map((d) => d.at), post.meta.publishAt);
        const p = dup || await api('POST', `${posts}/${hold ? '?isDraft=true' : ''}`, { title: tmpTitle, content, labels: post.labels, images: post.images, ...(hold ? {} : { published: at.toISOString() }) });
        // 제목 변경 전에 먼저 기록: 여기서 죽어도 다음 실행이 중복 생성하지 않고 갱신 단계(hash 불일치)에서 제목을 고친다
        st.posts[slug] = { title: post.title, category: post.meta.category, cover: post.cover, at: at.toISOString(), id: p.id, url: p.url, status: p.status, draft: hold, clash: clash || undefined, hash: postHash(tmpTitle, content, post.labels), remote: p.content ? sha(p.content) : undefined };
        saveState(st);
        if (dup) { console.log(`이미 Blogger에 있음 → 기록만: ${post.title}`); continue; }
        if (tmpTitle !== post.title && !hold) { // 초안은 공개될 때 주소가 정해지므로 공개 후에 한글 제목으로 바꾼다
          let r = null;
          for (let k = 0; k < 2 && !r; k++) r = await api('PATCH', `${posts}/${p.id}`, { title: post.title }).catch((e) => { console.warn('제목 변경 실패:', e.message); return null; });
          if (r) Object.assign(st.posts[slug], { url: r.url || p.url, status: r.status, hash: postHash(post.title, content, post.labels), remote: sha(r.content || '') });
          else await notify(`⚠️ 제목 변경 실패: "${tmpTitle}" → "${post.title}". 다음 실행에서 자동 재시도합니다.`);
          saveState(st);
        }
        if (hold) {
          const why = [...problems, ...(stale ? ['날짜가 지났거나 마감이 지난 글'] : [])];
          await notify(`🛑 검수 필요(자동 공개 안 함): ${post.title}\n이유: ${why.join(', ')}\nBlogger 앱 초안에서 고쳐 게시하거나 삭제하세요.`);
        } else {
          await notify(`✅ ${fmt(at)} 자동 공개 예약: ${post.title}\n${st.posts[slug].url || ''}`);
        }
      } catch (e) {
        if (e instanceof LoginError) throw e;
        code = 1;
        if (st.posts[slug]) { console.warn(`업로드는 됐고 후처리 실패(다음 실행에 갱신): ${slug}: ${e.message}`); continue; }
        if (isPermanent(e)) {
          st.failed[slug] = e.message.slice(0, 300); // 이 글만 건너뛰고 다음 글은 계속 (큐 막힘 방지)
          saveState(st);
          await notify(`❌ Blogger 업로드 실패(이 글은 건너뜀, 원고 확인 필요): ${slug}\n${e.message.slice(0, 400)}`);
        } else {
          await notify(`⚠️ Blogger 일시 오류, 다음 실행에서 자동 재시도: ${slug}\n${e.message.slice(0, 300)}`);
        }
      }
    }
    if (!slugs.length) console.log('새 글 없음');

    // 2) 이미 올린 글 갱신: 원고 수정 push, 제목 변경 미완료, 마감 안내. Blogger 앱에서 고친 글은 건드리지 않는다
    for (const [slug, d] of Object.entries(st.posts)) {
      if (!d.id || d.manual || d.status === 'DELETED' || slugs.includes(slug) || !fs.existsSync(path.join(q, slug, 'post.html'))) continue;
      try {
        const post = readPost(slug, d.cover);
        const content = desiredContent(post, today);
        // 초안인 동안은 영문 제목 유지(공개 시점에 주소가 정해짐). 사람이 앱에서 공개했으면 제목만 한글로 바꾸고 이후 자동 갱신은 멈춘다
        if (d.draft) {
          const cur = await api('GET', `${posts}/${d.id}?view=ADMIN`);
          if (!cur) { d.status = 'DELETED'; saveState(st); continue; }
          if (cur.status !== 'DRAFT') {
            const r = await api('PATCH', `${posts}/${d.id}`, { title: post.title });
            Object.assign(d, { draft: false, manual: true, status: r.status, url: r.url || cur.url, remote: sha(r.content || '') });
            saveState(st);
            console.log(`앱에서 공개된 초안 → 제목만 한글로: ${post.title}`);
            continue;
          }
        }
        const title = d.draft ? (slugTitle(slug) || post.title) : post.title;
        const h = postHash(title, content, post.labels);
        if (!d.remote) { const cur = await api('GET', `${posts}/${d.id}?view=ADMIN`); d.remote = cur ? sha(cur.content || '') : undefined; if (!cur) d.status = 'DELETED'; saveState(st); if (!cur) continue; }
        if (d.hash === h) continue;
        const problems = lint(post);
        if (problems.length) {
          if (d.blocked !== h) { d.blocked = h; saveState(st); await notify(`🛑 원고 수정본이 품질 검사에 걸려 반영 안 함: ${post.title}\n이유: ${problems.join(', ')}`); }
          continue;
        }
        const cur = await api('GET', `${posts}/${d.id}?view=ADMIN`);
        if (!cur) { console.log(`Blogger에서 삭제된 글 → 갱신 중단: ${slug}`); d.status = 'DELETED'; saveState(st); continue; }
        if (sha(cur.content || '') !== d.remote) {
          d.manual = true; saveState(st);
          await notify(`ℹ️ Blogger 앱에서 직접 고친 글이라 자동 갱신(원고 반영·마감 안내)을 멈춥니다: ${post.title}`);
          continue;
        }
        const r = await api('PATCH', `${posts}/${d.id}`, { title, content, labels: post.labels, images: post.images });
        Object.assign(d, { title: post.title, category: post.meta.category, cover: post.cover, hash: h, remote: sha(r.content || ''), url: r.url || d.url, status: r.status });
        saveState(st);
        console.log(`Blogger 글 갱신: ${post.title}`);
        // 품질 검사로 초안에 묶였던 글을 원고에서 고쳤으면 이제 공개. 새 글 기준(strict) 통과 + 오래되지 않음 + 제목 충돌 아님일 때만
        if (d.draft && r.status === 'DRAFT' && !d.clash && !isStale(slug, post.meta, now) && lint(post, true).length === 0) {
          const when = publishAt(now, Object.values(st.posts).filter((x) => !x.draft).map((x) => x.at)); // 고친 시각이 아니라 다음 09:00 슬롯에 공개
          const pub = await api('POST', `${posts}/${d.id}/publish?publishDate=${encodeURIComponent(when.toISOString())}`);
          d.at = when.toISOString();
          Object.assign(d, { draft: false, status: pub.status, url: pub.url || d.url, remote: sha(pub.content || r.content || '') });
          saveState(st);
          if (title !== post.title) { // 공개(주소 확정) 뒤 한글 제목으로
            const t = await api('PATCH', `${posts}/${d.id}`, { title: post.title });
            Object.assign(d, { hash: postHash(post.title, content, post.labels), remote: sha(t.content || ''), url: t.url || d.url });
            saveState(st);
          }
          await notify(`✅ 고친 원고가 검사를 통과해 ${fmt(when)} 공개 예약: ${post.title}
${d.url || ''}`);
        }
      } catch (e) {
        if (e instanceof LoginError) throw e;
        console.warn(`갱신 실패(다음 실행에 재시도): ${slug}: ${e.message}`);
      }
    }

    // 3) 오늘 글이 없으면 09~13시 KST 확인 때 1번 알림 (작성 루틴이 오래 걸려도 오탐 안 나게 9시부터): 작성 루틴이 사용량 한도 등으로 실패한 경우
    const kstHour = new Date(now + 9 * 3600000).getUTCHours();
    const hasToday = Object.values(st.posts).some((d) => kstDate(Date.parse(d.at)) === today) || fs.readdirSync(q).some((x) => x.startsWith(today));
    if (!hasToday && kstHour >= 9 && kstHour < 13 && st.missingAlerted !== today) {
      await notify(`⚠️ 오늘(${today}) 블로그 글이 아직 없어요. 작성 루틴이 실패했을 수 있습니다. https://claude.ai/code/routines 에서 blog-writer의 최근 실행이 끝났는지 먼저 보고, 실패했으면 "지금 실행"하거나 Claude에게 "오늘 블로그 글 써줘"라고 하세요.`);
      st.missingAlerted = today;
      saveState(st);
    }
  } catch (e) {
    if (e instanceof LoginError) { await notify(`⚠️ Blogger 로그인 만료: ${LOGIN_MSG}\n${e.message}`); code = 2; }
    else { await notify(`❌ Blogger 처리 실패: ${e.message.slice(0, 500)}`); code = 1; }
  }

  // 4) 애드센스 신청 시점 알림 (1회): 공개 글 20개 이상 + 첫 글 후 30일 이상. 발행을 막지 않도록 맨 뒤 + 별도 try
  if (!st.adsenseNotified && code !== 2) {
    try {
      const live = await api('GET', `${posts}?status=LIVE&maxResults=500&fetchBodies=false&fields=items(published)`);
      const dates = (live?.items || []).map((x) => Date.parse(x.published));
      const days = dates.length ? (now - Math.min(...dates)) / 86400000 : 0;
      console.log(`애드센스 체크: 공개 글 ${dates.length}개, 운영 ${Math.floor(days)}일`);
      if (dates.length >= 20 && days >= 30) {
        await notify(`💰 애드센스 신청해도 좋을 시점이에요 (공개 글 ${dates.length}개, 운영 ${Math.floor(days)}일).\nBlogger → 수익 창출 → AdSense 신청. 신청 전 확인: 메뉴에 소개·문의·개인정보처리방침이 보이는지, 테마의 가짜 별점·데모 메뉴가 지워졌는지.`);
        st.adsenseNotified = true;
        saveState(st);
      }
    } catch (e) { console.warn('애드센스 체크 실패(무시):', e.message); }
  }
  process.exit(process.exitCode || code);
}
