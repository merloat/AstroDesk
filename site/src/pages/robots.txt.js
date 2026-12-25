import { abs, origin } from '../lib.js';

export function GET() {
  return new Response('User-agent: *\nAllow: /\n' + (origin ? 'Sitemap: '+abs('/sitemap.xml')+'\n' : ''));
}
