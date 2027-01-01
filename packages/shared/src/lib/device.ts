/** "Chrome on Windows", from the user agent a browser sends. */
export function describeDevice(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown device';
  const name = (known: Array<[RegExp, string]>, other: string) =>
    known.find(([test]) => test.test(userAgent))?.[1] ?? other;
  const browser = name(
    [
      [/Edg(e|A|iOS)?\//, 'Edge'],
      [/Chrome\/|CriOS\//, 'Chrome'],
      [/Firefox\/|FxiOS\//, 'Firefox'],
      [/Safari\//, 'Safari'],
    ],
    'Browser',
  );
  // Phones first: an iPhone also says "like Mac OS X", and Android also says "Linux".
  const os = name(
    [
      [/iPhone|iPad/, 'iOS'],
      [/Android/, 'Android'],
      [/Windows/, 'Windows'],
      [/Mac OS/, 'macOS'],
      [/Linux/, 'Linux'],
    ],
    'Unknown OS',
  );
  return `${browser} on ${os}`;
}
