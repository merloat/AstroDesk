// Both the editor and the standalone site receive sanitised article HTML.
// Keep inline marks within words and preserve block and hard-break boundaries.
const named = {nbsp:' ',lt:'<',gt:'>',quot:'"',apos:"'",amp:'&'};
function decode(raw,name) {
  if (!name.startsWith('#')) return named[name.toLowerCase()];
  const code = name[1].toLowerCase()==='x' ? parseInt(name.slice(2),16) : Number(name.slice(1));
  return code>0 && code<=0x10ffff && !(code>=0xd800 && code<=0xdfff) ? String.fromCodePoint(code) : raw;
}
export function text(html) {
  return String(html || '').replace(/<\/?(?:a|strong|b|em|i|s|u|del|code|mark|span)\b[^>]*>/gi,'')
    .replace(/<[^>]*>/g,' ')
    .replace(/&(nbsp|lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi,decode)
    .replace(/\s+/g,' ').trim();
}
const graphemes = new Intl.Segmenter('zh-CN', {granularity:'grapheme'});
export function autoSummary(body) {
  if (body.length <= 96) return body;
  let count = 0, end = 0;
  for (const {index} of graphemes.segment(body)) {
    if (++count === 96) end = index;
    if (count > 96) return body.slice(0,end)+'…';
  }
  return body;
}
