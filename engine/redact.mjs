const redacted = "[redacted]";

export function redactText(text, secrets = []) {
  const known = [...new Set(secrets.filter(secret => typeof secret === "string" && secret))]
    .sort((a, b) => b.length - a.length);
  for (const secret of known) text = text.replaceAll(secret, redacted);
  return text
    .replace(/(\b[a-z][a-z\d+.-]*:\/\/)[^/@\s]+:[^/@\s]+@/gi, `$1${redacted}@`)
    .replace(/(\bAuthorization["']?\s*[:=]\s*["']?(?:(?:Bearer|Basic|Token)\s+)?)(?!\[redacted\])[^\s"',;]+/gi, `$1${redacted}`)
    .replace(/(\bBearer\s+)(?!\[redacted\])[^\s"',;]+/gi, `$1${redacted}`)
    .replace(/(\b(?:api[_-]?key|(?:access[_-]?|refresh[_-]?)?token)["']?\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s&,"';]+)/gi, `$1${redacted}`)
    .replace(/(\bapi[_-]?key["']?\s*:\s*)(?:"[^"]*"|'[^']*'|[^\s&,"';]+)/gi, `$1${redacted}`)
    .replace(/\b(?:sk|pk|rk|key|token)[-_][\w-]+/gi, redacted);
}
