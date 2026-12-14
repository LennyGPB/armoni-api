/**
 * Formateur ICU minimal (sous-ensemble utilisé par les textes repris de fluid-web) :
 * `{nom}`, `{n, plural, =0 {…} one {…} other {…}}` avec `#`, `{v, select, a {…} other {…}}`.
 */

type Values = Record<string, string | number>;

/** Indice de l'accolade fermante correspondant à `open`. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return text.length;
}

/** `one {…} other {…}` → { one: '…', other: '…' } */
function branches(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf('{', i);
    if (open === -1) break;
    const key = body.slice(i, open).trim();
    const end = closing(body, open);
    out[key] = body.slice(open + 1, end);
    i = end + 1;
  }
  return out;
}

export function formatIcu(
  message: string,
  values: Values,
  locale: string,
  hash?: string,
): string {
  let out = '';
  let i = 0;
  while (i < message.length) {
    const ch = message[i];
    if (ch === '#' && hash !== undefined) {
      out += hash;
      i++;
      continue;
    }
    if (ch !== '{') {
      out += ch;
      i++;
      continue;
    }
    const end = closing(message, i);
    const inner = message.slice(i + 1, end);
    i = end + 1;
    const [name, type, ...rest] = inner.split(',');
    const key = name.trim();
    const value = values[key];
    if (!type) {
      out += value === undefined ? '' : String(value);
      continue;
    }
    const options = branches(rest.join(','));
    if (type.trim() === 'plural') {
      const n = Number(value);
      const exact = options[`=${n}`];
      const category = new Intl.PluralRules(locale).select(n);
      const branch = exact ?? options[category] ?? options.other ?? '';
      out += formatIcu(
        branch,
        values,
        locale,
        new Intl.NumberFormat(locale).format(n),
      );
    } else {
      const branch = options[String(value)] ?? options.other ?? '';
      out += formatIcu(branch, values, locale);
    }
  }
  return out;
}
