// 블로그 대표 이미지: sns_queue/<slug>/card.json 의 표지 내용으로 blog_assets/<slug>-<해시>.jpg 를 렌더한다 (디자인: src/blog_cover.ts).
// 이미 있는 것은 건너뜀. blogger.mjs 가 이 파일이 있으면 본문 맨 위 이미지·대표 이미지로 쓴다.
// 사용: node dist/src/render_blog_cover.js   (blogger.yml 이 새 글 업로드 전에 실행)
import * as fs from 'fs';
import * as crypto from 'crypto';
import { renderBlogCover, COVER_VERSION } from './blog_cover';

const B = 'blog_queue', S = 'sns_queue', OUT = 'blog_assets';
const readJson = (p: string) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return undefined; } };

fs.mkdirSync(OUT, { recursive: true });
for (const slug of fs.readdirSync(B).sort()) {
    const meta = readJson(`${B}/${slug}/meta.json`);
    // 카드뉴스가 없는 글은 meta.json 의 cover {title, subtitle, hero?} 로 (local-blogger/blogger.mjs coverFile 과 같은 모양)
    const card = readJson(`${S}/${slug}/card.json`) || (meta?.cover?.title ? { slides: [{ title: meta.cover.title, subtitle: meta.cover.subtitle }], tags: [], hero: meta.cover.hero } : undefined);
    if (!card?.slides?.length) continue;
    const category = meta?.category || '';
    // 파일명 해시는 local-blogger/blogger.mjs coverFile 과 같은 계산: 카드·카테고리·디자인 버전이 바뀌면 다시 렌더
    const h = crypto.createHash('sha1').update(JSON.stringify([card.slides[0], card.tags || [], COVER_VERSION, category, card.hero || ''])).digest('hex').slice(0, 8);
    const out = `${OUT}/${slug}-${h}.jpg`;
    if (fs.existsSync(out)) continue;
    for (const f of fs.readdirSync(OUT)) if (f === `${slug}.jpg` || (f.startsWith(`${slug}-`) && /^[0-9a-f]{8}\.jpg$/.test(f.slice(slug.length + 1)))) fs.rmSync(`${OUT}/${f}`);
    try {
        fs.writeFileSync(out, renderBlogCover(card, category, slug));
        console.log('cover', out);
    } catch (e) { console.error('표지 렌더 실패(건너뜀):', slug, e); } // 한 장 실패가 다른 글을 막지 않게
}
