// OpenPencil files.searchFiles, checked against the pinned catalogs in tools/file/locale.mjs.
export const searchLabels = {
  "en": "Search files…",
  "ar": "البحث في الملفات…",
  "de": "Dateien suchen…",
  "es": "Buscar archivos…",
  "fr": "Rechercher des fichiers…",
  "it": "Cerca file…",
  "ja": "ファイルを検索…",
  "ko": "파일 검색…",
  "pl": "Szukaj plików…",
  "pt-BR": "Buscar arquivos…",
  "ru": "Поиск файлов…",
  "zh-CN": "搜索文件…"
};

function languageScript(tag) {
  try {
    const { language, script } = new Intl.Locale(tag).maximize();
    return language + "-" + (script ?? "");
  } catch {
    return null;
  }
}

const codes = Object.keys(searchLabels);
const exact = new Map(codes.map(code => [code.toLowerCase(), code]));
const scripts = new Map();
for (const code of codes) {
  const key = languageScript(code);
  if (key) scripts.set(key, code);
}

export function resolveLocale(languages, saved) {
  if (codes.includes(saved)) return saved;
  for (const tag of languages) {
    const code = exact.get(tag.toLowerCase()) ?? scripts.get(languageScript(tag));
    if (code) return code;
  }
  return "en";
}

export function searchLabel(languages, saved) {
  return searchLabels[resolveLocale(languages, saved)];
}
