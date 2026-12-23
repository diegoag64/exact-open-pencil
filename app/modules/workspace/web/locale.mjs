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

export const clearLabels = {
  "en": "Clear",
  "ar": "مسح",
  "de": "Löschen",
  "es": "Limpiar",
  "fr": "Effacer",
  "it": "Cancella",
  "ja": "クリア",
  "ko": "지우기",
  "pl": "Wyczyść",
  "pt-BR": "Limpar",
  "ru": "Очистить",
  "zh-CN": "清除"
};

export const noMatchLabels = {
  "en": "No files match “{query}”.",
  "ar": "لا توجد ملفات تطابق «{query}».",
  "de": "Keine Dateien entsprechen „{query}“.",
  "es": "Ningún archivo coincide con «{query}».",
  "fr": "Aucun fichier ne correspond à « {query} ».",
  "it": "Nessun file corrisponde a «{query}».",
  "ja": "「{query}」に一致するファイルはありません。",
  "ko": "“{query}”와 일치하는 파일이 없습니다.",
  "pl": "Brak plików pasujących do „{query}”.",
  "pt-BR": "Nenhum arquivo corresponde a “{query}”.",
  "ru": "Нет файлов по запросу «{query}».",
  "zh-CN": "没有与“{query}”匹配的文件。"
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
