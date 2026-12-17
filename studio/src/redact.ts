/** Replaces every secret, `PWD=…` value and `db2://user:password@` password with ****. */
export function redact(text: string, secrets: string[]): string {
  let out = text;
  const variants = secrets
    .filter((s) => s.length > 0)
    .flatMap((s) => [s, encodeURIComponent(s)])
    .sort((a, b) => b.length - a.length);
  for (const secret of variants) out = out.split(secret).join('****');
  out = out.replace(/(PWD=)[^;\s"']*/gi, '$1****');
  out = out.replace(/(db2:\/\/[^:/@\s]*:)[^@\s]*@/g, '$1****@');
  return out;
}
