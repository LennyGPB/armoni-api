/**
 * Couleur d'accompagnement d'un livre, tirée de la couleur moyenne de sa couverture
 * (celle que montre le fond flouté des cartes). Saturée comme le fond (`saturate-150`)
 * et bornée en luminosité pour rester visible sur le tube, dans les deux thèmes.
 */
export function bookTint(r: number, g: number, b: number): string {
  const [h, s, l] = rgbToHsl(r / 255, g / 255, b / 255);
  const saturation = Math.min(1, s * 1.5);
  const lightness = Math.min(0.72, Math.max(0.4, l));
  return hslToHex(h, saturation, lightness);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) / 6
      : max === g
        ? ((b - r) / d + 2) / 6
        : ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const k = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    const v =
      k < 1 / 6
        ? p + (q - p) * 6 * k
        : k < 1 / 2
          ? q
          : k < 2 / 3
            ? p + (q - p) * (2 / 3 - k) * 6
            : p;
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  // Gris (s = 0) : p = q = l, les trois canaux valent l.
  return `#${channel(h + 1 / 3)}${channel(h)}${channel(h - 1 / 3)}`;
}

/** Couleur hexadécimale valide (`#rrggbb`) : la seule forme acceptée en style inline. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
