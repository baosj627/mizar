/** A development launch accepts only a bounded, session-versioned loopback Bundle. */
export function parseMizarDevelopmentBundle(value: string, debug: boolean): string {
  if (!debug || value.length > 256) return '';
  const match = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/main\.lynx\.bundle\?mizar_reload=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})-(\d{1,16})$/.exec(value);
  if (match === null) return '';
  const port = Number(match[1]);
  const sequence = Number(match[3]);
  return Number.isInteger(port) && port > 0 && port <= 65535 && Number.isSafeInteger(sequence) && sequence > 0 ? value : '';
}
