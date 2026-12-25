import { abs, href, origin, posts, xml } from '../lib.js';

export function GET() {
  const urls = origin ? ['/', '/about/', '/archive/', ...posts.map(href)] : [];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(path => '  <url><loc>'+xml(abs(path))+'</loc></url>').join('\n')}
</urlset>`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
