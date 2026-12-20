/** Pour les journaux : le type et le code d'une erreur, jamais son message (il peut citer des données). */
export function errorName(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const code = 'code' in error ? ` ${String(error.code)}` : '';
  return `${error.name}${code}`;
}
