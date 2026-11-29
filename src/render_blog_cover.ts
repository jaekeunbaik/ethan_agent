// 블로그 대표 이미지: sns_queue/<slug>/card.json 의 표지(COVER) 슬라이드를 blog_assets/<slug>.jpg 로 렌더한다.
// 이미 있는 것은 건너뜀. blogger.mjs 가 이 파일이 있으면 본문 맨 위 이미지·대표 이미지로 쓴다.
// 사용: node dist/src/render_blog_cover.js   (blogger.yml 이 새 글 업로드 전에 실행)
import * as fs from 'fs';
import * as path from 'path';
import { renderAllCardNewsSlides, setBrand } from './imageRenderer';

const B = 'blog_queue', S = 'sns_queue', OUT = 'blog_assets';
const readJson = (p: string) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return undefined; } };

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const brand = readJson(`${S}/brand.json`);
    for (const slug of fs.readdirSync(B).sort()) {
        const out = `${OUT}/${slug}.jpg`;
        const card = readJson(`${S}/${slug}/card.json`);
        if (fs.existsSync(out) || !card?.slides?.length) continue;
        if (brand) setBrand(brand);
        if (card.tags?.length) setBrand({ tags: card.tags });
        try {
            const tmp = path.join('_render_cover', slug);
            const [cover] = await renderAllCardNewsSlides(card.slides.slice(0, 1), tmp);
            fs.copyFileSync(cover, out);
            console.log('cover', out);
        } catch (e) { console.error('표지 렌더 실패(건너뜀):', slug, e); } // 한 장 실패가 다른 글을 막지 않게
    }
    fs.rmSync('_render_cover', { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
