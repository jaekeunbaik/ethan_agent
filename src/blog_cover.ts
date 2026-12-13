// 블로그 대표 이미지(1080x1080). 카테고리 = 색, 글(slug)마다 레이아웃 4종을 돌려 쓴다. SNS 카드(imageRenderer)와는 별개.
// 핵심 숫자(hero)는 card.json 의 hero 를 우선, 없으면 표지 제목·부제에서 금액 > 날짜 > % 순으로 뽑는다.
import { createCanvas, GlobalFonts, SKRSContext2D } from '@napi-rs/canvas';
import * as fs from 'fs';
import * as crypto from 'crypto';

for (const [f, name] of [['C:/Windows/Fonts/malgunbd.ttf', 'Malgun Gothic']] as const) {
    if (fs.existsSync(f)) try { GlobalFonts.registerFromPath(f, name); } catch { /* 로컬 미리보기용 */ }
}
const notoFile = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
if (fs.existsSync(notoFile)) try { GlobalFonts.registerFromPath(notoFile, 'Noto Sans CJK KR'); } catch { /* 없으면 아래 대체 폰트 */ }
if (fs.existsSync('/usr/share/fonts/truetype/nanum')) {
    for (const f of fs.readdirSync('/usr/share/fonts/truetype/nanum')) if (/\.(ttf|otf)$/.test(f)) try { GlobalFonts.registerFromPath('/usr/share/fonts/truetype/nanum/' + f); } catch { /* 무시 */ }
}
const FONT = '"NanumGothic", "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
const W = 1080, PAD = 72;
export const COVER_VERSION = 'v3'; // 디자인을 바꾸면 올려서 표지를 다시 렌더 (blogger.mjs coverFile 과 같은 값)

const PALETTE: Record<string, [string, string]> = {
    '정부지원금': ['#ff7a45', '#d9421f'], '연말정산·세금': ['#2f80ed', '#1d4fb8'], '연금·복지': ['#6d4cff', '#3b2bb3'],
    '주거·부동산': ['#14a3a8', '#0b6e78'], '생활행정': ['#12b886', '#0b7a5b'], '사업자·입찰': ['#e0457b', '#a82257'], '금시세': ['#f2b01e', '#a86f00'],
};
export interface Cover { title: string; subtitle?: string }

export function heroOf(card: { hero?: string; slides: Cover[] }): { hero: string; unit: string; topic: string } {
    const { title, subtitle = '' } = card.slides[0];
    const money = (t: string) => t.match(/\d[\d,]*만(?:\s?\d[\d,]*천?)?\s?원|\d[\d,]*천?\s?원/)?.[0];
    const date = (t: string) => t.match(/\d+월\s?\d+일|\d+\/\d+/)?.[0];
    const pct = (t: string) => t.match(/\d+(?:\.\d+)?\s?%/)?.[0];
    // 제목에 "마감"이 있으면 날짜가 핵심, 아니면 금액 > % > 날짜. 제목을 먼저, 없으면 부제
    const find = (t: string) => /마감/.test(title) ? date(t) || money(t) || pct(t) : money(t) || pct(t) || date(t);
    // 카드에 hero 를 직접 적었으면 그대로 쓴다 (단위 분리 없음)
    if ((card.hero || '').trim()) return { hero: card.hero!.trim(), unit: '', topic: title.replace(/\n/g, ' ') };
    const pick = find(title) || find(subtitle);
    if (!pick) { // 숫자가 없으면 제목 끝 줄을 큰 글씨로
        const lines = title.split('\n').map((x) => x.trim()).filter(Boolean);
        return { hero: lines.pop() || title, unit: '', topic: lines.join(' ') };
    }
    const m = pick.match(/^(.*?)(원|%)?$/)!;
    const till = title.includes(pick + '까지'); // "12월 18일까지" → 큰 글씨 12월 18일 + 작은 "까지"
    const hero = (m[1] || pick).trim(), unit = m[2] || (till ? '까지' : '');
    return { hero, unit, topic: title.replace(/\n/g, ' ').replace(pick + (till ? '까지' : ''), '').replace(/\s+/g, ' ').trim() || title.replace(/\n/g, ' ') };
}

