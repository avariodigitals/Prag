const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  deg: '°', times: '×', plusmn: '±', middot: '·', bull: '•', reg: '®', trade: '™', copy: '©',
  micro: 'µ', omega: 'ω', Omega: 'Ω', le: '≤', ge: '≥',
};

function decodeEntity(entity: string, code: string): string {
  if (code[0] !== '#') return NAMED_ENTITIES[code] ?? entity;
  const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
}

/**
 * WordPress/WooCommerce HTML as plain text, for meta descriptions, structured
 * data and React text. React escapes text itself, so an entity left in here is
 * shown to visitors and Google literally ("Wide&nbsp;Voltage").
 */
export function htmlToPlainText(html: string | null | undefined): string {
  return (html ?? '')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6]|tr|td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, decodeEntity)
    .replace(/\s+/g, ' ')
    .trim();
}
