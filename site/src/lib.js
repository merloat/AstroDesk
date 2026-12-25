import { validContact, mailtoHref } from './contact.mjs';
import data from './data.json';

const raw = data.site;
const themes = { ink: '#a24d34', lens: '#126559', orbit: '#b4a1ff', astropaper: '#006cac', blog: '#2337ff', fuwari: '#5278c4', astronano: '#256d56', wheat: '#954b22', bamboo: '#21634d' };
export const theme = Object.hasOwn(themes, raw.theme) ? raw.theme : 'ink';
export const seasonal = theme==='wheat' || theme==='bamboo';
const requested = /^#[\da-f]{6}$/i.test(raw.accent) ? raw.accent : themes[theme];
function contrastColor(color, dark=theme==='orbit') {
  const [r,g,b] = color.slice(1).match(/../g).map(v => parseInt(v,16) / 255)
    .map(c => c < 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4);
  const l = r*0.2126 + g*0.7152 + b*0.0722;
  return dark ? (l < 0.32 ? 'color-mix(in srgb,'+color+' 48%, white)' : color)
    : (l > 0.15 ? 'color-mix(in srgb,'+color+' 53%, #15171a)' : color);
}
export const swatch = requested;
export const accent = contrastColor(requested);
export const paperDarkAccent = raw.accent ? contrastColor(requested,true) : '#ff8331';
export const site = {
  ...raw, title: raw.title || '我的博客', author: raw.author || raw.title || '佚名',
  showDate: raw.showDate !== false, showTags: raw.showTags !== false,
  font: ['sans','serif'].includes(raw.font) ? raw.font : 'default',
  email: validContact(raw.email) ? raw.email : '',
  emailHref: mailtoHref(raw.email),
};
function rootURL(input) {
  if (!input?.trim()) return '';
  try {
    const u = new URL(input.includes('://') ? input : 'https://' + input);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.origin : '';
  } catch { return ''; }
}
export const origin = rootURL(raw.url);
export function abs(path) { return origin && path ? origin+path : undefined; }
export function href(post) { return '/posts/'+encodeURIComponent(post.slug)+'/'; }
export function text(html) {
  // Inline marks can split a word in any language. Keep real word and block boundaries.
  return String(html || '').replace(/<\/?(?:a|strong|b|em|i|s|u|del|code|mark|span)\b[^>]*>/gi,'')
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/ig,' ')
    .replace(/&lt;/ig,'<').replace(/&gt;/ig,'>').replace(/&quot;/ig,'"')
    .replace(/&#39;|&apos;/ig,"'").replace(/&amp;/ig,'&').replace(/\s+/g,' ').trim();
}
export function dateLabel(day) { return day?.slice(0,10).replaceAll('-', '.') || ''; }
export function xml(s) {
  return String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
const sourceParts=import.meta.glob('./articles/part-*.json',{import:'default',eager:true});
export const splitArchive=Array.isArray(data.parts)&&data.parts.length>0;
const articles=splitArchive?data.parts.flatMap(name=>{
  const chunk=sourceParts['./articles/'+name];
  if(!Array.isArray(chunk))throw Error('找不到文章分片 '+name);
  return chunk
}):data.posts;
export const posts = articles.map(p => {
  const body = text(p.html);
  const summary = p.summary?.trim() || (body.length > 96 ? [...body].slice(0,95).join('')+'…' : body);
  return {...p, summary, body, coverAlt:typeof p.coverAlt==='string'?p.coverAlt:'', title:p.title || '未命名文章',
    tags: Array.isArray(p.tags) ? p.tags : [], date:p.date || '',
    minutes: Math.max(1,Math.ceil((body.match(/[a-z0-9]+|[^\s\x00-\x7F]/ig) || []).length/400))};
}).sort((a,b) => b.date.localeCompare(a.date) || String(b.updated || '').localeCompare(String(a.updated || '')));
