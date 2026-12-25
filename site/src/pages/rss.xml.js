import { abs, href, origin, posts, site, xml } from '../lib.js';

export function GET() {
  const items = !origin ? '' : posts.map(post => {
    const url = xml(abs(href(post)));
    const date = new Date(post.date);
    return `<item>
      <title>${xml(post.title)}</title>
      <link>${url}</link><guid isPermaLink="true">${url}</guid>
      ${site.showDate && !Number.isNaN(+date) ? '<pubDate>'+date.toUTCString()+'</pubDate>' : ''}
      <description>${xml(post.summary)}</description>
      ${post.category ? '<category>'+xml(post.category)+'</category>' : ''}
    </item>`;
  }).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(site.title)}</title>
    <link>${xml(abs('/'))}</link>
    <description>${xml(site.subtitle || site.title)}</description>
    <language>zh-CN</language>
    ${origin ? '<atom:link href="'+xml(abs('/rss.xml'))+'" rel="self" type="application/rss+xml" />' : ''}
    ${items}
  </channel>
</rss>`, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