function fit(ctx: SKRSContext2D, text: string, size: number, max: number, weight = 'bold') {
    for (let s = size; s > 24; s -= 4) { ctx.font = `${weight} ${s}px ${FONT}`; if (ctx.measureText(text).width <= max) return s; }
    return 24;
}
function pill(ctx: SKRSContext2D, x: number, y: number, text: string, size: number, fill: string, color: string, r = 18, stroke?: string) {
    ctx.font = `bold ${size}px ${FONT}`;
    const w = ctx.measureText(text).width + size * 1.4, h = size * 1.9;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke(); }
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, x + size * 0.7, y + h / 2 + 2); ctx.textBaseline = 'alphabetic';
    return w;
}
function heroText(ctx: SKRSContext2D, x: number, baseY: number, hero: string, unit: string, size: number, color: string, maxW: number) {
    const s = fit(ctx, hero, size, maxW - (unit ? size * (0.25 + 0.5 * unit.length) : 0), '900'); // 단위 글자 수만큼 폭을 남긴다
    ctx.font = `900 ${s}px ${FONT}`; ctx.fillStyle = color; ctx.fillText(hero, x, baseY);
    if (unit) { const w = ctx.measureText(hero).width; ctx.font = `bold ${Math.round(s * 0.5)}px ${FONT}`; ctx.fillText(unit, x + w + 10, baseY); }
}
const circle = (ctx: SKRSContext2D, x: number, y: number, r: number, fill: string) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
const foot = (ctx: SKRSContext2D, color: string, url: string) => {
    ctx.fillStyle = color; ctx.font = `bold 28px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('마감도 서류도, 이 또한 지나가리', PAD, W - PAD);
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(url, W - PAD, W - PAD); ctx.textAlign = 'left';
};
const head = (ctx: SKRSContext2D, brandColor: string, chipFill: string, chipColor: string, category: string, stroke?: string) => {
    ctx.fillStyle = brandColor; ctx.font = `800 34px ${FONT}`; ctx.fillText('E D O H A N', PAD, PAD + 34);
    ctx.font = `bold 30px ${FONT}`; const w = ctx.measureText(category).width + 56;
    pill(ctx, W - PAD - w, PAD - 4, category, 30, chipFill, chipColor, 99, stroke);
};

export function renderBlogCover(card: { hero?: string; slides: Cover[]; tags?: string[] }, category: string, slug: string, url = 'e-dohan.blogspot.com'): Buffer {
    const canvas = createCanvas(W, W), ctx = canvas.getContext('2d');
    const [a, b] = PALETTE[category] || ['#3b4a6b', '#1c2540'];
    const { hero, unit, topic } = heroOf(card);
    // 부제가 큰 숫자를 그대로 반복하면 그 부분만 뺀다
    const rawSub = card.slides[0].subtitle || '';
    const sub = hero && rawSub.includes(hero) ? rawSub.replace(new RegExp(hero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s?' + (unit || '')), '').replace(/\s+,/g, ',').replace(/^[\s,·]+|[\s,·]+$/g, '') || rawSub : rawSub;
    const variant = crypto.createHash('sha1').update(slug).digest()[0] % 4;
    const inner = W - PAD * 2;

    if (variant === 0) { // 그라데이션 + 큰 원
        const g = ctx.createLinearGradient(0, 0, W, W); g.addColorStop(0, a); g.addColorStop(1, b); ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
        circle(ctx, W - 40, 60, 380, 'rgba(255,255,255,.10)'); circle(ctx, 40, W + 20, 350, 'rgba(0,0,0,.10)');
        head(ctx, '#fff', 'rgba(255,255,255,.22)', '#fff', category, 'rgba(255,255,255,.5)');
        ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.font = `bold ${fit(ctx, topic, 56, inner)}px ${FONT}`; ctx.fillText(topic, PAD, 400);
        ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 8;
        heroText(ctx, PAD, 590, hero, unit, 200, '#fff', inner); ctx.shadowColor = 'transparent';
        if (sub) pill(ctx, PAD, 650, sub, 42, '#fff', b, 20);
        foot(ctx, 'rgba(255,255,255,.92)', url);
    } else if (variant === 1) { // 밝은 배경 + 색 블록
        ctx.fillStyle = '#f7f5ef'; ctx.fillRect(0, 0, W, W);
        ctx.fillStyle = a; ctx.fillRect(0, 300, W, 400);
        ctx.fillStyle = b; ctx.beginPath(); ctx.moveTo(W - 300, 300); ctx.lineTo(W, 300); ctx.lineTo(W, 700); ctx.lineTo(W - 420, 700); ctx.closePath(); ctx.fill();
        head(ctx, '#1b1f2a', a, '#fff', category);
        ctx.fillStyle = '#1b1f2a'; ctx.font = `800 ${fit(ctx, topic, 64, inner, '800')}px ${FONT}`; ctx.fillText(topic, PAD, 240);
        heroText(ctx, PAD, 560, hero, unit, 210, '#fff', inner);
        if (sub) { ctx.fillStyle = '#1b1f2a'; ctx.font = `bold ${fit(ctx, sub, 46, inner)}px ${FONT}`; ctx.fillText(sub, PAD, 810); }
        ctx.fillStyle = a; ctx.fillRect(PAD, 850, 120, 10);
        foot(ctx, '#4a5160', url);
    } else if (variant === 2) { // 어두운 배경 + 포인트 색
        ctx.fillStyle = '#10131c'; ctx.fillRect(0, 0, W, W);
        circle(ctx, W - 120, 220, 330, a + '33'); circle(ctx, W - 120, 220, 190, a + '40');
        head(ctx, '#fff', 'transparent', a, category, a);
        ctx.fillStyle = '#c9cfdb'; ctx.font = `bold ${fit(ctx, topic, 54, inner)}px ${FONT}`; ctx.fillText(topic, PAD, 420);
        heroText(ctx, PAD, 620, hero, unit, 210, a, inner);
        ctx.fillStyle = a; ctx.fillRect(PAD, 665, 140, 10);
        if (sub) { ctx.fillStyle = '#fff'; ctx.font = `bold ${fit(ctx, sub, 44, inner)}px ${FONT}`; ctx.fillText(sub, PAD, 760); }
        foot(ctx, '#8a92a3', url);
    } else { // 줄무늬 + 흰 카드
        ctx.fillStyle = a; ctx.fillRect(0, 0, W, W);
        ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 36;
        for (let x = -W; x < W * 2; x += 110) { ctx.beginPath(); ctx.moveTo(x, W); ctx.lineTo(x + W, 0); ctx.stroke(); }
        head(ctx, '#fff', '#fff', b, category);
        ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 16;
        ctx.beginPath(); ctx.roundRect(PAD, 230, inner, 600, 44); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent';
        ctx.fillStyle = '#4a5160'; ctx.font = `bold ${fit(ctx, topic, 50, inner - 100)}px ${FONT}`; ctx.fillText(topic, PAD + 50, 350);
        heroText(ctx, PAD + 50, 580, hero, unit, 190, b, inner - 100);
        ctx.fillStyle = a; ctx.fillRect(PAD + 50, 620, 120, 10);
        if (sub) { ctx.fillStyle = '#1b1f2a'; ctx.font = `bold ${fit(ctx, sub, 42, inner - 100)}px ${FONT}`; ctx.fillText(sub, PAD + 50, 730); }
        foot(ctx, '#fff', url);
    }
    return canvas.toBuffer('image/jpeg', 92);
}
