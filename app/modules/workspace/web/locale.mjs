// OpenPencil updates.webUpdateReady and updates.reload, plus local shell actions.
export const updateLabels = {
  en: ["A new version of OpenPencil is ready", "Reload", "Dismiss update", "Close other OpenPencil tabs and try again.", "Send or clear unsent comments before reloading."],
  ar: ["إصدار جديد من OpenPencil جاهز", "إعادة التحميل", "إخفاء التحديث", "أغلق علامات تبويب OpenPencil الأخرى وحاول مرة أخرى.", "أرسل التعليقات المعلّقة أو امسحها قبل إعادة التحميل."],
  de: ["Eine neue Version von OpenPencil ist bereit", "Neu laden", "Update ausblenden", "Schließe die anderen OpenPencil-Tabs und versuche es erneut.", "Sende oder lösche offene Kommentare vor dem Neuladen."],
  es: ["Hay una nueva versión de OpenPencil lista", "Recargar", "Ocultar actualización", "Cierra las demás pestañas de OpenPencil y vuelve a intentarlo.", "Envía o borra los comentarios pendientes antes de recargar."],
  fr: ["Une nouvelle version d’OpenPencil est prête", "Recharger", "Masquer la mise à jour", "Fermez les autres onglets OpenPencil et réessayez.", "Envoyez ou effacez les commentaires en attente avant de recharger."],
  it: ["È pronta una nuova versione di OpenPencil", "Ricarica", "Nascondi aggiornamento", "Chiudi le altre schede di OpenPencil e riprova.", "Invia o cancella i commenti in sospeso prima di ricaricare."],
  ja: ["OpenPencil の新しいバージョンの準備ができました", "再読み込み", "更新を非表示", "他の OpenPencil タブを閉じて再試行してください。", "再読み込みする前に未送信のコメントを送信または削除してください。"],
  ko: ["OpenPencil의 새 버전이 준비되었습니다", "다시 불러오기", "업데이트 알림 닫기", "다른 OpenPencil 탭을 닫고 다시 시도하세요.", "새로고침하기 전에 미전송 댓글을 보내거나 삭제하세요."],
  pl: ["Nowa wersja OpenPencil jest gotowa", "Odśwież", "Ukryj aktualizację", "Zamknij pozostałe karty OpenPencil i spróbuj ponownie.", "Przed odświeżeniem wyślij lub usuń niewysłane komentarze."],
  "pt-BR": ["Uma nova versão do OpenPencil está pronta", "Recarregar", "Ocultar atualização", "Feche as outras abas do OpenPencil e tente novamente.", "Envie ou apague os comentários pendentes antes de recarregar."],
  ru: ["Новая версия OpenPencil готова", "Перезагрузить", "Скрыть обновление", "Закройте другие вкладки OpenPencil и повторите попытку.", "Перед перезагрузкой отправьте или удалите неотправленные комментарии."],
  "zh-CN": ["OpenPencil 新版本已就绪", "重新加载", "关闭更新提示", "请关闭其他 OpenPencil 标签页后重试。", "请先发送或清除未发送的评论，然后再重新加载。"],
};

export const findLabels = {
  "en": "Find|Search in|This page|All pages|Match case|Whole word|Previous match|Next match|{current} of {total}|No matches|Replace|Replace with|Replace all",
  "ar": "بحث|البحث في|هذه الصفحة|كل الصفحات|مطابقة حالة الأحرف|كلمة كاملة|النتيجة السابقة|النتيجة التالية|{current} من {total}|لا توجد نتائج|استبدال|استبدال بـ|استبدال الكل",
  "de": "Suchen|Suchen in|Diese Seite|Alle Seiten|Groß-/Kleinschreibung beachten|Ganzes Wort|Vorheriger Treffer|Nächster Treffer|{current} von {total}|Keine Treffer|Ersetzen|Ersetzen durch|Alle ersetzen",
  "es": "Buscar|Buscar en|Esta página|Todas las páginas|Coincidir mayúsculas y minúsculas|Palabra completa|Coincidencia anterior|Coincidencia siguiente|{current} de {total}|Sin coincidencias|Reemplazar|Reemplazar con|Reemplazar todo",
  "fr": "Rechercher|Rechercher dans|Cette page|Toutes les pages|Respecter la casse|Mot entier|Occurrence précédente|Occurrence suivante|{current} sur {total}|Aucune occurrence|Remplacer|Remplacer par|Tout remplacer",
  "it": "Trova|Cerca in|Questa pagina|Tutte le pagine|Maiuscole/minuscole|Parola intera|Risultato precedente|Risultato successivo|{current} di {total}|Nessun risultato|Sostituisci|Sostituisci con|Sostituisci tutto",
  "ja": "検索|検索範囲|このページ|すべてのページ|大文字と小文字を区別|単語単位|前の一致|次の一致|{current} / {total}|一致なし|置換|置換後|すべて置換",
  "ko": "찾기|찾을 범위|이 페이지|모든 페이지|대소문자 구분|단어 단위로|이전 결과|다음 결과|{total}개 중 {current}번째|결과 없음|바꾸기|바꿀 내용|모두 바꾸기",
  "pl": "Znajdź|Szukaj w|Ta strona|Wszystkie strony|Uwzględnij wielkość liter|Całe wyrazy|Poprzednie trafienie|Następne trafienie|{current} z {total}|Brak trafień|Zamień|Zamień na|Zamień wszystko",
  "pt-BR": "Localizar|Buscar em|Esta página|Todas as páginas|Diferenciar maiúsculas de minúsculas|Palavra inteira|Resultado anterior|Próximo resultado|{current} de {total}|Nenhum resultado|Substituir|Substituir por|Substituir tudo",
  "ru": "Найти|Искать в|Эта страница|Все страницы|Учитывать регистр|Слово целиком|Предыдущее совпадение|Следующее совпадение|{current} из {total}|Нет совпадений|Заменить|Заменить на|Заменить все",
  "zh-CN": "查找|查找范围|当前页面|所有页面|区分大小写|全字匹配|上一个匹配项|下一个匹配项|第 {current} 项，共 {total} 项|无匹配项|替换|替换为|全部替换",
};

export const findKindLabels = {
  "en": "Find options|All|Text|Frame / Group|Component|Instance|Image|Shape|Other",
  "ar": "خيارات البحث|الكل|نص|إطار / مجموعة|مكوّن|نسخة|صورة|شكل|أخرى",
  "de": "Suchoptionen|Alle|Text|Frame / Gruppe|Komponente|Instanz|Bild|Form|Andere",
  "es": "Opciones de búsqueda|Todo|Texto|Marco / Grupo|Componente|Instancia|Imagen|Forma|Otros",
  "fr": "Options de recherche|Tout|Texte|Cadre / Groupe|Composant|Instance|Image|Forme|Autre",
  "it": "Opzioni di ricerca|Tutto|Testo|Cornice / Gruppo|Componente|Istanza|Immagine|Forma|Altro",
  "ja": "検索オプション|すべて|テキスト|フレーム / グループ|コンポーネント|インスタンス|画像|シェイプ|その他",
  "ko": "찾기 옵션|전체|텍스트|프레임 / 그룹|컴포넌트|인스턴스|이미지|도형|기타",
  "pl": "Opcje wyszukiwania|Wszystko|Tekst|Ramka / Grupa|Komponent|Instancja|Obraz|Kształt|Inne",
  "pt-BR": "Opções de busca|Tudo|Texto|Frame / Grupo|Componente|Instância|Imagem|Forma|Outros",
  "ru": "Параметры поиска|Все|Текст|Фрейм / Группа|Компонент|Экземпляр|Изображение|Фигура|Другое",
  "zh-CN": "查找选项|全部|文本|画框 / 编组|组件|实例|图片|形状|其他",
};

// OpenPencil statuses, from the pinned catalogs. layerCount holds its one and many forms.
export const statusKeys = ["status", "statuses", "addStatus", "removeStatus", "editStatuses", "mixed", "setFor", "moveTo", "hiddenInside", "preset", "presetHandoff", "presetSimple", "presetReview", "custom", "name", "color", "newStatus", "deleteStatus", "inUse", "noStatus", "figmaShows", "readyForDev", "completed", "oneLayer", "manyLayers", "impactHeading", "restore", "chooseWhere", "discardTitle", "discardDescription", "discard", "cancel", "apply", "close", "moveUp", "moveDown", "workflowChanged"];
export const statusLabels = {
  "en": "Status|Statuses|Add status|Remove status|Edit statuses…|Mixed|Set for {count} of {total} layers|Move to|{state} is hidden while this layer is inside {layer}|Preset|Figma handoff|Simple|Design review|Custom|Name|Color|New status|Delete status|{state} is on {layers}. Move them to:|No status|Shows in Figma as {status}|Ready for dev|Completed|{count} layer|{count} layers|Applying changes what these layers show|Restore|Choose where the layers in each deleted status go|Discard changes to statuses?|The changes you made here have not been applied.|Discard|Cancel|Apply|Close|Move up|Move down|Statuses changed. Reopen this dialog to edit the latest version.",
  "ar": "الحالة|الحالات|إضافة حالة|إزالة الحالة|تعديل الحالات…|مختلطة|معيّنة لـ {count} من {total} طبقة|نقل إلى|الحالة {state} مخفية ما دامت هذه الطبقة داخل {layer}|إعداد مسبق|تسليم Figma|بسيط|مراجعة التصميم|مخصّص|الاسم|اللون|حالة جديدة|حذف الحالة|الحالة {state} مستخدمة في {layers}. انقلها إلى:|بلا حالة|تظهر في Figma بالحالة {status}|جاهز للتطوير|مكتمل|طبقة واحدة|{count} طبقة|سيؤدي التطبيق إلى تغيير ما تعرضه هذه الطبقات|استعادة|اختر وجهة الطبقات في كل حالة محذوفة|تجاهل التغييرات على الحالات؟|لم تُطبَّق التغييرات التي أجريتها هنا.|تجاهل|إلغاء|تطبيق|إغلاق|نقل لأعلى|نقل لأسفل|تغيرت الحالات. أعد فتح الحوار لتعديل أحدث إصدار.",
  "de": "Status|Status|Status hinzufügen|Status entfernen|Status bearbeiten…|Gemischt|Für {count} von {total} Ebenen|Verschieben nach|{state} ist ausgeblendet, solange die Ebene in {layer} liegt|Vorlage|Figma-Übergabe|Einfach|Design-Review|Eigene|Name|Farbe|Neuer Status|Status löschen|{state} ist auf {layers}. Verschieben nach:|Kein Status|In Figma als {status} angezeigt|Bereit für die Entwicklung|Abgeschlossen|{count} Ebene|{count} Ebenen|Beim Anwenden ändert sich, was diese Ebenen zeigen|Wiederherstellen|Wähle, wohin die Ebenen gelöschter Status gehen|Änderungen an den Status verwerfen?|Die Änderungen hier wurden noch nicht angewendet.|Verwerfen|Abbrechen|Anwenden|Schließen|Nach oben|Nach unten|Status geändert. Dialog erneut öffnen, um die aktuelle Version zu bearbeiten.",
  "es": "Estado|Estados|Añadir estado|Quitar estado|Editar estados…|Mixto|Para {count} de {total} capas|Mover a|{state} está oculto mientras la capa esté dentro de {layer}|Plantilla|Entrega en Figma|Sencillo|Revisión de diseño|Personalizado|Nombre|Color|Nuevo estado|Eliminar estado|{state} está en {layers}. Moverlas a:|Sin estado|En Figma se muestra como {status}|Listo para desarrollo|Completado|{count} capa|{count} capas|Al aplicar cambia lo que muestran estas capas|Restaurar|Elige adónde van las capas de cada estado eliminado|¿Descartar los cambios en los estados?|Los cambios hechos aquí no se han aplicado.|Descartar|Cancelar|Aplicar|Cerrar|Subir|Bajar|Los estados cambiaron. Vuelve a abrir el diálogo para editar la última versión.",
  "fr": "Statut|Statuts|Ajouter un statut|Retirer le statut|Modifier les statuts…|Mixte|Pour {count} calques sur {total}|Déplacer vers|{state} est masqué tant que le calque est dans {layer}|Modèle|Transmission Figma|Simple|Revue de design|Personnalisé|Nom|Couleur|Nouveau statut|Supprimer le statut|{state} est sur {layers}. Les déplacer vers :|Aucun statut|Affiché dans Figma comme {status}|Prêt pour le développement|Terminé côté dev|{count} calque|{count} calques|Appliquer change ce qu’affichent ces calques|Rétablir|Choisissez où vont les calques de chaque statut supprimé|Abandonner les modifications des statuts ?|Les modifications faites ici n’ont pas été appliquées.|Abandonner|Annuler|Appliquer|Fermer|Monter|Descendre|Les statuts ont changé. Rouvrez la fenêtre pour modifier la dernière version.",
  "it": "Stato|Stati|Aggiungi stato|Rimuovi stato|Modifica stati…|Misto|Per {count} livelli su {total}|Sposta in|{state} è nascosto finché il livello è dentro {layer}|Modello|Consegna in Figma|Semplice|Revisione del design|Personalizzato|Nome|Colore|Nuovo stato|Elimina stato|{state} è su {layers}. Spostali in:|Nessuno stato|In Figma appare come {status}|Pronto per lo sviluppo|Completato|{count} livello|{count} livelli|Applicando cambia ciò che mostrano questi livelli|Ripristina|Scegli dove vanno i livelli di ogni stato eliminato|Annullare le modifiche agli stati?|Le modifiche fatte qui non sono state applicate.|Annulla modifiche|Annulla|Applica|Chiudi|Sposta su|Sposta giù|Gli stati sono cambiati. Riapri la finestra per modificare la versione aggiornata.",
  "ja": "ステータス|ステータス|ステータスを追加|ステータスを削除|ステータスを編集…|混在|{total} 件中 {count} 件のレイヤーに設定|移動先|レイヤーが {layer} の中にある間、{state} は非表示です|プリセット|Figma への引き渡し|シンプル|デザインレビュー|カスタム|名前|色|新しいステータス|ステータスを削除|{state} は {layers}に設定されています。移動先:|ステータスなし|Figma では {status} と表示|開発準備完了|開発完了|{count} レイヤー|{count} レイヤー|適用すると、これらのレイヤーの表示が変わります|元に戻す|削除するステータスのレイヤーの移動先を選んでください|ステータスの変更を破棄しますか？|ここでの変更はまだ適用されていません。|破棄|キャンセル|適用|閉じる|上へ移動|下へ移動|ステータスが変更されました。ダイアログを開き直して最新版を編集してください。",
  "ko": "상태|상태|상태 추가|상태 제거|상태 편집…|혼합|총 {total}개 중 {count}개 레이어에 설정됨|이동 위치|이 레이어가 {layer} 안에 있는 동안 {state} 상태는 숨겨집니다|프리셋|Figma 핸드오프|심플|디자인 리뷰|사용자 지정|이름|색상|새 상태|상태 삭제|{state} 상태가 {layers}에 사용 중입니다. 이동할 상태:|상태 없음|Figma에서 {status}(으)로 표시됨|개발 준비 완료|완료됨|레이어 {count}개|레이어 {count}개|적용하면 이 레이어들의 표시 상태가 바뀝니다|복원|삭제된 각 상태에 속한 레이어를 어디로 옮길지 선택하세요|상태 변경 사항을 버리시겠습니까?|여기서 변경한 내용은 아직 적용되지 않았습니다.|버리기|취소|적용|닫기|위로 이동|아래로 이동|상태가 변경되었습니다. 대화 상자를 다시 열어 최신 버전을 편집하세요.",
  "pl": "Status|Statusy|Dodaj status|Usuń status|Edytuj statusy…|Różne|Dla {count} z {total} warstw|Przenieś do|{state} jest ukryty, dopóki warstwa jest w {layer}|Szablon|Przekazanie w Figmie|Prosty|Przegląd projektu|Własny|Nazwa|Kolor|Nowy status|Usuń status|{state} ma {layers}. Przenieś je do:|Bez statusu|W Figmie widoczny jako {status}|Gotowe do wdrożenia|Ukończone|{count} warstwa|{count} warstw|Po zastosowaniu te warstwy będą wyglądać inaczej|Przywróć|Wybierz, dokąd trafią warstwy z usuniętych statusów|Odrzucić zmiany statusów?|Zmiany wprowadzone tutaj nie zostały zastosowane.|Odrzuć|Anuluj|Zastosuj|Zamknij|Przesuń w górę|Przesuń w dół|Statusy się zmieniły. Otwórz okno ponownie, aby edytować najnowszą wersję.",
  "pt-BR": "Status|Status|Adicionar status|Remover status|Editar status…|Misto|Definido para {count} de {total} camadas|Mover para|{state} fica oculto enquanto esta camada estiver dentro de {layer}|Predefinição|Handoff do Figma|Simples|Revisão de design|Personalizado|Nome|Cor|Novo status|Excluir status|{state} está em {layers}. Mova-as para:|Sem status|Aparece no Figma como {status}|Pronto para desenvolvimento|Concluído|{count} camada|{count} camadas|Aplicar muda o que estas camadas mostram|Restaurar|Escolha para onde vão as camadas de cada status excluído|Descartar as alterações nos status?|As alterações que você fez aqui não foram aplicadas.|Descartar|Cancelar|Aplicar|Fechar|Mover para cima|Mover para baixo|Os status mudaram. Reabra a janela para editar a versão mais recente.",
  "ru": "Статус|Статусы|Добавить статус|Убрать статус|Изменить статусы…|Разные|Для {count} из {total} слоёв|Перенести в|«{state}» скрыт, пока слой находится внутри «{layer}»|Шаблон|Передача в Figma|Простой|Дизайн-ревью|Свой|Название|Цвет|Новый статус|Удалить статус|«{state}» у {layers}. Перенести их в:|Без статуса|В Figma показывается как «{status}»|Готово к разработке|Завершено|{count} слой|{count} слоёв|После применения эти слои будут выглядеть иначе|Вернуть|Выберите, куда перенести слои из удалённых статусов|Отменить изменения статусов?|Изменения ещё не применены.|Отменить|Отмена|Применить|Закрыть|Переместить вверх|Переместить вниз|Статусы изменились. Откройте окно заново для редактирования последней версии.",
  "zh-CN": "状态|状态|添加状态|移除状态|编辑状态…|混合|已为 {total} 个图层中的 {count} 个设置|移至|图层位于「{layer}」内时，「{state}」处于隐藏状态|预设|Figma 交付|简单|设计审查|自定义|名称|颜色|新状态|删除状态|「{state}」用于 {layers}。将它们移至：|无状态|在 Figma 中显示为「{status}」|可供开发|开发完成|{count} 个图层|{count} 个图层|应用后，这些图层的显示会改变|恢复|请选择已删除状态中的图层移至何处|放弃对状态的更改？|此处的更改尚未应用。|放弃|取消|应用|关闭|上移|下移|状态已更改。请重新打开对话框以编辑最新版本。",
};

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

// OpenPencil files catalog. The browser stores local copies, so its hint is port-specific.
export const recentLabels = {
  "en": {
    gridView: "Grid view",
    listView: "List view",
    heading: "Recent files",
    empty: "No recent files yet",
    actions: "Actions for {name}",
    remove: "Remove from recent",
    browserCopy: "Browser copy {id}",
    macLocation: "On this Mac",
    desktop: "Files you open in the desktop app will appear here.",
    browser: "Save a local copy to find it here."
  },
  "ar": {
    gridView: "عرض الشبكة",
    listView: "عرض القائمة",
    heading: "الملفات الأخيرة",
    empty: "لا توجد ملفات حديثة بعد",
    actions: "إجراءات {name}",
    remove: "إزالة من الأخيرة",
    browserCopy: "نسخة المتصفح {id}",
    macLocation: "على جهاز Mac هذا",
    desktop: "ستظهر هنا الملفات التي تفتحها في تطبيق سطح المكتب.",
    browser: "احفظ نسخة محلية لتجدها هنا."
  },
  "de": {
    gridView: "Rasteransicht",
    listView: "Listenansicht",
    heading: "Zuletzt verwendete Dateien",
    empty: "Noch keine zuletzt verwendeten Dateien",
    actions: "Aktionen für {name}",
    remove: "Aus „Zuletzt verwendet“ entfernen",
    browserCopy: "Browserkopie {id}",
    macLocation: "Auf diesem Mac",
    desktop: "Dateien, die du in der Desktop-App öffnest, werden hier angezeigt.",
    browser: "Speichere eine lokale Kopie, um sie hier zu finden."
  },
  "es": {
    gridView: "Vista de cuadrícula",
    listView: "Vista de lista",
    heading: "Archivos recientes",
    empty: "Aún no hay archivos recientes",
    actions: "Acciones de {name}",
    remove: "Quitar de recientes",
    browserCopy: "Copia del navegador {id}",
    macLocation: "En este Mac",
    desktop: "Los archivos que abras en la aplicación de escritorio aparecerán aquí.",
    browser: "Guarda una copia local para encontrarla aquí."
  },
  "fr": {
    gridView: "Vue en grille",
    listView: "Vue en liste",
    heading: "Fichiers récents",
    empty: "Aucun fichier récent",
    actions: "Actions pour {name}",
    remove: "Retirer des récents",
    browserCopy: "Copie du navigateur {id}",
    macLocation: "Sur ce Mac",
    desktop: "Les fichiers ouverts dans l’application de bureau apparaîtront ici.",
    browser: "Enregistrez une copie locale pour la retrouver ici."
  },
  "it": {
    gridView: "Vista griglia",
    listView: "Vista elenco",
    heading: "File recenti",
    empty: "Nessun file recente",
    actions: "Azioni per {name}",
    remove: "Rimuovi dai recenti",
    browserCopy: "Copia del browser {id}",
    macLocation: "Su questo Mac",
    desktop: "I file aperti nell’app desktop appariranno qui.",
    browser: "Salva una copia locale per ritrovarla qui."
  },
  "ja": {
    gridView: "グリッド表示",
    listView: "リスト表示",
    heading: "最近使用したファイル",
    empty: "最近使用したファイルはありません",
    actions: "{name} の操作",
    remove: "最近使用した項目から削除",
    browserCopy: "ブラウザのコピー {id}",
    macLocation: "このMac内",
    desktop: "デスクトップアプリで開いたファイルがここに表示されます。",
    browser: "ローカルコピーを保存すると、ここに表示されます。"
  },
  "ko": {
    gridView: "그리드 보기",
    listView: "목록 보기",
    heading: "최근 파일",
    empty: "최근 파일이 아직 없습니다",
    actions: "{name} 작업",
    remove: "최근 목록에서 제거",
    browserCopy: "브라우저 사본 {id}",
    macLocation: "이 Mac에 있음",
    desktop: "데스크톱 앱에서 연 파일이 여기에 표시됩니다.",
    browser: "로컬 사본을 저장하면 여기에 표시됩니다."
  },
  "pl": {
    gridView: "Widok siatki",
    listView: "Widok listy",
    heading: "Ostatnie pliki",
    empty: "Brak ostatnich plików",
    actions: "Działania dla {name}",
    remove: "Usuń z ostatnich",
    browserCopy: "Kopia w przeglądarce {id}",
    macLocation: "Na tym Macu",
    desktop: "Pliki otwarte w aplikacji komputerowej pojawią się tutaj.",
    browser: "Zapisz lokalną kopię, aby znaleźć ją tutaj."
  },
  "pt-BR": {
    gridView: "Visualização em grade",
    listView: "Visualização em lista",
    heading: "Arquivos recentes",
    empty: "Ainda não há arquivos recentes",
    actions: "Ações para {name}",
    remove: "Remover dos recentes",
    browserCopy: "Cópia do navegador {id}",
    macLocation: "Neste Mac",
    desktop: "Os arquivos que você abrir no app desktop aparecerão aqui.",
    browser: "Salve uma cópia local para encontrá-la aqui."
  },
  "ru": {
    gridView: "Сетка",
    listView: "Список",
    heading: "Недавние файлы",
    empty: "Недавних файлов пока нет",
    actions: "Действия с {name}",
    remove: "Убрать из недавних",
    browserCopy: "Копия в браузере {id}",
    macLocation: "На этом Mac",
    desktop: "Файлы, открытые в приложении для компьютера, появятся здесь.",
    browser: "Сохраните локальную копию, чтобы она появилась здесь."
  },
  "zh-CN": {
    gridView: "网格视图",
    listView: "列表视图",
    heading: "最近使用的文件",
    empty: "暂无最近使用的文件",
    actions: "{name} 的操作",
    remove: "从最近使用中移除",
    browserCopy: "浏览器副本 {id}",
    macLocation: "在此 Mac 上",
    desktop: "在桌面应用中打开的文件会显示在这里。",
    browser: "保存本地副本后，即可在此处找到它。"
  },
};

// home and newTab come from the files catalog. The heading and hint describe this local port.
export const homeIntro = {
  "en": {
    home: "Home", title: "Local workspace", newTab: "New tab",
    hint: "Start a blank design or open a FIG from this device.",
  },
  "ar": {
    home: "الرئيسية", title: "مساحة العمل المحلية", newTab: "علامة تبويب جديدة",
    hint: "ابدأ تصميمًا فارغًا أو افتح ملف FIG من هذا الجهاز.",
  },
  "de": {
    home: "Startseite", title: "Lokaler Arbeitsbereich", newTab: "Neuer Tab",
    hint: "Beginne mit einem leeren Design oder öffne eine FIG-Datei von diesem Gerät.",
  },
  "es": {
    home: "Inicio", title: "Espacio de trabajo local", newTab: "Nueva pestaña",
    hint: "Crea un diseño en blanco o abre un archivo FIG de este dispositivo.",
  },
  "fr": {
    home: "Accueil", title: "Espace de travail local", newTab: "Nouvel onglet",
    hint: "Créez un design vierge ou ouvrez un fichier FIG sur cet appareil.",
  },
  "it": {
    home: "Pagina iniziale", title: "Area di lavoro locale", newTab: "Nuova scheda",
    hint: "Crea un design vuoto o apri un file FIG da questo dispositivo.",
  },
  "ja": {
    home: "ホーム", title: "ローカルワークスペース", newTab: "新しいタブ",
    hint: "空のデザインを作成するか、このデバイスの FIG ファイルを開きます。",
  },
  "ko": {
    home: "홈", title: "로컬 작업 공간", newTab: "새 탭",
    hint: "빈 디자인을 만들거나 이 기기에서 FIG 파일을 여세요.",
  },
  "pl": {
    home: "Strona główna", title: "Lokalny obszar roboczy", newTab: "Nowa karta",
    hint: "Utwórz pusty projekt lub otwórz plik FIG z tego urządzenia.",
  },
  "pt-BR": {
    home: "Início", title: "Espaço de trabalho local", newTab: "Nova aba",
    hint: "Crie um design em branco ou abra um arquivo FIG deste dispositivo.",
  },
  "ru": {
    home: "Главная", title: "Локальная рабочая область", newTab: "Новая вкладка",
    hint: "Создайте пустой дизайн или откройте файл FIG с этого устройства.",
  },
  "zh-CN": {
    home: "主页", title: "本地工作区", newTab: "新标签页",
    hint: "创建空白设计或打开此设备上的 FIG 文件。",
  },
};

// One Contract event keeps the View title and its six command labels together.
// The catalog check verifies the field order and separators used by part().
export const viewLabels = {
  "en": "View|Zoom to 100%|Zoom to fit|Zoom in|Zoom out|Split right|Split down|Previous page|Next page|Zoom to selection|Zoom to previous frame|Zoom to next frame",
  "ar": "عرض|تكبير/تصغير إلى 100%|تكبير/تصغير للملاءمة|تكبير|تصغير|تقسيم إلى اليمين|تقسيم إلى الأسفل|الصفحة السابقة|الصفحة التالية|تكبير/تصغير إلى التحديد|تكبير/تصغير إلى الإطار السابق|تكبير/تصغير إلى الإطار التالي",
  "de": "Ansicht|Zoom 100 %|Einpassen|Vergrößern|Verkleinern|Nach rechts teilen|Nach unten teilen|Vorherige Seite|Nächste Seite|Auswahl einpassen|Zum vorherigen Rahmen zoomen|Zum nächsten Rahmen zoomen",
  "es": "Ver|Zoom 100 %|Ajustar a pantalla|Ampliar|Reducir|Dividir a la derecha|Dividir hacia abajo|Página anterior|Página siguiente|Zoom a selección|Zoom al marco anterior|Zoom al siguiente marco",
  "fr": "Affichage|Zoom 100 %|Ajuster à l'écran|Zoom avant|Zoom arrière|Diviser à droite|Diviser vers le bas|Page précédente|Page suivante|Zoom sur la sélection|Zoom sur le cadre précédent|Zoom sur le cadre suivant",
  "it": "Visualizza|Zoom 100%|Adatta allo schermo|Ingrandisci|Riduci|Dividi a destra|Dividi in basso|Pagina precedente|Pagina successiva|Zoom sulla selezione|Zoom sulla cornice precedente|Zoom sulla cornice successiva",
  "ja": "表示|100%にズーム|画面に合わせる|拡大|縮小|右に分割|下に分割|前のページ|次のページ|選択範囲にズーム|前のフレームにズーム|次のフレームにズーム",
  "ko": "보기|100%로 확대/축소|화면에 맞춤|확대|축소|오른쪽으로 분할|아래로 분할|이전 페이지|다음 페이지|선택 항목에 맞춤|이전 프레임으로 확대/축소|다음 프레임으로 확대/축소",
  "pl": "Widok|Zoom 100%|Dopasuj do ekranu|Powiększ|Pomniejsz|Podziel w prawo|Podziel w dół|Poprzednia strona|Następna strona|Zoom do zaznaczenia|Zoom do poprzedniej ramki|Zoom do następnej ramki",
  "pt-BR": "Visualizar|Zoom para 100%|Ajustar zoom|Aumentar zoom|Diminuir zoom|Dividir à direita|Dividir abaixo|Página anterior|Próxima página|Zoom na seleção|Zoom no frame anterior|Zoom no próximo frame",
  "ru": "Вид|Масштаб 100%|Вписать в экран|Увеличить|Уменьшить|Разделить вправо|Разделить вниз|Предыдущая страница|Следующая страница|Масштаб по выделению|Масштаб к предыдущему фрейму|Масштаб к следующему фрейму",
  "zh-CN": "视图|缩放到 100%|适应屏幕|放大|缩小|向右拆分|向下拆分|上一页|下一页|适应所选内容|缩放到上一个画框|缩放到下一个画框",
};

// Save Copy uses a port-specific label. Other fields use menu messages.
export const fileLabels = {
  "en": "File|Edit|Help|Close tab|Select previous tab|Select next tab|Settings…|Save Copy|Open the Tour|Save as…|OpenPencil documentation|Community on Discord|OpenPencil on GitHub|Report a problem…|What’s new|Support OpenPencil…",
  "ar": "ملف|تحرير|مساعدة|إغلاق علامة التبويب|تحديد علامة التبويب السابقة|تحديد علامة التبويب التالية|الإعدادات…|حفظ نسخة|فتح الجولة التعريفية|حفظ باسم…|وثائق OpenPencil|المجتمع على Discord|OpenPencil على GitHub|الإبلاغ عن مشكلة…|ما الجديد|ادعم OpenPencil…",
  "de": "Datei|Bearbeiten|Hilfe|Tab schließen|Vorheriger Tab|Nächster Tab|Einstellungen…|Kopie speichern|Rundgang öffnen|Speichern unter…|OpenPencil-Dokumentation|Community auf Discord|OpenPencil auf GitHub|Problem melden…|Neuigkeiten|OpenPencil unterstützen…",
  "es": "Archivo|Editar|Ayuda|Cerrar pestaña|Pestaña anterior|Pestaña siguiente|Ajustes…|Guardar una copia|Abrir el recorrido|Guardar como…|Documentación de OpenPencil|Comunidad en Discord|OpenPencil en GitHub|Informar de un problema…|Novedades|Apoyar OpenPencil…",
  "fr": "Fichier|Édition|Aide|Fermer l’onglet|Onglet précédent|Onglet suivant|Paramètres…|Enregistrer une copie|Ouvrir la visite|Enregistrer sous…|Documentation d’OpenPencil|Communauté sur Discord|OpenPencil sur GitHub|Signaler un problème…|Nouveautés|Soutenir OpenPencil…",
  "it": "File|Modifica|Aiuto|Chiudi scheda|Scheda precedente|Scheda successiva|Impostazioni…|Salva una copia|Apri il tour|Salva con nome…|Documentazione di OpenPencil|Community su Discord|OpenPencil su GitHub|Segnala un problema…|Novità|Sostieni OpenPencil…",
  "ja": "ファイル|編集|ヘルプ|タブを閉じる|前のタブを選択|次のタブを選択|設定…|コピーを保存|ツアーを開く|名前を付けて保存…|OpenPencil ドキュメント|Discord コミュニティ|GitHub の OpenPencil|問題を報告…|新機能|OpenPencil を支援…",
  "ko": "파일|편집|도움말|탭 닫기|이전 탭 선택|다음 탭 선택|설정…|사본 저장|둘러보기 열기|다른 이름으로 저장…|OpenPencil 문서|Discord 커뮤니티|GitHub의 OpenPencil|문제 신고…|새로운 기능|OpenPencil 후원…",
  "pl": "Plik|Edycja|Pomoc|Zamknij kartę|Poprzednia karta|Następna karta|Ustawienia…|Zapisz kopię|Otwórz przewodnik|Zapisz jako…|Dokumentacja OpenPencil|Społeczność na Discordzie|OpenPencil na GitHubie|Zgłoś problem…|Co nowego|Wesprzyj OpenPencil…",
  "pt-BR": "Arquivo|Editar|Ajuda|Fechar aba|Selecionar aba anterior|Selecionar próxima aba|Configurações…|Salvar uma cópia|Abrir o tour|Salvar como…|Documentação do OpenPencil|Comunidade no Discord|OpenPencil no GitHub|Relatar um problema…|Novidades|Apoiar o OpenPencil…",
  "ru": "Файл|Правка|Справка|Закрыть вкладку|Предыдущая вкладка|Следующая вкладка|Настройки…|Сохранить копию|Открыть тур|Сохранить как…|Документация OpenPencil|Сообщество в Discord|OpenPencil на GitHub|Сообщить о проблеме…|Что нового|Поддержать OpenPencil…",
  "zh-CN": "文件|编辑|帮助|关闭标签页|选择上一个标签页|选择下一个标签页|设置…|保存副本|打开导览|另存为…|OpenPencil 文档|Discord 社区|GitHub 上的 OpenPencil|报告问题…|新功能|支持 OpenPencil…",
};

// Catalog fields first, then local toolbar and keyboard guidance. Both hosts
// send the same ordered fields to Contract through one event.
export const paletteLabels = {
  "en": [
    "Command palette|Search commands|Type a command or search…|No commands found.|Keyboard shortcuts|Done",
    "Commands|Canvas focused|Open commands|Navigate|Run command|Run|Use Ctrl instead of Cmd on Windows and Linux.",
  ].join("|"),
  "ar": [
    "لوحة الأوامر|البحث في الأوامر|اكتب أمرًا أو ابحث…|لم يُعثر على أوامر.|اختصارات لوحة المفاتيح|تم",
    "الأوامر|عند التركيز على اللوحة|فتح الأوامر|تنقّل|تشغيل الأمر|تشغيل|استخدم Ctrl بدلًا من Cmd على Windows وLinux.",
  ].join("|"),
  "de": [
    "Befehlspalette|Befehle suchen|Befehl eingeben oder suchen…|Keine Befehle gefunden.|Tastenkürzel|Fertig",
    "Befehle|Bei aktivem Arbeitsbereich|Befehle öffnen|Navigieren|Befehl ausführen|Ausführen|Unter Windows und Linux Strg statt Cmd verwenden.",
  ].join("|"),
  "es": [
    "Paleta de comandos|Buscar comandos|Escribe un comando o busca…|No se encontraron comandos.|Atajos de teclado|Hecho",
    "Comandos|Con el lienzo activo|Abrir comandos|Navegar|Ejecutar comando|Ejecutar|En Windows y Linux, usa Ctrl en lugar de Cmd.",
  ].join("|"),
  "fr": [
    "Palette de commandes|Rechercher des commandes|Saisissez une commande ou recherchez…|Aucune commande trouvée.|Raccourcis clavier|Terminé",
    "Commandes|Quand le canevas est actif|Ouvrir les commandes|Naviguer|Exécuter la commande|Exécuter|Sous Windows et Linux, utilisez Ctrl au lieu de Cmd.",
  ].join("|"),
  "it": [
    "Tavolozza dei comandi|Cerca comandi|Digita un comando o cerca…|Nessun comando trovato.|Scorciatoie da tastiera|Fatto",
    "Comandi|Con la tela attiva|Apri comandi|Naviga|Esegui comando|Esegui|Su Windows e Linux usa Ctrl al posto di Cmd.",
  ].join("|"),
  "ja": [
    "コマンドパレット|コマンドを検索|コマンドを入力または検索…|コマンドが見つかりません。|キーボードショートカット|完了",
    "コマンド|キャンバスにフォーカスがあるとき|コマンドを開く|移動|コマンドを実行|実行|Windows と Linux では Cmd の代わりに Ctrl を使います。",
  ].join("|"),
  "ko": [
    "명령 팔레트|명령 검색|명령 입력 또는 검색…|명령을 찾을 수 없습니다.|키보드 단축키|완료",
    "명령|캔버스에 포커스가 있을 때|명령 열기|이동|명령 실행|실행|Windows와 Linux에서는 Cmd 대신 Ctrl을 사용하세요.",
  ].join("|"),
  "pl": [
    "Paleta poleceń|Szukaj poleceń|Wpisz polecenie lub wyszukaj…|Nie znaleziono poleceń.|Skróty klawiszowe|Gotowe",
    "Polecenia|Gdy obszar roboczy jest aktywny|Otwórz polecenia|Nawiguj|Uruchom polecenie|Uruchom|W systemach Windows i Linux użyj Ctrl zamiast Cmd.",
  ].join("|"),
  "pt-BR": [
    "Paleta de comandos|Pesquisar comandos|Digite um comando ou pesquise…|Nenhum comando encontrado.|Atalhos de teclado|Concluído",
    "Comandos|Com a tela em foco|Abrir comandos|Navegar|Executar comando|Executar|No Windows e no Linux, use Ctrl em vez de Cmd.",
  ].join("|"),
  "ru": [
    "Палитра команд|Поиск команд|Введите команду или выполните поиск…|Команды не найдены.|Сочетания клавиш|Готово",
    "Команды|Когда холст в фокусе|Открыть команды|Навигация|Выполнить команду|Выполнить|В Windows и Linux используйте Ctrl вместо Cmd.",
  ].join("|"),
  "zh-CN": [
    "命令面板|搜索命令|输入命令或搜索…|未找到命令。|键盘快捷键|完成",
    "命令|画布获得焦点时|打开命令|导航|运行命令|运行|在 Windows 和 Linux 上使用 Ctrl 代替 Cmd。",
  ].join("|"),
};

// Local accessibility labels with menu.closeView and the existing Zoom to fit command.
const paneLabels = {
  "en": {"drawing": "Drawing", "canvasZoom": "Canvas zoom", "view": "View", "activate": "Activate view", "zoom": "Zoom view", "resize": "Resize views", "left": "left", "right": "right", "top": "top", "bottom": "bottom", "close": "Close view"},
  "ar": {"drawing": "الرسم", "canvasZoom": "تكبير اللوحة وتصغيرها", "view": "العرض", "activate": "تنشيط العرض", "zoom": "تكبير العرض وتصغيره", "resize": "تغيير حجم العروض", "left": "يسار", "right": "يمين", "top": "أعلى", "bottom": "أسفل", "close": "إغلاق العرض"},
  "de": {"drawing": "Zeichnung", "canvasZoom": "Zoom der Zeichenfläche", "view": "Ansicht", "activate": "Ansicht aktivieren", "zoom": "Ansicht zoomen", "resize": "Ansichtsgrößen ändern", "left": "links", "right": "rechts", "top": "oben", "bottom": "unten", "close": "Ansicht schließen"},
  "es": {"drawing": "Dibujo", "canvasZoom": "Zoom del lienzo", "view": "Vista", "activate": "Activar vista", "zoom": "Zoom de la vista", "resize": "Cambiar tamaño de las vistas", "left": "izquierda", "right": "derecha", "top": "arriba", "bottom": "abajo", "close": "Cerrar vista"},
  "fr": {"drawing": "Dessin", "canvasZoom": "Zoom du canevas", "view": "Vue", "activate": "Activer la vue", "zoom": "Zoom de la vue", "resize": "Redimensionner les vues", "left": "gauche", "right": "droite", "top": "haut", "bottom": "bas", "close": "Fermer la vue"},
  "it": {"drawing": "Disegno", "canvasZoom": "Zoom della tela", "view": "Vista", "activate": "Attiva vista", "zoom": "Zoom della vista", "resize": "Ridimensiona viste", "left": "sinistra", "right": "destra", "top": "alto", "bottom": "basso", "close": "Chiudi vista"},
  "ja": {"drawing": "描画", "canvasZoom": "キャンバスのズーム", "view": "ビュー", "activate": "ビューを有効にする", "zoom": "ビューのズーム", "resize": "ビューのサイズ変更", "left": "左", "right": "右", "top": "上", "bottom": "下", "close": "ビューを閉じる"},
  "ko": {"drawing": "그림", "canvasZoom": "캔버스 확대/축소", "view": "보기", "activate": "보기 활성화", "zoom": "보기 확대/축소", "resize": "보기 크기 조절", "left": "왼쪽", "right": "오른쪽", "top": "위", "bottom": "아래", "close": "보기 닫기"},
  "pl": {"drawing": "Rysunek", "canvasZoom": "Powiększenie płótna", "view": "Widok", "activate": "Aktywuj widok", "zoom": "Powiększenie widoku", "resize": "Zmień rozmiar widoków", "left": "lewo", "right": "prawo", "top": "góra", "bottom": "dół", "close": "Zamknij widok"},
  "pt-BR": {"drawing": "Desenho", "canvasZoom": "Zoom da tela", "view": "Visualização", "activate": "Ativar visualização", "zoom": "Zoom da visualização", "resize": "Redimensionar visualizações", "left": "esquerda", "right": "direita", "top": "acima", "bottom": "abaixo", "close": "Fechar visualização"},
  "ru": {"drawing": "Рисунок", "canvasZoom": "Масштаб холста", "view": "Вид", "activate": "Активировать вид", "zoom": "Масштаб вида", "resize": "Изменить размер видов", "left": "слева", "right": "справа", "top": "сверху", "bottom": "снизу", "close": "Закрыть вид"},
  "zh-CN": {"drawing": "绘图", "canvasZoom": "画布缩放", "view": "视图", "activate": "激活视图", "zoom": "视图缩放", "resize": "调整视图大小", "left": "左", "right": "右", "top": "上", "bottom": "下", "close": "关闭视图"},
};

// Paths follow the split tree from the outermost pane to the innermost.
export function paneNames(code, path) {
  const words = paneLabels[code];
  if (!path) return {
    canvas: words.drawing, zoom: words.canvasZoom, resize: words.resize,
    fit: viewLabels[code].split("|")[2],
  };
  if (code === "en") return {
    canvas: path[0].toUpperCase() + path.slice(1) + " view",
    activate: "Activate " + path + " view", close: "Close " + path + " view",
    zoom: "Zoom " + path + " view", resize: "Resize " + path + " views",
  };
  const suffix = " · " + path.split(" ").map(side => words[side]).join(", ");
  return {
    canvas: words.view + suffix, activate: words.activate + suffix, close: words.close + suffix,
    zoom: words.zoom + suffix, resize: words.resize + suffix,
  };
}

// OpenPencil panels catalog. Page and layer names belong to the document.
export const panelLabels = {
  "en": {"navigation": "Mobile panel navigation", "layers": "Layers", "pages": "Pages", "design": "Design", "position": "Position", "noSelection": "No selection"},
  "ar": {"navigation": "التنقل بين اللوحات على الجوال", "layers": "الطبقات", "pages": "الصفحات", "design": "التصميم", "position": "الموضع", "noSelection": "لا يوجد تحديد"},
  "de": {"navigation": "Navigation der mobilen Seitenleiste", "layers": "Ebenen", "pages": "Seiten", "design": "Design", "position": "Position", "noSelection": "Keine Auswahl"},
  "es": {"navigation": "Navegación del panel móvil", "layers": "Capas", "pages": "Páginas", "design": "Diseño", "position": "Posición", "noSelection": "Sin selección"},
  "fr": {"navigation": "Navigation du panneau mobile", "layers": "Calques", "pages": "Pages", "design": "Design", "position": "Position", "noSelection": "Aucune sélection"},
  "it": {"navigation": "Navigazione pannello mobile", "layers": "Livelli", "pages": "Pagine", "design": "Design", "position": "Posizione", "noSelection": "Nessuna selezione"},
  "ja": {"navigation": "モバイルパネルのナビゲーション", "layers": "レイヤー", "pages": "ページ", "design": "デザイン", "position": "位置", "noSelection": "選択なし"},
  "ko": {"navigation": "모바일 패널 탐색", "layers": "레이어", "pages": "페이지", "design": "디자인", "position": "위치", "noSelection": "선택된 항목 없음"},
  "pl": {"navigation": "Nawigacja panelu mobilnego", "layers": "Warstwy", "pages": "Strony", "design": "Design", "position": "Pozycja", "noSelection": "Brak zaznaczenia"},
  "pt-BR": {"navigation": "Navegação de painéis no celular", "layers": "Camadas", "pages": "Páginas", "design": "Design", "position": "Posição", "noSelection": "Nenhuma seleção"},
  "ru": {"navigation": "Навигация мобильной панели", "layers": "Слои", "pages": "Страницы", "design": "Дизайн", "position": "Позиция", "noSelection": "Ничего не выделено"},
  "zh-CN": {"navigation": "移动面板导航", "layers": "图层", "pages": "页面", "design": "设计", "position": "位置", "noSelection": "未选择任何内容"},
};

export const imageCropLabels = {
  "en": ["Crop image", "X (%)", "Y (%)", "Width (%)", "Height (%)", "Apply crop", "Cancel", "The image could not be cropped."],
  "ar": ["اقتصاص الصورة", "X (%)", "Y (%)", "العرض (%)", "الارتفاع (%)", "تطبيق الاقتصاص", "إلغاء", "تعذّر اقتصاص الصورة."],
  "de": ["Bild zuschneiden", "X (%)", "Y (%)", "Breite (%)", "Höhe (%)", "Zuschnitt anwenden", "Abbrechen", "Das Bild konnte nicht zugeschnitten werden."],
  "es": ["Recortar imagen", "X (%)", "Y (%)", "Ancho (%)", "Alto (%)", "Aplicar recorte", "Cancelar", "No se pudo recortar la imagen."],
  "fr": ["Recadrer l’image", "X (%)", "Y (%)", "Largeur (%)", "Hauteur (%)", "Appliquer le recadrage", "Annuler", "Impossible de recadrer l’image."],
  "it": ["Ritaglia immagine", "X (%)", "Y (%)", "Larghezza (%)", "Altezza (%)", "Applica ritaglio", "Annulla", "Impossibile ritagliare l’immagine."],
  "ja": ["画像を切り抜く", "X (%)", "Y (%)", "幅 (%)", "高さ (%)", "切り抜きを適用", "キャンセル", "画像を切り抜けませんでした。"],
  "ko": ["이미지 자르기", "X (%)", "Y (%)", "너비 (%)", "높이 (%)", "자르기 적용", "취소", "이미지를 자를 수 없습니다."],
  "pl": ["Przytnij obraz", "X (%)", "Y (%)", "Szerokość (%)", "Wysokość (%)", "Zastosuj przycięcie", "Anuluj", "Nie udało się przyciąć obrazu."],
  "pt-BR": ["Cortar imagem", "X (%)", "Y (%)", "Largura (%)", "Altura (%)", "Aplicar corte", "Cancelar", "Não foi possível cortar a imagem."],
  "ru": ["Обрезать изображение", "X (%)", "Y (%)", "Ширина (%)", "Высота (%)", "Применить обрезку", "Отмена", "Не удалось обрезать изображение."],
  "zh-CN": ["裁剪图片", "X (%)", "Y (%)", "宽度 (%)", "高度 (%)", "应用裁剪", "取消", "无法裁剪图片。"],
};

export const iconLabels = {
  "en": ["Insert icon", "Search icons", "No icons found.", "Icons could not be loaded.", "The icon could not be inserted."],
  "ar": ["إدراج أيقونة", "البحث عن أيقونات", "لم يتم العثور على أيقونات.", "تعذّر تحميل الأيقونات.", "تعذّر إدراج الأيقونة."],
  "de": ["Symbol einfügen", "Symbole suchen", "Keine Symbole gefunden.", "Symbole konnten nicht geladen werden.", "Das Symbol konnte nicht eingefügt werden."],
  "es": ["Insertar icono", "Buscar iconos", "No se encontraron iconos.", "No se pudieron cargar los iconos.", "No se pudo insertar el icono."],
  "fr": ["Insérer une icône", "Rechercher des icônes", "Aucune icône trouvée.", "Impossible de charger les icônes.", "Impossible d’insérer l’icône."],
  "it": ["Inserisci icona", "Cerca icone", "Nessuna icona trovata.", "Impossibile caricare le icone.", "Impossibile inserire l’icona."],
  "ja": ["アイコンを挿入", "アイコンを検索", "アイコンが見つかりません。", "アイコンを読み込めませんでした。", "アイコンを挿入できませんでした。"],
  "ko": ["아이콘 삽입", "아이콘 검색", "아이콘을 찾을 수 없습니다.", "아이콘을 불러올 수 없습니다.", "아이콘을 삽입할 수 없습니다."],
  "pl": ["Wstaw ikonę", "Szukaj ikon", "Nie znaleziono ikon.", "Nie udało się wczytać ikon.", "Nie udało się wstawić ikony."],
  "pt-BR": ["Inserir ícone", "Pesquisar ícones", "Nenhum ícone encontrado.", "Não foi possível carregar os ícones.", "Não foi possível inserir o ícone."],
  "ru": ["Вставить значок", "Поиск значков", "Значки не найдены.", "Не удалось загрузить значки.", "Не удалось вставить значок."],
  "zh-CN": ["插入图标", "搜索图标", "未找到图标。", "无法加载图标。", "无法插入图标。"],
};

export const photoLabels = {
  "en": ["Insert photo", "Service", "API key", "Search photos", "Enter an API key to search this service.", "No photos found.", "Photos could not be loaded.", "Searching photos…", "Downloading photo…", "The photo could not be inserted."],
  "ar": ["إدراج صورة", "الخدمة", "مفتاح API", "البحث عن صور", "أدخل مفتاح API للبحث في هذه الخدمة.", "لم يتم العثور على صور.", "تعذّر تحميل الصور.", "جارٍ البحث عن صور…", "جارٍ تنزيل الصورة…", "تعذّر إدراج الصورة."],
  "de": ["Foto einfügen", "Dienst", "API-Schlüssel", "Fotos suchen", "Gib einen API-Schlüssel ein, um diesen Dienst zu durchsuchen.", "Keine Fotos gefunden.", "Fotos konnten nicht geladen werden.", "Fotos werden gesucht…", "Foto wird heruntergeladen…", "Das Foto konnte nicht eingefügt werden."],
  "es": ["Insertar foto", "Servicio", "Clave de API", "Buscar fotos", "Introduce una clave de API para buscar en este servicio.", "No se encontraron fotos.", "No se pudieron cargar las fotos.", "Buscando fotos…", "Descargando foto…", "No se pudo insertar la foto."],
  "fr": ["Insérer une photo", "Service", "Clé API", "Rechercher des photos", "Saisissez une clé API pour rechercher sur ce service.", "Aucune photo trouvée.", "Impossible de charger les photos.", "Recherche de photos…", "Téléchargement de la photo…", "Impossible d’insérer la photo."],
  "it": ["Inserisci foto", "Servizio", "Chiave API", "Cerca foto", "Inserisci una chiave API per cercare in questo servizio.", "Nessuna foto trovata.", "Impossibile caricare le foto.", "Ricerca di foto…", "Download della foto…", "Impossibile inserire la foto."],
  "ja": ["写真を挿入", "サービス", "API キー", "写真を検索", "このサービスで検索するには API キーを入力してください。", "写真が見つかりません。", "写真を読み込めませんでした。", "写真を検索中…", "写真をダウンロード中…", "写真を挿入できませんでした。"],
  "ko": ["사진 삽입", "서비스", "API 키", "사진 검색", "이 서비스에서 검색하려면 API 키를 입력하세요.", "사진을 찾을 수 없습니다.", "사진을 불러올 수 없습니다.", "사진 검색 중…", "사진 다운로드 중…", "사진을 삽입할 수 없습니다."],
  "pl": ["Wstaw zdjęcie", "Usługa", "Klucz API", "Szukaj zdjęć", "Wpisz klucz API, aby wyszukać zdjęcia w tej usłudze.", "Nie znaleziono zdjęć.", "Nie udało się wczytać zdjęć.", "Wyszukiwanie zdjęć…", "Pobieranie zdjęcia…", "Nie udało się wstawić zdjęcia."],
  "pt-BR": ["Inserir foto", "Serviço", "Chave de API", "Buscar fotos", "Insira uma chave de API para buscar neste serviço.", "Nenhuma foto encontrada.", "Não foi possível carregar as fotos.", "Buscando fotos…", "Baixando foto…", "Não foi possível inserir a foto."],
  "ru": ["Вставить фото", "Сервис", "Ключ API", "Поиск фотографий", "Введите ключ API для поиска в этом сервисе.", "Фотографии не найдены.", "Не удалось загрузить фотографии.", "Поиск фотографий…", "Загрузка фотографии…", "Не удалось вставить фотографию."],
  "zh-CN": ["插入照片", "服务", "API 密钥", "搜索照片", "输入 API 密钥以在此服务中搜索。", "未找到照片。", "无法加载照片。", "正在搜索照片…", "正在下载照片…", "无法插入照片。"],
};

export const imageReplacementLabels = {
  "en": ["Replace image", "The image could not be replaced. Choose a valid PNG, JPEG, or WebP image."],
  "ar": ["استبدال الصورة", "تعذّر استبدال الصورة. اختر صورة PNG أو JPEG أو WebP صالحة."],
  "de": ["Bild ersetzen", "Das Bild konnte nicht ersetzt werden. Wähle ein gültiges PNG-, JPEG- oder WebP-Bild."],
  "es": ["Reemplazar imagen", "No se pudo reemplazar la imagen. Elige una imagen PNG, JPEG o WebP válida."],
  "fr": ["Remplacer l’image", "Impossible de remplacer l’image. Choisissez une image PNG, JPEG ou WebP valide."],
  "it": ["Sostituisci immagine", "Impossibile sostituire l’immagine. Scegli un’immagine PNG, JPEG o WebP valida."],
  "ja": ["画像を置き換え", "画像を置き換えられませんでした。有効な PNG、JPEG、WebP 画像を選択してください。"],
  "ko": ["이미지 바꾸기", "이미지를 바꿀 수 없습니다. 올바른 PNG, JPEG 또는 WebP 이미지를 선택하세요."],
  "pl": ["Zastąp obraz", "Nie udało się zastąpić obrazu. Wybierz prawidłowy obraz PNG, JPEG lub WebP."],
  "pt-BR": ["Substituir imagem", "Não foi possível substituir a imagem. Escolha uma imagem PNG, JPEG ou WebP válida."],
  "ru": ["Заменить изображение", "Не удалось заменить изображение. Выберите корректный файл PNG, JPEG или WebP."],
  "zh-CN": ["替换图片", "无法替换图片。请选择有效的 PNG、JPEG 或 WebP 图片。"],
};

export const gapLabels = {
  "en": { HORIZONTAL: "Horizontal gap", VERTICAL: "Vertical gap" },
  "ar": { HORIZONTAL: "المسافة الأفقية", VERTICAL: "المسافة العمودية" },
  "de": { HORIZONTAL: "Horizontaler Abstand", VERTICAL: "Vertikaler Abstand" },
  "es": { HORIZONTAL: "Espaciado horizontal", VERTICAL: "Espaciado vertical" },
  "fr": { HORIZONTAL: "Espacement horizontal", VERTICAL: "Espacement vertical" },
  "it": { HORIZONTAL: "Spaziatura orizzontale", VERTICAL: "Spaziatura verticale" },
  "ja": { HORIZONTAL: "水平方向の間隔", VERTICAL: "垂直方向の間隔" },
  "ko": { HORIZONTAL: "가로 간격", VERTICAL: "세로 간격" },
  "pl": { HORIZONTAL: "Odstep poziomy", VERTICAL: "Odstep pionowy" },
  "pt-BR": { HORIZONTAL: "Espaçamento horizontal", VERTICAL: "Espaçamento vertical" },
  "ru": { HORIZONTAL: "Горизонтальный отступ", VERTICAL: "Вертикальный отступ" },
  "zh-CN": { HORIZONTAL: "水平间距", VERTICAL: "垂直间距" },
};

export const variableCollectionLabels = {
  "en": ["Collection", "Rename mode", "Add mode", "Duplicate mode", "Set as default", "Default", "Remove mode", "This mode holds a variable’s only value. Duplicate the mode before removing it.", "Remove collection", "Add collection"],
  "ar": ["المجموعة", "إعادة تسمية الوضع", "إضافة وضع", "تكرار الوضع", "تعيين كافتراضي", "افتراضي", "إزالة الوضع", "يحتوي هذا الوضع على القيمة الوحيدة لأحد المتغيرات. كرّر الوضع قبل إزالته.", "إزالة المجموعة", "إضافة مجموعة"],
  "de": ["Sammlung", "Modus umbenennen", "Modus hinzufügen", "Modus duplizieren", "Als Standard festlegen", "Standard", "Modus entfernen", "Dieser Modus enthält den einzigen Wert einer Variablen. Dupliziere den Modus, bevor du ihn entfernst.", "Sammlung entfernen", "Sammlung hinzufügen"],
  "es": ["Colección", "Renombrar modo", "Añadir modo", "Duplicar modo", "Establecer como predeterminado", "Predeterminado", "Eliminar modo", "Este modo contiene el único valor de una variable. Duplica el modo antes de eliminarlo.", "Eliminar colección", "Añadir colección"],
  "fr": ["Collection", "Renommer le mode", "Ajouter un mode", "Dupliquer le mode", "Définir par défaut", "Par défaut", "Supprimer le mode", "Ce mode contient la seule valeur d’une variable. Dupliquez le mode avant de le supprimer.", "Supprimer la collection", "Ajouter une collection"],
  "it": ["Raccolta", "Rinomina modalità", "Aggiungi modalità", "Duplica modalità", "Imposta come predefinita", "Predefinita", "Rimuovi modalità", "Questa modalità contiene l’unico valore di una variabile. Duplica la modalità prima di rimuoverla.", "Rimuovi raccolta", "Aggiungi raccolta"],
  "ja": ["コレクション", "モード名を変更", "モードを追加", "モードを複製", "デフォルトに設定", "デフォルト", "モードを削除", "このモードには変数の唯一の値が含まれています。削除する前にモードを複製してください。", "コレクションを削除", "コレクションを追加"],
  "ko": ["컬렉션", "모드 이름 바꾸기", "모드 추가", "모드 복제", "기본값으로 설정", "기본값", "모드 제거", "이 모드에는 변수의 유일한 값이 있습니다. 제거하기 전에 모드를 복제하세요.", "컬렉션 제거", "컬렉션 추가"],
  "pl": ["Kolekcja", "Zmień nazwę trybu", "Dodaj tryb", "Duplikuj tryb", "Ustaw jako domyślny", "Domyślny", "Usuń tryb", "Ten tryb zawiera jedyną wartość zmiennej. Przed usunięciem zduplikuj tryb.", "Usuń kolekcję", "Dodaj kolekcję"],
  "pt-BR": ["Coleção", "Renomear modo", "Adicionar modo", "Duplicar modo", "Definir como padrão", "Padrão", "Remover modo", "Este modo contém o único valor de uma variável. Duplique o modo antes de removê-lo.", "Remover coleção", "Adicionar coleção"],
  "ru": ["Коллекция", "Переименовать режим", "Добавить режим", "Дублировать режим", "Сделать основным", "По умолчанию", "Удалить режим", "Этот режим содержит единственное значение переменной. Перед удалением продублируйте режим.", "Удалить коллекцию", "Добавить коллекцию"],
  "zh-CN": ["集合", "重命名模式", "添加模式", "复制模式", "设为默认", "默认", "移除模式", "此模式包含某个变量的唯一值。移除前，请先复制此模式。", "移除集合", "添加集合"],
};

export const variableAddLabels = {
  "en": ["Add variable", "Variable type", "Color", "Number", "Text", "Boolean", "Easing", "Timing"],
  "ar": ["إضافة متغير", "نوع المتغير", "لون", "رقم", "نص", "قيمة منطقية", "تسارع", "توقيت"],
  "de": ["Variable hinzufügen", "Variablentyp", "Farbe", "Zahl", "Text", "Wahrheitswert", "Beschleunigung", "Dauer"],
  "es": ["Añadir variable", "Tipo de variable", "Color", "Número", "Texto", "Booleano", "Aceleración", "Duración"],
  "fr": ["Ajouter une variable", "Type de variable", "Couleur", "Nombre", "Texte", "Booléen", "Accélération", "Durée"],
  "it": ["Aggiungi variabile", "Tipo di variabile", "Colore", "Numero", "Testo", "Booleano", "Interpolazione", "Durata"],
  "ja": ["変数を追加", "変数の種類", "色", "数値", "テキスト", "真偽値", "イージング", "時間"],
  "ko": ["변수 추가", "변수 유형", "색상", "숫자", "텍스트", "불리언", "이징", "시간"],
  "pl": ["Dodaj zmienną", "Typ zmiennej", "Kolor", "Liczba", "Tekst", "Wartość logiczna", "Krzywa animacji", "Czas trwania"],
  "pt-BR": ["Adicionar variável", "Tipo de variável", "Cor", "Número", "Texto", "Booleano", "Atenuação", "Duração"],
  "ru": ["Добавить переменную", "Тип переменной", "Цвет", "Число", "Текст", "Логическое значение", "Плавность", "Длительность"],
  "zh-CN": ["添加变量", "变量类型", "颜色", "数字", "文本", "布尔值", "缓动", "时长"],
};

export const variableModeLabels = {
  "en": ["Variable mode", "Inherit", "Unavailable mode"],
  "ar": ["وضع المتغير", "وراثة", "وضع غير متاح"],
  "de": ["Variablenmodus", "Erben", "Nicht verfügbarer Modus"],
  "es": ["Modo de variable", "Heredar", "Modo no disponible"],
  "fr": ["Mode de variable", "Hériter", "Mode indisponible"],
  "it": ["Modalità variabile", "Eredita", "Modalità non disponibile"],
  "ja": ["変数モード", "継承", "利用できないモード"],
  "ko": ["변수 모드", "상속", "사용할 수 없는 모드"],
  "pl": ["Tryb zmiennej", "Dziedzicz", "Niedostępny tryb"],
  "pt-BR": ["Modo de variável", "Herdar", "Modo indisponível"],
  "ru": ["Режим переменной", "Наследовать", "Недоступный режим"],
  "zh-CN": ["变量模式", "继承", "模式不可用"],
};

export const variableBindingLabels = {
  "en": ["Variable", "None", "Unavailable variable", {
    "fills/0/color": "Fill", "strokes/0/color": "Stroke", opacity: "Opacity", cornerRadius: "Corner radius",
    width: "Width", height: "Height", itemSpacing: "Gap", text: "Text", fontSize: "Font size", visible: "Visible",
  }],
  "ar": ["متغير", "بلا", "متغير غير متاح", {
    "fills/0/color": "تعبئة", "strokes/0/color": "حد", opacity: "الشفافية", cornerRadius: "نصف قطر الزاوية",
    width: "العرض", height: "الارتفاع", itemSpacing: "المسافة", text: "النص", fontSize: "حجم الخط", visible: "مرئي",
  }],
  "de": ["Variable", "Keine", "Nicht verfügbare Variable", {
    "fills/0/color": "Füllung", "strokes/0/color": "Kontur", opacity: "Deckkraft", cornerRadius: "Eckenradius",
    width: "Breite", height: "Höhe", itemSpacing: "Abstand", text: "Text", fontSize: "Schriftgröße", visible: "Sichtbar",
  }],
  "es": ["Variable", "Ninguna", "Variable no disponible", {
    "fills/0/color": "Relleno", "strokes/0/color": "Trazo", opacity: "Opacidad", cornerRadius: "Radio de esquina",
    width: "Ancho", height: "Alto", itemSpacing: "Espacio", text: "Texto", fontSize: "Tamaño de fuente", visible: "Visible",
  }],
  "fr": ["Variable", "Aucune", "Variable indisponible", {
    "fills/0/color": "Remplissage", "strokes/0/color": "Contour", opacity: "Opacité", cornerRadius: "Rayon d’angle",
    width: "Largeur", height: "Hauteur", itemSpacing: "Espacement", text: "Texte", fontSize: "Taille de police", visible: "Visible",
  }],
  "it": ["Variabile", "Nessuna", "Variabile non disponibile", {
    "fills/0/color": "Riempimento", "strokes/0/color": "Traccia", opacity: "Opacità", cornerRadius: "Raggio angolo",
    width: "Larghezza", height: "Altezza", itemSpacing: "Spaziatura", text: "Testo", fontSize: "Dimensione font", visible: "Visibile",
  }],
  "ja": ["変数", "なし", "利用できない変数", {
    "fills/0/color": "塗り", "strokes/0/color": "線", opacity: "不透明度", cornerRadius: "角丸",
    width: "幅", height: "高さ", itemSpacing: "間隔", text: "テキスト", fontSize: "フォントサイズ", visible: "表示",
  }],
  "ko": ["변수", "없음", "사용할 수 없는 변수", {
    "fills/0/color": "채우기", "strokes/0/color": "선", opacity: "불투명도", cornerRadius: "모서리 반경",
    width: "너비", height: "높이", itemSpacing: "간격", text: "텍스트", fontSize: "글꼴 크기", visible: "표시",
  }],
  "pl": ["Zmienna", "Brak", "Niedostępna zmienna", {
    "fills/0/color": "Wypełnienie", "strokes/0/color": "Obrys", opacity: "Krycie", cornerRadius: "Promień narożnika",
    width: "Szerokość", height: "Wysokość", itemSpacing: "Odstęp", text: "Tekst", fontSize: "Rozmiar czcionki", visible: "Widoczność",
  }],
  "pt-BR": ["Variável", "Nenhuma", "Variável indisponível", {
    "fills/0/color": "Preenchimento", "strokes/0/color": "Traçado", opacity: "Opacidade", cornerRadius: "Raio do canto",
    width: "Largura", height: "Altura", itemSpacing: "Espaçamento", text: "Texto", fontSize: "Tamanho da fonte", visible: "Visível",
  }],
  "ru": ["Переменная", "Нет", "Недоступная переменная", {
    "fills/0/color": "Заливка", "strokes/0/color": "Обводка", opacity: "Непрозрачность", cornerRadius: "Радиус скругления",
    width: "Ширина", height: "Высота", itemSpacing: "Интервал", text: "Текст", fontSize: "Размер шрифта", visible: "Видимость",
  }],
  "zh-CN": ["变量", "无", "变量不可用", {
    "fills/0/color": "填充", "strokes/0/color": "描边", opacity: "不透明度", cornerRadius: "圆角半径",
    width: "宽度", height: "高度", itemSpacing: "间距", text: "文本", fontSize: "字号", visible: "可见",
  }],
};

export const variableAliasLabels = {
  "en": ["Retarget alias", "Detach alias"],
  "ar": ["تغيير مرجع الاسم المستعار", "فصل الاسم المستعار"],
  "de": ["Aliasziel ändern", "Alias lösen"],
  "es": ["Cambiar destino del alias", "Desvincular alias"],
  "fr": ["Changer la cible de l’alias", "Détacher l’alias"],
  "it": ["Cambia destinazione alias", "Scollega alias"],
  "ja": ["エイリアスの参照先を変更", "エイリアスを解除"],
  "ko": ["별칭 대상 변경", "별칭 분리"],
  "pl": ["Zmień cel aliasu", "Odłącz alias"],
  "pt-BR": ["Alterar destino do alias", "Desvincular alias"],
  "ru": ["Изменить цель псевдонима", "Отсоединить псевдоним"],
  "zh-CN": ["更改别名目标", "解除别名"],
};

export const variableBrowserLabels = {
  "en": ["Find document variables", "Document variable", "Selected layer variables", "No matching variables", "Variable name", "Remove variable", "Description", "Hidden from publishing", "Files that use this one as a library do not see it."],
  "ar": ["البحث عن متغيرات المستند", "متغير المستند", "متغيرات الطبقة المحددة", "لا توجد متغيرات مطابقة", "اسم المتغير", "إزالة المتغير", "الوصف", "إخفاء من النشر", "لا تراه الملفات التي تستخدم هذا الملف كمكتبة."],
  "de": ["Dokumentvariablen suchen", "Dokumentvariable", "Variablen der ausgewählten Ebene", "Keine passenden Variablen", "Variablenname", "Variable entfernen", "Beschreibung", "Von Veröffentlichung ausblenden", "Dateien, die diese Datei als Bibliothek verwenden, sehen sie nicht."],
  "es": ["Buscar variables del documento", "Variable del documento", "Variables de la capa seleccionada", "No hay variables coincidentes", "Nombre de la variable", "Eliminar variable", "Descripción", "Ocultar al publicar", "Los archivos que usan este como biblioteca no la ven."],
  "fr": ["Rechercher des variables du document", "Variable du document", "Variables du calque sélectionné", "Aucune variable correspondante", "Nom de la variable", "Supprimer la variable", "Description", "Masquer de la publication", "Les fichiers qui utilisent celui-ci comme bibliothèque ne le voient pas."],
  "it": ["Cerca variabili del documento", "Variabile del documento", "Variabili del livello selezionato", "Nessuna variabile corrispondente", "Nome della variabile", "Rimuovi variabile", "Descrizione", "Nascondi dalla pubblicazione", "I file che usano questo come libreria non lo vedono."],
  "ja": ["ドキュメントの変数を検索", "ドキュメントの変数", "選択したレイヤーの変数", "一致する変数がありません", "変数名", "変数を削除", "説明", "公開から非表示", "これをライブラリとして使用するファイルには表示されません。"],
  "ko": ["문서 변수 찾기", "문서 변수", "선택한 레이어의 변수", "일치하는 변수가 없습니다", "변수 이름", "변수 제거", "설명", "게시에서 숨기기", "이 파일을 라이브러리로 사용하는 파일에는 표시되지 않습니다."],
  "pl": ["Znajdź zmienne dokumentu", "Zmienna dokumentu", "Zmienne wybranej warstwy", "Brak pasujących zmiennych", "Nazwa zmiennej", "Usuń zmienną", "Opis", "Ukryj przy publikowaniu", "Pliki używające tego pliku jako biblioteki jej nie widzą."],
  "pt-BR": ["Buscar variáveis do documento", "Variável do documento", "Variáveis da camada selecionada", "Nenhuma variável correspondente", "Nome da variável", "Remover variável", "Descrição", "Ocultar da publicação", "Arquivos que usam este como biblioteca não a veem."],
  "ru": ["Поиск переменных документа", "Переменная документа", "Переменные выбранного слоя", "Нет подходящих переменных", "Имя переменной", "Удалить переменную", "Описание", "Скрыть при публикации", "Файлы, использующие этот файл как библиотеку, её не видят."],
  "zh-CN": ["查找文档变量", "文档变量", "所选图层的变量", "没有匹配的变量", "变量名称", "移除变量", "描述", "发布时隐藏", "将此文件用作库的文件将看不到它。"],
};


const variableScopeKeys = ["title", "ALL_FILLS", "FRAME_FILL", "SHAPE_FILL", "TEXT_FILL", "STROKE", "EFFECT_COLOR",
  "CORNER_RADIUS", "WIDTH_HEIGHT", "GAP", "STROKE_FLOAT", "OPACITY", "EFFECT_FLOAT", "FONT_STYLE",
  "FONT_SIZE", "LINE_HEIGHT", "LETTER_SPACING", "PARAGRAPH_SPACING", "PARAGRAPH_INDENT", "TEXT_CONTENT", "FONT_FAMILY"];
const variableScopeMessages = {
  "en": ["Scopes", "All fills", "Frame fill", "Shape fill", "Text fill", "Stroke", "Effect color", "Corner radius", "Width and height", "Gap", "Stroke width", "Opacity", "Effect size", "Font weight", "Font size", "Line height", "Letter spacing", "Paragraph spacing", "Paragraph indent", "Text content", "Font family"],
  "ar": ["النطاقات", "جميع التعبئات", "تعبئة الإطار", "تعبئة الشكل", "تعبئة النص", "الحد", "لون التأثير", "نصف قطر الزاوية", "العرض والارتفاع", "المسافة", "عرض الحد", "الشفافية", "حجم التأثير", "سماكة الخط", "حجم الخط", "ارتفاع السطر", "تباعد الأحرف", "تباعد الفقرات", "مسافة بادئة للفقرة", "محتوى النص", "عائلة الخط"],
  "de": ["Geltungsbereiche", "Alle Füllungen", "Frame-Füllung", "Formfüllung", "Textfüllung", "Kontur", "Effektfarbe", "Eckenradius", "Breite und Höhe", "Abstand", "Konturbreite", "Deckkraft", "Effektgröße", "Schriftstärke", "Schriftgröße", "Zeilenhöhe", "Zeichenabstand", "Absatzabstand", "Absatzeinzug", "Textinhalt", "Schriftfamilie"],
  "es": ["Ámbitos", "Todos los rellenos", "Relleno del marco", "Relleno de la forma", "Relleno del texto", "Trazo", "Color del efecto", "Redondeado", "Anchura y altura", "Espaciado", "Grosor del trazo", "Opacidad", "Tamaño del efecto", "Peso de fuente", "Tamaño de fuente", "Altura de línea", "Espaciado entre letras", "Espaciado entre párrafos", "Sangría de párrafo", "Contenido del texto", "Familia tipográfica"],
  "fr": ["Portées", "Tous les remplissages", "Remplissage du cadre", "Remplissage de la forme", "Remplissage du texte", "Contour", "Couleur de l’effet", "Rayon d’angle", "Largeur et hauteur", "Espacement", "Épaisseur du contour", "Opacité", "Taille de l’effet", "Graisse", "Taille de police", "Hauteur de ligne", "Espacement des lettres", "Espacement des paragraphes", "Retrait de paragraphe", "Contenu du texte", "Famille de police"],
  "it": ["Ambiti", "Tutti i riempimenti", "Riempimento del frame", "Riempimento della forma", "Riempimento del testo", "Contorno", "Colore dell’effetto", "Raggio degli angoli", "Larghezza e altezza", "Spaziatura", "Spessore del contorno", "Opacità", "Dimensione dell’effetto", "Peso del carattere", "Dimensione del carattere", "Altezza riga", "Spaziatura lettere", "Spaziatura paragrafi", "Rientro del paragrafo", "Contenuto del testo", "Famiglia di caratteri"],
  "ja": ["スコープ", "すべての塗り", "フレームの塗り", "シェイプの塗り", "テキストの塗り", "線", "エフェクトの色", "角丸", "幅と高さ", "間隔", "線の太さ", "不透明度", "エフェクトのサイズ", "フォントの太さ", "フォントサイズ", "行の高さ", "文字間隔", "段落の間隔", "段落のインデント", "テキストの内容", "フォントファミリー"],
  "ko": ["범위", "모든 채우기", "프레임 채우기", "도형 채우기", "텍스트 채우기", "획", "효과 색상", "모서리 반경", "너비 및 높이", "간격", "획 두께", "불투명도", "효과 크기", "글꼴 굵기", "글꼴 크기", "줄 높이", "자간", "단락 간격", "단락 들여쓰기", "텍스트 내용", "글꼴 패밀리"],
  "pl": ["Zakresy", "Wszystkie wypełnienia", "Wypełnienie ramki", "Wypełnienie kształtu", "Wypełnienie tekstu", "Obrys", "Kolor efektu", "Promień narożnika", "Szerokość i wysokość", "Odstęp", "Grubość obrysu", "Krycie", "Rozmiar efektu", "Grubość czcionki", "Rozmiar czcionki", "Wysokość wiersza", "Odstępy między literami", "Odstęp między akapitami", "Wcięcie akapitu", "Treść tekstu", "Rodzina czcionek"],
  "pt-BR": ["Escopos", "Todos os preenchimentos", "Preenchimento de frame", "Preenchimento de forma", "Preenchimento de texto", "Traço", "Cor do efeito", "Raio dos cantos", "Largura e altura", "Espaçamento", "Espessura do traço", "Opacidade", "Tamanho do efeito", "Peso da fonte", "Tamanho da fonte", "Altura da linha", "Espaçamento entre letras", "Espaçamento entre parágrafos", "Recuo do parágrafo", "Conteúdo do texto", "Família da fonte"],
  "ru": ["Области применения", "Все заливки", "Заливка фрейма", "Заливка фигуры", "Заливка текста", "Обводка", "Цвет эффекта", "Радиус скругления", "Ширина и высота", "Отступ", "Толщина обводки", "Непрозрачность", "Размер эффекта", "Насыщенность шрифта", "Размер шрифта", "Высота строки", "Межбуквенный интервал", "Интервал между абзацами", "Отступ абзаца", "Содержимое текста", "Гарнитура шрифта"],
  "zh-CN": ["范围", "所有填充", "画框填充", "形状填充", "文本填充", "描边", "效果颜色", "圆角", "宽度和高度", "间距", "描边宽度", "不透明度", "效果大小", "字重", "字号", "行高", "字间距", "段落间距", "段落缩进", "文本内容", "字体"],
};

export function variableScopeLabels(language) {
  const messages = variableScopeMessages[language] ?? variableScopeMessages.en;
  return Object.fromEntries(variableScopeKeys.map((key, index) => [key, messages[index]]));
}

export const variableDuplicateLabels = {
  "en": ["Duplicate", "{name} copy"],
  "ar": ["تكرار", "نسخة من {name}"],
  "de": ["Duplizieren", "{name} Kopie"],
  "es": ["Duplicar", "{name} copia"],
  "fr": ["Dupliquer", "{name} copie"],
  "it": ["Duplica", "{name} copia"],
  "ja": ["複製", "{name} のコピー"],
  "ko": ["복제", "{name} 사본"],
  "pl": ["Duplikuj", "{name} kopia"],
  "pt-BR": ["Duplicar", "Cópia de {name}"],
  "ru": ["Дублировать", "{name} копия"],
  "zh-CN": ["复制", "{name} 副本"],
};

export const variableOrderLabels = {
  "en": ["Collection order", "Move up", "Move down"],
  "ar": ["ترتيب المجموعة", "نقل لأعلى", "نقل لأسفل"],
  "de": ["Sammlungsreihenfolge", "Nach oben", "Nach unten"],
  "es": ["Orden de la colección", "Subir", "Bajar"],
  "fr": ["Ordre de la collection", "Monter", "Descendre"],
  "it": ["Ordine della raccolta", "Sposta in alto", "Sposta in basso"],
  "ja": ["コレクションの順序", "上へ移動", "下へ移動"],
  "ko": ["컬렉션 순서", "위로 이동", "아래로 이동"],
  "pl": ["Kolejność kolekcji", "Przenieś w górę", "Przenieś w dół"],
  "pt-BR": ["Ordem da coleção", "Mover para cima", "Mover para baixo"],
  "ru": ["Порядок коллекции", "Переместить вверх", "Переместить вниз"],
  "zh-CN": ["集合顺序", "上移", "下移"],
};

export const variableGroupFilterLabels = {
  "en": ["Groups", "All"],
  "ar": ["المجموعات الفرعية", "الكل"],
  "de": ["Gruppen", "Alle"],
  "es": ["Grupos", "Todas"],
  "fr": ["Groupes", "Toutes"],
  "it": ["Gruppi", "Tutte"],
  "ja": ["グループ", "すべて"],
  "ko": ["그룹", "전체"],
  "pl": ["Grupy", "Wszystkie"],
  "pt-BR": ["Grupos", "Todas"],
  "ru": ["Группы", "Все"],
  "zh-CN": ["分组", "全部"],
};

export const variableTypeFilterLabels = {
  "en": ["Filter by type", "All types"],
  "ar": ["التصفية حسب النوع", "كل الأنواع"],
  "de": ["Nach Typ filtern", "Alle Typen"],
  "es": ["Filtrar por tipo", "Todos los tipos"],
  "fr": ["Filtrer par type", "Tous les types"],
  "it": ["Filtra per tipo", "Tutti i tipi"],
  "ja": ["種類で絞り込む", "すべての種類"],
  "ko": ["유형별 필터링", "모든 유형"],
  "pl": ["Filtruj według typu", "Wszystkie typy"],
  "pt-BR": ["Filtrar por tipo", "Todos os tipos"],
  "ru": ["Фильтр по типу", "Все типы"],
  "zh-CN": ["按类型筛选", "所有类型"],
};

export const variableGroupLabels = {
  "en": ["Move to group", "No group", "New group…", "Group name", "Move", "Include in group move"],
  "ar": ["نقل إلى مجموعة", "بلا مجموعة", "مجموعة جديدة…", "اسم المجموعة", "نقل", "تضمين في النقل إلى المجموعة"],
  "de": ["In Gruppe verschieben", "Keine Gruppe", "Neue Gruppe…", "Gruppenname", "Verschieben", "Beim Verschieben in die Gruppe einschließen"],
  "es": ["Mover al grupo", "Sin grupo", "Nuevo grupo…", "Nombre del grupo", "Mover", "Incluir al mover al grupo"],
  "fr": ["Déplacer vers le groupe", "Aucun groupe", "Nouveau groupe…", "Nom du groupe", "Déplacer", "Inclure dans le déplacement vers le groupe"],
  "it": ["Sposta nel gruppo", "Nessun gruppo", "Nuovo gruppo…", "Nome del gruppo", "Sposta", "Includi nello spostamento nel gruppo"],
  "ja": ["グループに移動", "グループなし", "新しいグループ…", "グループ名", "移動", "グループへの移動に含める"],
  "ko": ["그룹으로 이동", "그룹 없음", "새 그룹…", "그룹 이름", "이동", "그룹 이동에 포함"],
  "pl": ["Przenieś do grupy", "Bez grupy", "Nowa grupa…", "Nazwa grupy", "Przenieś", "Uwzględnij w przenoszeniu do grupy"],
  "pt-BR": ["Mover para o grupo", "Sem grupo", "Novo grupo…", "Nome do grupo", "Mover", "Incluir na movimentação para o grupo"],
  "ru": ["Переместить в группу", "Без группы", "Новая группа…", "Имя группы", "Переместить", "Включить в перемещение в группу"],
  "zh-CN": ["移至组", "无组", "新建组…", "组名", "移动", "纳入组移动"],
};

export const variableFormulaLabels = {
  "en": ["Formula", "Edit formula", "The formula could not be applied."],
  "ar": ["الصيغة", "تحرير الصيغة", "تعذر تطبيق الصيغة."],
  "de": ["Formel", "Formel bearbeiten", "Die Formel konnte nicht angewendet werden."],
  "es": ["Fórmula", "Editar fórmula", "No se pudo aplicar la fórmula."],
  "fr": ["Formule", "Modifier la formule", "Impossible d’appliquer la formule."],
  "it": ["Formula", "Modifica formula", "Impossibile applicare la formula."],
  "ja": ["数式", "数式を編集", "数式を適用できませんでした。"],
  "ko": ["수식", "수식 편집", "수식을 적용할 수 없습니다."],
  "pl": ["Formuła", "Edytuj formułę", "Nie można zastosować formuły."],
  "pt-BR": ["Fórmula", "Editar fórmula", "Não foi possível aplicar a fórmula."],
  "ru": ["Формула", "Изменить формулу", "Не удалось применить формулу."],
  "zh-CN": ["公式", "编辑公式", "无法应用公式。"],
};

export const styleBindingLabels = {
  "en": ["Style variables", "Font style"],
  "ar": ["متغيرات النمط", "نمط الخط"],
  "de": ["Stilvariablen", "Schriftschnitt"],
  "es": ["Variables del estilo", "Estilo de fuente"],
  "fr": ["Variables du style", "Style de police"],
  "it": ["Variabili dello stile", "Stile del carattere"],
  "ja": ["スタイルの変数", "フォントスタイル"],
  "ko": ["스타일 변수", "글꼴 스타일"],
  "pl": ["Zmienne stylu", "Styl czcionki"],
  "pt-BR": ["Variáveis do estilo", "Estilo da fonte"],
  "ru": ["Переменные стиля", "Начертание шрифта"],
  "zh-CN": ["样式变量", "字体样式"],
};

export const sharedStyleLabels = {
  "en": ["Shared styles", "Unavailable style", "Style name", "Create style", "Update style", "Rename style", "Remove style from file", "Fill", "Stroke", "Text", "Effect", "Grid"],
  "ar": ["الأنماط المشتركة", "نمط غير متاح", "اسم النمط", "إنشاء نمط", "تحديث النمط", "إعادة تسمية النمط", "إزالة النمط من الملف", "تعبئة", "حد", "نص", "تأثير", "شبكة"],
  "de": ["Gemeinsame Stile", "Stil nicht verfügbar", "Stilname", "Stil erstellen", "Stil aktualisieren", "Stil umbenennen", "Stil aus Datei entfernen", "Füllung", "Kontur", "Text", "Effekt", "Raster"],
  "es": ["Estilos compartidos", "Estilo no disponible", "Nombre del estilo", "Crear estilo", "Actualizar estilo", "Renombrar estilo", "Eliminar estilo del archivo", "Relleno", "Trazo", "Texto", "Efecto", "Cuadrícula"],
  "fr": ["Styles partagés", "Style indisponible", "Nom du style", "Créer un style", "Mettre à jour le style", "Renommer le style", "Supprimer le style du fichier", "Remplissage", "Contour", "Texte", "Effet", "Grille"],
  "it": ["Stili condivisi", "Stile non disponibile", "Nome dello stile", "Crea stile", "Aggiorna stile", "Rinomina stile", "Rimuovi stile dal file", "Riempimento", "Traccia", "Testo", "Effetto", "Griglia"],
  "ja": ["共有スタイル", "利用できないスタイル", "スタイル名", "スタイルを作成", "スタイルを更新", "スタイル名を変更", "ファイルからスタイルを削除", "塗り", "線", "テキスト", "効果", "グリッド"],
  "ko": ["공유 스타일", "사용할 수 없는 스타일", "스타일 이름", "스타일 만들기", "스타일 업데이트", "스타일 이름 바꾸기", "파일에서 스타일 삭제", "채우기", "선", "텍스트", "효과", "그리드"],
  "pl": ["Style współdzielone", "Niedostępny styl", "Nazwa stylu", "Utwórz styl", "Zaktualizuj styl", "Zmień nazwę stylu", "Usuń styl z pliku", "Wypełnienie", "Obrys", "Tekst", "Efekt", "Siatka"],
  "pt-BR": ["Estilos compartilhados", "Estilo indisponível", "Nome do estilo", "Criar estilo", "Atualizar estilo", "Renomear estilo", "Remover estilo do arquivo", "Preenchimento", "Traçado", "Texto", "Efeito", "Grade"],
  "ru": ["Общие стили", "Недоступный стиль", "Название стиля", "Создать стиль", "Обновить стиль", "Переименовать стиль", "Удалить стиль из файла", "Заливка", "Обводка", "Текст", "Эффект", "Сетка"],
  "zh-CN": ["共享样式", "样式不可用", "样式名称", "创建样式", "更新样式", "重命名样式", "从文件中移除样式", "填充", "描边", "文本", "效果", "网格"],
};

export const flexAlignmentLabels = {
  "en": ["Alignment", "Auto", "Align top", "Align center vertically", "Align bottom", "Align left", "Align center horizontally", "Align right"],
  "ar": ["المحاذاة", "تلقائي", "محاذاة للأعلى", "توسيط عمودي", "محاذاة للأسفل", "محاذاة لليسار", "توسيط أفقي", "محاذاة لليمين"],
  "de": ["Ausrichtung", "Automatisch", "Oben ausrichten", "Vertikal zentrieren", "Unten ausrichten", "Links ausrichten", "Horizontal zentrieren", "Rechts ausrichten"],
  "es": ["Alineación", "Auto", "Alinear arriba", "Centrar verticalmente", "Alinear abajo", "Alinear a la izquierda", "Centrar horizontalmente", "Alinear a la derecha"],
  "fr": ["Alignement", "Auto", "Aligner en haut", "Centrer verticalement", "Aligner en bas", "Aligner à gauche", "Centrer horizontalement", "Aligner à droite"],
  "it": ["Allineamento", "Auto", "Allinea in alto", "Centra verticalmente", "Allinea in basso", "Allinea a sinistra", "Centra orizzontalmente", "Allinea a destra"],
  "ja": ["整列", "自動", "上揃え", "垂直方向の中央揃え", "下揃え", "左揃え", "水平方向の中央揃え", "右揃え"],
  "ko": ["정렬", "자동", "위쪽 정렬", "세로 가운데 정렬", "아래쪽 정렬", "왼쪽 정렬", "가로 가운데 정렬", "오른쪽 정렬"],
  "pl": ["Wyrównanie", "Auto", "Wyrównaj do góry", "Wyśrodkuj pionowo", "Wyrównaj do dołu", "Wyrównaj do lewej", "Wyśrodkuj poziomo", "Wyrównaj do prawej"],
  "pt-BR": ["Alinhamento", "Automático", "Alinhar ao topo", "Centralizar verticalmente", "Alinhar à base", "Alinhar à esquerda", "Centralizar horizontalmente", "Alinhar à direita"],
  "ru": ["Выравнивание", "Авто", "Выровнять по верхнему краю", "Выровнять по центру по вертикали", "Выровнять по нижнему краю", "Выровнять по левому краю", "Выровнять по центру по горизонтали", "Выровнять по правому краю"],
  "zh-CN": ["对齐", "自动", "顶部对齐", "垂直居中", "底部对齐", "左对齐", "水平居中", "右对齐"],
};

export const layoutModeLabels = {
  "en": ["Flow", "Freeform", "Vertical layout", "Horizontal layout", "Grid layout"],
  "ar": ["التدفق", "حر", "تخطيط عمودي", "تخطيط أفقي", "تخطيط شبكي"],
  "de": ["Fluss", "Freiform", "Vertikales Layout", "Horizontales Layout", "Rasterlayout"],
  "es": ["Flujo", "Forma libre", "Diseño vertical", "Diseño horizontal", "Diseño de cuadrícula"],
  "fr": ["Flux", "Forme libre", "Disposition verticale", "Disposition horizontale", "Disposition en grille"],
  "it": ["Flusso", "Forma libera", "Layout verticale", "Layout orizzontale", "Layout a griglia"],
  "ja": ["フロー", "フリーフォーム", "縦方向レイアウト", "横方向レイアウト", "グリッドレイアウト"],
  "ko": ["흐름", "자유 배치", "세로 레이아웃", "가로 레이아웃", "그리드 레이아웃"],
  "pl": ["Przepływ", "Swobodny", "Układ pionowy", "Układ poziomy", "Układ siatki"],
  "pt-BR": ["Fluxo", "Livre", "Layout vertical", "Layout horizontal", "Layout em grade"],
  "ru": ["Поток", "Свободная", "Вертикальная раскладка", "Горизонтальная раскладка", "Сетка"],
  "zh-CN": ["流向", "自由布局", "垂直布局", "水平布局", "网格布局"],
};

export const layoutWrapLabels = {
  "en": "Wrap layout",
  "ar": "تخطيط ملتف",
  "de": "Layout umbrechen",
  "es": "Ajustar diseño",
  "fr": "Retour à la ligne",
  "it": "Layout a capo",
  "ja": "折り返しレイアウト",
  "ko": "줄바꿈 레이아웃",
  "pl": "Zawijanie układu",
  "pt-BR": "Layout com quebra",
  "ru": "Перенос элементов",
  "zh-CN": "自动换行",
};

export const minWidthLabels = {
  "en": ["Min W", "Add min width", "Remove min width"],
  "ar": ["أدنى ع", "إضافة حد أدنى للعرض", "إزالة الحد الأدنى للعرض"],
  "de": ["Min B", "Mindestbreite hinzufuegen", "Mindestbreite entfernen"],
  "es": ["Min A", "Agregar ancho min", "Eliminar ancho min"],
  "fr": ["Min L", "Ajouter largeur min", "Supprimer largeur min"],
  "it": ["Min L", "Aggiungi larghezza min", "Rimuovi larghezza min"],
  "ja": ["最小幅", "最小幅を追加", "最小幅を削除"],
  "ko": ["최소 W", "최소 너비 추가", "최소 너비 제거"],
  "pl": ["Min Sz", "Dodaj min. szerokosc", "Usun min. szerokosc"],
  "pt-BR": ["Larg. mín.", "Adicionar largura mínima", "Remover largura mínima"],
  "ru": ["Мин Ш", "Добавить мин. ширину", "Убрать мин. ширину"],
  "zh-CN": ["最小宽", "添加最小宽度", "移除最小宽度"],
};

export const maxWidthLabels = {
  "en": ["Max W", "Add max width", "Remove max width"],
  "ar": ["أقصى ع", "إضافة حد أقصى للعرض", "إزالة الحد الأقصى للعرض"],
  "de": ["Max B", "Maximalbreite hinzufuegen", "Maximalbreite entfernen"],
  "es": ["Max A", "Agregar ancho max", "Eliminar ancho max"],
  "fr": ["Max L", "Ajouter largeur max", "Supprimer largeur max"],
  "it": ["Max L", "Aggiungi larghezza max", "Rimuovi larghezza max"],
  "ja": ["最大幅", "最大幅を追加", "最大幅を削除"],
  "ko": ["최대 W", "최대 너비 추가", "최대 너비 제거"],
  "pl": ["Maks Sz", "Dodaj maks. szerokosc", "Usun maks. szerokosc"],
  "pt-BR": ["Larg. máx.", "Adicionar largura máxima", "Remover largura máxima"],
  "ru": ["Макс Ш", "Добавить макс. ширину", "Убрать макс. ширину"],
  "zh-CN": ["最大宽", "添加最大宽度", "移除最大宽度"],
};

export const minHeightLabels = {
  "en": ["Min H", "Add min height", "Remove min height"],
  "ar": ["أدنى ا", "إضافة حد أدنى للارتفاع", "إزالة الحد الأدنى للارتفاع"],
  "de": ["Min H", "Mindesthoehe hinzufuegen", "Mindesthoehe entfernen"],
  "es": ["Min Al", "Agregar alto min", "Eliminar alto min"],
  "fr": ["Min H", "Ajouter hauteur min", "Supprimer hauteur min"],
  "it": ["Min A", "Aggiungi altezza min", "Rimuovi altezza min"],
  "ja": ["最小高", "最小高さを追加", "最小高さを削除"],
  "ko": ["최소 H", "최소 높이 추가", "최소 높이 제거"],
  "pl": ["Min W", "Dodaj min. wysokosc", "Usun min. wysokosc"],
  "pt-BR": ["Alt. mín.", "Adicionar altura mínima", "Remover altura mínima"],
  "ru": ["Мин В", "Добавить мин. высоту", "Убрать мин. высоту"],
  "zh-CN": ["最小高", "添加最小高度", "移除最小高度"],
};

export const maxHeightLabels = {
  "en": ["Max H", "Add max height", "Remove max height"],
  "ar": ["أقصى ا", "إضافة حد أقصى للارتفاع", "إزالة الحد الأقصى للارتفاع"],
  "de": ["Max H", "Maximalhoehe hinzufuegen", "Maximalhoehe entfernen"],
  "es": ["Max Al", "Agregar alto max", "Eliminar alto max"],
  "fr": ["Max H", "Ajouter hauteur max", "Supprimer hauteur max"],
  "it": ["Max A", "Aggiungi altezza max", "Rimuovi altezza max"],
  "ja": ["最大高", "最大高さを追加", "最大高さを削除"],
  "ko": ["최대 H", "최대 높이 추가", "최대 높이 제거"],
  "pl": ["Maks W", "Dodaj maks. wysokosc", "Usun maks. wysokosc"],
  "pt-BR": ["Alt. máx.", "Adicionar altura máxima", "Remover altura máxima"],
  "ru": ["Макс В", "Добавить макс. высоту", "Убрать макс. высоту"],
  "zh-CN": ["最大高", "添加最大高度", "移除最大高度"],
};

export const currentSizeLabels = {
  "en": ["Set to current width", "Set to current height"],
  "ar": ["تعيين إلى العرض الحالي", "تعيين إلى الارتفاع الحالي"],
  "de": ["Auf aktuelle Breite setzen", "Auf aktuelle Hoehe setzen"],
  "es": ["Establecer ancho actual", "Establecer alto actual"],
  "fr": ["Largeur actuelle", "Hauteur actuelle"],
  "it": ["Imposta larghezza attuale", "Imposta altezza attuale"],
  "ja": ["現在の幅に設定", "現在の高さに設定"],
  "ko": ["현재 너비로 설정", "현재 높이로 설정"],
  "pl": ["Ustaw biezaca szerokosc", "Ustaw biezaca wysokosc"],
  "pt-BR": ["Definir como a largura atual", "Definir como a altura atual"],
  "ru": ["Установить текущую ширину", "Установить текущую высоту"],
  "zh-CN": ["设为当前宽度", "设为当前高度"],
};

export const sizingLabels = {
  "en": ["Width", "Height", "Fixed", "Hug", "Relative", "Fill"],
  "ar": ["العرض", "الارتفاع", "ثابت", "احتواء", "نسبي", "ملء"],
  "de": ["Breite", "Höhe", "Fest", "An Inhalt anpassen", "Relativ", "Füllen"],
  "es": ["Anchura", "Altura", "Fijo", "Ajustar al contenido", "Relativo", "Rellenar"],
  "fr": ["Largeur", "Hauteur", "Fixe", "Ajuster au contenu", "Relatif", "Remplir"],
  "it": ["Larghezza", "Altezza", "Fisso", "Adatta al contenuto", "Relativo", "Riempi"],
  "ja": ["幅", "高さ", "固定", "コンテンツに合わせる", "相対", "コンテナを満たす"],
  "ko": ["너비", "높이", "고정", "맞춤", "상대", "채우기"],
  "pl": ["Szerokość", "Wysokość", "Stały", "Dopasuj do zawartości", "Względny", "Wypełnij"],
  "pt-BR": ["Largura", "Altura", "Fixo", "Ajustar", "Relativo", "Preencher"],
  "ru": ["Ширина", "Высота", "Фиксированный", "По содержимому", "Относительный", "Заполнить"],
  "zh-CN": ["宽度", "高度", "固定", "适应内容", "相对", "填充"],
};

export const gridTrackLabels = {
  "en": ["Columns", "Rows", "Add column", "Add row", "Remove column", "Remove row", "Fill (fr)", "Fixed (px)", "Auto"],
  "ar": ["الأعمدة", "الصفوف", "إضافة عمود", "إضافة صف", "إزالة العمود", "إزالة الصف", "ملء (fr)", "ثابت (px)", "تلقائي"],
  "de": ["Spalten", "Zeilen", "Spalte hinzufügen", "Zeile hinzufügen", "Spalte entfernen", "Zeile entfernen", "Füllen (fr)", "Fest (px)", "Automatisch"],
  "es": ["Columnas", "Filas", "Añadir columna", "Añadir fila", "Quitar columna", "Quitar fila", "Rellenar (fr)", "Fijo (px)", "Auto"],
  "fr": ["Colonnes", "Lignes", "Ajouter une colonne", "Ajouter une ligne", "Supprimer la colonne", "Supprimer la ligne", "Remplir (fr)", "Fixe (px)", "Auto"],
  "it": ["Colonne", "Righe", "Aggiungi colonna", "Aggiungi riga", "Rimuovi colonna", "Rimuovi riga", "Riempi (fr)", "Fisso (px)", "Auto"],
  "ja": ["列", "行", "列を追加", "行を追加", "列を削除", "行を削除", "満たす (fr)", "固定 (px)", "自動"],
  "ko": ["열", "행", "열 추가", "행 추가", "열 제거", "행 제거", "채우기 (fr)", "고정 (px)", "자동"],
  "pl": ["Kolumny", "Wiersze", "Dodaj kolumnę", "Dodaj wiersz", "Usuń kolumnę", "Usuń wiersz", "Wypełnij (fr)", "Stały (px)", "Auto"],
  "pt-BR": ["Colunas", "Linhas", "Adicionar coluna", "Adicionar linha", "Remover coluna", "Remover linha", "Preencher (fr)", "Fixo (px)", "Automático"],
  "ru": ["Столбцы", "Строки", "Добавить столбец", "Добавить строку", "Удалить столбец", "Удалить строку", "Заполнить (fr)", "Фиксированный (px)", "Авто"],
  "zh-CN": ["列", "行", "添加列", "添加行", "移除列", "移除行", "填充 (fr)", "固定 (px)", "自动"],
};

export const paddingLabels = {
  "en": { paddingTop: "Top padding", paddingRight: "Right padding", paddingBottom: "Bottom padding", paddingLeft: "Left padding",
    paddingHorizontal: "Horizontal padding", paddingVertical: "Vertical padding", individualPadding: "Individual padding" },
  "ar": { paddingTop: "الحشوة العلوية", paddingRight: "الحشوة اليمنى", paddingBottom: "الحشوة السفلية", paddingLeft: "الحشوة اليسرى",
    paddingHorizontal: "الحشوة الأفقية", paddingVertical: "الحشوة العمودية", individualPadding: "حشوة منفصلة" },
  "de": { paddingTop: "Innenabstand oben", paddingRight: "Innenabstand rechts", paddingBottom: "Innenabstand unten", paddingLeft: "Innenabstand links",
    paddingHorizontal: "Horizontaler Innenabstand", paddingVertical: "Vertikaler Innenabstand", individualPadding: "Individueller Innenabstand" },
  "es": { paddingTop: "Relleno superior", paddingRight: "Relleno derecho", paddingBottom: "Relleno inferior", paddingLeft: "Relleno izquierdo",
    paddingHorizontal: "Relleno horizontal", paddingVertical: "Relleno vertical", individualPadding: "Relleno individual" },
  "fr": { paddingTop: "Marge intérieure en haut", paddingRight: "Marge intérieure à droite", paddingBottom: "Marge intérieure en bas", paddingLeft: "Marge intérieure à gauche",
    paddingHorizontal: "Marge intérieure horizontale", paddingVertical: "Marge intérieure verticale", individualPadding: "Marges intérieures individuelles" },
  "it": { paddingTop: "Spaziatura interna superiore", paddingRight: "Spaziatura interna destra", paddingBottom: "Spaziatura interna inferiore", paddingLeft: "Spaziatura interna sinistra",
    paddingHorizontal: "Spaziatura interna orizzontale", paddingVertical: "Spaziatura interna verticale", individualPadding: "Spaziatura interna individuale" },
  "ja": { paddingTop: "上パディング", paddingRight: "右パディング", paddingBottom: "下パディング", paddingLeft: "左パディング",
    paddingHorizontal: "水平パディング", paddingVertical: "垂直パディング", individualPadding: "個別のパディング" },
  "ko": { paddingTop: "위쪽 패딩", paddingRight: "오른쪽 패딩", paddingBottom: "아래쪽 패딩", paddingLeft: "왼쪽 패딩",
    paddingHorizontal: "가로 패딩", paddingVertical: "세로 패딩", individualPadding: "개별 패딩" },
  "pl": { paddingTop: "Dopełnienie górne", paddingRight: "Dopełnienie prawe", paddingBottom: "Dopełnienie dolne", paddingLeft: "Dopełnienie lewe",
    paddingHorizontal: "Dopełnienie poziome", paddingVertical: "Dopełnienie pionowe", individualPadding: "Indywidualne dopełnienie" },
  "pt-BR": { paddingTop: "Espaçamento interno superior", paddingRight: "Espaçamento interno direito", paddingBottom: "Espaçamento interno inferior", paddingLeft: "Espaçamento interno esquerdo",
    paddingHorizontal: "Espaçamento interno horizontal", paddingVertical: "Espaçamento interno vertical", individualPadding: "Espaçamento interno individual" },
  "ru": { paddingTop: "Отступ сверху", paddingRight: "Отступ справа", paddingBottom: "Отступ снизу", paddingLeft: "Отступ слева",
    paddingHorizontal: "Отступ по горизонтали", paddingVertical: "Отступ по вертикали", individualPadding: "Отступы по сторонам" },
  "zh-CN": { paddingTop: "上内边距", paddingRight: "右内边距", paddingBottom: "下内边距", paddingLeft: "左内边距",
    paddingHorizontal: "水平内边距", paddingVertical: "垂直内边距", individualPadding: "独立内边距" },
};

// The Mac port saves a separate FIG and refuses to overwrite an existing file.
const savePanelText = {
  en: [" copy", "Choose a new filename. Existing files cannot be replaced."],
  ar: [" نسخة", "اختر اسمًا جديدًا للملف. لا يمكن استبدال الملفات الموجودة."],
  de: [" Kopie", "Wähle einen neuen Dateinamen. Vorhandene Dateien können nicht ersetzt werden."],
  es: [" copia", "Elige un nombre de archivo nuevo. No se pueden reemplazar los archivos existentes."],
  fr: [" copie", "Choisissez un nouveau nom de fichier. Les fichiers existants ne peuvent pas être remplacés."],
  it: [" copia", "Scegli un nuovo nome per il file. I file esistenti non possono essere sostituiti."],
  ja: ["のコピー", "新しいファイル名を指定してください。既存のファイルは上書きできません。"],
  ko: [" 사본", "새 파일 이름을 선택하세요. 기존 파일을 덮어쓸 수 없습니다."],
  pl: [" kopia", "Wybierz nową nazwę pliku. Nie można zastąpić istniejących plików."],
  "pt-BR": [" cópia", "Escolha um novo nome de arquivo. Não é possível substituir arquivos existentes."],
  ru: [" копия", "Выберите новое имя файла. Существующие файлы нельзя заменить."],
  "zh-CN": [" 副本", "请选择新的文件名。不能覆盖已有文件。"],
};

export function savePanelLabels(code) {
  const [suffix, message] = savePanelText[code];
  return { prompt: fileLabels[code].split("|")[7], suffix, message };
}

// Local messages for pending document operations and Mac save validation.
export const operationLabels = {
  en: { working: "Working…", suffix: "Choose a filename ending in .fig.", page: "This page has unsupported layers." },
  ar: { working: "جارٍ العمل…", suffix: "اختر اسم ملف ينتهي بالامتداد ⁦.fig⁩.", page: "تحتوي هذه الصفحة على طبقات غير مدعومة." },
  de: { working: "Wird verarbeitet…", suffix: "Wähle einen Dateinamen mit der Endung .fig.", page: "Diese Seite enthält nicht unterstützte Ebenen." },
  es: { working: "Procesando…", suffix: "Elige un nombre de archivo que termine en .fig.", page: "Esta página contiene capas no compatibles." },
  fr: { working: "Traitement en cours…", suffix: "Choisissez un nom de fichier se terminant par .fig.", page: "Cette page contient des calques non pris en charge." },
  it: { working: "Elaborazione in corso…", suffix: "Scegli un nome di file che termini con .fig.", page: "Questa pagina contiene livelli non supportati." },
  ja: { working: "処理中…", suffix: "末尾が .fig のファイル名を指定してください。", page: "このページには未対応のレイヤーがあります。" },
  ko: { working: "처리 중…", suffix: ".fig로 끝나는 파일 이름을 선택하세요.", page: "이 페이지에 지원되지 않는 레이어가 있습니다." },
  pl: { working: "Przetwarzanie…", suffix: "Wybierz nazwę pliku z rozszerzeniem .fig.", page: "Ta strona zawiera nieobsługiwane warstwy." },
  "pt-BR": { working: "Processando…", suffix: "Escolha um nome de arquivo que termine em .fig.", page: "Esta página contém camadas incompatíveis." },
  ru: { working: "Обработка…", suffix: "Выберите имя файла с расширением .fig.", page: "На этой странице есть неподдерживаемые слои." },
  "zh-CN": { working: "处理中…", suffix: "请选择以 .fig 结尾的文件名。", page: "此页面含有不支持的图层。" },
};

// Local editor status. Both hosts use the selected language for integer formatting.
const revisionLabels = {
  en: ["Revision", { one: "node", other: "nodes" }],
  ar: ["المراجعة", { other: "عدد العقد" }],
  de: ["Revision", { other: "Knoten" }],
  es: ["Revisión", { one: "nodo", other: "nodos" }],
  fr: ["Révision", { one: "nœud", other: "nœuds" }],
  it: ["Revisione", { one: "nodo", other: "nodi" }],
  ja: ["リビジョン", { other: "ノード" }],
  ko: ["버전", { other: "노드" }],
  pl: ["Wersja", { one: "węzeł", few: "węzły", other: "węzłów" }],
  "pt-BR": ["Revisão", { one: "nó", other: "nós" }],
  ru: ["Версия", { one: "узел", few: "узла", other: "узлов" }],
  "zh-CN": ["版本", { other: "个节点" }],
};

export const underlineLengthLabels = {
  "en": ["Thickness", "Thickness mode", "Offset", "Offset mode", "Auto", "Fixed"],
  "ar": ["السماكة", "وضع السماكة", "الإزاحة", "وضع الإزاحة", "تلقائي", "ثابت"],
  "de": ["Stärke", "Stärkemodus", "Abstand", "Abstandsmodus", "Automatisch", "Fest"],
  "es": ["Grosor", "Modo de grosor", "Desplazamiento", "Modo de desplazamiento", "Auto", "Fijo"],
  "fr": ["Épaisseur", "Mode d’épaisseur", "Décalage", "Mode de décalage", "Auto", "Fixe"],
  "it": ["Spessore", "Modalità spessore", "Distanza", "Modalità distanza", "Auto", "Fisso"],
  "ja": ["太さ", "太さのモード", "オフセット", "オフセットのモード", "自動", "固定"],
  "ko": ["두께", "두께 모드", "오프셋", "오프셋 모드", "자동", "고정"],
  "pl": ["Grubość", "Tryb grubości", "Przesunięcie", "Tryb przesunięcia", "Auto", "Stały"],
  "pt-BR": ["Espessura", "Modo de espessura", "Deslocamento", "Modo de deslocamento", "Automático", "Fixo"],
  "ru": ["Толщина", "Режим толщины", "Смещение", "Режим смещения", "Авто", "Фиксированный"],
  "zh-CN": ["粗细", "粗细模式", "偏移", "偏移模式", "自动", "固定"],
};

export const underlineLabels = {
  "en": ["Underline style", "Solid", "Dotted", "Wavy", "Skip ink"],
  "ar": ["نمط التسطير", "متصل", "منقط", "متموج", "تجنب الأجزاء النازلة"],
  "de": ["Unterstreichungsstil", "Durchgezogen", "Gepunktet", "Gewellt", "Unterlängen aussparen"],
  "es": ["Estilo de subrayado", "Continuo", "Punteado", "Ondulado", "Omitir trazos"],
  "fr": ["Style du soulignement", "Plein", "Pointillé", "Ondulé", "Éviter les jambages"],
  "it": ["Stile della sottolineatura", "Continuo", "Punteggiato", "Ondulato", "Salta discendenti"],
  "ja": ["下線のスタイル", "実線", "点線", "波線", "ディセンダーを避ける"],
  "ko": ["밑줄 스타일", "실선", "점선", "물결선", "글자 겹침 피하기"],
  "pl": ["Styl podkreślenia", "Ciągłe", "Kropkowane", "Faliste", "Pomijaj wydłużenia"],
  "pt-BR": ["Estilo do sublinhado", "Contínuo", "Pontilhado", "Ondulado", "Pular descendentes"],
  "ru": ["Стиль подчёркивания", "Сплошное", "Точечное", "Волнистое", "Обходить выносные элементы"],
  "zh-CN": ["下划线样式", "实线", "点线", "波浪线", "避开下伸部分"],
};

export const pickerLabels = {
  "en": ["Edit color", "Red", "Green", "Blue", "Alpha", "Hue", "Saturation", "Brightness", "Lightness", "H hue · S saturation · L lightness", "H hue · S saturation · B brightness", "Pick a color from the canvas"],
  "ar": ["تعديل اللون", "أحمر", "أخضر", "أزرق", "ألفا", "تدرّج اللون", "التشبّع", "السطوع", "الإضاءة", "H تدرّج اللون · S التشبّع · L الإضاءة", "H تدرّج اللون · S التشبّع · B السطوع", "اختيار لون من لوحة الرسم"],
  "de": ["Farbe bearbeiten", "Rot", "Grün", "Blau", "Alpha", "Farbton", "Sättigung", "Helligkeit", "Helligkeit", "H Farbton · S Sättigung · L Helligkeit", "H Farbton · S Sättigung · B Helligkeit", "Farbe von der Arbeitsfläche aufnehmen"],
  "es": ["Editar color", "Rojo", "Verde", "Azul", "Alfa", "Tono", "Saturación", "Brillo", "Luminosidad", "H tono · S saturación · L luminosidad", "H tono · S saturación · B brillo", "Tomar un color del lienzo"],
  "fr": ["Modifier la couleur", "Rouge", "Vert", "Bleu", "Alpha", "Teinte", "Saturation", "Luminosité", "Clarté", "H teinte · S saturation · L luminosité", "H teinte · S saturation · B luminosité", "Prélever une couleur sur le canevas"],
  "it": ["Modifica colore", "Rosso", "Verde", "Blu", "Alfa", "Tonalità", "Saturazione", "Luminosità", "Chiarezza", "H tonalità · S saturazione · L luminosità", "H tonalità · S saturazione · B luminosità", "Preleva un colore dalla tela"],
  "ja": ["色を編集", "赤", "緑", "青", "アルファ", "色相", "彩度", "明度", "明度", "H 色相 · S 彩度 · L 輝度", "H 色相 · S 彩度 · B 明度", "キャンバスから色を取得"],
  "ko": ["색상 편집", "빨강", "초록", "파랑", "알파", "색조", "채도", "밝기", "명도", "H 색조 · S 채도 · L 명도", "H 색조 · S 채도 · B 밝기", "캔버스에서 색상 추출"],
  "pl": ["Edytuj kolor", "Czerwony", "Zielony", "Niebieski", "Alfa", "Odcień", "Nasycenie", "Jasność", "Jasność", "H odcień · S nasycenie · L jasność", "H odcień · S nasycenie · B jasność", "Pobierz kolor z kanwy"],
  "pt-BR": ["Editar cor", "Vermelho", "Verde", "Azul", "Alfa", "Matiz", "Saturação", "Brilho", "Luminosidade", "H matiz · S saturação · L luminosidade", "H matiz · S saturação · B brilho", "Capturar uma cor da tela"],
  "ru": ["Изменить цвет", "Красный", "Зелёный", "Синий", "Альфа", "Тон", "Насыщенность", "Яркость", "Светлота", "H тон · S насыщенность · L светлота", "H тон · S насыщенность · B яркость", "Взять цвет с холста"],
  "zh-CN": ["编辑颜色", "红色", "绿色", "蓝色", "透明度", "色相", "饱和度", "亮度", "明度", "H 色相 · S 饱和度 · L 亮度", "H 色相 · S 饱和度 · B 明度", "从画布拾取颜色"],
};

export const decorationColorLabels = {
  "en": ["Decoration color", "Text color", "Add decoration color", "Remove decoration color"],
  "ar": ["لون الزخرفة", "لون النص", "إضافة لون للزخرفة", "إزالة لون الزخرفة"],
  "de": ["Linienfarbe", "Textfarbe", "Linienfarbe hinzufügen", "Linienfarbe entfernen"],
  "es": ["Color de la decoración", "Color del texto", "Añadir color de la decoración", "Quitar color de la decoración"],
  "fr": ["Couleur de la décoration", "Couleur du texte", "Ajouter une couleur de décoration", "Retirer la couleur de décoration"],
  "it": ["Colore della decorazione", "Colore del testo", "Aggiungi colore della decorazione", "Rimuovi colore della decorazione"],
  "ja": ["装飾の色", "テキストの色", "装飾の色を追加", "装飾の色を削除"],
  "ko": ["장식 색상", "텍스트 색상", "장식 색상 추가", "장식 색상 제거"],
  "pl": ["Kolor dekoracji", "Kolor tekstu", "Dodaj kolor dekoracji", "Usuń kolor dekoracji"],
  "pt-BR": ["Cor da decoração", "Cor do texto", "Adicionar cor da decoração", "Remover cor da decoração"],
  "ru": ["Цвет оформления", "Цвет текста", "Добавить цвет оформления", "Убрать цвет оформления"],
  "zh-CN": ["装饰颜色", "文本颜色", "添加装饰颜色", "移除装饰颜色"],
};

export const faceLabels = {
  "en": ["Bold", "Italic"],
  "ar": ["غامق", "مائل"],
  "de": ["Fett", "Kursiv"],
  "es": ["Negrita", "Cursiva"],
  "fr": ["Gras", "Italique"],
  "it": ["Grassetto", "Corsivo"],
  "ja": ["太字", "斜体"],
  "ko": ["굵게", "기울임꼴"],
  "pl": ["Pogrubienie", "Kursywa"],
  "pt-BR": ["Negrito", "Itálico"],
  "ru": ["Жирный", "Курсив"],
  "zh-CN": ["加粗", "斜体"],
};

export const decorationLabels = {
  "en": ["Underline", "Strikethrough"],
  "ar": ["تسطير", "يتوسطه خط"],
  "de": ["Unterstrichen", "Durchstreichen"],
  "es": ["Subrayado", "Tachado"],
  "fr": ["Souligné", "Barré"],
  "it": ["Sottolineato", "Barrato"],
  "ja": ["下線", "打ち消し線"],
  "ko": ["밑줄", "취소선"],
  "pl": ["Podkreślenie", "Przekreślenie"],
  "pt-BR": ["Sublinhado", "Tachado"],
  "ru": ["Подчёркнутый", "Зачёркивание"],
  "zh-CN": ["下划线", "删除线"],
};

export const detailLabels = {
  "en": {"letterCase":"Letter case","numbers":"Numbers","letterforms":"Letterforms","other":"Other features","CASE":"Case-sensitive forms","CPSP":"Capital spacing","FRAC":"Fractions","ZERO":"Slashed zero","DLIG":"Rare ligatures","ORDN":"Ordinals","SALT":"Stylistic alternates","SWSH":"Swashes","TITL":"Titling alternates","HLIG":"Historical ligatures","SINF":"Scientific inferiors"},
  "ar": {"letterCase":"حالة الأحرف","numbers":"الأرقام","letterforms":"أشكال الأحرف","other":"ميزات أخرى","CASE":"أشكال حساسة للأحرف الكبيرة","CPSP":"تباعد الأحرف الكبيرة","FRAC":"الكسور","ZERO":"صفر مشطوب","DLIG":"أربطة نادرة","ORDN":"الأعداد الترتيبية","SALT":"بدائل أسلوبية","SWSH":"زخارف","TITL":"بدائل العناوين","HLIG":"أربطة تاريخية","SINF":"منخفضات علمية"},
  "de": {"letterCase":"Groß- und Kleinschreibung","numbers":"Ziffern","letterforms":"Buchstabenformen","other":"Andere Funktionen","CASE":"Großbuchstabenformen","CPSP":"Großbuchstabenabstand","FRAC":"Brüche","ZERO":"Null mit Schrägstrich","DLIG":"Seltene Ligaturen","ORDN":"Ordinalzeichen","SALT":"Stilistische Alternativen","SWSH":"Zierbuchstaben","TITL":"Titelalternativen","HLIG":"Historische Ligaturen","SINF":"Wissenschaftliche Indizes"},
  "es": {"letterCase":"Mayúsculas y minúsculas","numbers":"Números","letterforms":"Formas de letra","other":"Otras funciones","CASE":"Formas sensibles a mayúsculas","CPSP":"Espaciado de mayúsculas","FRAC":"Fracciones","ZERO":"Cero con barra","DLIG":"Ligaduras poco comunes","ORDN":"Ordinales","SALT":"Alternativas estilísticas","SWSH":"Ornamentales","TITL":"Alternativas para títulos","HLIG":"Ligaduras históricas","SINF":"Subíndices científicos"},
  "fr": {"letterCase":"Casse","numbers":"Chiffres","letterforms":"Formes des lettres","other":"Autres fonctionnalités","CASE":"Formes sensibles à la casse","CPSP":"Espacement des capitales","FRAC":"Fractions","ZERO":"Zéro barré","DLIG":"Ligatures rares","ORDN":"Ordinaux","SALT":"Variantes stylistiques","SWSH":"Lettres ornées","TITL":"Variantes de titrage","HLIG":"Ligatures historiques","SINF":"Indices scientifiques"},
  "it": {"letterCase":"Maiuscole e minuscole","numbers":"Numeri","letterforms":"Forme delle lettere","other":"Altre funzioni","CASE":"Forme sensibili alle maiuscole","CPSP":"Spaziatura maiuscole","FRAC":"Frazioni","ZERO":"Zero barrato","DLIG":"Legature rare","ORDN":"Ordinali","SALT":"Alternative stilistiche","SWSH":"Lettere ornate","TITL":"Alternative per titoli","HLIG":"Legature storiche","SINF":"Pedici scientifici"},
  "ja": {"letterCase":"大文字と小文字","numbers":"数字","letterforms":"字形","other":"その他の機能","CASE":"大文字用の字形","CPSP":"大文字の字間","FRAC":"分数","ZERO":"スラッシュ付きゼロ","DLIG":"まれな合字","ORDN":"序数","SALT":"スタイルの異体字","SWSH":"スワッシュ","TITL":"タイトル用異体字","HLIG":"歴史的合字","SINF":"科学用下付き"},
  "ko": {"letterCase":"대소문자","numbers":"숫자","letterforms":"자형","other":"기타 기능","CASE":"대소문자 구분 형태","CPSP":"대문자 간격","FRAC":"분수","ZERO":"사선 0","DLIG":"희귀 합자","ORDN":"서수","SALT":"스타일 대체 문자","SWSH":"스와시","TITL":"제목용 대체 문자","HLIG":"역사적 합자","SINF":"과학용 아래 첨자"},
  "pl": {"letterCase":"Wielkość liter","numbers":"Cyfry","letterforms":"Kształty liter","other":"Inne funkcje","CASE":"Formy dla wersalików","CPSP":"Odstępy wersalików","FRAC":"Ułamki","ZERO":"Przekreślone zero","DLIG":"Rzadkie ligatury","ORDN":"Liczebniki porządkowe","SALT":"Alternatywy stylistyczne","SWSH":"Ozdobniki","TITL":"Alternatywy tytułowe","HLIG":"Ligatury historyczne","SINF":"Indeksy naukowe"},
  "pt-BR": {"letterCase":"Maiúsculas e minúsculas","numbers":"Números","letterforms":"Formas das letras","other":"Outros recursos","CASE":"Formas sensíveis a maiúsculas","CPSP":"Espaçamento de maiúsculas","FRAC":"Frações","ZERO":"Zero cortado","DLIG":"Ligaduras raras","ORDN":"Ordinais","SALT":"Alternativas estilísticas","SWSH":"Floreios","TITL":"Alternativas para títulos","HLIG":"Ligaduras históricas","SINF":"Subscritos científicos"},
  "ru": {"letterCase":"Регистр","numbers":"Цифры","letterforms":"Формы букв","other":"Другие возможности","CASE":"Формы для прописных","CPSP":"Разрядка прописных","FRAC":"Дроби","ZERO":"Перечёркнутый ноль","DLIG":"Редкие лигатуры","ORDN":"Порядковые знаки","SALT":"Стилистические альтернативы","SWSH":"Росчерки","TITL":"Альтернативы для заголовков","HLIG":"Исторические лигатуры","SINF":"Научные нижние индексы"},
  "zh-CN": {"letterCase":"大小写","numbers":"数字","letterforms":"字形","other":"其他功能","CASE":"大写敏感字形","CPSP":"大写字母间距","FRAC":"分数","ZERO":"带斜线的零","DLIG":"罕用连字","ORDN":"序数","SALT":"风格替代字","SWSH":"花饰字","TITL":"标题替代字","HLIG":"历史连字","SINF":"科学下标"},
};

export const setLabels = {
  "en": ["More features","Stylistic sets","Stylistic set {number}","Character variants","Character variant {number}"],
  "ar": ["ميزات أخرى","مجموعات أسلوبية","مجموعة أسلوبية {number}","أشكال بديلة للأحرف","شكل بديل للحرف {number}"],
  "de": ["Weitere Funktionen","Stilsätze","Stilsatz {number}","Zeichenvarianten","Zeichenvariante {number}"],
  "es": ["Más funciones","Conjuntos estilísticos","Conjunto estilístico {number}","Variantes de carácter","Variante de carácter {number}"],
  "fr": ["Plus de fonctionnalités","Jeux stylistiques","Jeu stylistique {number}","Variantes de caractères","Variante de caractère {number}"],
  "it": ["Altre funzioni","Set stilistici","Set stilistico {number}","Varianti di carattere","Variante di carattere {number}"],
  "ja": ["その他の機能","スタイルセット","スタイルセット {number}","字形バリアント","字形バリアント {number}"],
  "ko": ["추가 기능","스타일 세트","스타일 세트 {number}","문자 배리언트","문자 배리언트 {number}"],
  "pl": ["Więcej funkcji","Zestawy stylistyczne","Zestaw stylistyczny {number}","Warianty znaków","Wariant znaku {number}"],
  "pt-BR": ["Mais recursos","Conjuntos estilísticos","Conjunto estilístico {number}","Variantes de caractere","Variante de caractere {number}"],
  "ru": ["Ещё возможности","Стилистические наборы","Стилистический набор {number}","Варианты знаков","Вариант знака {number}"],
  "zh-CN": ["更多功能","风格集","风格集 {number}","字符变体","字符变体 {number}"],
};

export const figureLabels = {
  "en": {"numberStyle":"Number style","numberPosition":"Position","DEFAULT":"Font default","PNUM_LNUM":"Proportional lining","TNUM_LNUM":"Tabular lining","PNUM_ONUM":"Proportional old-style","TNUM_ONUM":"Tabular old-style","NORMAL":"Normal","SUPS":"Superscript","SUBS":"Subscript"},
  "ar": {"numberStyle":"نمط الأرقام","numberPosition":"الموضع","DEFAULT":"الافتراضي للخط","PNUM_LNUM":"أرقام متناسبة على السطر","TNUM_LNUM":"أرقام جدولية على السطر","PNUM_ONUM":"أرقام متناسبة قديمة الطراز","TNUM_ONUM":"أرقام جدولية قديمة الطراز","NORMAL":"عادي","SUPS":"مرتفع","SUBS":"منخفض"},
  "de": {"numberStyle":"Ziffernstil","numberPosition":"Position","DEFAULT":"Schriftstandard","PNUM_LNUM":"Proportionale Versalziffern","TNUM_LNUM":"Tabellarische Versalziffern","PNUM_ONUM":"Proportionale Mediävalziffern","TNUM_ONUM":"Tabellarische Mediävalziffern","NORMAL":"Normal","SUPS":"Hochgestellt","SUBS":"Tiefgestellt"},
  "es": {"numberStyle":"Estilo de números","numberPosition":"Posición","DEFAULT":"Predeterminado de la fuente","PNUM_LNUM":"Alineados proporcionales","TNUM_LNUM":"Alineados tabulares","PNUM_ONUM":"Elzevirianos proporcionales","TNUM_ONUM":"Elzevirianos tabulares","NORMAL":"Normal","SUPS":"Superíndice","SUBS":"Subíndice"},
  "fr": {"numberStyle":"Style des chiffres","numberPosition":"Position","DEFAULT":"Par défaut de la police","PNUM_LNUM":"Chiffres alignés proportionnels","TNUM_LNUM":"Chiffres alignés tabulaires","PNUM_ONUM":"Chiffres elzéviriens proportionnels","TNUM_ONUM":"Chiffres elzéviriens tabulaires","NORMAL":"Normale","SUPS":"Exposant","SUBS":"Indice"},
  "it": {"numberStyle":"Stile dei numeri","numberPosition":"Posizione","DEFAULT":"Predefinito del font","PNUM_LNUM":"Allineati proporzionali","TNUM_LNUM":"Allineati tabulari","PNUM_ONUM":"Elzeviriani proporzionali","TNUM_ONUM":"Elzeviriani tabulari","NORMAL":"Normale","SUPS":"Apice","SUBS":"Pedice"},
  "ja": {"numberStyle":"数字のスタイル","numberPosition":"位置","DEFAULT":"フォントの既定","PNUM_LNUM":"プロポーショナルライニング数字","TNUM_LNUM":"等幅ライニング数字","PNUM_ONUM":"プロポーショナルオールドスタイル数字","TNUM_ONUM":"等幅オールドスタイル数字","NORMAL":"標準","SUPS":"上付き","SUBS":"下付き"},
  "ko": {"numberStyle":"숫자 스타일","numberPosition":"위치","DEFAULT":"글꼴 기본값","PNUM_LNUM":"비례 라이닝 숫자","TNUM_LNUM":"고정폭 라이닝 숫자","PNUM_ONUM":"비례 올드스타일 숫자","TNUM_ONUM":"고정폭 올드스타일 숫자","NORMAL":"표준","SUPS":"위 첨자","SUBS":"아래 첨자"},
  "pl": {"numberStyle":"Styl cyfr","numberPosition":"Położenie","DEFAULT":"Domyślny kroju","PNUM_LNUM":"Wersalikowe proporcjonalne","TNUM_LNUM":"Wersalikowe tabelaryczne","PNUM_ONUM":"Nautyczne proporcjonalne","TNUM_ONUM":"Nautyczne tabelaryczne","NORMAL":"Normalne","SUPS":"Indeks górny","SUBS":"Indeks dolny"},
  "pt-BR": {"numberStyle":"Estilo dos números","numberPosition":"Posição","DEFAULT":"Padrão da fonte","PNUM_LNUM":"Alinhados proporcionais","TNUM_LNUM":"Alinhados tabulares","PNUM_ONUM":"Elzevirianos proporcionais","TNUM_ONUM":"Elzevirianos tabulares","NORMAL":"Normal","SUPS":"Sobrescrito","SUBS":"Subscrito"},
  "ru": {"numberStyle":"Стиль цифр","numberPosition":"Положение","DEFAULT":"Как в шрифте","PNUM_LNUM":"Пропорциональные прописные","TNUM_LNUM":"Моноширинные прописные","PNUM_ONUM":"Пропорциональные строчные","TNUM_ONUM":"Моноширинные строчные","NORMAL":"Обычное","SUPS":"Надстрочное","SUBS":"Подстрочное"},
  "zh-CN": {"numberStyle":"数字样式","numberPosition":"位置","DEFAULT":"字体默认","PNUM_LNUM":"比例等高数字","TNUM_LNUM":"等宽等高数字","PNUM_ONUM":"比例旧式数字","TNUM_ONUM":"等宽旧式数字","NORMAL":"正常","SUPS":"上标","SUBS":"下标"},
};

export const openTypeLabels = {
  "en": "Font features",
  "ar": "ميزات الخط",
  "de": "Schrifteigenschaften",
  "es": "Funciones de fuente",
  "fr": "Propriétés de police",
  "it": "Funzioni del font",
  "ja": "フォント機能",
  "ko": "글꼴 기능",
  "pl": "Funkcje czcionki",
  "pt-BR": "Recursos da fonte",
  "ru": "Свойства шрифта",
  "zh-CN": "字体功能",
};

export const featureLabels = {
  "en": ["Standard ligatures", "Contextual alternates", "Kerning"],
  "ar": ["الحروف المركّبة القياسية", "البدائل السياقية", "تقنين المسافات"],
  "de": ["Standardligaturen", "Kontextvarianten", "Kerning"],
  "es": ["Ligaduras estándar", "Alternativas contextuales", "Kerning"],
  "fr": ["Ligatures standard", "Variantes contextuelles", "Crénage"],
  "it": ["Legature standard", "Alternative contestuali", "Crenatura"],
  "ja": ["標準合字", "文脈依存字形", "カーニング"],
  "ko": ["표준 합자", "문맥 대체 문자", "커닝"],
  "pl": ["Ligatury standardowe", "Alternatywy kontekstowe", "Kerning"],
  "pt-BR": ["Ligaduras padrão", "Alternativas contextuais", "Kerning"],
  "ru": ["Стандартные лигатуры", "Контекстные варианты", "Кернинг"],
  "zh-CN": ["标准连字", "上下文替代字形", "字距调整"],
};

export const fontFamilyLabels = {
  "en": "Font family",
  "ar": "عائلة الخط",
  "de": "Schriftfamilie",
  "es": "Familia tipográfica",
  "fr": "Famille de police",
  "it": "Famiglia di caratteri",
  "ja": "フォントファミリー",
  "ko": "글꼴 패밀리",
  "pl": "Rodzina czcionek",
  "pt-BR": "Família da fonte",
  "ru": "Гарнитура шрифта",
  "zh-CN": "字体"
};

export const fontWeightLabels = {
  "en": "Font weight",
  "ar": "سماكة الخط",
  "de": "Schriftstärke",
  "es": "Peso de fuente",
  "fr": "Graisse",
  "it": "Peso del carattere",
  "ja": "フォントの太さ",
  "ko": "글꼴 굵기",
  "pl": "Grubość czcionki",
  "pt-BR": "Peso da fonte",
  "ru": "Насыщенность шрифта",
  "zh-CN": "字重",
};

export const axisLabels = {
  "en": {"wght":"Weight","wdth":"Width","slnt":"Slant","ital":"Italic","opsz":"Optical size","FILL":"Fill","GRAD":"Grade","mode":"Optical size mode"},
  "ar": {"wght":"السماكة","wdth":"العرض","slnt":"الإمالة","ital":"مائل","opsz":"الحجم البصري","FILL":"التعبئة","GRAD":"الدرجة","mode":"وضع الحجم البصري"},
  "de": {"wght":"Stärke","wdth":"Breite","slnt":"Neigung","ital":"Kursiv","opsz":"Optische Größe","FILL":"Füllung","GRAD":"Grad","mode":"Modus der optischen Größe"},
  "es": {"wght":"Peso","wdth":"Anchura","slnt":"Inclinación","ital":"Cursiva","opsz":"Tamaño óptico","FILL":"Relleno","GRAD":"Grado","mode":"Modo del tamaño óptico"},
  "fr": {"wght":"Graisse","wdth":"Largeur","slnt":"Inclinaison","ital":"Italique","opsz":"Taille optique","FILL":"Remplissage","GRAD":"Grade","mode":"Mode de taille optique"},
  "it": {"wght":"Peso","wdth":"Larghezza","slnt":"Inclinazione","ital":"Corsivo","opsz":"Dimensione ottica","FILL":"Riempimento","GRAD":"Grado","mode":"Modalità della dimensione ottica"},
  "ja": {"wght":"太さ","wdth":"字幅","slnt":"傾斜","ital":"イタリック","opsz":"オプティカルサイズ","FILL":"塗り","GRAD":"グレード","mode":"オプティカルサイズのモード"},
  "ko": {"wght":"굵기","wdth":"너비","slnt":"기울기","ital":"이탤릭","opsz":"옵티컬 크기","FILL":"채우기","GRAD":"그레이드","mode":"옵티컬 크기 모드"},
  "pl": {"wght":"Grubość","wdth":"Szerokość","slnt":"Pochylenie","ital":"Kursywa","opsz":"Rozmiar optyczny","FILL":"Wypełnienie","GRAD":"Stopień","mode":"Tryb rozmiaru optycznego"},
  "pt-BR": {"wght":"Peso","wdth":"Largura","slnt":"Inclinação","ital":"Itálico","opsz":"Tamanho óptico","FILL":"Preenchimento","GRAD":"Grau","mode":"Modo de tamanho óptico"},
  "ru": {"wght":"Насыщенность","wdth":"Ширина","slnt":"Наклон","ital":"Курсив","opsz":"Оптический размер","FILL":"Заливка","GRAD":"Градация","mode":"Режим оптического размера"},
  "zh-CN": {"wght":"字重","wdth":"字宽","slnt":"倾斜","ital":"斜体","opsz":"光学尺寸","FILL":"填充","GRAD":"等级","mode":"光学尺寸模式"},
};

export const textLengthLabels = {
  "en": ["Line height","Letter spacing","Auto","Line height mode","Fixed"],
  "ar": ["ارتفاع السطر","تباعد الأحرف","تلقائي","وضع ارتفاع السطر","ثابت"],
  "de": ["Zeilenhöhe","Zeichenabstand","Automatisch","Zeilenhöhenmodus","Fest"],
  "es": ["Altura de línea","Espaciado entre letras","Auto","Modo de altura de línea","Fijo"],
  "fr": ["Hauteur de ligne","Espacement des lettres","Auto","Mode de hauteur de ligne","Fixe"],
  "it": ["Altezza riga","Spaziatura lettere","Auto","Modalità altezza riga","Fisso"],
  "ja": ["行の高さ","文字間隔","自動","行の高さモード","固定"],
  "ko": ["줄 높이","자간","자동","줄 높이 모드","고정"],
  "pl": ["Wysokość wiersza","Odstępy między literami","Auto","Tryb wysokości wiersza","Stały"],
  "pt-BR": ["Altura da linha","Espaçamento entre letras","Automático","Modo da altura da linha","Fixo"],
  "ru": ["Высота строки","Межбуквенный интервал","Авто","Режим межстрочного интервала","Фиксированный"],
  "zh-CN": ["行高","字间距","自动","行高模式","固定"],
};

export const sizeLabels = {
  "en": "Font size",
  "ar": "حجم الخط",
  "de": "Schriftgröße",
  "es": "Tamaño de fuente",
  "fr": "Taille de police",
  "it": "Dimensione del carattere",
  "ja": "フォントサイズ",
  "ko": "글꼴 크기",
  "pl": "Rozmiar czcionki",
  "pt-BR": "Tamanho da fonte",
  "ru": "Размер шрифта",
  "zh-CN": "字号",
};

export const spacingLabels = {
  "en": ["List spacing", "Paragraph spacing", "Paragraph indent", "Mixed"],
  "ar": ["تباعد القائمة", "تباعد الفقرات", "مسافة بادئة للفقرة", "مختلط"],
  "de": ["Listenabstand", "Absatzabstand", "Absatzeinzug", "Gemischt"],
  "es": ["Espaciado de lista", "Espaciado de párrafo", "Sangría de párrafo", "Mixto"],
  "fr": ["Espacement de liste", "Espacement des paragraphes", "Retrait de paragraphe", "Mixte"],
  "it": ["Spaziatura elenco", "Spaziatura paragrafo", "Rientro paragrafo", "Misto"],
  "ja": ["リストの間隔", "段落の間隔", "段落のインデント", "複数選択"],
  "ko": ["목록 간격", "단락 간격", "단락 들여쓰기", "혼합"],
  "pl": ["Odstęp listy", "Odstęp akapitu", "Wcięcie akapitu", "Mieszane"],
  "pt-BR": ["Espaçamento da lista", "Espaçamento entre parágrafos", "Recuo do parágrafo", "Misto"],
  "ru": ["Интервал списка", "Интервал между абзацами", "Отступ абзаца", "Смешанное"],
  "zh-CN": ["列表间距", "段落间距", "段落缩进", "混合"],
};

export const listLabels = {
  "en": ["List style", "No list", "Bulleted list", "Numbered list", "Checklist", "Hanging lists"],
  "ar": ["نمط القائمة", "بلا قائمة", "قائمة نقطية", "قائمة مرقّمة", "قائمة مهام", "قوائم معلّقة"],
  "de": ["Listenstil", "Keine Liste", "Aufzählung", "Nummerierte Liste", "Checkliste", "Hängende Listen"],
  "es": ["Estilo de lista", "Sin lista", "Lista con viñetas", "Lista numerada", "Lista de verificación", "Listas colgantes"],
  "fr": ["Style de liste", "Aucune liste", "Liste à puces", "Liste numérotée", "Liste de cases à cocher", "Listes en retrait négatif"],
  "it": ["Stile elenco", "Nessun elenco", "Elenco puntato", "Elenco numerato", "Elenco di controllo", "Elenchi sporgenti"],
  "ja": ["リストスタイル", "リストなし", "箇条書きリスト", "番号付きリスト", "チェックリスト", "ぶら下げリスト"],
  "ko": ["목록 스타일", "목록 없음", "글머리 기호 목록", "번호 매기기 목록", "체크리스트", "내어쓰기 목록"],
  "pl": ["Styl listy", "Bez listy", "Lista punktowana", "Lista numerowana", "Lista kontrolna", "Wiszące listy"],
  "pt-BR": ["Estilo da lista", "Sem lista", "Lista com marcadores", "Lista numerada", "Lista de verificação", "Listas suspensas"],
  "ru": ["Стиль списка", "Без списка", "Маркированный список", "Нумерованный список", "Чек-лист", "Висячие списки"],
  "zh-CN": ["列表样式", "无列表", "项目符号列表", "编号列表", "核对清单", "悬挂列表"],
};

export const resizeLabels = {
  "en": ["Resizing", "Auto width", "Auto height", "Fixed size"],
  "ar": ["تغيير الحجم", "عرض تلقائي", "ارتفاع تلقائي", "حجم ثابت"],
  "de": ["Größenänderung", "Automatische Breite", "Automatische Höhe", "Fest"],
  "es": ["Redimensionado", "Anchura automática", "Altura automática", "Fijo"],
  "fr": ["Redimensionnement", "Largeur automatique", "Hauteur automatique", "Fixe"],
  "it": ["Ridimensionamento", "Larghezza automatica", "Altezza automatica", "Fisso"],
  "ja": ["サイズ変更", "幅を自動調整", "高さを自動調整", "固定"],
  "ko": ["크기 조정", "자동 너비", "자동 높이", "고정 크기"],
  "pl": ["Zmiana rozmiaru", "Automatyczna szerokość", "Automatyczna wysokość", "Stały"],
  "pt-BR": ["Redimensionamento", "Largura automática", "Altura automática", "Tamanho fixo"],
  "ru": ["Изменение размера", "Автоматическая ширина", "Автоматическая высота", "Фиксированный"],
  "zh-CN": ["调整大小", "自动宽度", "自动高度", "固定"],
};

export const truncationLabels = {
  "en": ["Truncation", "Disabled", "Ending ellipsis", "Maximum lines"],
  "ar": ["الاقتطاع", "معطّل", "علامة حذف في النهاية", "الحد الأقصى للأسطر"],
  "de": ["Kürzung", "Deaktiviert", "Auslassung am Ende", "Maximale Zeilen"],
  "es": ["Truncamiento", "Desactivado", "Puntos suspensivos finales", "Líneas máximas"],
  "fr": ["Troncature", "Désactivée", "Points de suspension finaux", "Lignes maximales"],
  "it": ["Troncamento", "Disattivato", "Puntini finali", "Righe massime"],
  "ja": ["切り詰め", "無効", "末尾を省略", "最大行数"],
  "ko": ["말줄임", "사용 안 함", "끝부분 말줄임표", "최대 줄 수"],
  "pl": ["Skracanie", "Wyłączone", "Wielokropek na końcu", "Maksymalna liczba wierszy"],
  "pt-BR": ["Truncamento", "Desativado", "Reticências no final", "Máximo de linhas"],
  "ru": ["Обрезка", "Отключена", "Многоточие в конце", "Максимум строк"],
  "zh-CN": ["截断", "禁用", "末尾省略号", "最大行数"],
};

export const textBoxLabels = {
  "en": ["Direction", "Auto", "Vertical trim", "Standard", "Cap height to baseline"],
  "ar": ["الاتجاه", "تلقائي", "القص العمودي", "قياسي", "من ارتفاع الأحرف الكبيرة إلى خط الأساس"],
  "de": ["Richtung", "Automatisch", "Vertikaler Zuschnitt", "Standard", "Versalhöhe bis Grundlinie"],
  "es": ["Dirección", "Auto", "Recorte vertical", "Estándar", "Altura de mayúsculas a línea base"],
  "fr": ["Direction", "Auto", "Rognage vertical", "Standard", "Hauteur des capitales à la ligne de base"],
  "it": ["Direzione", "Auto", "Ritaglio verticale", "Standard", "Altezza maiuscole fino alla linea di base"],
  "ja": ["方向", "自動", "垂直トリミング", "標準", "キャップハイトからベースラインまで"],
  "ko": ["방향", "자동", "세로 트리밍", "표준", "대문자 높이에서 기준선까지"],
  "pl": ["Kierunek", "Auto", "Przycięcie pionowe", "Standardowe", "Wysokość wersalików do linii bazowej"],
  "pt-BR": ["Direção", "Automático", "Recorte vertical", "Padrão", "Altura das maiúsculas até a linha de base"],
  "ru": ["Направление", "Авто", "Вертикальная обрезка", "Стандартная", "От высоты прописных до базовой линии"],
  "zh-CN": ["方向", "自动", "垂直裁剪", "标准", "从大写字母高度到基线"],
};

export const alignmentLabels = {
  "en": ["Text alignment", "Vertical text alignment", "Align left", "Align center horizontally", "Align right", "Align top", "Align center vertically", "Align bottom"],
  "ar": ["محاذاة النص", "المحاذاة العمودية للنص", "محاذاة لليسار", "توسيط أفقي", "محاذاة لليمين", "محاذاة للأعلى", "توسيط عمودي", "محاذاة للأسفل"],
  "de": ["Textausrichtung", "Vertikale Textausrichtung", "Links ausrichten", "Horizontal zentrieren", "Rechts ausrichten", "Oben ausrichten", "Vertikal zentrieren", "Unten ausrichten"],
  "es": ["Alineación del texto", "Alineación vertical del texto", "Alinear a la izquierda", "Centrar horizontalmente", "Alinear a la derecha", "Alinear arriba", "Centrar verticalmente", "Alinear abajo"],
  "fr": ["Alignement du texte", "Alignement vertical du texte", "Aligner à gauche", "Centrer horizontalement", "Aligner à droite", "Aligner en haut", "Centrer verticalement", "Aligner en bas"],
  "it": ["Allineamento testo", "Allineamento verticale del testo", "Allinea a sinistra", "Centra orizzontalmente", "Allinea a destra", "Allinea in alto", "Centra verticalmente", "Allinea in basso"],
  "ja": ["テキストの配置", "テキストの垂直配置", "左揃え", "水平方向の中央揃え", "右揃え", "上揃え", "垂直方向の中央揃え", "下揃え"],
  "ko": ["텍스트 정렬", "세로 텍스트 정렬", "왼쪽 정렬", "가로 가운데 정렬", "오른쪽 정렬", "위쪽 정렬", "세로 가운데 정렬", "아래쪽 정렬"],
  "pl": ["Wyrównanie tekstu", "Pionowe wyrównanie tekstu", "Wyrównaj do lewej", "Wyśrodkuj poziomo", "Wyrównaj do prawej", "Wyrównaj do góry", "Wyśrodkuj pionowo", "Wyrównaj do dołu"],
  "pt-BR": ["Alinhamento do texto", "Alinhamento vertical do texto", "Alinhar à esquerda", "Centralizar horizontalmente", "Alinhar à direita", "Alinhar ao topo", "Centralizar verticalmente", "Alinhar à base"],
  "ru": ["Выравнивание текста", "Вертикальное выравнивание текста", "Выровнять по левому краю", "Выровнять по центру по горизонтали", "Выровнять по правому краю", "Выровнять по верхнему краю", "Выровнять по центру по вертикали", "Выровнять по нижнему краю"],
  "zh-CN": ["文本对齐", "文本垂直对齐", "左对齐", "水平居中", "右对齐", "顶部对齐", "垂直居中", "底部对齐"],
};

export const textCaseLabels = {
  "en": ["Text case", "Original", "Uppercase", "Lowercase", "Title case", "Small caps", "Forced small caps"],
  "ar": ["حالة الأحرف", "الأصلية", "أحرف كبيرة", "أحرف صغيرة", "أحرف أولى كبيرة", "أحرف كبيرة صغيرة", "أحرف كبيرة صغيرة إجبارية"],
  "de": ["Groß-/Kleinschreibung", "Original", "Großbuchstaben", "Kleinbuchstaben", "Titelschreibweise", "Kapitälchen", "Erzwungene Kapitälchen"],
  "es": ["Mayúsculas y minúsculas", "Original", "Mayúsculas", "Minúsculas", "Tipo título", "Versalitas", "Versalitas forzadas"],
  "fr": ["Casse du texte", "Originale", "Majuscules", "Minuscules", "Casse de titre", "Petites capitales", "Petites capitales forcées"],
  "it": ["Maiuscole/minuscole", "Originale", "Maiuscolo", "Minuscolo", "Iniziali maiuscole", "Maiuscoletto", "Maiuscoletto forzato"],
  "ja": ["大文字・小文字", "元のまま", "大文字", "小文字", "タイトルケース", "スモールキャップス", "強制スモールキャップス"],
  "ko": ["대소문자", "원본", "대문자", "소문자", "첫 글자 대문자", "작은 대문자", "강제 작은 대문자"],
  "pl": ["Wielkość liter", "Oryginalna", "Wielkie litery", "Małe litery", "Jak w tytule", "Kapitaliki", "Wymuszone kapitaliki"],
  "pt-BR": ["Maiúsculas e minúsculas", "Original", "Maiúsculas", "Minúsculas", "Título", "Versaletes", "Versaletes forçados"],
  "ru": ["Регистр текста", "Исходный", "Верхний регистр", "Нижний регистр", "Как в заголовке", "Капитель", "Принудительная капитель"],
  "zh-CN": ["文本大小写", "原始", "大写", "小写", "标题式大小写", "小型大写字母", "强制小型大写字母"],
};

export const textLinkLabels = {
  "en": ["Link", "Paste a link", "Remove link"],
  "ar": ["رابط", "الصق رابطًا", "إزالة الرابط"],
  "de": ["Link", "Link einfügen", "Link entfernen"],
  "es": ["Enlace", "Pega un enlace", "Quitar enlace"],
  "fr": ["Lien", "Coller un lien", "Retirer le lien"],
  "it": ["Collegamento", "Incolla un collegamento", "Rimuovi collegamento"],
  "ja": ["リンク", "リンクを貼り付け", "リンクを削除"],
  "ko": ["링크", "링크 붙여넣기", "링크 제거"],
  "pl": ["Odnośnik", "Wklej odnośnik", "Usuń odnośnik"],
  "pt-BR": ["Link", "Cole um link", "Remover link"],
  "ru": ["Ссылка", "Вставьте ссылку", "Убрать ссылку"],
  "zh-CN": ["链接", "粘贴链接", "移除链接"],
};

export function editorFormatter(code) {
  const [label, forms] = revisionLabels[code];
  const numbers = new Intl.NumberFormat(code);
  const plurals = new Intl.PluralRules(code);
  return (revision, nodes) => {
    const count = numbers.format(nodes);
    const unit = forms[plurals.select(nodes)] ?? forms.other;
    const detail = code === "ar" || code === "ko" ? unit + " " + count :
      code === "zh-CN" ? count + unit : count + " " + unit;
    return label + " " + numbers.format(revision) + " · " + detail;
  };
}

// Local browser document failures. Keep diagnostics separate from translated guidance.
export const documentErrors = {
  "en": {
    "write": "Save failed. Retry Save Copy.",
    "read": "Cannot read copy.",
    "storage": "Browser storage unavailable.",
    "recent": "Cannot update recent files.",
    "refresh": "Copy saved, but the list could not refresh.",
    "open": "Could not open FIG.",
    "unsupported": "Unsupported file. Choose a .fig, .jam, or .deck document."
  },
  "ar": {
    "write": "تعذّر الحفظ. أعد محاولة حفظ نسخة.",
    "read": "تعذّرت قراءة النسخة.",
    "storage": "مساحة تخزين المتصفح غير متاحة.",
    "recent": "تعذّر تحديث الملفات الأخيرة.",
    "refresh": "حُفظت النسخة، لكن تعذّر تحديث القائمة.",
    "open": "تعذّر فتح ملف FIG.",
    "unsupported": "نوع الملف غير مدعوم. اختر مستندًا بامتداد ⁦.fig⁩ أو ⁦.jam⁩ أو ⁦.deck⁩."
  },
  "de": {
    "write": "Speichern fehlgeschlagen. Versuche erneut, eine Kopie zu speichern.",
    "read": "Kopie kann nicht gelesen werden.",
    "storage": "Browserspeicher nicht verfügbar.",
    "recent": "Zuletzt verwendete Dateien können nicht aktualisiert werden.",
    "refresh": "Kopie gespeichert, aber die Liste konnte nicht aktualisiert werden.",
    "open": "FIG-Datei konnte nicht geöffnet werden.",
    "unsupported": "Dateityp nicht unterstützt. Wähle eine Datei mit der Endung .fig, .jam oder .deck."
  },
  "es": {
    "write": "No se pudo guardar. Intenta guardar una copia de nuevo.",
    "read": "No se pudo leer la copia.",
    "storage": "El almacenamiento del navegador no está disponible.",
    "recent": "No se pudieron actualizar los archivos recientes.",
    "refresh": "Se guardó la copia, pero no se pudo actualizar la lista.",
    "open": "No se pudo abrir el archivo FIG.",
    "unsupported": "Archivo no compatible. Elige un documento .fig, .jam o .deck."
  },
  "fr": {
    "write": "Échec de l’enregistrement. Réessayez d’enregistrer une copie.",
    "read": "Impossible de lire la copie.",
    "storage": "Stockage du navigateur indisponible.",
    "recent": "Impossible de mettre à jour les fichiers récents.",
    "refresh": "Copie enregistrée, mais la liste n’a pas pu être actualisée.",
    "open": "Impossible d’ouvrir le fichier FIG.",
    "unsupported": "Format non pris en charge. Choisissez un document .fig, .jam ou .deck."
  },
  "it": {
    "write": "Salvataggio non riuscito. Riprova a salvare una copia.",
    "read": "Impossibile leggere la copia.",
    "storage": "Memoria del browser non disponibile.",
    "recent": "Impossibile aggiornare i file recenti.",
    "refresh": "Copia salvata, ma è impossibile aggiornare l’elenco.",
    "open": "Impossibile aprire il file FIG.",
    "unsupported": "File non supportato. Scegli un documento .fig, .jam o .deck."
  },
  "ja": {
    "write": "保存できませんでした。もう一度コピーを保存してください。",
    "read": "コピーを読み込めません。",
    "storage": "ブラウザのストレージを利用できません。",
    "recent": "最近のファイルを更新できません。",
    "refresh": "コピーは保存されましたが、一覧を更新できませんでした。",
    "open": "FIG ファイルを開けませんでした。",
    "unsupported": "未対応のファイルです。.fig、.jam、または .deck ファイルを選択してください。"
  },
  "ko": {
    "write": "저장하지 못했습니다. 사본 저장을 다시 시도하세요.",
    "read": "사본을 읽을 수 없습니다.",
    "storage": "브라우저 저장소를 사용할 수 없습니다.",
    "recent": "최근 파일을 업데이트할 수 없습니다.",
    "refresh": "사본을 저장했지만 목록을 새로 고칠 수 없습니다.",
    "open": "FIG 파일을 열 수 없습니다.",
    "unsupported": "지원하지 않는 파일입니다. .fig, .jam 또는 .deck 문서를 선택하세요."
  },
  "pl": {
    "write": "Zapisywanie nie powiodło się. Spróbuj ponownie zapisać kopię.",
    "read": "Nie można odczytać kopii.",
    "storage": "Pamięć przeglądarki jest niedostępna.",
    "recent": "Nie można zaktualizować ostatnich plików.",
    "refresh": "Zapisano kopię, ale nie udało się odświeżyć listy.",
    "open": "Nie można otworzyć pliku FIG.",
    "unsupported": "Nieobsługiwany plik. Wybierz dokument .fig, .jam lub .deck."
  },
  "pt-BR": {
    "write": "Falha ao salvar. Tente salvar uma cópia novamente.",
    "read": "Não foi possível ler a cópia.",
    "storage": "Armazenamento do navegador indisponível.",
    "recent": "Não foi possível atualizar os arquivos recentes.",
    "refresh": "Cópia salva, mas não foi possível atualizar a lista.",
    "open": "Não foi possível abrir o arquivo FIG.",
    "unsupported": "Arquivo não compatível. Escolha um documento .fig, .jam ou .deck."
  },
  "ru": {
    "write": "Не удалось сохранить. Попробуйте сохранить копию ещё раз.",
    "read": "Не удалось прочитать копию.",
    "storage": "Хранилище браузера недоступно.",
    "recent": "Не удалось обновить недавние файлы.",
    "refresh": "Копия сохранена, но не удалось обновить список.",
    "open": "Не удалось открыть файл FIG.",
    "unsupported": "Файл не поддерживается. Выберите документ .fig, .jam или .deck."
  },
  "zh-CN": {
    "write": "保存失败。请重试保存副本。",
    "read": "无法读取副本。",
    "storage": "浏览器存储不可用。",
    "recent": "无法更新最近的文件。",
    "refresh": "副本已保存，但无法刷新列表。",
    "open": "无法打开 FIG 文件。",
    "unsupported": "不支持此文件。请选择 .fig、.jam 或 .deck 文档。"
  }
};

// Local browser storage instructions and labels. Download follows common.download.
export const copyLabels = {
  "en": {
    "heading": "Browser copies",
    "selector": "Saved copies",
    "option": "Copy {id}",
    "hint": "Save Copy stores a new file in this browser. Download it to keep it outside this site.",
    "saved": "Copy saved · revision {revision}",
    "download": "Download FIG"
  },
  "ar": {
    "heading": "نسخ المتصفح",
    "selector": "النسخ المحفوظة",
    "option": "نسخة {id}",
    "hint": "يحفظ خيار «حفظ نسخة» ملفًا جديدًا في هذا المتصفح. نزّله للاحتفاظ به خارج هذا الموقع.",
    "saved": "حُفظت النسخة · المراجعة {revision}",
    "download": "تنزيل FIG"
  },
  "de": {
    "heading": "Browserkopien",
    "selector": "Gespeicherte Kopien",
    "option": "Kopie {id}",
    "hint": "„Kopie speichern“ legt eine neue Datei in diesem Browser ab. Lade sie herunter, um sie außerhalb dieser Website zu behalten.",
    "saved": "Kopie gespeichert · Revision {revision}",
    "download": "FIG herunterladen"
  },
  "es": {
    "heading": "Copias del navegador",
    "selector": "Copias guardadas",
    "option": "Copia {id}",
    "hint": "«Guardar una copia» crea un archivo en este navegador. Descárgalo para conservarlo fuera de este sitio.",
    "saved": "Copia guardada · revisión {revision}",
    "download": "Descargar FIG"
  },
  "fr": {
    "heading": "Copies du navigateur",
    "selector": "Copies enregistrées",
    "option": "Copie {id}",
    "hint": "« Enregistrer une copie » crée un fichier dans ce navigateur. Téléchargez-le pour le conserver hors de ce site.",
    "saved": "Copie enregistrée · révision {revision}",
    "download": "Télécharger FIG"
  },
  "it": {
    "heading": "Copie del browser",
    "selector": "Copie salvate",
    "option": "Copia {id}",
    "hint": "«Salva una copia» crea un file in questo browser. Scaricalo per conservarlo fuori da questo sito.",
    "saved": "Copia salvata · revisione {revision}",
    "download": "Scarica FIG"
  },
  "ja": {
    "heading": "ブラウザ内のコピー",
    "selector": "保存したコピー",
    "option": "コピー {id}",
    "hint": "コピーを保存すると、このブラウザに新しいファイルが作成されます。サイトの外で保管するにはダウンロードしてください。",
    "saved": "コピーを保存しました · リビジョン {revision}",
    "download": "FIG をダウンロード"
  },
  "ko": {
    "heading": "브라우저 사본",
    "selector": "저장된 사본",
    "option": "사본 {id}",
    "hint": "사본을 저장하면 이 브라우저에 새 파일이 생성됩니다. 사이트 외부에 보관하려면 다운로드하세요.",
    "saved": "사본 저장됨 · 버전 {revision}",
    "download": "FIG 다운로드"
  },
  "pl": {
    "heading": "Kopie w przeglądarce",
    "selector": "Zapisane kopie",
    "option": "Kopia {id}",
    "hint": "Zapisanie kopii tworzy plik w tej przeglądarce. Pobierz go, aby zachować go poza tą witryną.",
    "saved": "Zapisano kopię · wersja {revision}",
    "download": "Pobierz FIG"
  },
  "pt-BR": {
    "heading": "Cópias no navegador",
    "selector": "Cópias salvas",
    "option": "Cópia {id}",
    "hint": "Salvar uma cópia cria um arquivo neste navegador. Baixe o arquivo para mantê-lo fora deste site.",
    "saved": "Cópia salva · revisão {revision}",
    "download": "Baixar FIG"
  },
  "ru": {
    "heading": "Копии в браузере",
    "selector": "Сохранённые копии",
    "option": "Копия {id}",
    "hint": "При сохранении копии в браузере создаётся файл. Скачайте его, чтобы сохранить вне этого сайта.",
    "saved": "Копия сохранена · версия {revision}",
    "download": "Загрузить FIG"
  },
  "zh-CN": {
    "heading": "浏览器中的副本",
    "selector": "已保存的副本",
    "option": "副本 {id}",
    "hint": "保存副本会在此浏览器中创建新文件。请下载文件以便在此网站之外保留副本。",
    "saved": "已保存副本 · 版本 {revision}",
    "download": "下载 FIG"
  }
};

// Local tab status labels: saved, unsaved, opening, no document.
export const tabLabels = {
  "en": "Saved|Unsaved|Opening|No document",
  "ar": "محفوظ|غير محفوظ|جارٍ الفتح|لا يوجد مستند",
  "de": "Gespeichert|Nicht gespeichert|Wird geöffnet|Kein Dokument",
  "es": "Guardado|Sin guardar|Abriendo|Sin documento",
  "fr": "Enregistré|Non enregistré|Ouverture|Aucun document",
  "it": "Salvato|Non salvato|Apertura|Nessun documento",
  "ja": "保存済み|未保存|開いています|ドキュメントなし",
  "ko": "저장됨|저장 안 됨|여는 중|문서 없음",
  "pl": "Zapisano|Niezapisane|Otwieranie|Brak dokumentu",
  "pt-BR": "Salvo|Não salvo|Abrindo|Nenhum documento",
  "ru": "Сохранено|Не сохранено|Открытие|Нет документа",
  "zh-CN": "已保存|未保存|正在打开|无文档",
};

// Local read-only status, followed by the slide navigation labels.
export const tourLabels = {
  "en": "Read only|Previous|Next",
  "ar": "للقراءة فقط|السابق|التالي",
  "de": "Schreibgeschützt|Zurück|Weiter",
  "es": "Solo lectura|Anterior|Siguiente",
  "fr": "Lecture seule|Précédent|Suivant",
  "it": "Sola lettura|Indietro|Avanti",
  "ja": "読み取り専用|前へ|次へ",
  "ko": "읽기 전용|이전|다음",
  "pl": "Tylko do odczytu|Wstecz|Dalej",
  "pt-BR": "Somente leitura|Anterior|Próximo",
  "ru": "Только чтение|Назад|Далее",
  "zh-CN": "只读|上一个|下一个"
};

// The first three fields follow OpenPencil. The rest describe the offline port.
export const welcomeLabels = {
  "en": [
    "Welcome to OpenPencil|Start designing|Continue",
    "Start a new design or open a FIG on this device. Save a copy to keep your changes.",
    "The eight-chapter tour works offline.",
    "Explore eight chapters with Previous and Next. Close the tour to start your own design.",
    "Opening…",
    "The tour couldn’t open. Try again or start designing.",
  ].join("|"),
  "ar": [
    "مرحبًا بك في OpenPencil|بدء التصميم|متابعة",
    "ابدأ تصميمًا جديدًا أو افتح ملف FIG على هذا الجهاز. احفظ نسخة للاحتفاظ بتغييراتك.",
    "تعمل الجولة المكونة من ثمانية فصول دون اتصال.",
    "تنقّل بين الفصول الثمانية باستخدام زري السابق والتالي. أغلق الجولة لبدء تصميمك.",
    "جارٍ الفتح…",
    "تعذّر فتح الجولة. حاول مجددًا أو ابدأ التصميم.",
  ].join("|"),
  "de": [
    "Willkommen bei OpenPencil|Mit dem Gestalten beginnen|Weiter",
    "Erstelle ein Design oder öffne eine FIG-Datei auf diesem Gerät. Speichere eine Kopie, um deine Änderungen zu behalten.",
    "Die Tour mit acht Kapiteln funktioniert offline.",
    "Navigiere mit Zurück und Weiter durch acht Kapitel. Schließe die Tour, um dein eigenes Design zu erstellen.",
    "Wird geöffnet…",
    "Die Tour konnte nicht geöffnet werden. Versuche es erneut oder beginne mit dem Design.",
  ].join("|"),
  "es": [
    "Te damos la bienvenida a OpenPencil|Empezar a diseñar|Continuar",
    "Crea un diseño o abre un archivo FIG de este dispositivo. Guarda una copia para conservar los cambios.",
    "El recorrido de ocho capítulos funciona sin conexión.",
    "Usa Anterior y Siguiente para explorar los ocho capítulos. Cierra el recorrido para crear tu diseño.",
    "Abriendo…",
    "No se pudo abrir el recorrido. Inténtalo de nuevo o empieza a diseñar.",
  ].join("|"),
  "fr": [
    "Bienvenue dans OpenPencil|Commencer à concevoir|Continuer",
    "Créez un design ou ouvrez un fichier FIG sur cet appareil. Enregistrez une copie pour conserver vos modifications.",
    "La visite en huit chapitres fonctionne hors ligne.",
    "Explorez les huit chapitres avec Précédent et Suivant. Fermez la visite pour créer votre design.",
    "Ouverture…",
    "Impossible d’ouvrir la visite. Réessayez ou commencez à créer.",
  ].join("|"),
  "it": [
    "Benvenuto in OpenPencil|Inizia a progettare|Continua",
    "Crea un progetto o apri un file FIG su questo dispositivo. Salva una copia per conservare le modifiche.",
    "Il tour di otto capitoli funziona offline.",
    "Esplora gli otto capitoli con Indietro e Avanti. Chiudi il tour per creare il tuo progetto.",
    "Apertura…",
    "Impossibile aprire il tour. Riprova o inizia a progettare.",
  ].join("|"),
  "ja": [
    "OpenPencil へようこそ|デザインを始める|続ける",
    "新しいデザインを作成するか、この端末の FIG ファイルを開きます。変更を残すにはコピーを保存してください。",
    "全8章のツアーはオフラインで利用できます。",
    "「前へ」と「次へ」で全8章を移動できます。自分のデザインを始めるにはツアーを閉じてください。",
    "開いています…",
    "ツアーを開けませんでした。再試行するか、デザインを始めてください。",
  ].join("|"),
  "ko": [
    "OpenPencil에 오신 것을 환영합니다|디자인 시작|계속",
    "새 디자인을 만들거나 이 기기의 FIG 파일을 여세요. 변경 내용을 유지하려면 사본을 저장하세요.",
    "8개 장으로 구성된 투어는 오프라인에서도 작동합니다.",
    "이전 및 다음 버튼으로 8개 장을 둘러보세요. 디자인을 시작하려면 투어를 닫으세요.",
    "여는 중…",
    "투어를 열 수 없습니다. 다시 시도하거나 디자인을 시작하세요.",
  ].join("|"),
  "pl": [
    "Witamy w OpenPencil|Zacznij projektować|Dalej",
    "Utwórz projekt lub otwórz plik FIG z tego urządzenia. Zapisz kopię, aby zachować zmiany.",
    "Samouczek z ośmioma rozdziałami działa offline.",
    "Przejdź przez osiem rozdziałów przyciskami Wstecz i Dalej. Zamknij samouczek, aby rozpocząć własny projekt.",
    "Otwieranie…",
    "Nie udało się otworzyć samouczka. Spróbuj ponownie lub zacznij projektować.",
  ].join("|"),
  "pt-BR": [
    "Boas-vindas ao OpenPencil|Começar a criar|Continuar",
    "Crie um design ou abra um arquivo FIG neste dispositivo. Salve uma cópia para manter as alterações.",
    "O tour de oito capítulos funciona offline.",
    "Use Anterior e Próximo para explorar os oito capítulos. Feche o tour para iniciar seu design.",
    "Abrindo…",
    "Não foi possível abrir o tour. Tente novamente ou comece a criar.",
  ].join("|"),
  "ru": [
    "Добро пожаловать в OpenPencil|Начать работу|Далее",
    "Создайте дизайн или откройте файл FIG на этом устройстве. Сохраните копию, чтобы не потерять изменения.",
    "Обзор из восьми глав доступен без интернета.",
    "Используйте кнопки «Назад» и «Далее» для перехода между восемью главами. Закройте обзор, чтобы начать свой проект.",
    "Открытие…",
    "Не удалось открыть обзор. Повторите попытку или начните проект.",
  ].join("|"),
  "zh-CN": [
    "欢迎使用 OpenPencil|开始设计|继续",
    "新建设计或打开此设备上的 FIG 文件。请保存副本以保留更改。",
    "共八章的导览可离线使用。",
    "使用“上一个”和“下一个”浏览全部八章。关闭导览即可开始自己的设计。",
    "正在打开…",
    "无法打开导览。请重试或开始设计。",
  ].join("|"),
};

export const closeLabels = {
  "en": "Unsaved changes|Your changes will be discarded if you close without saving.|Don’t Save|Cancel",
  "ar": "تغييرات غير محفوظة|ستُفقد تغييراتك إذا أغلقت دون حفظ.|عدم الحفظ|إلغاء",
  "de": "Ungespeicherte Änderungen|Wenn du ohne Speichern schließt, werden deine Änderungen verworfen.|Nicht speichern|Abbrechen",
  "es": "Cambios sin guardar|Si cierras sin guardar, se perderán los cambios.|No guardar|Cancelar",
  "fr": "Modifications non enregistrées|Si vous fermez sans enregistrer, vos modifications seront perdues.|Ne pas enregistrer|Annuler",
  "it": "Modifiche non salvate|Se chiudi senza salvare, le modifiche andranno perse.|Non salvare|Annulla",
  "ja": "未保存の変更|保存せずに閉じると、変更は失われます。|保存しない|キャンセル",
  "ko": "저장하지 않은 변경 사항|저장하지 않고 닫으면 변경 사항이 사라집니다.|저장 안 함|취소",
  "pl": "Niezapisane zmiany|Jeśli zamkniesz dokument bez zapisywania, zmiany zostaną utracone.|Nie zapisuj|Anuluj",
  "pt-BR": "Alterações não salvas|Suas alterações serão descartadas se você fechar sem salvar.|Não salvar|Cancelar",
  "ru": "Несохранённые изменения|Если закрыть документ без сохранения, изменения будут потеряны.|Не сохранять|Отмена",
  "zh-CN": "未保存的更改|如果不保存就关闭，更改将丢失。|不保存|取消"
};

export const toggleLabels = {
  "en": "Toggle UI",
  "ar": "إظهار/إخفاء الواجهة",
  "de": "UI umschalten",
  "es": "Alternar interfaz",
  "fr": "Basculer l’interface",
  "it": "Mostra/nascondi interfaccia",
  "ja": "UIの切り替え",
  "ko": "UI 전환",
  "pl": "Przełącz interfejs",
  "pt-BR": "Alternar interface",
  "ru": "Переключить интерфейс",
  "zh-CN": "切换界面"
};

export const showUiLabels = {
  "en": "Show UI ({shortcut})",
  "ar": "إظهار الواجهة ({shortcut})",
  "de": "UI anzeigen ({shortcut})",
  "es": "Mostrar interfaz ({shortcut})",
  "fr": "Afficher l’interface ({shortcut})",
  "it": "Mostra interfaccia ({shortcut})",
  "ja": "UIを表示 ({shortcut})",
  "ko": "UI 표시 ({shortcut})",
  "pl": "Pokaż interfejs ({shortcut})",
  "pt-BR": "Mostrar interface ({shortcut})",
  "ru": "Показать интерфейс ({shortcut})",
  "zh-CN": "显示界面（{shortcut}）"
};

export const scaleLabels = {
  "en": ["Interface size", "Reset to default"],
  "ar": ["حجم الواجهة", "إعادة التعيين إلى الافتراضي"],
  "de": ["Oberflächengröße", "Auf Standard zurücksetzen"],
  "es": ["Tamaño de la interfaz", "Restablecer valores predeterminados"],
  "fr": ["Taille de l’interface", "Rétablir les valeurs par défaut"],
  "it": ["Dimensione dell’interfaccia", "Ripristina predefiniti"],
  "ja": ["インターフェースのサイズ", "デフォルトに戻す"],
  "ko": ["인터페이스 크기", "기본값으로 재설정"],
  "pl": ["Rozmiar interfejsu", "Przywróć domyślne"],
  "pt-BR": ["Tamanho da interface", "Restaurar padrão"],
  "ru": ["Размер интерфейса", "Сбросить по умолчанию"],
  "zh-CN": ["界面大小", "恢复默认"]
};

const themeOptions = {
  "en": "Theme|Auto|Light|Dark",
  "ar": "السمة|تلقائي|فاتح|داكن",
  "de": "Thema|Automatisch|Hell|Dunkel",
  "es": "Tema|Automático|Claro|Oscuro",
  "fr": "Thème|Automatique|Clair|Sombre",
  "it": "Tema|Automatico|Chiaro|Scuro",
  "ja": "テーマ|自動|ライト|ダーク",
  "ko": "테마|자동|라이트|다크",
  "pl": "Motyw|Automatycznie|Jasny|Ciemny",
  "pt-BR": "Tema|Automático|Claro|Escuro",
  "ru": "Тема|Автоматически|Светлая|Тёмная",
  "zh-CN": "主题|跟随系统|浅色|深色"
};

export const themeLabels = Object.fromEntries(Object.entries(themeOptions).map(([code, options]) =>
  [code, options + "|" + scaleLabels[code][1]]));

export const reportLabels = {
  "en": "Local report preview|What happened?|Include recent activity",
  "ar": "معاينة التقرير المحلي|ماذا حدث؟|تضمين النشاط الأخير",
  "de": "Lokale Berichtsvorschau|Was ist passiert?|Letzte Aktivität einbeziehen",
  "es": "Vista previa del informe local|¿Qué ha pasado?|Incluir la actividad reciente",
  "fr": "Aperçu du rapport local|Que s’est-il passé ?|Inclure l’activité récente",
  "it": "Anteprima del rapporto locale|Cosa è successo?|Includi l’attività recente",
  "ja": "ローカルレポートのプレビュー|何が起きましたか？|最近のアクティビティを含める",
  "ko": "로컬 보고서 미리보기|어떤 문제가 발생했습니까?|최근 활동 포함",
  "pl": "Podgląd raportu lokalnego|Co się stało?|Dołącz ostatnią aktywność",
  "pt-BR": "Prévia do relatório local|O que aconteceu?|Incluir atividade recente",
  "ru": "Предпросмотр локального отчёта|Что случилось?|Приложить недавнюю активность",
  "zh-CN": "本地报告预览|发生了什么？|包含最近的活动",
};

export const diagnosticsLabels = {
  "en": "Local diagnostics|Keep recent technical events on this device.|Clear diagnostics|This removes locally stored diagnostic events from this device.|Clear|Diagnostics cleared.|Could not clear diagnostics. Try again.|Diagnostics retention|Keep up to this many recent events locally.|Custom…|Enter a whole number from 50 to 20000.|Older events could not be removed.|Retry|{count} events · {size} KB|Document operation failed|{shown} of {total}|Show more",
  "ar": "التشخيصات المحلية|الاحتفاظ بالأحداث التقنية الأخيرة على هذا الجهاز.|مسح التشخيصات|يؤدي هذا إلى إزالة أحداث التشخيص المخزّنة محليًا من هذا الجهاز.|مسح|تم مسح التشخيصات.|تعذّر مسح التشخيصات. أعد المحاولة.|مدة الاحتفاظ بالتشخيصات|الاحتفاظ محليًا بهذا العدد كحد أقصى من الأحداث الأخيرة.|مخصّص…|أدخل عددًا صحيحًا من 50 إلى 20000.|تعذّر حذف الأحداث القديمة.|إعادة المحاولة|{count} حدث · {size} كيلوبايت|فشلت عملية المستند|{shown} من {total}|عرض المزيد",
  "de": "Lokale Diagnose|Letzte technische Ereignisse auf diesem Gerät speichern.|Diagnosedaten löschen|Dadurch werden lokal gespeicherte Diagnosedaten von diesem Gerät entfernt.|Löschen|Diagnosedaten gelöscht.|Diagnosedaten konnten nicht gelöscht werden. Versuche es erneut.|Aufbewahrungsdauer der Diagnose|Bis zu dieser Anzahl aktueller Ereignisse lokal speichern.|Eigener Wert…|Gib eine ganze Zahl von 50 bis 20000 ein.|Ältere Ereignisse konnten nicht entfernt werden.|Erneut versuchen|{count} Ereignisse · {size} KB|Dokumentvorgang fehlgeschlagen|{shown} von {total}|Mehr anzeigen",
  "es": "Diagnóstico local|Conserva eventos técnicos recientes en este dispositivo.|Borrar diagnóstico|Esto elimina del dispositivo los eventos de diagnóstico almacenados localmente.|Borrar|Diagnóstico borrado.|No se pudo borrar el diagnóstico. Inténtalo de nuevo.|Retención de diagnósticos|Conserva localmente hasta este número de eventos recientes.|Personalizado…|Introduce un número entero entre 50 y 20000.|No se pudieron eliminar los eventos anteriores.|Reintentar|{count} eventos · {size} KB|Operación de documento fallida|{shown} de {total}|Mostrar más",
  "fr": "Diagnostics locaux|Conserver les événements techniques récents sur cet appareil.|Effacer les diagnostics|Cette action supprime de cet appareil les événements de diagnostic stockés localement.|Effacer|Diagnostics effacés.|Impossible d’effacer les diagnostics. Réessayez.|Rétention des diagnostics|Conservez localement jusqu’à ce nombre d’événements récents.|Personnalisé…|Saisissez un nombre entier entre 50 et 20000.|Impossible de supprimer les événements plus anciens.|Réessayer|{count} événements · {size} Ko|Échec de l’opération sur le document|{shown} sur {total}|Afficher plus",
  "it": "Diagnostica locale|Conserva gli eventi tecnici recenti su questo dispositivo.|Cancella diagnostica|Questa operazione rimuove da questo dispositivo gli eventi diagnostici archiviati localmente.|Cancella|Diagnostica cancellata.|Impossibile cancellare la diagnostica. Riprova.|Conservazione diagnostica|Conserva localmente fino a questo numero di eventi recenti.|Personalizzato…|Inserisci un numero intero da 50 a 20000.|Impossibile rimuovere gli eventi precedenti.|Riprova|{count} eventi · {size} KB|Operazione sul documento non riuscita|{shown} di {total}|Mostra altro",
  "ja": "ローカル診断|最近の技術イベントをこの端末に保存します。|診断データを消去|このデバイスに保存されている診断イベントを削除します。|消去|診断データを消去しました。|診断データを消去できませんでした。もう一度お試しください。|診断データの保持数|この数までの最新イベントを端末に保存します。|カスタム…|50 から 20000 までの整数を入力してください。|古いイベントを削除できませんでした。|再試行|{count} 件 · {size} KB|ドキュメント操作失敗|{total} 件中 {shown} 件|さらに表示",
  "ko": "로컬 진단|최근 기술 이벤트를 이 기기에 보관합니다.|진단 데이터 지우기|이 기기에 로컬로 저장된 진단 이벤트를 삭제합니다.|지우기|진단 데이터를 지웠습니다.|진단 데이터를 지우지 못했습니다. 다시 시도하세요.|진단 보관 개수|이 개수만큼의 최근 이벤트를 로컬에 보관합니다.|사용자 지정…|50에서 20000 사이의 정수를 입력하세요.|이전 이벤트를 삭제하지 못했습니다.|다시 시도|이벤트 {count}건 · {size} KB|문서 작업 실패|전체 {total}건 중 {shown}건|더 보기",
  "pl": "Diagnostyka lokalna|Zachowuj ostatnie zdarzenia techniczne na tym urządzeniu.|Wyczyść dane diagnostyczne|Spowoduje to usunięcie lokalnie zapisanych zdarzeń diagnostycznych z tego urządzenia.|Wyczyść|Wyczyszczono dane diagnostyczne.|Nie udało się wyczyścić danych diagnostycznych. Spróbuj ponownie.|Retencja diagnostyki|Zachowuj lokalnie do tej liczby ostatnich zdarzeń.|Własna wartość…|Wpisz liczbę całkowitą od 50 do 20000.|Nie udało się usunąć starszych zdarzeń.|Ponów próbę|{count} zdarzeń · {size} KB|Operacja dokumentu nie powiodła się|{shown} z {total}|Pokaż więcej",
  "pt-BR": "Diagnóstico local|Mantenha eventos técnicos recentes neste dispositivo.|Limpar diagnóstico|Isso remove deste dispositivo os eventos de diagnóstico armazenados localmente.|Limpar|Diagnóstico limpo.|Não foi possível limpar o diagnóstico. Tente novamente.|Retenção do diagnóstico|Mantenha localmente até esta quantidade de eventos recentes.|Personalizado…|Digite um número inteiro de 50 a 20000.|Não foi possível remover eventos antigos.|Tentar novamente|{count} eventos · {size} KB|Falha na operação do documento|{shown} de {total}|Mostrar mais",
  "ru": "Локальная диагностика|Сохранять последние технические события на этом устройстве.|Очистить диагностику|Локально сохранённые диагностические события будут удалены с этого устройства.|Очистить|Диагностические данные очищены.|Не удалось очистить диагностику. Повторите попытку.|Срок хранения диагностики|Сохранять локально не более этого числа последних событий.|Своё значение…|Введите целое число от 50 до 20000.|Не удалось удалить старые события.|Повторить|События: {count} · {size} КБ|Ошибка операции с документом|{shown} из {total}|Показать ещё",
  "zh-CN": "本地诊断|在此设备上保留最近的技术事件。|清除诊断数据|这会从此设备中删除本地保存的诊断事件。|清除|诊断数据已清除。|无法清除诊断数据。请重试。|诊断数据保留量|在本地保留不超过此数量的最新事件。|自定义…|请输入 50 到 20000 之间的整数。|无法删除较早的事件。|重试|{count} 个事件 · {size} KB|文档操作失败|{shown} / {total}|显示更多",
};

export const onlineFontLabels = {
  "en": "Online fonts|Download missing web fonts through enabled providers.",
  "ar": "الخطوط عبر الإنترنت|تنزيل خطوط الويب المفقودة عبر المزوّدين المفعّلين.",
  "de": "Online-Schriften|Fehlende Web-Schriften über aktivierte Anbieter herunterladen.",
  "es": "Fuentes en línea|Descarga fuentes web faltantes mediante los proveedores activados.",
  "fr": "Polices en ligne|Télécharger les polices web manquantes via les fournisseurs activés.",
  "it": "Font online|Scarica i font web mancanti tramite i provider abilitati.",
  "ja": "オンラインフォント|有効なプロバイダーから不足しているウェブフォントをダウンロードします。",
  "ko": "온라인 글꼴|활성화된 제공업체를 통해 누락된 웹 글꼴을 다운로드합니다.",
  "pl": "Czcionki online|Pobieraj brakujące czcionki webowe przez włączonych dostawców.",
  "pt-BR": "Fontes online|Baixe as fontes web ausentes pelos provedores ativados.",
  "ru": "Онлайн-шрифты|Загружайте отсутствующие веб-шрифты через включённых провайдеров.",
  "zh-CN": "在线字体|通过已启用的提供商下载缺失的网页字体。"
};

export const systemFontLabels = {
  "en": "System font access|System fonts are available.|Allow browser font access when system fonts are missing.|Allow|Enabled|Unavailable|Denied",
  "ar": "الوصول إلى خطوط النظام|خطوط النظام متاحة.|السماح للمتصفح بالوصول إلى الخطوط عند عدم توفر خطوط النظام.|سماح|مفعّل|غير متاح|مرفوض",
  "de": "Zugriff auf Systemschriften|Systemschriften sind verfügbar.|Browser-Schriftzugriff erlauben, wenn Systemschriften fehlen.|Erlauben|Aktiviert|Nicht verfügbar|Verweigert",
  "es": "Acceso a fuentes del sistema|Las fuentes del sistema están disponibles.|Permite el acceso a fuentes del navegador cuando falten fuentes del sistema.|Permitir|Activado|No disponible|Denegado",
  "fr": "Accès aux polices système|Les polices système sont disponibles.|Autorisez l’accès du navigateur aux polices lorsque des polices système manquent.|Autoriser|Activé|Indisponible|Refusé",
  "it": "Accesso ai font di sistema|I font di sistema sono disponibili.|Consenti l’accesso ai font del browser quando mancano font di sistema.|Consenti|Abilitato|Non disponibile|Negato",
  "ja": "システムフォントアクセス|システムフォントを利用できます。|システムフォントが見つからない場合にブラウザーのフォントアクセスを許可します。|許可|有効|利用不可|拒否",
  "ko": "시스템 글꼴 접근|시스템 글꼴을 사용할 수 있습니다.|시스템 글꼴이 없을 때 브라우저의 글꼴 접근을 허용합니다.|허용|활성화됨|사용할 수 없음|거부됨",
  "pl": "Dostęp do czcionek systemowych|Czcionki systemowe są dostępne.|Zezwól przeglądarce na dostęp do czcionek, gdy brakuje czcionek systemowych.|Zezwól|Włączone|Niedostępne|Odmówiono",
  "pt-BR": "Acesso às fontes do sistema|As fontes do sistema estão disponíveis.|Permita o acesso do navegador às fontes quando as fontes do sistema não estiverem disponíveis.|Permitir|Ativado|Indisponível|Negado",
  "ru": "Доступ к системным шрифтам|Системные шрифты доступны.|Разрешите доступ браузера к шрифтам, если системные шрифты отсутствуют.|Разрешить|Включено|Недоступно|Запрещено",
  "zh-CN": "系统字体访问|系统字体可用。|缺少系统字体时，允许浏览器访问字体。|允许|已启用|不可用|已拒绝"
};

// Plurals pick a form as OpenPencil's catalogs do.
export function plural(code, forms, count) {
  const form = new Intl.PluralRules(code).select(count);
  return (forms[form] ?? forms.other ?? forms.many).replaceAll("{count}", count);
}

export const fontCacheLabels = {
  "en": "Downloaded cache|Clear cache|Downloaded font cache cleared.|Could not clear downloaded font cache.",
  "ar": "ذاكرة التنزيلات المؤقتة|مسح ذاكرة التخزين المؤقت|تم مسح ذاكرة الخطوط المنزّلة المؤقتة.|تعذّر مسح ذاكرة الخطوط المنزّلة المؤقتة.",
  "de": "Download-Cache|Cache leeren|Download-Schriftcache geleert.|Download-Schriftcache konnte nicht geleert werden.",
  "es": "Caché descargada|Borrar caché|Caché de fuentes descargadas borrada.|No se pudo borrar la caché de fuentes descargadas.",
  "fr": "Cache téléchargé|Vider le cache|Cache des polices téléchargées vidé.|Impossible de vider le cache des polices téléchargées.",
  "it": "Cache scaricata|Svuota cache|Cache dei font scaricati svuotata.|Impossibile svuotare la cache dei font scaricati.",
  "ja": "ダウンロード済みキャッシュ|キャッシュをクリア|ダウンロード済みフォントキャッシュをクリアしました。|ダウンロード済みフォントキャッシュをクリアできませんでした。",
  "ko": "다운로드된 캐시|캐시 지우기|다운로드된 글꼴 캐시를 지웠습니다.|다운로드된 글꼴 캐시를 지울 수 없습니다.",
  "pl": "Pobrana pamięć podręczna|Wyczyść pamięć podręczną|Wyczyszczono pamięć podręczną pobranych czcionek.|Nie udało się wyczyścić pamięci podręcznej pobranych czcionek.",
  "pt-BR": "Cache de downloads|Limpar cache|Cache de fontes baixadas limpo.|Não foi possível limpar o cache de fontes baixadas.",
  "ru": "Кэш загрузок|Очистить кэш|Кэш загруженных шрифтов очищен.|Не удалось очистить кэш загруженных шрифтов.",
  "zh-CN": "下载缓存|清除缓存|已清除下载的字体缓存。|无法清除下载的字体缓存。"
};
export const fallbackLabels = {
  "en": "Fallback packs|Download CJK and Arabic fallbacks before opening files that need them.|Download|Fallback fonts downloaded.|Could not download fallback fonts.",
  "ar": "حزم الخطوط البديلة|تنزيل الخطوط البديلة لـ CJK والعربية قبل فتح الملفات التي تحتاج إليها.|تنزيل|تم تنزيل الخطوط البديلة.|تعذّر تنزيل الخطوط البديلة.",
  "de": "Fallback-Pakete|CJK- und Arabisch-Fallbacks vor dem Öffnen von Dateien herunterladen, die sie benötigen.|Herunterladen|Fallback-Schriften heruntergeladen.|Fallback-Schriften konnten nicht heruntergeladen werden.",
  "es": "Paquetes de respaldo|Descarga respaldos CJK y árabes antes de abrir archivos que los necesiten.|Descargar|Fuentes de respaldo descargadas.|No se pudieron descargar las fuentes de respaldo.",
  "fr": "Packs de secours|Téléchargez les polices de secours CJK et arabes avant d’ouvrir les fichiers qui en ont besoin.|Télécharger|Polices de secours téléchargées.|Impossible de télécharger les polices de secours.",
  "it": "Pacchetti di fallback|Scarica fallback CJK e arabi prima di aprire file che li richiedono.|Scarica|Font di fallback scaricati.|Impossibile scaricare i font di fallback.",
  "ja": "フォールバックパック|必要なファイルを開く前に、CJKとアラビア語のフォールバックをダウンロードします。|ダウンロード|フォールバックフォントをダウンロードしました。|フォールバックフォントをダウンロードできませんでした。",
  "ko": "대체 글꼴 팩|CJK 및 아랍어 대체 글꼴이 필요한 파일을 열기 전에 미리 다운로드합니다.|다운로드|대체 글꼴을 다운로드했습니다.|대체 글꼴을 다운로드할 수 없습니다.",
  "pl": "Pakiety zapasowe|Pobierz zapasowe czcionki CJK i arabskie przed otwarciem plików, które ich wymagają.|Pobierz|Pobrano czcionki zapasowe.|Nie udało się pobrać czcionek zapasowych.",
  "pt-BR": "Pacotes de fallback|Baixe os fallbacks de CJK e árabe antes de abrir arquivos que precisem deles.|Baixar|Fontes de fallback baixadas.|Não foi possível baixar as fontes de fallback.",
  "ru": "Резервные наборы|Загрузите резервные CJK- и арабские шрифты перед открытием файлов, которым они нужны.|Загрузить|Резервные шрифты загружены.|Не удалось загрузить резервные шрифты.",
  "zh-CN": "后备字体包|在打开需要这些字体的文件前，下载 CJK 和阿拉伯语后备字体。|下载|后备字体已下载。|无法下载后备字体。"
};
export const keepLabels = {
  "en": "Keep downloaded fonts|Ask the browser not to remove them when storage runs low. Some browsers ask you first.|Keep|Kept|The browser may still remove downloaded fonts when storage runs low.",
  "ar": "الاحتفاظ بالخطوط التي تم تنزيلها|يطلب من المتصفح عدم حذفها عند امتلاء التخزين. بعض المتصفحات تسألك أولًا.|احتفاظ|محفوظة|قد يحذف المتصفح الخطوط التي تم تنزيلها عند امتلاء التخزين.",
  "de": "Heruntergeladene Schriften behalten|Den Browser bitten, sie bei knappem Speicher nicht zu entfernen. Manche Browser fragen vorher nach.|Behalten|Behalten|Der Browser kann heruntergeladene Schriften bei knappem Speicher weiterhin entfernen.",
  "es": "Conservar las fuentes descargadas|Pide al navegador que no las elimine cuando falte espacio. Algunos navegadores te preguntan antes.|Conservar|Conservadas|El navegador aún puede eliminar las fuentes descargadas cuando falte espacio.",
  "fr": "Conserver les polices téléchargées|Demande au navigateur de ne pas les supprimer quand l’espace manque. Certains navigateurs vous le demandent d’abord.|Conserver|Conservées|Le navigateur peut encore supprimer les polices téléchargées quand l’espace manque.",
  "it": "Conserva i font scaricati|Chiede al browser di non rimuoverli quando lo spazio scarseggia. Alcuni browser te lo chiedono prima.|Conserva|Conservati|Il browser può ancora rimuovere i font scaricati quando lo spazio scarseggia.",
  "ja": "ダウンロードしたフォントを保持|空き容量が少ないときにも削除しないようブラウザーに依頼します。ブラウザーによっては先に確認されます。|保持|保持中|空き容量が少なくなると、ブラウザーがダウンロードしたフォントを削除する場合があります。",
  "ko": "다운로드한 글꼴 보관|저장 공간이 부족해도 삭제하지 않도록 브라우저에 요청합니다. 일부 브라우저는 먼저 묻습니다.|보관|보관됨|저장 공간이 부족하면 브라우저가 다운로드한 글꼴을 삭제할 수 있습니다.",
  "pl": "Zachowaj pobrane czcionki|Prosi przeglądarkę, by nie usuwała ich, gdy brakuje miejsca. Niektóre przeglądarki najpierw pytają.|Zachowaj|Zachowane|Przeglądarka nadal może usunąć pobrane czcionki, gdy zabraknie miejsca.",
  "pt-BR": "Manter fontes baixadas|Pede ao navegador que não as remova quando faltar espaço. Alguns navegadores perguntam antes.|Manter|Mantidas|O navegador ainda pode remover as fontes baixadas quando faltar espaço.",
  "ru": "Сохранять загруженные шрифты|Просить браузер не удалять их при нехватке места. Некоторые браузеры сначала спросят вас.|Сохранять|Сохраняются|Браузер всё ещё может удалить загруженные шрифты при нехватке места.",
  "zh-CN": "保留已下载的字体|请求浏览器在存储空间不足时不要删除它们。有些浏览器会先询问你。|保留|已保留|存储空间不足时，浏览器仍可能删除已下载的字体。"
};
export const keptFontCounts = {
  "en": {"one": "{count} font", "many": "{count} fonts"},
  "ar": {"zero": "لا توجد خطوط", "one": "خط واحد", "two": "خطان", "few": "{count} خطوط", "many": "{count} خطًا", "other": "{count} خط"},
  "de": {"one": "{count} Schrift", "many": "{count} Schriften"},
  "es": {"one": "{count} fuente", "many": "{count} fuentes"},
  "fr": {"one": "{count} police", "many": "{count} polices"},
  "it": {"one": "{count} font", "many": "{count} font"},
  "ja": {"many": "{count} 個のフォント"},
  "ko": {"many": "글꼴 {count}개"},
  "pl": {"one": "{count} czcionka", "few": "{count} czcionki", "many": "{count} czcionek"},
  "pt-BR": {"one": "{count} fonte", "many": "{count} fontes"},
  "ru": {"one": "{count} шрифт", "few": "{count} шрифта", "many": "{count} шрифтов"},
  "zh-CN": {"many": "{count} 个字体"}
};

export const fontIssueLabels = {
  "en": {"issueFound": "1 font face is unavailable or substituted", "issuesFound": {"one": "{count} font face is unavailable or substituted", "many": "{count} font faces are unavailable or substituted"}, "savedIssueFound": "1 missing font face still draws as saved", "savedIssuesFound": {"one": "{count} missing font face still draws as saved", "many": "{count} missing font faces still draw as saved"}, "selectAffectedLayers": "Select layers", "retry": "Retry fonts", "retrying": "Retrying…", "expandIssues": "Show font issues", "collapseIssues": "Hide font issues", "noSubstitute": "no substitute available", "drawsAsSaved": "looks as saved; edits switch to {family}", "drawsAsSavedNoSubstitute": "looks as saved; edits have no substitute", "affectedLayer": "1 affected layer", "affectedLayerCount": {"one": "{count} affected layer", "many": "{count} affected layers"}, "unsupportedFormatShort": "unsupported format", "unsupportedFormat": "Installed, but in a format OpenPencil can’t draw yet"},
  "ar": {"issueFound": "وجه خط واحد غير متاح أو مُستبدَل", "issuesFound": {"other": "{count} من أوجه الخطوط غير متاحة أو مُستبدَلة"}, "savedIssueFound": "وجه خط واحد مفقود ولا يزال يُعرض كما حُفظ", "savedIssuesFound": {"other": "{count} من أوجه الخطوط مفقودة ولا تزال تُعرض كما حُفظت"}, "selectAffectedLayers": "تحديد الطبقات", "retry": "إعادة محاولة الخطوط", "retrying": "جارٍ إعادة المحاولة…", "expandIssues": "إظهار مشكلات الخطوط", "collapseIssues": "إخفاء مشكلات الخطوط", "noSubstitute": "لا يتوفر بديل", "drawsAsSaved": "يظهر كما حُفظ؛ التعديل ينتقل إلى {family}", "drawsAsSavedNoSubstitute": "يظهر كما حُفظ؛ لا بديل عند التعديل", "affectedLayer": "طبقة واحدة متأثرة", "affectedLayerCount": {"zero": "لا توجد طبقات متأثرة", "one": "طبقة متأثرة واحدة", "two": "طبقتان متأثرتان", "few": "{count} طبقات متأثرة", "many": "{count} طبقة متأثرة", "other": "{count} طبقة متأثرة"}, "unsupportedFormatShort": "تنسيق غير مدعوم", "unsupportedFormat": "مُثبَّت، لكن بتنسيق لا يستطيع OpenPencil رسمه بعد"},
  "de": {"issueFound": "Ein Schriftschnitt ist nicht verfügbar oder wurde ersetzt", "issuesFound": {"one": "{count} Schriftschnitt ist nicht verfügbar oder wurde ersetzt", "many": "{count} Schriftschnitte sind nicht verfügbar oder wurden ersetzt"}, "savedIssueFound": "1 fehlender Schriftschnitt wird wie gespeichert dargestellt", "savedIssuesFound": {"one": "{count} fehlender Schriftschnitt wird wie gespeichert dargestellt", "many": "{count} fehlende Schriftschnitte werden wie gespeichert dargestellt"}, "selectAffectedLayers": "Ebenen auswählen", "retry": "Schriften erneut laden", "retrying": "Wird erneut versucht…", "expandIssues": "Schriftprobleme anzeigen", "collapseIssues": "Schriftprobleme ausblenden", "noSubstitute": "kein Ersatz verfügbar", "drawsAsSaved": "sieht aus wie gespeichert; Bearbeiten wechselt zu {family}", "drawsAsSavedNoSubstitute": "sieht aus wie gespeichert; beim Bearbeiten gibt es keinen Ersatz", "affectedLayer": "1 betroffene Ebene", "affectedLayerCount": {"one": "{count} betroffene Ebene", "many": "{count} betroffene Ebenen"}, "unsupportedFormatShort": "nicht unterstütztes Format", "unsupportedFormat": "Installiert, aber in einem Format, das OpenPencil noch nicht darstellen kann"},
  "es": {"issueFound": "Un estilo de fuente no está disponible o se ha sustituido", "issuesFound": {"one": "{count} estilo de fuente no está disponible o se ha sustituido", "many": "{count} estilos de fuente no están disponibles o se han sustituido"}, "savedIssueFound": "1 estilo de fuente ausente se sigue viendo como se guardó", "savedIssuesFound": {"one": "{count} estilo de fuente ausente se sigue viendo como se guardó", "many": "{count} estilos de fuente ausentes se siguen viendo como se guardaron"}, "selectAffectedLayers": "Seleccionar capas", "retry": "Reintentar fuentes", "retrying": "Reintentando…", "expandIssues": "Mostrar problemas de fuentes", "collapseIssues": "Ocultar problemas de fuentes", "noSubstitute": "sin sustituto disponible", "drawsAsSaved": "se ve como se guardó; al editar cambia a {family}", "drawsAsSavedNoSubstitute": "se ve como se guardó; al editar no hay sustituto", "affectedLayer": "1 capa afectada", "affectedLayerCount": {"one": "{count} capa afectada", "many": "{count} capas afectadas"}, "unsupportedFormatShort": "formato no compatible", "unsupportedFormat": "Instalada, pero en un formato que OpenPencil aún no puede dibujar"},
  "fr": {"issueFound": "Un style de police est indisponible ou remplacé", "issuesFound": {"one": "{count} style de police est indisponible ou remplacé", "many": "{count} styles de police sont indisponibles ou remplacés"}, "savedIssueFound": "1 style de police manquant s’affiche toujours tel qu’enregistré", "savedIssuesFound": {"one": "{count} style de police manquant s’affiche toujours tel qu’enregistré", "many": "{count} styles de police manquants s’affichent toujours tels qu’enregistrés"}, "selectAffectedLayers": "Sélectionner les calques", "retry": "Réessayer les polices", "retrying": "Nouvelle tentative…", "expandIssues": "Afficher les problèmes de police", "collapseIssues": "Masquer les problèmes de police", "noSubstitute": "aucun remplacement disponible", "drawsAsSaved": "s’affiche tel qu’enregistré ; une modification passe à {family}", "drawsAsSavedNoSubstitute": "s’affiche tel qu’enregistré ; aucun remplacement à la modification", "affectedLayer": "1 calque concerné", "affectedLayerCount": {"one": "{count} calque concerné", "many": "{count} calques concernés"}, "unsupportedFormatShort": "format non pris en charge", "unsupportedFormat": "Installée, mais dans un format qu’OpenPencil ne peut pas encore afficher"},
  "it": {"issueFound": "Uno stile di font non è disponibile o è stato sostituito", "issuesFound": {"one": "{count} stile di font non è disponibile o è stato sostituito", "many": "{count} stili di font non sono disponibili o sono stati sostituiti"}, "savedIssueFound": "1 stile di carattere mancante appare ancora come salvato", "savedIssuesFound": {"one": "{count} stile di carattere mancante appare ancora come salvato", "many": "{count} stili di carattere mancanti appaiono ancora come salvati"}, "selectAffectedLayers": "Seleziona livelli", "retry": "Riprova i font", "retrying": "Nuovo tentativo…", "expandIssues": "Mostra problemi dei font", "collapseIssues": "Nascondi problemi dei font", "noSubstitute": "nessun sostituto disponibile", "drawsAsSaved": "appare come salvato; modificandolo passa a {family}", "drawsAsSavedNoSubstitute": "appare come salvato; modificandolo non c’è sostituto", "affectedLayer": "1 livello interessato", "affectedLayerCount": {"one": "{count} livello interessato", "many": "{count} livelli interessati"}, "unsupportedFormatShort": "formato non supportato", "unsupportedFormat": "Installato, ma in un formato che OpenPencil non può ancora disegnare"},
  "ja": {"issueFound": "1 個のフォントスタイルが利用できないか置き換えられています", "issuesFound": {"many": "{count} 個のフォントスタイルが利用できないか置き換えられています"}, "savedIssueFound": "見つからないフォントスタイル 1 件は保存時の見た目で表示されています", "savedIssuesFound": {"many": "見つからないフォントスタイル {count} 件は保存時の見た目で表示されています"}, "selectAffectedLayers": "該当レイヤーを選択", "retry": "フォントを再試行", "retrying": "再試行中…", "expandIssues": "フォントの問題を表示", "collapseIssues": "フォントの問題を隠す", "noSubstitute": "代替フォントなし", "drawsAsSaved": "保存時の見た目で表示中。編集すると {family} に切り替わります", "drawsAsSavedNoSubstitute": "保存時の見た目で表示中。編集時の代替フォントはありません", "affectedLayer": "1 個の該当レイヤー", "affectedLayerCount": {"many": "{count} 個の該当レイヤー"}, "unsupportedFormatShort": "未対応の形式", "unsupportedFormat": "インストール済みですが、OpenPencil がまだ描画できない形式です"},
  "ko": {"issueFound": "글꼴 스타일 1개를 사용할 수 없거나 대체되었습니다", "issuesFound": {"many": "글꼴 스타일 {count}개를 사용할 수 없거나 대체되었습니다"}, "savedIssueFound": "누락된 글꼴 스타일 1개가 저장된 모양대로 표시됩니다", "savedIssuesFound": {"many": "누락된 글꼴 스타일 {count}개가 저장된 모양대로 표시됩니다"}, "selectAffectedLayers": "레이어 선택", "retry": "글꼴 다시 시도", "retrying": "다시 시도 중…", "expandIssues": "글꼴 문제 표시", "collapseIssues": "글꼴 문제 숨기기", "noSubstitute": "사용 가능한 대체 글꼴 없음", "drawsAsSaved": "저장된 모양대로 표시됨. 편집하면 {family}(으)로 바뀝니다", "drawsAsSavedNoSubstitute": "저장된 모양대로 표시됨. 편집 시 대체 글꼴이 없습니다", "affectedLayer": "영향받는 레이어 1개", "affectedLayerCount": {"many": "영향받는 레이어 {count}개"}, "unsupportedFormatShort": "지원되지 않는 형식", "unsupportedFormat": "설치되어 있지만 OpenPencil에서 아직 렌더링할 수 없는 형식입니다"},
  "pl": {"issueFound": "Jeden krój czcionki jest niedostępny lub zastąpiony", "issuesFound": {"one": "{count} krój czcionki jest niedostępny lub zastąpiony", "few": "{count} kroje czcionek są niedostępne lub zastąpione", "many": "{count} krojów czcionek jest niedostępnych lub zastąpionych"}, "savedIssueFound": "1 brakujący krój nadal wygląda jak zapisany", "savedIssuesFound": {"one": "{count} brakujący krój nadal wygląda jak zapisany", "few": "{count} brakujące kroje nadal wyglądają jak zapisane", "many": "{count} brakujących krojów nadal wygląda jak zapisane"}, "selectAffectedLayers": "Wybierz warstwy", "retry": "Ponów ładowanie czcionek", "retrying": "Ponawianie…", "expandIssues": "Pokaż problemy z czcionkami", "collapseIssues": "Ukryj problemy z czcionkami", "noSubstitute": "brak dostępnego zamiennika", "drawsAsSaved": "wygląda jak zapisany; edycja przełącza na {family}", "drawsAsSavedNoSubstitute": "wygląda jak zapisany; przy edycji brak zamiennika", "affectedLayer": "1 warstwa z problemem", "affectedLayerCount": {"one": "{count} warstwa z problemem", "few": "{count} warstwy z problemem", "many": "{count} warstw z problemem"}, "unsupportedFormatShort": "nieobsługiwany format", "unsupportedFormat": "Zainstalowany, ale w formacie, którego OpenPencil jeszcze nie obsługuje"},
  "pt-BR": {"issueFound": "1 estilo de fonte está indisponível ou foi substituído", "issuesFound": {"one": "{count} estilo de fonte está indisponível ou foi substituído", "many": "{count} estilos de fonte estão indisponíveis ou foram substituídos"}, "savedIssueFound": "1 estilo de fonte ausente ainda aparece como foi salvo", "savedIssuesFound": {"one": "{count} estilo de fonte ausente ainda aparece como foi salvo", "many": "{count} estilos de fonte ausentes ainda aparecem como foram salvos"}, "selectAffectedLayers": "Selecionar camadas", "retry": "Tentar fontes novamente", "retrying": "Tentando novamente…", "expandIssues": "Mostrar problemas de fontes", "collapseIssues": "Ocultar problemas de fontes", "noSubstitute": "nenhum substituto disponível", "drawsAsSaved": "aparece como foi salvo; ao editar muda para {family}", "drawsAsSavedNoSubstitute": "aparece como foi salvo; ao editar não há substituto", "affectedLayer": "1 camada afetada", "affectedLayerCount": {"one": "{count} camada afetada", "many": "{count} camadas afetadas"}, "unsupportedFormatShort": "formato não compatível", "unsupportedFormat": "Instalada, mas em um formato que o OpenPencil ainda não consegue desenhar"},
  "ru": {"issueFound": "Одно начертание недоступно или заменено", "issuesFound": {"one": "{count} начертание недоступно или заменено", "few": "{count} начертания недоступны или заменены", "many": "{count} начертаний недоступны или заменены"}, "savedIssueFound": "Одно отсутствующее начертание показано как сохранено", "savedIssuesFound": {"one": "{count} отсутствующее начертание показано как сохранено", "few": "{count} отсутствующих начертания показаны как сохранены", "many": "{count} отсутствующих начертаний показаны как сохранены"}, "selectAffectedLayers": "Выбрать слои", "retry": "Повторить загрузку шрифтов", "retrying": "Повторная попытка…", "expandIssues": "Показать проблемы со шрифтами", "collapseIssues": "Скрыть проблемы со шрифтами", "noSubstitute": "замена недоступна", "drawsAsSaved": "выглядит как сохранено; при правке станет {family}", "drawsAsSavedNoSubstitute": "выглядит как сохранено; при правке замены нет", "affectedLayer": "1 затронутый слой", "affectedLayerCount": {"one": "{count} затронутый слой", "few": "{count} затронутых слоя", "many": "{count} затронутых слоёв"}, "unsupportedFormatShort": "неподдерживаемый формат", "unsupportedFormat": "Установлен, но в формате, который OpenPencil пока не умеет отображать"},
  "zh-CN": {"issueFound": "1 个字体样式不可用或已被替换", "issuesFound": {"many": "{count} 个字体样式不可用或已被替换"}, "savedIssueFound": "1 个缺失的字体样式仍按保存时的样子显示", "savedIssuesFound": {"many": "{count} 个缺失的字体样式仍按保存时的样子显示"}, "selectAffectedLayers": "选择受影响图层", "retry": "重试字体", "retrying": "正在重试…", "expandIssues": "显示字体问题", "collapseIssues": "隐藏字体问题", "noSubstitute": "没有可用的替代字体", "drawsAsSaved": "按保存时的样子显示；编辑后将改用 {family}", "drawsAsSavedNoSubstitute": "按保存时的样子显示；编辑后没有替代字体", "affectedLayer": "1 个受影响图层", "affectedLayerCount": {"many": "{count} 个受影响图层"}, "unsupportedFormatShort": "不支持的格式", "unsupportedFormat": "已安装，但 OpenPencil 暂时无法绘制这种字体格式"}
};

// What the missing-font notice says, as in FontStatusBanner.vue.
export function fontNotice(code, issues) {
  const text = fontIssueLabels[code], count = issues.length;
  const saved = issues.every(issue => issue.status === "saved-glyphs");
  const order = new Intl.Collator(code).compare;
  return {
    saved,
    headline: saved
      ? count === 1 ? text.savedIssueFound : plural(code, text.savedIssuesFound, count)
      : count === 1 ? text.issueFound : plural(code, text.issuesFound, count),
    select: text.selectAffectedLayers, retry: text.retry, retrying: text.retrying,
    show: text.expandIssues, hide: text.collapseIssues,
    rows: [...issues].sort((a, b) => order(a.family, b.family) || order(a.name, b.name)).map(issue => ({
      name: issue.family + " " + issue.name,
      detail: (issue.status !== "saved-glyphs"
        ? issue.substitute ? // The marks keep two Latin names in right-to-left order.
          (code === "ar" ? "\u200f ← \u200f" : " → ") + issue.substitute : " — " + text.noSubstitute
        : " · " + (issue.substitute ? text.drawsAsSaved.replace("{family}", () => issue.substitute) : text.drawsAsSavedNoSubstitute)) +
        (issue.unsupported ? " · " + text.unsupportedFormatShort : ""),
      hint: issue.unsupported ? text.unsupportedFormat : "",
      layers: issue.layers === 1 ? text.affectedLayer : plural(code, text.affectedLayerCount, issue.layers),
    })),
  };
}

export const behaviourPlaybackLabels = {
  en: ["Preview interactions", "End interaction preview"],
  ar: ["معاينة التفاعلات", "إنهاء معاينة التفاعلات"],
  de: ["Interaktionen testen", "Interaktionsvorschau beenden"],
  es: ["Previsualizar interacciones", "Cerrar vista previa de interacciones"],
  fr: ["Prévisualiser les interactions", "Fermer l’aperçu des interactions"],
  it: ["Visualizza anteprima delle interazioni", "Chiudi anteprima delle interazioni"],
  ja: ["インタラクションをプレビュー", "インタラクションのプレビューを終了"],
  ko: ["상호작용 미리보기", "상호작용 미리보기 종료"],
  pl: ["Podgląd interakcji", "Zakończ podgląd interakcji"],
  "pt-BR": ["Prévia das interações", "Encerrar prévia das interações"],
  ru: ["Предпросмотр взаимодействий", "Закрыть предпросмотр взаимодействий"],
  "zh-CN": ["预览交互", "结束交互预览"],
};

export const motionScrubLabels = {
  en: ["Scrub motion", "End motion preview", "Time (s)", "Play motion", "Pause motion"],
  ar: ["معاينة الحركة", "إنهاء معاينة الحركة", "الوقت (ث)", "تشغيل الحركة", "إيقاف الحركة مؤقتًا"],
  de: ["Bewegung prüfen", "Bewegungsvorschau beenden", "Zeit (s)", "Bewegung abspielen", "Bewegung pausieren"],
  es: ["Explorar movimiento", "Cerrar vista previa de movimiento", "Tiempo (s)", "Reproducir movimiento", "Pausar movimiento"],
  fr: ["Parcourir l’animation", "Fermer l’aperçu de l’animation", "Temps (s)", "Lire l’animation", "Mettre l’animation en pause"],
  it: ["Esplora animazione", "Chiudi anteprima animazione", "Tempo (s)", "Riproduci animazione", "Metti in pausa l’animazione"],
  ja: ["モーションをスクラブ", "モーションのプレビューを終了", "時間（秒）", "モーションを再生", "モーションを一時停止"],
  ko: ["모션 탐색", "모션 미리보기 종료", "시간(초)", "모션 재생", "모션 일시 정지"],
  pl: ["Przewiń animację", "Zakończ podgląd animacji", "Czas (s)", "Odtwórz animację", "Wstrzymaj animację"],
  "pt-BR": ["Percorrer animação", "Encerrar prévia da animação", "Tempo (s)", "Reproduzir animação", "Pausar animação"],
  ru: ["Прокрутить анимацию", "Закрыть предпросмотр анимации", "Время (с)", "Воспроизвести анимацию", "Приостановить анимацию"],
  "zh-CN": ["拖动查看动画", "结束动画预览", "时间（秒）", "播放动画", "暂停动画"],
};

export function speakerNotesLabels(language) {
  const labels = presentationLabels[language] ?? presentationLabels.en;
  return { slideLabel: labels[4], notesLabel: labels[8] };
}

export const slideMoveLabels = {
  en: ["Move earlier", "Move later"],
  ar: ["نقل إلى موضع سابق", "نقل إلى موضع لاحق"],
  de: ["Nach vorne", "Nach hinten"],
  es: ["Mover antes", "Mover después"],
  fr: ["Avancer", "Reculer"],
  it: ["Sposta prima", "Sposta dopo"],
  ja: ["前に移動", "後ろに移動"],
  ko: ["앞으로 이동", "뒤로 이동"],
  pl: ["Przenieś wcześniej", "Przenieś później"],
  "pt-BR": ["Mover antes", "Mover depois"],
  ru: ["Переместить раньше", "Переместить позже"],
  "zh-CN": ["前移", "后移"],
};

export const slideAddFirstLabels = {
  en: "Add first slide",
  ar: "إضافة الشريحة الأولى",
  de: "Erste Folie hinzufügen",
  es: "Añadir primera diapositiva",
  fr: "Ajouter la première diapositive",
  it: "Aggiungi la prima diapositiva",
  ja: "最初のスライドを追加",
  ko: "첫 슬라이드 추가",
  pl: "Dodaj pierwszy slajd",
  "pt-BR": "Adicionar primeiro slide",
  ru: "Добавить первый слайд",
  "zh-CN": "添加第一张幻灯片",
};

export const slideAddLabels = {
  en: "Add slide after",
  ar: "إضافة شريحة بعدها",
  de: "Folie danach einfügen",
  es: "Añadir diapositiva después",
  fr: "Ajouter une diapositive après",
  it: "Aggiungi diapositiva dopo",
  ja: "後ろにスライドを追加",
  ko: "뒤에 슬라이드 추가",
  pl: "Dodaj slajd po bieżącym",
  "pt-BR": "Adicionar slide depois",
  ru: "Добавить слайд после текущего",
  "zh-CN": "在后面添加幻灯片",
};

export const slideResizeLabels = {
  en: ["Scale content", "Resize slide"],
  ar: ["تحجيم المحتوى", "تغيير حجم الشريحة"],
  de: ["Inhalt skalieren", "Foliengröße ändern"],
  es: ["Escalar contenido", "Cambiar tamaño de la diapositiva"],
  fr: ["Mettre le contenu à l’échelle", "Redimensionner la diapositive"],
  it: ["Ridimensiona contenuto", "Ridimensiona diapositiva"],
  ja: ["コンテンツを拡大・縮小", "スライドのサイズを変更"],
  ko: ["콘텐츠 크기 조정", "슬라이드 크기 변경"],
  pl: ["Skaluj zawartość", "Zmień rozmiar slajdu"],
  "pt-BR": ["Redimensionar conteúdo", "Redimensionar slide"],
  ru: ["Масштабировать содержимое", "Изменить размер слайда"],
  "zh-CN": ["缩放内容", "调整幻灯片大小"],
};

export const slideSizePresetLabels = {
  en: ["Slide size preset", "Custom", "Square", "Portrait"],
  ar: ["حجم الشريحة المحدد مسبقًا", "مخصص", "مربع", "عمودي"],
  de: ["Foliengrößenvorgabe", "Benutzerdefiniert", "Quadratisch", "Hochformat"],
  es: ["Tamaño de diapositiva preestablecido", "Personalizado", "Cuadrado", "Vertical"],
  fr: ["Taille de diapositive prédéfinie", "Personnalisé", "Carré", "Portrait"],
  it: ["Dimensione predefinita della diapositiva", "Personalizzato", "Quadrato", "Verticale"],
  ja: ["スライドサイズのプリセット", "カスタム", "正方形", "縦長"],
  ko: ["슬라이드 크기 프리셋", "사용자 지정", "정사각형", "세로"],
  pl: ["Ustawienie rozmiaru slajdu", "Niestandardowy", "Kwadratowy", "Pionowy"],
  "pt-BR": ["Tamanho de slide predefinido", "Personalizado", "Quadrado", "Retrato"],
  ru: ["Предустановка размера слайда", "Пользовательский", "Квадратный", "Книжный"],
  "zh-CN": ["幻灯片尺寸预设", "自定义", "正方形", "竖版"],
};

export const slideDuplicateLabels = {
  en: "Duplicate slide",
  ar: "تكرار الشريحة",
  de: "Folie duplizieren",
  es: "Duplicar diapositiva",
  fr: "Dupliquer la diapositive",
  it: "Duplica diapositiva",
  ja: "スライドを複製",
  ko: "슬라이드 복제",
  pl: "Duplikuj slajd",
  "pt-BR": "Duplicar slide",
  ru: "Дублировать слайд",
  "zh-CN": "复制幻灯片",
};

export const slideDeleteLabels = {
  en: "Delete slide",
  ar: "حذف الشريحة",
  de: "Folie löschen",
  es: "Eliminar diapositiva",
  fr: "Supprimer la diapositive",
  it: "Elimina diapositiva",
  ja: "スライドを削除",
  ko: "슬라이드 삭제",
  pl: "Usuń slajd",
  "pt-BR": "Excluir slide",
  ru: "Удалить слайд",
  "zh-CN": "删除幻灯片",
};

export const slideDestinationLabels = {
  en: ["Choose destination", "Move before", "Move after"],
  ar: ["اختر الوجهة", "نقل إلى ما قبلها", "نقل إلى ما بعدها"],
  de: ["Ziel auswählen", "Davor verschieben", "Dahinter verschieben"],
  es: ["Elegir destino", "Mover antes del destino", "Mover después del destino"],
  fr: ["Choisir la destination", "Déplacer avant", "Déplacer après"],
  it: ["Scegli destinazione", "Sposta prima della destinazione", "Sposta dopo la destinazione"],
  ja: ["移動先を選択", "移動先の前に移動", "移動先の後に移動"],
  ko: ["대상 선택", "대상 앞으로 이동", "대상 뒤로 이동"],
  pl: ["Wybierz cel", "Przenieś przed", "Przenieś za"],
  "pt-BR": ["Escolher destino", "Mover antes do destino", "Mover depois do destino"],
  ru: ["Выберите цель", "Переместить перед", "Переместить после"],
  "zh-CN": ["选择目标", "移至目标之前", "移至目标之后"],
};

export const slideRowLabels = {
  en: ["Row", "Move to previous row", "Move to next row", "Move to new row", "New row position", "At end", "Before row"],
  ar: ["الصف", "نقل إلى الصف السابق", "نقل إلى الصف التالي", "نقل إلى صف جديد", "موضع الصف الجديد", "في النهاية", "قبل الصف"],
  de: ["Zeile", "In die vorherige Zeile verschieben", "In die nächste Zeile verschieben", "In eine neue Zeile verschieben", "Position der neuen Zeile", "Am Ende", "Vor Zeile"],
  es: ["Fila", "Mover a la fila anterior", "Mover a la fila siguiente", "Mover a una fila nueva", "Posición de la fila nueva", "Al final", "Antes de la fila"],
  fr: ["Ligne", "Déplacer vers la ligne précédente", "Déplacer vers la ligne suivante", "Déplacer vers une nouvelle ligne", "Position de la nouvelle ligne", "À la fin", "Avant la ligne"],
  it: ["Riga", "Sposta nella riga precedente", "Sposta nella riga successiva", "Sposta in una nuova riga", "Posizione della nuova riga", "Alla fine", "Prima della riga"],
  ja: ["行", "前の行に移動", "次の行に移動", "新しい行に移動", "新しい行の位置", "末尾", "次の行の前："],
  ko: ["행", "이전 행으로 이동", "다음 행으로 이동", "새 행으로 이동", "새 행 위치", "맨 끝", "다음 행 앞:"],
  pl: ["Wiersz", "Przenieś do poprzedniego wiersza", "Przenieś do następnego wiersza", "Przenieś do nowego wiersza", "Pozycja nowego wiersza", "Na końcu", "Przed wierszem"],
  "pt-BR": ["Linha", "Mover para a linha anterior", "Mover para a próxima linha", "Mover para uma nova linha", "Posição da nova linha", "No final", "Antes da linha"],
  ru: ["Ряд", "Переместить в предыдущий ряд", "Переместить в следующий ряд", "Переместить в новый ряд", "Положение нового ряда", "В конце", "Перед рядом"],
  "zh-CN": ["行", "移至上一行", "移至下一行", "移至新行", "新行位置", "末尾", "在此行之前："],
};

export const slideFilmstripLabels = {
  en: ["Slides", "Skipped", "Collapse section", "Expand section"],
  ar: ["الشرائح", "تم التخطي", "طي القسم", "توسيع القسم"],
  de: ["Folien", "Übersprungen", "Abschnitt einklappen", "Abschnitt ausklappen"],
  es: ["Diapositivas", "Omitida", "Contraer sección", "Expandir sección"],
  fr: ["Diapositives", "Ignorée", "Réduire la section", "Développer la section"],
  it: ["Diapositive", "Saltata", "Comprimi sezione", "Espandi sezione"],
  ja: ["スライド", "スキップ済み", "セクションを折りたたむ", "セクションを展開"],
  ko: ["슬라이드", "건너뜀", "섹션 접기", "섹션 펼치기"],
  pl: ["Slajdy", "Pominięty", "Zwiń sekcję", "Rozwiń sekcję"],
  "pt-BR": ["Slides", "Ignorado", "Recolher seção", "Expandir seção"],
  ru: ["Слайды", "Пропущен", "Свернуть раздел", "Развернуть раздел"],
  "zh-CN": ["幻灯片", "已跳过", "折叠分区", "展开分区"],
};

export const slideStageLabels = {
  en: ["Slide view", "Grid view"],
  ar: ["عرض الشريحة", "عرض الشبكة"],
  de: ["Folienansicht", "Rasteransicht"],
  es: ["Vista de diapositiva", "Vista de cuadrícula"],
  fr: ["Vue diapositive", "Vue grille"],
  it: ["Vista diapositiva", "Vista griglia"],
  ja: ["スライド表示", "グリッド表示"],
  ko: ["슬라이드 보기", "그리드 보기"],
  pl: ["Widok slajdu", "Widok siatki"],
  "pt-BR": ["Visualização de slide", "Visualização em grade"],
  ru: ["Вид слайда", "Вид сетки"],
  "zh-CN": ["幻灯片视图", "网格视图"],
};

export const slideSkipLabels = {
  en: ["Skip slide", "Unskip slide"],
  ar: ["تخطي الشريحة", "إظهار الشريحة في العرض"],
  de: ["Folie überspringen", "Folie wieder anzeigen"],
  es: ["Omitir diapositiva", "Volver a mostrar diapositiva"],
  fr: ["Ignorer la diapositive", "Réinclure la diapositive"],
  it: ["Salta diapositiva", "Includi di nuovo la diapositiva"],
  ja: ["スライドをスキップ", "スライドのスキップを解除"],
  ko: ["슬라이드 건너뛰기", "슬라이드 건너뛰기 해제"],
  pl: ["Pomiń slajd", "Pokaż ponownie slajd"],
  "pt-BR": ["Pular slide", "Voltar a exibir slide"],
  ru: ["Пропустить слайд", "Снова показывать слайд"],
  "zh-CN": ["跳过幻灯片", "取消跳过幻灯片"],
};

export const presentationLabels = {
  en: ["Present", "Close presentation", "Previous slide", "Next slide", "Slide", "Time (s)", "Play", "Pause", "Speaker notes"],
  ar: ["عرض تقديمي", "إغلاق العرض", "الشريحة السابقة", "الشريحة التالية", "الشريحة", "الوقت (ث)", "تشغيل", "إيقاف مؤقت", "ملاحظات المتحدث"],
  de: ["Präsentieren", "Präsentation schließen", "Vorherige Folie", "Nächste Folie", "Folie", "Zeit (s)", "Abspielen", "Pausieren", "Vortragsnotizen"],
  es: ["Presentar", "Cerrar presentación", "Diapositiva anterior", "Diapositiva siguiente", "Diapositiva", "Tiempo (s)", "Reproducir", "Pausar", "Notas del presentador"],
  fr: ["Présenter", "Fermer la présentation", "Diapositive précédente", "Diapositive suivante", "Diapositive", "Temps (s)", "Lire", "Mettre en pause", "Notes du présentateur"],
  it: ["Presenta", "Chiudi presentazione", "Diapositiva precedente", "Diapositiva successiva", "Diapositiva", "Tempo (s)", "Riproduci", "Metti in pausa", "Note del relatore"],
  ja: ["プレゼンテーション", "プレゼンテーションを閉じる", "前のスライド", "次のスライド", "スライド", "時間（秒）", "再生", "一時停止", "スピーカーノート"],
  ko: ["프레젠테이션", "프레젠테이션 닫기", "이전 슬라이드", "다음 슬라이드", "슬라이드", "시간(초)", "재생", "일시 정지", "발표자 노트"],
  pl: ["Prezentuj", "Zamknij prezentację", "Poprzedni slajd", "Następny slajd", "Slajd", "Czas (s)", "Odtwórz", "Wstrzymaj", "Notatki prelegenta"],
  "pt-BR": ["Apresentar", "Fechar apresentação", "Slide anterior", "Próximo slide", "Slide", "Tempo (s)", "Reproduzir", "Pausar", "Notas do apresentador"],
  ru: ["Показать презентацию", "Закрыть презентацию", "Предыдущий слайд", "Следующий слайд", "Слайд", "Время (с)", "Воспроизвести", "Приостановить", "Заметки докладчика"],
  "zh-CN": ["演示", "关闭演示", "上一张幻灯片", "下一张幻灯片", "幻灯片", "时间（秒）", "播放", "暂停", "演讲者备注"],
};

const presenterLabels = {
  en: ["Speaker window", "Elapsed time", "Allow pop-ups to open the speaker window.", "Restart timer", "Exit presentation", "Previous", "Next", "Next slide", "End of presentation", "No notes for this slide", "Smaller notes", "Larger notes", "Presentation ended", "Waiting for presentation", "Step {played} of {steps}", "Slide {number}", "Slides"],
  ar: ["نافذة المتحدث", "الوقت المنقضي", "اسمح بالنوافذ المنبثقة لفتح نافذة المتحدث.", "إعادة تشغيل المؤقت", "إنهاء العرض", "السابق", "التالي", "الشريحة التالية", "نهاية العرض", "لا توجد ملاحظات لهذه الشريحة", "تصغير الملاحظات", "تكبير الملاحظات", "انتهى العرض", "في انتظار العرض", "الخطوة {played} من {steps}", "الشريحة {number}", "الشرائح"],
  de: ["Sprecherfenster", "Verstrichene Zeit", "Erlaube Pop-ups, um das Sprecherfenster zu öffnen.", "Timer neu starten", "Präsentation beenden", "Zurück", "Weiter", "Nächste Folie", "Ende der Präsentation", "Keine Notizen zu dieser Folie", "Notizen kleiner", "Notizen größer", "Die Präsentation ist beendet", "Warten auf die Präsentation", "Schritt {played} von {steps}", "Folie {number}", "Folien"],
  es: ["Ventana del presentador", "Tiempo transcurrido", "Permite las ventanas emergentes para abrir la ventana del presentador.", "Reiniciar temporizador", "Salir de la presentación", "Anterior", "Siguiente", "Siguiente diapositiva", "Fin de la presentación", "No hay notas para esta diapositiva", "Notas más pequeñas", "Notas más grandes", "La presentación ha terminado", "Esperando la presentación", "Paso {played} de {steps}", "Diapositiva {number}", "Diapositivas"],
  fr: ["Fenêtre du présentateur", "Temps écoulé", "Autorisez les fenêtres contextuelles pour ouvrir la fenêtre du présentateur.", "Relancer le minuteur", "Quitter la présentation", "Précédent", "Suivant", "Diapositive suivante", "Fin de la présentation", "Aucune note pour cette diapositive", "Notes plus petites", "Notes plus grandes", "La présentation est terminée", "En attente de la présentation", "Étape {played} sur {steps}", "Diapositive {number}", "Diapositives"],
  it: ["Finestra del relatore", "Tempo trascorso", "Consenti i popup per aprire la finestra del relatore.", "Riavvia il timer", "Esci dalla presentazione", "Indietro", "Avanti", "Diapositiva successiva", "Fine della presentazione", "Nessuna nota per questa diapositiva", "Note più piccole", "Note più grandi", "La presentazione è terminata", "In attesa della presentazione", "Passaggio {played} di {steps}", "Diapositiva {number}", "Diapositive"],
  ja: ["スピーカーウィンドウ", "経過時間", "スピーカーウィンドウを開くにはポップアップを許可してください。", "タイマーをリセット", "プレゼンテーションを終了", "前へ", "次へ", "次のスライド", "プレゼンテーションの終わり", "このスライドにはノートがありません", "ノートを小さく", "ノートを大きく", "プレゼンテーションは終了しました", "プレゼンテーションを待っています", "ステップ {played} / {steps}", "スライド {number}", "スライド"],
  ko: ["발표자 창", "경과 시간", "발표자 창을 열려면 팝업을 허용하세요.", "타이머 다시 시작", "발표 종료", "이전", "다음", "다음 슬라이드", "발표 끝", "이 슬라이드에는 노트가 없습니다", "노트 작게", "노트 크게", "발표가 종료되었습니다", "발표 대기 중", "단계 {played} / {steps}", "슬라이드 {number}", "슬라이드"],
  pl: ["Okno prelegenta", "Czas trwania", "Zezwól na wyskakujące okna, aby otworzyć okno prelegenta.", "Uruchom stoper od nowa", "Zakończ prezentację", "Wstecz", "Dalej", "Następny slajd", "Koniec prezentacji", "Brak notatek do tego slajdu", "Mniejsze notatki", "Większe notatki", "Prezentacja się zakończyła", "Oczekiwanie na prezentację", "Krok {played} z {steps}", "Slajd {number}", "Slajdy"],
  "pt-BR": ["Janela do apresentador", "Tempo decorrido", "Permita pop-ups para abrir a janela do apresentador.", "Reiniciar cronômetro", "Sair da apresentação", "Anterior", "Próximo", "Próximo slide", "Fim da apresentação", "Nenhuma nota para este slide", "Notas menores", "Notas maiores", "A apresentação terminou", "Aguardando a apresentação", "Etapa {played} de {steps}", "Slide nº {number}", "Todos os slides"],
  ru: ["Окно докладчика", "Прошедшее время", "Разрешите всплывающие окна, чтобы открыть окно докладчика.", "Перезапустить таймер", "Завершить показ", "Назад", "Далее", "Следующий слайд", "Конец показа", "К этому слайду нет заметок", "Уменьшить заметки", "Увеличить заметки", "Показ завершён", "Ожидание показа", "Шаг {played} из {steps}", "Слайд {number}", "Слайды"],
  "zh-CN": ["演讲者窗口", "已用时间", "请允许弹出窗口以打开演讲者窗口。", "重新计时", "退出演示", "上一个", "下一个", "下一张幻灯片", "演示结束", "此幻灯片没有备注", "缩小备注", "放大备注", "演示已结束", "正在等待演示", "第 {played} 步，共 {steps} 步", "幻灯片 {number}", "幻灯片"],
};

export function speakerWindowLabels(language) {
  const [open, elapsed, blocked, restart, exit, previous, next, nextSlide, end, noNotes, smaller, larger,
    ended, waiting, build, slide, slides] = presenterLabels[language] ?? presenterLabels.en;
  const [, , , , , , , , notes] = presentationLabels[language] ?? presentationLabels.en;
  return { open, elapsed, blocked, restart, exit, previous, next, nextSlide, end, noNotes, smaller, larger,
    ended, waiting, build, slide, slides, notes };
}

export const motionLabels = {
  "en": "Animations|Follow system|Off",
  "ar": "الحركات|اتباع النظام|إيقاف",
  "de": "Animationen|Systemeinstellung|Aus",
  "es": "Animaciones|Seguir al sistema|Desactivadas",
  "fr": "Animations|Suivre le système|Désactivées",
  "it": "Animazioni|Segui il sistema|Disattivate",
  "ja": "アニメーション|システム設定に従う|オフ",
  "ko": "애니메이션|시스템 설정 따름|끔",
  "pl": "Animacje|Zgodnie z systemem|Wyłączone",
  "pt-BR": "Animações|Seguir o sistema|Desativadas",
  "ru": "Анимации|Как в системе|Выключены",
  "zh-CN": "动画|跟随系统|关闭"
};

// The first six fields follow the pinned catalogs. The remaining five describe
// this dialog, its local limit and storage failures.
export const settingsLabels = {
  "en": [
    "Language|Number of recent files|Custom…|Enter a whole number from 1 to 1000.|Apply|Done",
    "General settings|Home and New tabs · Limit {count}|Reset to 10|Could not save language.|Could not save this setting on this device.",
  ].join("|"),
  "ar": [
    "اللغة|عدد الملفات الأخيرة|مخصص…|أدخل عددًا صحيحًا من 1 إلى 1000.|تطبيق|تم",
    "الإعدادات العامة|الرئيسية وعلامات التبويب الجديدة · الحد {count}|إعادة الضبط إلى 10|تعذر حفظ اللغة.|تعذر حفظ هذا الإعداد على هذا الجهاز.",
    "عكس اتجاه الواجهة|إعادة التعيين إلى الافتراضي",
    "ترتيب اللوحات والقوائم وعناصر التحكم من اليمين إلى اليسار كما تُقرأ اللغة. تبقى لوحة الرسم والإحداثيات والكود من اليسار إلى اليمين.",
  ].join("|"),
  "de": [
    "Sprache|Anzahl zuletzt verwendeter Dateien|Benutzerdefiniert…|Gib eine ganze Zahl zwischen 1 und 1000 ein.|Anwenden|Fertig",
    "Allgemeine Einstellungen|Startseite und neue Tabs · Maximal {count}|Auf 10 zurücksetzen|Sprache konnte nicht gespeichert werden.|Diese Einstellung konnte auf diesem Gerät nicht gespeichert werden.",
  ].join("|"),
  "es": [
    "Idioma|Número de archivos recientes|Personalizado…|Introduce un número entero entre 1 y 1000.|Aplicar|Hecho",
    "Ajustes generales|Inicio y pestañas nuevas · Máximo {count}|Restablecer a 10|No se pudo guardar el idioma.|No se pudo guardar este ajuste en el dispositivo.",
  ].join("|"),
  "fr": [
    "Langue|Nombre de fichiers récents|Personnalisé…|Saisissez un nombre entier entre 1 et 1000.|Appliquer|Terminé",
    "Paramètres généraux|Accueil et nouveaux onglets · Maximum {count}|Rétablir à 10|Impossible d’enregistrer la langue.|Impossible d’enregistrer ce paramètre sur cet appareil.",
  ].join("|"),
  "it": [
    "Lingua|Numero di file recenti|Personalizzato…|Inserisci un numero intero da 1 a 1000.|Applica|Fatto",
    "Impostazioni generali|Pagina iniziale e nuove schede · Massimo {count}|Ripristina a 10|Impossibile salvare la lingua.|Impossibile salvare questa impostazione sul dispositivo.",
  ].join("|"),
  "ja": [
    "言語|最近使ったファイルの数|カスタム…|1 から 1000 までの整数を入力してください。|適用|完了",
    "一般設定|ホームと新しいタブ · 上限 {count} 件|10 に戻す|言語を保存できませんでした。|このデバイスに設定を保存できませんでした。",
  ].join("|"),
  "ko": [
    "언어|최근 파일 수|사용자 지정…|1에서 1000 사이의 정수를 입력하세요.|적용|완료",
    "일반 설정|홈 및 새 탭 · 최대 {count}개|10으로 재설정|언어를 저장할 수 없습니다.|이 기기에 설정을 저장할 수 없습니다.",
  ].join("|"),
  "pl": [
    "Język|Liczba ostatnich plików|Własna…|Wpisz liczbę całkowitą od 1 do 1000.|Zastosuj|Gotowe",
    "Ustawienia ogólne|Strona główna i nowe karty · Limit {count}|Przywróć 10|Nie udało się zapisać języka.|Nie udało się zapisać tego ustawienia na urządzeniu.",
  ].join("|"),
  "pt-BR": [
    "Idioma|Número de arquivos recentes|Personalizado…|Digite um número inteiro de 1 a 1000.|Aplicar|Concluído",
    "Configurações gerais|Início e novas abas · Limite de {count}|Redefinir para 10|Não foi possível salvar o idioma.|Não foi possível salvar esta configuração neste dispositivo.",
  ].join("|"),
  "ru": [
    "Язык|Количество недавних файлов|Другое…|Введите целое число от 1 до 1000.|Применить|Готово",
    "Общие настройки|Главная и новые вкладки · Лимит {count}|Вернуть 10|Не удалось сохранить язык.|Не удалось сохранить эту настройку на устройстве.",
  ].join("|"),
  "zh-CN": [
    "语言|最近文件数量|自定义…|请输入 1 到 1000 之间的整数。|应用|完成",
    "常规设置|主页和新标签页 · 最多 {count} 个|重置为 10|无法保存语言。|无法在此设备上保存此设置。",
  ].join("|"),
};

export const editLabels = {
  "en": { rectangle: "Rectangle", polygon: "Polygon", star: "Star", undo: "Undo", redo: "Redo", selectAll: "Select all", selectInverse: "Select inverse" },
  "ar": { rectangle: "مستطيل", polygon: "مضلّع", star: "نجمة", undo: "تراجع", redo: "إعادة", selectAll: "تحديد الكل", selectInverse: "عكس التحديد" },
  "de": { rectangle: "Rechteck", polygon: "Polygon", star: "Stern", undo: "Rückgängig", redo: "Wiederholen", selectAll: "Alles auswählen", selectInverse: "Auswahl umkehren" },
  "es": { rectangle: "Rectángulo", polygon: "Polígono", star: "Estrella", undo: "Deshacer", redo: "Rehacer", selectAll: "Seleccionar todo", selectInverse: "Invertir selección" },
  "fr": { rectangle: "Rectangle", polygon: "Polygone", star: "Étoile", undo: "Annuler", redo: "Rétablir", selectAll: "Tout sélectionner", selectInverse: "Inverser la sélection" },
  "it": { rectangle: "Rettangolo", polygon: "Poligono", star: "Stella", undo: "Annulla", redo: "Ripeti", selectAll: "Seleziona tutto", selectInverse: "Inverti selezione" },
  "ja": { rectangle: "長方形", polygon: "多角形", star: "スター", undo: "元に戻す", redo: "やり直し", selectAll: "すべて選択", selectInverse: "選択範囲を反転" },
  "ko": { rectangle: "사각형", polygon: "다각형", star: "별", undo: "실행 취소", redo: "다시 실행", selectAll: "모두 선택", selectInverse: "선택 반전" },
  "pl": { rectangle: "Prostokąt", polygon: "Wielokąt", star: "Gwiazda", undo: "Cofnij", redo: "Ponów", selectAll: "Zaznacz wszystko", selectInverse: "Odwróć zaznaczenie" },
  "pt-BR": { rectangle: "Retângulo", polygon: "Polígono", star: "Estrela", undo: "Desfazer", redo: "Refazer", selectAll: "Selecionar tudo", selectInverse: "Inverter seleção" },
  "ru": { rectangle: "Прямоугольник", polygon: "Многоугольник", star: "Звезда", undo: "Отменить", redo: "Повторить", selectAll: "Выделить всё", selectInverse: "Инвертировать выделение" },
  "zh-CN": { rectangle: "矩形", polygon: "多边形", star: "星形", undo: "撤销", redo: "重做", selectAll: "全选", selectInverse: "反向选择" },
};

export const newBoardLabels = {
  en: "New board", ar: "لوحة جديدة", de: "Neues Board", es: "Nuevo tablero",
  fr: "Nouveau tableau", it: "Nuova lavagna", ja: "新規ボード", ko: "새 보드",
  pl: "Nowa tablica", "pt-BR": "Novo quadro", ru: "Новая доска", "zh-CN": "新建白板",
};

export const roomClusterLabels = {
  "en": "Comments: {count}",
  "ar": "التعليقات: {count}",
  "de": "Kommentare: {count}",
  "es": "Comentarios: {count}",
  "fr": "Commentaires : {count}",
  "it": "Commenti: {count}",
  "ja": "コメント: {count}",
  "ko": "댓글: {count}",
  "pl": "Komentarze: {count}",
  "pt-BR": "Comentários: {count}",
  "ru": "Комментарии: {count}",
  "zh-CN": "评论：{count}",
};

export const roomCommentLabels = {
  "en": ["Comments", "Add a comment", "Post comment", "Could not post the comment. Try again."],
  "ar": ["التعليقات", "أضف تعليقًا", "نشر التعليق", "تعذّر نشر التعليق. حاول مرة أخرى."],
  "de": ["Kommentare", "Kommentar hinzufügen", "Kommentar senden", "Kommentar konnte nicht gesendet werden. Versuche es erneut."],
  "es": ["Comentarios", "Añadir un comentario", "Publicar comentario", "No se pudo publicar el comentario. Vuelve a intentarlo."],
  "fr": ["Commentaires", "Ajouter un commentaire", "Publier le commentaire", "Impossible de publier le commentaire. Réessayez."],
  "it": ["Commenti", "Aggiungi un commento", "Pubblica commento", "Impossibile pubblicare il commento. Riprova."],
  "ja": ["コメント一覧", "コメントを追加", "コメントを投稿", "コメントを投稿できませんでした。もう一度お試しください。"],
  "ko": ["댓글", "댓글 추가", "댓글 게시", "댓글을 게시할 수 없습니다. 다시 시도하세요."],
  "pl": ["Komentarze", "Dodaj komentarz", "Opublikuj komentarz", "Nie udało się opublikować komentarza. Spróbuj ponownie."],
  "pt-BR": ["Comentários", "Adicionar um comentário", "Publicar comentário", "Não foi possível publicar o comentário. Tente novamente."],
  "ru": ["Комментарии", "Добавить комментарий", "Отправить комментарий", "Не удалось отправить комментарий. Повторите попытку."],
  "zh-CN": ["评论列表", "添加评论", "发表评论", "无法发表评论。请重试。"],
};

export const roomMoreActionsLabels = {
  "en": "More actions",
  "ar": "مزيد من الإجراءات",
  "de": "Weitere Aktionen",
  "es": "Más acciones",
  "fr": "Plus d’actions",
  "it": "Altre azioni",
  "ja": "その他の操作",
  "ko": "추가 작업",
  "pl": "Więcej działań",
  "pt-BR": "Mais ações",
  "ru": "Другие действия",
  "zh-CN": "更多操作",
};

export const roomCopyTextLabels = {
  "en": "Copy text",
  "ar": "نسخ النص",
  "de": "Text kopieren",
  "es": "Copiar texto",
  "fr": "Copier le texte",
  "it": "Copia testo",
  "ja": "テキストをコピー",
  "ko": "텍스트 복사",
  "pl": "Kopiuj tekst",
  "pt-BR": "Copiar texto",
  "ru": "Копировать текст",
  "zh-CN": "复制文本",
};

export const roomDeleteLabels = {
  "en": ["Delete", "Delete comment?", "This removes the comment and all of its replies for everyone.", "Comment deleted", "Could not delete the comment. Try again."],
  "ar": ["حذف", "هل تريد حذف التعليق؟", "يؤدي هذا إلى إزالة التعليق وجميع ردوده لدى الجميع.", "تم حذف التعليق", "تعذّر حذف التعليق. حاول مرة أخرى."],
  "de": ["Löschen", "Kommentar löschen?", "Damit werden der Kommentar und alle Antworten für alle entfernt.", "Kommentar gelöscht", "Kommentar konnte nicht gelöscht werden. Versuche es erneut."],
  "es": ["Eliminar", "¿Eliminar comentario?", "Se eliminarán el comentario y todas sus respuestas para todos.", "Comentario eliminado", "No se pudo eliminar el comentario. Vuelve a intentarlo."],
  "fr": ["Supprimer", "Supprimer le commentaire ?", "Le commentaire et toutes ses réponses seront supprimés pour tout le monde.", "Commentaire supprimé", "Impossible de supprimer le commentaire. Réessayez."],
  "it": ["Elimina", "Eliminare il commento?", "Il commento e tutte le sue risposte verranno rimossi per tutti.", "Commento eliminato", "Impossibile eliminare il commento. Riprova."],
  "ja": ["削除", "コメントを削除しますか？", "コメントとすべての返信が全員から削除されます。", "コメントを削除しました", "コメントを削除できませんでした。もう一度お試しください。"],
  "ko": ["삭제", "댓글을 삭제하시겠습니까?", "모든 사용자에게서 이 댓글과 모든 답글이 삭제됩니다.", "댓글을 삭제했습니다", "댓글을 삭제할 수 없습니다. 다시 시도하세요."],
  "pl": ["Usuń", "Usunąć komentarz?", "Komentarz i wszystkie odpowiedzi zostaną usunięte dla wszystkich.", "Usunięto komentarz", "Nie udało się usunąć komentarza. Spróbuj ponownie."],
  "pt-BR": ["Excluir", "Excluir comentário?", "Isso remove o comentário e todas as respostas dele para todas as pessoas.", "Comentário excluído", "Não foi possível excluir o comentário. Tente novamente."],
  "ru": ["Удалить", "Удалить комментарий?", "Комментарий и все ответы будут удалены для всех.", "Комментарий удалён", "Не удалось удалить комментарий. Повторите попытку."],
  "zh-CN": ["删除", "删除评论？", "这会为所有人删除该评论及其全部回复。", "评论已删除", "无法删除评论。请重试。"],
};

export const roomDeleteReplyLabels = {
  "en": ["Delete reply", "Could not delete the reply. Try again."],
  "ar": ["حذف الرد", "تعذّر حذف الرد. حاول مرة أخرى."],
  "de": ["Antwort löschen", "Antwort konnte nicht gelöscht werden. Versuche es erneut."],
  "es": ["Eliminar respuesta", "No se pudo eliminar la respuesta. Vuelve a intentarlo."],
  "fr": ["Supprimer la réponse", "Impossible de supprimer la réponse. Réessayez."],
  "it": ["Elimina risposta", "Impossibile eliminare la risposta. Riprova."],
  "ja": ["返信を削除", "返信を削除できませんでした。もう一度お試しください。"],
  "ko": ["답글 삭제", "답글을 삭제할 수 없습니다. 다시 시도하세요."],
  "pl": ["Usuń odpowiedź", "Nie udało się usunąć odpowiedzi. Spróbuj ponownie."],
  "pt-BR": ["Excluir resposta", "Não foi possível excluir a resposta. Tente novamente."],
  "ru": ["Удалить ответ", "Не удалось удалить ответ. Повторите попытку."],
  "zh-CN": ["删除回复", "无法删除回复。请重试。"],
};

export const roomHideLabels = {
  "en": "Hide comments",
  "ar": "إخفاء التعليقات",
  "de": "Kommentare ausblenden",
  "es": "Ocultar comentarios",
  "fr": "Masquer les commentaires",
  "it": "Nascondi commenti",
  "ja": "コメントを非表示",
  "ko": "댓글 숨기기",
  "pl": "Ukryj komentarze",
  "pt-BR": "Ocultar comentários",
  "ru": "Скрыть комментарии",
  "zh-CN": "隐藏评论",
};

export const roomSortLabels = {
  "en": ["Filter and sort", "Newest first", "Oldest first"],
  "ar": ["تصفية وفرز", "الأحدث أولًا", "الأقدم أولًا"],
  "de": ["Filtern und sortieren", "Neueste zuerst", "Älteste zuerst"],
  "es": ["Filtrar y ordenar", "Más recientes primero", "Más antiguos primero"],
  "fr": ["Filtrer et trier", "Plus récents d’abord", "Plus anciens d’abord"],
  "it": ["Filtra e ordina", "Prima i più recenti", "Prima i meno recenti"],
  "ja": ["絞り込みと並べ替え", "新しい順", "古い順"],
  "ko": ["필터 및 정렬", "최신순", "오래된순"],
  "pl": ["Filtruj i sortuj", "Najnowsze najpierw", "Najstarsze najpierw"],
  "pt-BR": ["Filtrar e ordenar", "Mais recentes primeiro", "Mais antigos primeiro"],
  "ru": ["Фильтр и сортировка", "Сначала новые", "Сначала старые"],
  "zh-CN": ["筛选和排序", "最新优先", "最早优先"],
};

export const roomSearchLabels = {
  "en": ["Search comments", "No comments match.", "Only my threads", "Only current page"],
  "ar": ["البحث في التعليقات", "لا توجد تعليقات مطابقة.", "سلاسلي فقط", "الصفحة الحالية فقط"],
  "de": ["Kommentare durchsuchen", "Keine passenden Kommentare.", "Nur meine Unterhaltungen", "Nur aktuelle Seite"],
  "es": ["Buscar comentarios", "Ningún comentario coincide.", "Solo mis conversaciones", "Solo la página actual"],
  "fr": ["Rechercher dans les commentaires", "Aucun commentaire ne correspond.", "Mes fils uniquement", "Page actuelle uniquement"],
  "it": ["Cerca nei commenti", "Nessun commento corrisponde.", "Solo le mie discussioni", "Solo pagina corrente"],
  "ja": ["コメントを検索", "一致するコメントはありません。", "自分のスレッドのみ", "現在のページのみ"],
  "ko": ["댓글 검색", "일치하는 댓글이 없습니다.", "내 스레드만", "현재 페이지만"],
  "pl": ["Szukaj w komentarzach", "Brak pasujących komentarzy.", "Tylko moje wątki", "Tylko bieżąca strona"],
  "pt-BR": ["Buscar comentários", "Nenhum comentário corresponde.", "Somente minhas conversas", "Somente a página atual"],
  "ru": ["Поиск по комментариям", "Нет подходящих комментариев.", "Только мои обсуждения", "Только текущая страница"],
  "zh-CN": ["搜索评论", "没有匹配的评论。", "仅我的讨论", "仅当前页面"],
};

export const roomReplyLabels = {
  "en": ["Reply", "Post reply", "Cancel reply"],
  "ar": ["رد", "نشر الرد", "إلغاء الرد"],
  "de": ["Antworten", "Antwort senden", "Antwort abbrechen"],
  "es": ["Responder", "Publicar respuesta", "Cancelar respuesta"],
  "fr": ["Répondre", "Publier la réponse", "Annuler la réponse"],
  "it": ["Rispondi", "Pubblica risposta", "Annulla risposta"],
  "ja": ["返信", "返信を投稿", "返信をキャンセル"],
  "ko": ["답글", "답글 게시", "답글 취소"],
  "pl": ["Odpowiedz", "Opublikuj odpowiedź", "Anuluj odpowiedź"],
  "pt-BR": ["Responder", "Publicar resposta", "Cancelar resposta"],
  "ru": ["Ответить", "Отправить ответ", "Отменить ответ"],
  "zh-CN": ["回复", "发布回复", "取消回复"],
};

export const roomResolveLabels = {
  "en": ["Resolve", "Could not resolve the comment. Try again."],
  "ar": ["حل", "تعذّر حلّ التعليق. حاول مرة أخرى."],
  "de": ["Erledigen", "Kommentar konnte nicht erledigt werden. Versuche es erneut."],
  "es": ["Resolver", "No se pudo resolver el comentario. Inténtalo de nuevo."],
  "fr": ["Résoudre", "Impossible de résoudre le commentaire. Réessayez."],
  "it": ["Risolvi", "Impossibile risolvere il commento. Riprova."],
  "ja": ["解決", "コメントを解決できませんでした。もう一度お試しください。"],
  "ko": ["해결", "댓글을 해결하지 못했습니다. 다시 시도하세요."],
  "pl": ["Rozwiąż", "Nie udało się rozwiązać komentarza. Spróbuj ponownie."],
  "pt-BR": ["Resolver", "Não foi possível resolver o comentário. Tente novamente."],
  "ru": ["Решить", "Не удалось решить комментарий. Повторите попытку."],
  "zh-CN": ["解决", "无法解决评论。请重试。"],
};

export const roomReopenLabels = {
  "en": ["Reopen", "Could not reopen the comment. Try again.", "Show resolved comments"],
  "ar": ["إعادة فتح", "تعذّرت إعادة فتح التعليق. حاول مرة أخرى.", "إظهار التعليقات المحلولة"],
  "de": ["Wieder öffnen", "Kommentar konnte nicht wieder geöffnet werden. Versuche es erneut.", "Erledigte Kommentare anzeigen"],
  "es": ["Reabrir", "No se pudo reabrir el comentario. Inténtalo de nuevo.", "Mostrar comentarios resueltos"],
  "fr": ["Rouvrir", "Impossible de rouvrir le commentaire. Réessayez.", "Afficher les commentaires résolus"],
  "it": ["Riapri", "Impossibile riaprire il commento. Riprova.", "Mostra commenti risolti"],
  "ja": ["再開", "コメントを再開できませんでした。もう一度お試しください。", "解決済みのコメントを表示"],
  "ko": ["다시 열기", "댓글을 다시 열지 못했습니다. 다시 시도하세요.", "해결된 댓글 표시"],
  "pl": ["Otwórz ponownie", "Nie udało się ponownie otworzyć komentarza. Spróbuj ponownie.", "Pokaż rozwiązane komentarze"],
  "pt-BR": ["Reabrir", "Não foi possível reabrir o comentário. Tente novamente.", "Mostrar comentários resolvidos"],
  "ru": ["Открыть снова", "Не удалось снова открыть комментарий. Повторите попытку.", "Показывать решённые комментарии"],
  "zh-CN": ["重新打开", "无法重新打开评论。请重试。", "显示已解决的评论"],
};

export const boardWorkspaceLabels = {
  "en": ["Canvas tools", "Shape", "Sticky note", "Connector", "Section", "Text", "Spec", "Edit Markdown", "Cancel", "Apply"],
  "ar": ["أدوات اللوحة", "شكل", "ملاحظة لاصقة", "موصّل", "قسم", "نص", "مواصفات", "تحرير Markdown", "إلغاء", "تطبيق"],
  "de": ["Zeichenwerkzeuge", "Form", "Haftnotiz", "Verbinder", "Abschnitt", "Text", "Spezifikation", "Markdown bearbeiten", "Abbrechen", "Anwenden"],
  "es": ["Herramientas del lienzo", "Forma", "Nota adhesiva", "Conector", "Sección", "Texto", "Especificación", "Editar Markdown", "Cancelar", "Aplicar"],
  "fr": ["Outils du canevas", "Forme", "Note adhésive", "Connecteur", "Section", "Texte", "Spécification", "Modifier le Markdown", "Annuler", "Appliquer"],
  "it": ["Strumenti dell’area di disegno", "Forma", "Nota adesiva", "Connettore", "Sezione", "Testo", "Specifica", "Modifica Markdown", "Annulla", "Applica"],
  "ja": ["キャンバスツール", "図形", "付箋", "コネクター", "セクション", "テキスト", "仕様", "Markdown を編集", "キャンセル", "適用"],
  "ko": ["캔버스 도구", "도형", "스티커 메모", "커넥터", "섹션", "텍스트", "명세", "Markdown 편집", "취소", "적용"],
  "pl": ["Narzędzia obszaru roboczego", "Kształt", "Notatka", "Łącznik", "Sekcja", "Tekst", "Specyfikacja", "Edytuj Markdown", "Anuluj", "Zastosuj"],
  "pt-BR": ["Ferramentas da tela", "Forma", "Nota adesiva", "Conector", "Seção", "Texto", "Especificação", "Editar Markdown", "Cancelar", "Aplicar"],
  "ru": ["Инструменты холста", "Фигура", "Стикер", "Соединитель", "Раздел", "Текст", "Спецификация", "Редактировать Markdown", "Отмена", "Применить"],
  "zh-CN": ["画布工具", "形状", "便签", "连接线", "分区", "文本", "规格", "编辑 Markdown", "取消", "应用"],
};

export const vectorLabels = {
  "en": "Pen|Pencil|Union selection|Subtract selection|Intersect selection|Exclude selection|Flatten|Swap start and end points|Reverse open path",
  "ar": "القلم|قلم الرصاص|دمج التحديد|طرح التحديد|تقاطع التحديد|استبعاد التحديد|تسطيح|تبديل البداية والنهاية|عكس المسار المفتوح",
  "de": "Stift|Bleistift|Auswahl vereinen|Auswahl subtrahieren|Auswahl schneiden|Auswahl ausschließen|Abflachen|Start- und Endpunkt tauschen|Offenen Pfad umkehren",
  "es": "Pluma|Lápiz|Selección de unión|Selección de sustracción|Selección de intersección|Selección de exclusión|Aplanar|Intercambiar inicio y fin|Invertir trazado abierto",
  "fr": "Plume|Crayon|Union de la sélection|Soustraire la sélection|Intersection de la sélection|Exclure la sélection|Aplatir|Inverser le début et la fin|Inverser le tracé ouvert",
  "it": "Penna|Matita|Unisci selezione|Sottrai selezione|Interseca selezione|Escludi selezione|Appiattisci|Scambia inizio e fine|Inverti tracciato aperto",
  "ja": "ペンツール|鉛筆|選択範囲を結合 (合体)|選択範囲を型抜き (型抜き)|選択範囲を交差 (交差)|選択範囲を中抜き (除外)|フラット化|始点と終点を入れ替え|開いたパスを反転",
  "ko": "펜|연필|선택 항목 합치기|선택 항목 빼기|선택 항목 교차|선택 항목 제외|평탄화|시작점과 끝점 바꾸기|열린 패스 뒤집기",
  "pl": "Pióro|Ołówek|Połącz zaznaczenie|Odejmij zaznaczenie|Przetnij zaznaczenie|Wyklucz zaznaczenie|Spłaszcz|Zamień początek i koniec|Odwróć otwartą ścieżkę",
  "pt-BR": "Caneta|Lápis|Unir seleção|Subtrair seleção|Interseccionar seleção|Excluir seleção|Achatar|Trocar início e fim|Inverter caminho aberto",
  "ru": "Перо|Карандаш|Объединить выделение|Вычесть выделение|Пересечь выделение|Исключить выделение|Сгладить|Поменять начало и конец местами|Развернуть открытый контур",
  "zh-CN": "钢笔|铅笔|合并所选内容|减去所选内容|相交所选内容|排除所选内容|扁平化|交换起点和终点|反转开放路径",
};

export const vectorInspectorLabels = {
  "en": "Start cap|End cap|Endpoint cap|Vertex|Vertex radius|Mixed|None|Round|Square|Open arrow|Equilateral arrow|Filled triangle|Filled circle|Filled diamond",
  "ar": "شكل البداية|شكل النهاية|شكل نقاط النهاية|الرأس|نصف قطر الرأس|مختلط|بلا|مستدير|مربع|سهم مفتوح|سهم متساوي الأضلاع|مثلث ممتلئ|دائرة ممتلئة|معين ممتلئ",
  "de": "Startkappe|Endkappe|Endpunktkappe|Knoten|Knotenradius|Gemischt|Keine|Rund|Quadratisch|Offener Pfeil|Gleichseitiger Pfeil|Gefülltes Dreieck|Gefüllter Kreis|Gefüllte Raute",
  "es": "Remate inicial|Remate final|Remate de extremos|Vértice|Radio del vértice|Mixto|Ninguno|Redondo|Cuadrado|Flecha abierta|Flecha equilátera|Triángulo relleno|Círculo relleno|Rombo relleno",
  "fr": "Embout de départ|Embout d’arrivée|Embout des extrémités|Sommet|Rayon du sommet|Mixte|Aucun|Rond|Carré|Flèche ouverte|Flèche équilatérale|Triangle plein|Cercle plein|Losange plein",
  "it": "Estremità iniziale|Estremità finale|Estremità del tracciato|Vertice|Raggio del vertice|Misto|Nessuna|Tonda|Quadrata|Freccia aperta|Freccia equilatera|Triangolo pieno|Cerchio pieno|Rombo pieno",
  "ja": "始点の形状|終点の形状|端点の形状|頂点|頂点の角丸半径|混在|なし|丸|四角|開いた矢印|正三角形の矢印|塗りつぶし三角形|塗りつぶし円|塗りつぶしひし形",
  "ko": "시작점 모양|끝점 모양|양 끝점 모양|꼭짓점|꼭짓점 반경|혼합|없음|원형|사각형|열린 화살표|정삼각형 화살표|채운 삼각형|채운 원|채운 마름모",
  "pl": "Zakończenie początku|Zakończenie końca|Zakończenia ścieżki|Wierzchołek|Promień wierzchołka|Mieszane|Brak|Okrągłe|Kwadratowe|Otwarta strzałka|Strzałka równoboczna|Pełny trójkąt|Pełne koło|Pełny romb",
  "pt-BR": "Remate inicial|Remate final|Remate das pontas|Vértice|Raio do vértice|Misto|Nenhum|Redondo|Quadrado|Seta aberta|Seta equilátera|Triângulo preenchido|Círculo preenchido|Losango preenchido",
  "ru": "Форма начала|Форма конца|Форма концов|Вершина|Радиус вершины|Смешанные|Нет|Круглая|Квадратная|Открытая стрелка|Равносторонняя стрелка|Сплошной треугольник|Сплошной круг|Сплошной ромб",
  "zh-CN": "起点端点样式|终点端点样式|端点样式|顶点|顶点圆角半径|混合|无|圆形|方形|开放箭头|等边箭头|实心三角形|实心圆|实心菱形",
};

export const componentLabels = {
  "en": "Create component|Combine as variants|Create instance|Reset instance|Detach instance|Swap instance",
  "ar": "إنشاء مكوّن|دمج كمتغيرات|إنشاء مثيل|إعادة ضبط المثيل|فصل المثيل|تبديل المثيل",
  "de": "Komponente erstellen|Als Varianten kombinieren|Instanz erstellen|Instanz zurücksetzen|Instanz lösen|Instanz austauschen",
  "es": "Crear componente|Combinar como variantes|Crear instancia|Restablecer instancia|Desvincular instancia|Cambiar instancia",
  "fr": "Créer un composant|Combiner en variantes|Créer une instance|Réinitialiser l’instance|Détacher l’instance|Remplacer l’instance",
  "it": "Crea componente|Combina come varianti|Crea istanza|Reimposta istanza|Scollega istanza|Sostituisci istanza",
  "ja": "コンポーネントを作成|バリアントとして結合|インスタンスを作成|インスタンスをリセット|インスタンスを切り離す|インスタンスを入れ替える",
  "ko": "컴포넌트 만들기|변형으로 결합|인스턴스 만들기|인스턴스 재설정|인스턴스 분리|인스턴스 교체",
  "pl": "Utwórz komponent|Połącz jako warianty|Utwórz instancję|Zresetuj instancję|Odłącz instancję|Zamień instancję",
  "pt-BR": "Criar componente|Combinar como variantes|Criar instância|Redefinir instância|Desvincular instância|Trocar instância",
  "ru": "Создать компонент|Объединить в варианты|Создать экземпляр|Сбросить экземпляр|Отсоединить экземпляр|Заменить экземпляр",
  "zh-CN": "创建组件|合并为变体|创建实例|重置实例|分离实例|交换实例",
};

export const visibilityPropertyLabels = {
  "en": ["Visibility properties", "Layer", "Choose a layer", "Property name", "Create visibility property", "Default", "Inherited", "Override"],
  "ar": ["خصائص الظهور", "الطبقة", "اختر طبقة", "اسم الخاصية", "إنشاء خاصية ظهور", "افتراضي", "موروث", "تجاوز"],
  "de": ["Sichtbarkeitseigenschaften", "Ebene", "Ebene auswählen", "Eigenschaftsname", "Sichtbarkeitseigenschaft erstellen", "Standard", "Geerbt", "Überschrieben"],
  "es": ["Propiedades de visibilidad", "Capa", "Elige una capa", "Nombre de la propiedad", "Crear propiedad de visibilidad", "Valor predeterminado", "Heredado", "Sobrescrito"],
  "fr": ["Propriétés de visibilité", "Calque", "Choisir un calque", "Nom de la propriété", "Créer une propriété de visibilité", "Par défaut", "Hérité", "Remplacé"],
  "it": ["Proprietà di visibilità", "Livello", "Scegli un livello", "Nome della proprietà", "Crea proprietà di visibilità", "Predefinito", "Ereditato", "Sovrascritto"],
  "ja": ["表示プロパティ", "レイヤー", "レイヤーを選択", "プロパティ名", "表示プロパティを作成", "デフォルト", "継承", "上書き"],
  "ko": ["표시 속성", "레이어", "레이어 선택", "속성 이름", "표시 속성 만들기", "기본값", "상속됨", "재정의됨"],
  "pl": ["Właściwości widoczności", "Warstwa", "Wybierz warstwę", "Nazwa właściwości", "Utwórz właściwość widoczności", "Domyślna", "Dziedziczona", "Nadpisana"],
  "pt-BR": ["Propriedades de visibilidade", "Camada", "Escolher uma camada", "Nome da propriedade", "Criar propriedade de visibilidade", "Padrão", "Herdado", "Sobrescrito"],
  "ru": ["Свойства видимости", "Слой", "Выберите слой", "Имя свойства", "Создать свойство видимости", "По умолчанию", "Унаследовано", "Переопределено"],
  "zh-CN": ["可见性属性", "图层", "选择图层", "属性名称", "创建可见性属性", "默认", "继承", "覆盖"],
};

export const textPropertyLabels = {
  "en": ["Text properties", "Create text property", "Apply"],
  "ar": ["خصائص النص", "إنشاء خاصية نص", "تطبيق"],
  "de": ["Texteigenschaften", "Texteigenschaft erstellen", "Anwenden"],
  "es": ["Propiedades de texto", "Crear propiedad de texto", "Aplicar"],
  "fr": ["Propriétés de texte", "Créer une propriété de texte", "Appliquer"],
  "it": ["Proprietà di testo", "Crea proprietà di testo", "Applica"],
  "ja": ["テキストプロパティ", "テキストプロパティを作成", "適用"],
  "ko": ["텍스트 속성", "텍스트 속성 만들기", "적용"],
  "pl": ["Właściwości tekstu", "Utwórz właściwość tekstu", "Zastosuj"],
  "pt-BR": ["Propriedades de texto", "Criar propriedade de texto", "Aplicar"],
  "ru": ["Текстовые свойства", "Создать текстовое свойство", "Применить"],
  "zh-CN": ["文本属性", "创建文本属性", "应用"],
};

export const allComponentLabels = {
  "en": "All components", "ar": "كل المكوّنات", "de": "Alle Komponenten", "es": "Todos los componentes",
  "fr": "Tous les composants", "it": "Tutti i componenti", "ja": "すべてのコンポーネント", "ko": "모든 컴포넌트",
  "pl": "Wszystkie komponenty", "pt-BR": "Todos os componentes", "ru": "Все компоненты", "zh-CN": "所有组件",
};

export const slotLabels = {
  "en": ["Slots", "Slot name", "Description", "Minimum layers", "Maximum layers", "Preferred", "Preferred instances only", "Create slot", "Remove slot", "No limit"],
  "ar": ["الفتحات", "اسم الفتحة", "الوصف", "الحد الأدنى للطبقات", "الحد الأقصى للطبقات", "المفضّلة", "النسخ المفضّلة فقط", "إنشاء فتحة", "إزالة الفتحة", "بلا حد"],
  "de": ["Slots", "Slot-Name", "Beschreibung", "Mindestanzahl Ebenen", "Höchstanzahl Ebenen", "Bevorzugt", "Nur bevorzugte Instanzen", "Slot erstellen", "Slot entfernen", "Keine Grenze"],
  "es": ["Slots", "Nombre del slot", "Descripción", "Mínimo de capas", "Máximo de capas", "Preferidos", "Solo instancias preferidas", "Crear slot", "Quitar slot", "Sin límite"],
  "fr": ["Slots", "Nom du slot", "Description", "Calques minimum", "Calques maximum", "Préférés", "Instances préférées uniquement", "Créer un slot", "Supprimer le slot", "Sans limite"],
  "it": ["Slot", "Nome dello slot", "Descrizione", "Livelli minimi", "Livelli massimi", "Preferiti", "Solo istanze preferite", "Crea slot", "Rimuovi slot", "Nessun limite"],
  "ja": ["スロット", "スロット名", "説明", "最小レイヤー数", "最大レイヤー数", "優先", "優先インスタンスのみ", "スロットを作成", "スロットを削除", "制限なし"],
  "ko": ["슬롯", "슬롯 이름", "설명", "최소 레이어 수", "최대 레이어 수", "선호", "선호 인스턴스만", "슬롯 만들기", "슬롯 제거", "제한 없음"],
  "pl": ["Sloty", "Nazwa slotu", "Opis", "Minimalna liczba warstw", "Maksymalna liczba warstw", "Preferowane", "Tylko preferowane instancje", "Utwórz slot", "Usuń slot", "Bez limitu"],
  "pt-BR": ["Slots", "Nome do slot", "Descrição", "Mínimo de camadas", "Máximo de camadas", "Preferidos", "Somente instâncias preferidas", "Criar slot", "Remover slot", "Sem limite"],
  "ru": ["Слоты", "Название слота", "Описание", "Минимум слоёв", "Максимум слоёв", "Предпочтительные", "Только предпочтительные экземпляры", "Создать слот", "Удалить слот", "Без ограничения"],
  "zh-CN": ["插槽", "插槽名称", "描述", "最少图层数", "最多图层数", "首选", "仅限首选实例", "创建插槽", "移除插槽", "无限制"],
};

export const instanceSlotLabels = {
  "en": ["Default", "Modified", "Add instances", "Reset slot", "Delete contents", "No components found", "All components"],
  "ar": ["افتراضي", "معدّل", "إضافة نسخ", "إعادة تعيين الفتحة", "حذف المحتويات", "لم يُعثر على مكوّنات", "كل المكوّنات"],
  "de": ["Standard", "Geändert", "Instanzen hinzufügen", "Slot zurücksetzen", "Inhalt löschen", "Keine Komponenten gefunden", "Alle Komponenten"],
  "es": ["Predeterminado", "Modificado", "Añadir instancias", "Restablecer slot", "Eliminar contenido", "No se encontraron componentes", "Todos los componentes"],
  "fr": ["Par défaut", "Modifié", "Ajouter des instances", "Réinitialiser le slot", "Supprimer le contenu", "Aucun composant trouvé", "Tous les composants"],
  "it": ["Predefinito", "Modificato", "Aggiungi istanze", "Ripristina slot", "Elimina contenuto", "Nessun componente trovato", "Tutti i componenti"],
  "ja": ["デフォルト", "変更済み", "インスタンスを追加", "スロットをリセット", "内容を削除", "コンポーネントが見つかりません", "すべてのコンポーネント"],
  "ko": ["기본", "수정됨", "인스턴스 추가", "슬롯 재설정", "내용 삭제", "컴포넌트를 찾을 수 없습니다", "모든 컴포넌트"],
  "pl": ["Domyślna", "Zmieniona", "Dodaj instancje", "Resetuj slot", "Usuń zawartość", "Nie znaleziono komponentów", "Wszystkie komponenty"],
  "pt-BR": ["Padrão", "Modificado", "Adicionar instâncias", "Redefinir slot", "Excluir conteúdo", "Nenhum componente encontrado", "Todos os componentes"],
  "ru": ["По умолчанию", "Изменён", "Добавить экземпляры", "Сбросить слот", "Удалить содержимое", "Компоненты не найдены", "Все компоненты"],
  "zh-CN": ["默认", "已修改", "添加实例", "重置插槽", "删除内容", "未找到组件", "所有组件"],
};

export const slotRemovalWarning = {
  "en": "Remove this slot? All instances will lose their custom content for this slot when the file is reopened.",
  "ar": "هل تريد إزالة هذه الفتحة؟ ستفقد كل النسخ محتواها المخصّص لهذه الفتحة عند إعادة فتح الملف.",
  "de": "Slot entfernen? Beim erneuten Öffnen der Datei verlieren alle Instanzen ihre eigenen Inhalte für diesen Slot.",
  "es": "¿Quitar este slot? Al volver a abrir el archivo, todas las instancias perderán su contenido personalizado para este slot.",
  "fr": "Supprimer ce slot ? À la réouverture du fichier, toutes les instances perdront le contenu personnalisé de ce slot.",
  "it": "Rimuovere questo slot? Alla riapertura del file tutte le istanze perderanno il contenuto personalizzato di questo slot.",
  "ja": "このスロットを削除しますか？ファイルを再度開くと、すべてのインスタンスでこのスロットのカスタムコンテンツが失われます。",
  "ko": "이 슬롯을 제거할까요? 파일을 다시 열면 모든 인스턴스에서 이 슬롯의 사용자 지정 콘텐츠가 사라집니다.",
  "pl": "Usunąć ten slot? Po ponownym otwarciu pliku wszystkie instancje utracą własną zawartość tego slotu.",
  "pt-BR": "Remover este slot? Ao reabrir o arquivo, todas as instâncias perderão o conteúdo personalizado deste slot.",
  "ru": "Удалить этот слот? При повторном открытии файла все экземпляры потеряют своё содержимое этого слота.",
  "zh-CN": "移除此插槽？重新打开文件时，所有实例都将丢失此插槽的自定义内容。",
};

export const variantLabels = {
  "en": ["Variants", "Variant", "Property name", "Initial value", "Add variant property", "Add value", "Rename value", "Remove value", "Replacement"],
  "ar": ["المتغيرات", "متغير", "اسم الخاصية", "القيمة الأولية", "إضافة خاصية متغير", "إضافة قيمة", "إعادة تسمية القيمة", "إزالة القيمة", "البديل"],
  "de": ["Varianten", "Variante", "Eigenschaftsname", "Anfangswert", "Varianteneigenschaft hinzufügen", "Wert hinzufügen", "Wert umbenennen", "Wert entfernen", "Ersatz"],
  "es": ["Variantes", "Variante", "Nombre de propiedad", "Valor inicial", "Añadir propiedad de variante", "Añadir valor", "Renombrar valor", "Eliminar valor", "Reemplazo"],
  "fr": ["Variantes", "Variante", "Nom de la propriété", "Valeur initiale", "Ajouter une propriété de variante", "Ajouter une valeur", "Renommer la valeur", "Supprimer la valeur", "Remplacement"],
  "it": ["Varianti", "Variante", "Nome proprietà", "Valore iniziale", "Aggiungi proprietà variante", "Aggiungi valore", "Rinomina valore", "Rimuovi valore", "Sostituzione"],
  "ja": ["バリアント", "バリアント", "プロパティ名", "初期値", "バリアントプロパティを追加", "値を追加", "値の名前を変更", "値を削除", "置換先"],
  "ko": ["변형", "변형", "속성 이름", "초기 값", "변형 속성 추가", "값 추가", "값 이름 바꾸기", "값 제거", "대체 값"],
  "pl": ["Warianty", "Wariant", "Nazwa właściwości", "Wartość początkowa", "Dodaj właściwość wariantu", "Dodaj wartość", "Zmień nazwę wartości", "Usuń wartość", "Zamiennik"],
  "pt-BR": ["Variantes", "Variante", "Nome da propriedade", "Valor inicial", "Adicionar propriedade de variante", "Adicionar valor", "Renomear valor", "Remover valor", "Substituição"],
  "ru": ["Варианты", "Вариант", "Имя свойства", "Начальное значение", "Добавить свойство варианта", "Добавить значение", "Переименовать значение", "Удалить значение", "Замена"],
  "zh-CN": ["变体", "变体", "属性名称", "初始值", "添加变体属性", "添加值", "重命名值", "移除值", "替换值"],
};

export const propertyManagementLabels = {
  "en": ["Instance swap properties", "Rename property", "Delete property", "Create swap property", "Link layer", "Detach property"],
  "ar": ["خصائص تبديل النسخة", "إعادة تسمية الخاصية", "حذف الخاصية", "إنشاء خاصية تبديل", "ربط طبقة", "فصل الخاصية"],
  "de": ["Eigenschaften zum Instanztausch", "Eigenschaft umbenennen", "Eigenschaft löschen", "Tauscheigenschaft erstellen", "Ebene verknüpfen", "Eigenschaft trennen"],
  "es": ["Propiedades de intercambio de instancias", "Renombrar propiedad", "Eliminar propiedad", "Crear propiedad de intercambio", "Vincular capa", "Separar propiedad"],
  "fr": ["Propriétés de permutation d’instance", "Renommer la propriété", "Supprimer la propriété", "Créer une propriété de permutation", "Lier un calque", "Dissocier la propriété"],
  "it": ["Proprietà di sostituzione delle istanze", "Rinomina proprietà", "Elimina proprietà", "Crea proprietà di sostituzione", "Collega livello", "Scollega proprietà"],
  "ja": ["インスタンス交換プロパティ", "プロパティ名を変更", "プロパティを削除", "交換プロパティを作成", "レイヤーをリンク", "プロパティを解除"],
  "ko": ["인스턴스 교체 속성", "속성 이름 바꾸기", "속성 삭제", "교체 속성 만들기", "레이어 연결", "속성 분리"],
  "pl": ["Właściwości zamiany instancji", "Zmień nazwę właściwości", "Usuń właściwość", "Utwórz właściwość zamiany", "Połącz warstwę", "Odłącz właściwość"],
  "pt-BR": ["Propriedades de troca de instância", "Renomear propriedade", "Excluir propriedade", "Criar propriedade de troca", "Vincular camada", "Desvincular propriedade"],
  "ru": ["Свойства замены экземпляра", "Переименовать свойство", "Удалить свойство", "Создать свойство замены", "Связать слой", "Отвязать свойство"],
  "zh-CN": ["实例交换属性", "重命名属性", "删除属性", "创建交换属性", "关联图层", "分离属性"],
};

export const nestedInstanceLabels = {
  "en": ["Nested instances", "Its component has no properties to expose"],
  "ar": ["النسخ المتداخلة", "لا يحتوي مكوّنها على خصائص لإظهارها"],
  "de": ["Verschachtelte Instanzen", "Ihre Komponente hat keine Eigenschaften zum Freigeben"],
  "es": ["Instancias anidadas", "Su componente no tiene propiedades que exponer"],
  "fr": ["Instances imbriquées", "Son composant n’a aucune propriété à exposer"],
  "it": ["Istanze nidificate", "Il suo componente non ha proprietà da esporre"],
  "ja": ["ネストされたインスタンス", "このコンポーネントには公開できるプロパティがありません"],
  "ko": ["중첩된 인스턴스", "이 컴포넌트에는 노출할 속성이 없습니다"],
  "pl": ["Zagnieżdżone instancje", "Jej komponent nie ma właściwości do udostępnienia"],
  "pt-BR": ["Instâncias aninhadas", "O componente dela não tem propriedades para expor"],
  "ru": ["Вложенные экземпляры", "У его компонента нет свойств, которые можно показать"],
  "zh-CN": ["嵌套实例", "其组件没有可公开的属性"],
};

export const homeActions = {
  "en": { newDesign: "New design", open: "Open…", close: "Close", settings: "Settings", tour: "Take the tour" },
  "ar": { newDesign: "تصميم جديد", open: "فتح…", close: "إغلاق", settings: "الإعدادات", tour: "خذ جولة" },
  "de": { newDesign: "Neues Design", open: "Öffnen…", close: "Schließen", settings: "Einstellungen", tour: "Rundgang" },
  "es": { newDesign: "Nuevo diseño", open: "Abrir…", close: "Cerrar", settings: "Ajustes", tour: "Haz el recorrido" },
  "fr": { newDesign: "Nouveau design", open: "Ouvrir…", close: "Fermer", settings: "Paramètres", tour: "Faites la visite" },
  "it": { newDesign: "Nuovo design", open: "Apri…", close: "Chiudi", settings: "Impostazioni", tour: "Fai il tour" },
  "ja": { newDesign: "新しいデザイン", open: "開く…", close: "閉じる", settings: "設定", tour: "ツアーを見る" },
  "ko": { newDesign: "새 디자인", open: "열기…", close: "닫기", settings: "설정", tour: "둘러보기" },
  "pl": { newDesign: "Nowy projekt", open: "Otwórz…", close: "Zamknij", settings: "Ustawienia", tour: "Zobacz przewodnik" },
  "pt-BR": { newDesign: "Novo design", open: "Abrir…", close: "Fechar", settings: "Configurações", tour: "Faça o tour" },
  "ru": { newDesign: "Новый дизайн", open: "Открыть…", close: "Закрыть", settings: "Настройки", tour: "Пройдите тур" },
  "zh-CN": { newDesign: "新建设计", open: "打开…", close: "关闭", settings: "设置", tour: "参观导览" },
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

export const tabEdited = {
  "en": "Edited {time}",
  "ar": "آخر تعديل: {time}",
  "de": "Zuletzt bearbeitet: {time}",
  "es": "Última edición: {time}",
  "fr": "Dernière modification : {time}",
  "it": "Ultima modifica: {time}",
  "ja": "最終編集: {time}",
  "ko": "{time} 편집됨",
  "pl": "Ostatnia edycja: {time}",
  "pt-BR": "Última edição: {time}",
  "ru": "Последнее изменение: {time}",
  "zh-CN": "最后编辑：{time}"
};

export const minimapLabels = {
  "en": ["Minimap","Hide minimap"],
  "ar": ["الخريطة المصغرة","إخفاء الخريطة المصغرة"],
  "de": ["Minikarte","Minikarte ausblenden"],
  "es": ["Minimapa","Ocultar minimapa"],
  "fr": ["Minicarte","Masquer la minicarte"],
  "it": ["Minimappa","Nascondi minimappa"],
  "ja": ["ミニマップ","ミニマップを隠す"],
  "ko": ["미니맵","미니맵 숨기기"],
  "pl": ["Minimapa","Ukryj minimapę"],
  "pt-BR": ["Minimapa","Ocultar minimapa"],
  "ru": ["Мини-карта","Скрыть мини-карту"],
  "zh-CN": ["小地图","隐藏小地图"],
};

export const canvasAidLabels = {
  "en": "Rulers|Layout guides|Pixel grid",
  "ar": "المساطر|أدلة التخطيط|شبكة البكسل",
  "de": "Lineale|Layout-Hilfslinien|Pixelraster",
  "es": "Reglas|Guías de diseño|Cuadrícula de píxeles",
  "fr": "Règles|Repères de mise en page|Grille de pixels",
  "it": "Righelli|Guide di layout|Griglia di pixel",
  "ja": "ルーラー|レイアウトガイド|ピクセルグリッド",
  "ko": "눈금자|레이아웃 안내선|픽셀 그리드",
  "pl": "Linijki|Prowadnice układu|Siatka pikseli",
  "pt-BR": "Réguas|Guias de layout|Grade de pixels",
  "ru": "Линейки|Направляющие макета|Пиксельная сетка",
  "zh-CN": "标尺|布局参考线|像素网格"
};

export const pixelSnapLabels = {
  "en": "Snap to pixel grid",
  "ar": "المحاذاة إلى شبكة البكسل",
  "de": "Am Pixelraster ausrichten",
  "es": "Ajustar a la cuadrícula de píxeles",
  "fr": "Aligner sur la grille de pixels",
  "it": "Aggancia alla griglia di pixel",
  "ja": "ピクセルグリッドにスナップ",
  "ko": "픽셀 그리드에 스냅",
  "pl": "Przyciągaj do siatki pikseli",
  "pt-BR": "Alinhar à grade de pixels",
  "ru": "Привязка к пиксельной сетке",
  "zh-CN": "吸附到像素网格"
};

export const zoomSpeeds = ["0.1", "0.25", "0.5", "0.75", "1", "1.5", "2"];
const speedText = {
  "en": "Zoom speed|How far each mouse wheel step or trackpad pinch zooms the canvas.",
  "ar": "سرعة التكبير/التصغير|مقدار تكبير/تصغير لوحة الرسم مع كل خطوة من عجلة الماوس أو قرصة لوحة اللمس.",
  "de": "Zoomgeschwindigkeit|Wie weit jeder Mausradschritt oder jede Trackpad-Zoomgeste die Leinwand zoomt.",
  "es": "Velocidad de zoom|Cuánto amplía el lienzo cada paso de la rueda del ratón o cada gesto de pellizco en el trackpad.",
  "fr": "Vitesse du zoom|L’ampleur du zoom à chaque cran de molette ou pincement sur le trackpad.",
  "it": "Velocità dello zoom|Quanto ingrandisce la tela ogni scatto della rotellina o pizzico sul trackpad.",
  "ja": "ズーム速度|マウスホイール1段階やトラックパッドのピンチ1回でキャンバスをどれだけズームするか。",
  "ko": "확대/축소 속도|마우스 휠 한 단계 또는 트랙패드 핀치 동작당 캔버스가 확대/축소되는 정도입니다.",
  "pl": "Szybkość powiększania|Jak bardzo każdy krok kółka myszy lub gest uszczypnięcia na gładziku powiększa obszar roboczy.",
  "pt-BR": "Velocidade do zoom|Quanto cada passo da roda do mouse ou gesto de pinça no trackpad dá de zoom na tela.",
  "ru": "Скорость масштабирования|Насколько каждый шаг колёсика мыши или жест щипка на трекпаде масштабирует холст.",
  "zh-CN": "缩放速度|鼠标滚轮每滚动一格或触控板每次捏合时画布的缩放幅度。"
};

export function zoomSpeedLabels(code) {
  const format = new Intl.NumberFormat(code);
  return [speedText[code], ...zoomSpeeds.map(value => format.format(Number(value)) + "×")].join("|");
}

// OpenPencil panels export controls.
export const assetExportLabels = {
  "en": ["Export", "Add export", "Remove export", "Export format", "Export scale", "Mixed", "Unsupported effects"],
  "ar": ["تصدير", "إضافة تصدير", "إزالة التصدير", "تنسيق التصدير", "مقياس التصدير", "مختلط", "تأثيرات غير مدعومة"],
  "de": ["Export", "Export hinzufügen", "Export entfernen", "Exportformat", "Exportmaßstab", "Gemischt", "Nicht unterstützte Effekte"],
  "es": ["Exportar", "Añadir exportación", "Eliminar exportación", "Formato de exportación", "Escala de exportación", "Mixto", "Efectos no compatibles"],
  "fr": ["Export", "Ajouter un export", "Supprimer l’export", "Format d’export", "Échelle d’export", "Mixte", "Effets non pris en charge"],
  "it": ["Esporta", "Aggiungi esportazione", "Rimuovi esportazione", "Formato esportazione", "Scala esportazione", "Misto", "Effetti non supportati"],
  "ja": ["エクスポート", "エクスポートを追加", "エクスポートを削除", "エクスポート形式", "エクスポート倍率", "複数選択", "未対応のエフェクト"],
  "ko": ["내보내기", "내보내기 추가", "내보내기 제거", "내보내기 형식", "내보내기 배율", "혼합", "지원되지 않는 효과"],
  "pl": ["Eksport", "Dodaj eksport", "Usuń eksport", "Format eksportu", "Skala eksportu", "Mieszane", "Nieobsługiwane efekty"],
  "pt-BR": ["Exportar", "Adicionar exportação", "Remover exportação", "Formato de exportação", "Escala de exportação", "Misto", "Efeitos não compatíveis"],
  "ru": ["Экспорт", "Добавить экспорт", "Удалить экспорт", "Формат экспорта", "Масштаб экспорта", "Смешанное", "Неподдерживаемые эффекты"],
  "zh-CN": ["导出", "添加导出", "移除导出", "导出格式", "导出缩放", "混合", "不支持的效果"],
};
export const cancelExportLabels = {
  "en": "Cancel export",
  "ar": "إلغاء التصدير",
  "de": "Export abbrechen",
  "es": "Cancelar exportación",
  "fr": "Annuler l’export",
  "it": "Annulla esportazione",
  "ja": "エクスポートをキャンセル",
  "ko": "내보내기 취소",
  "pl": "Anuluj eksport",
  "pt-BR": "Cancelar exportação",
  "ru": "Отменить экспорт",
  "zh-CN": "取消导出",
};

export const gamutLabels = {
  "en": ["The canvas previews Display-P3 colors in sRGB. The document keeps its color space.", "Check browser support", "Dismiss"],
  "ar": ["تعرض اللوحة ألوان Display-P3 بمعاينة sRGB. يحتفظ المستند بمساحة ألوانه.", "التحقق من دعم المتصفح", "تجاهل"],
  "de": ["Die Arbeitsfläche zeigt Display-P3-Farben in sRGB an. Der Farbraum des Dokuments bleibt erhalten.", "Browser-Unterstützung prüfen", "Schließen"],
  "es": ["El lienzo muestra los colores Display-P3 en sRGB. El documento conserva su espacio de color.", "Consultar compatibilidad", "Descartar"],
  "fr": ["Le canevas affiche les couleurs Display-P3 en sRGB. Le document conserve son espace colorimétrique.", "Vérifier la compatibilité", "Ignorer"],
  "it": ["L’area di lavoro mostra i colori Display-P3 in sRGB. Il documento mantiene il suo spazio colore.", "Verifica il supporto", "Chiudi"],
  "ja": ["キャンバスでは Display-P3 の色を sRGB でプレビューします。ドキュメントの色空間は保持されます。", "ブラウザーの対応状況を確認", "閉じる"],
  "ko": ["캔버스에서 Display-P3 색상을 sRGB로 미리 봅니다. 문서의 색 공간은 유지됩니다.", "브라우저 지원 확인", "닫기"],
  "pl": ["Kolory Display-P3 na płótnie są wyświetlane w sRGB. Dokument zachowuje swoją przestrzeń kolorów.", "Sprawdź obsługę w przeglądarkach", "Zamknij"],
  "pt-BR": ["A tela mostra as cores Display-P3 em sRGB. O documento mantém seu espaço de cores.", "Verificar compatibilidade do navegador", "Dispensar"],
  "ru": ["На холсте цвета Display-P3 отображаются в sRGB. Цветовое пространство документа сохраняется.", "Проверить поддержку в браузерах", "Закрыть"],
  "zh-CN": ["画布以 sRGB 预览 Display-P3 颜色。文档保留原有的色彩空间。", "查看浏览器支持情况", "关闭"]
};

const libraryReviewLabels = {
  "en": { heading: "Libraries", check: "Check library file…", disconnect: "Disconnect", disconnected: "Disconnected", update: "Update selected", cancel: "Cancel", upToDate: "Library is up to date.", notBound: "This file is not linked to the open document.", notLibrary: "Choose a published .fig library file.", before: "Current", after: "Updated", modified: "Modified", renamed: "Renamed", removed: "Removed", unchanged: "Unchanged" },
  "ar": { heading: "المكتبات", check: "فحص ملف مكتبة…", disconnect: "فصل", disconnected: "مفصولة", update: "تحديث المحدد", cancel: "إلغاء", upToDate: "المكتبة محدثة.", notBound: "هذا الملف غير مرتبط بالمستند المفتوح.", notLibrary: "اختر ملف مكتبة .fig منشوراً.", before: "الحالي", after: "المحدث", modified: "معدّل", renamed: "أعيدت تسميته", removed: "محذوف", unchanged: "دون تغيير" },
  "de": { heading: "Bibliotheken", check: "Bibliotheksdatei prüfen…", disconnect: "Trennen", disconnected: "Getrennt", update: "Auswahl aktualisieren", cancel: "Abbrechen", upToDate: "Die Bibliothek ist aktuell.", notBound: "Diese Datei ist nicht mit dem geöffneten Dokument verknüpft.", notLibrary: "Wähle eine veröffentlichte .fig-Bibliotheksdatei.", before: "Aktuell", after: "Neu", modified: "Geändert", renamed: "Umbenannt", removed: "Entfernt", unchanged: "Unverändert" },
  "es": { heading: "Bibliotecas", check: "Comprobar archivo de biblioteca…", disconnect: "Desconectar", disconnected: "Desconectada", update: "Actualizar selección", cancel: "Cancelar", upToDate: "La biblioteca está actualizada.", notBound: "Este archivo no está vinculado al documento abierto.", notLibrary: "Elige un archivo de biblioteca .fig publicado.", before: "Actual", after: "Nuevo", modified: "Modificado", renamed: "Renombrado", removed: "Eliminado", unchanged: "Sin cambios" },
  "fr": { heading: "Bibliothèques", check: "Vérifier un fichier de bibliothèque…", disconnect: "Déconnecter", disconnected: "Déconnectée", update: "Mettre à jour la sélection", cancel: "Annuler", upToDate: "La bibliothèque est à jour.", notBound: "Ce fichier n’est pas lié au document ouvert.", notLibrary: "Choisissez un fichier de bibliothèque .fig publié.", before: "Actuel", after: "Nouveau", modified: "Modifié", renamed: "Renommé", removed: "Supprimé", unchanged: "Inchangé" },
  "it": { heading: "Librerie", check: "Controlla file di libreria…", disconnect: "Disconnetti", disconnected: "Disconnessa", update: "Aggiorna selezionati", cancel: "Annulla", upToDate: "La libreria è aggiornata.", notBound: "Questo file non è collegato al documento aperto.", notLibrary: "Scegli un file di libreria .fig pubblicato.", before: "Attuale", after: "Aggiornato", modified: "Modificato", renamed: "Rinominato", removed: "Rimosso", unchanged: "Invariato" },
  "ja": { heading: "ライブラリ", check: "ライブラリファイルを確認…", disconnect: "切断", disconnected: "切断済み", update: "選択項目を更新", cancel: "キャンセル", upToDate: "ライブラリは最新です。", notBound: "このファイルは開いているドキュメントにリンクされていません。", notLibrary: "公開された .fig ライブラリファイルを選択してください。", before: "現在", after: "更新後", modified: "変更", renamed: "名前変更", removed: "削除", unchanged: "変更なし" },
  "ko": { heading: "라이브러리", check: "라이브러리 파일 확인…", disconnect: "연결 해제", disconnected: "연결 해제됨", update: "선택 항목 업데이트", cancel: "취소", upToDate: "라이브러리가 최신 상태입니다.", notBound: "이 파일은 열린 문서에 연결되어 있지 않습니다.", notLibrary: "게시된 .fig 라이브러리 파일을 선택하세요.", before: "현재", after: "업데이트", modified: "수정됨", renamed: "이름 변경", removed: "제거됨", unchanged: "변경 없음" },
  "pl": { heading: "Biblioteki", check: "Sprawdź plik biblioteki…", disconnect: "Odłącz", disconnected: "Odłączona", update: "Aktualizuj zaznaczone", cancel: "Anuluj", upToDate: "Biblioteka jest aktualna.", notBound: "Ten plik nie jest powiązany z otwartym dokumentem.", notLibrary: "Wybierz opublikowany plik biblioteki .fig.", before: "Obecny", after: "Nowy", modified: "Zmieniono", renamed: "Zmieniono nazwę", removed: "Usunięto", unchanged: "Bez zmian" },
  "pt-BR": { heading: "Bibliotecas", check: "Verificar arquivo de biblioteca…", disconnect: "Desconectar", disconnected: "Desconectada", update: "Atualizar selecionados", cancel: "Cancelar", upToDate: "A biblioteca está atualizada.", notBound: "Este arquivo não está vinculado ao documento aberto.", notLibrary: "Escolha um arquivo de biblioteca .fig publicado.", before: "Atual", after: "Novo", modified: "Modificado", renamed: "Renomeado", removed: "Removido", unchanged: "Sem alterações" },
  "ru": { heading: "Библиотеки", check: "Проверить файл библиотеки…", disconnect: "Отключить", disconnected: "Отключена", update: "Обновить выбранные", cancel: "Отмена", upToDate: "Библиотека актуальна.", notBound: "Этот файл не связан с открытым документом.", notLibrary: "Выберите опубликованный файл библиотеки .fig.", before: "Текущий", after: "Новый", modified: "Изменено", renamed: "Переименовано", removed: "Удалено", unchanged: "Без изменений" },
  "zh-CN": { heading: "组件库", check: "检查组件库文件…", disconnect: "断开连接", disconnected: "已断开", update: "更新所选项", cancel: "取消", upToDate: "组件库已是最新。", notBound: "此文件未关联到当前打开的文档。", notLibrary: "请选择已发布的 .fig 组件库文件。", before: "当前", after: "更新后", modified: "已修改", renamed: "已重命名", removed: "已移除", unchanged: "未变更" }
};

const libraryAssetLabels = {
  "en": ["Publish local library", "Published local library:", "This document has no publishable library assets.", "Assets", "Insert", "This library has no components to insert.", "Use the library revision linked to this document."],
  "ar": ["نشر مكتبة محلية", "نُشرت المكتبة المحلية:", "لا يحتوي هذا المستند على أصول مكتبة قابلة للنشر.", "الأصول", "إدراج", "لا تحتوي هذه المكتبة على مكوّنات قابلة للإدراج.", "استخدم إصدار المكتبة المرتبط بهذا المستند."],
  "de": ["Lokale Bibliothek veröffentlichen", "Lokale Bibliothek veröffentlicht:", "Dieses Dokument enthält keine veröffentlichbaren Bibliothekselemente.", "Elemente", "Einfügen", "Diese Bibliothek enthält keine Komponenten zum Einfügen.", "Verwende die mit diesem Dokument verknüpfte Bibliotheksversion."],
  "es": ["Publicar biblioteca local", "Biblioteca local publicada:", "Este documento no tiene recursos de biblioteca que se puedan publicar.", "Recursos", "Insertar", "Esta biblioteca no tiene componentes para insertar.", "Usa la revisión de biblioteca vinculada a este documento."],
  "fr": ["Publier une bibliothèque locale", "Bibliothèque locale publiée :", "Ce document ne contient aucun élément de bibliothèque publiable.", "Ressources", "Insérer", "Cette bibliothèque ne contient aucun composant à insérer.", "Utilisez la révision de la bibliothèque liée à ce document."],
  "it": ["Pubblica libreria locale", "Libreria locale pubblicata:", "Questo documento non contiene risorse di libreria pubblicabili.", "Risorse", "Inserisci", "Questa libreria non contiene componenti da inserire.", "Usa la revisione della libreria collegata a questo documento."],
  "ja": ["ローカルライブラリを公開", "ローカルライブラリを公開しました：", "このドキュメントには公開できるライブラリアセットがありません。", "アセット", "挿入", "このライブラリに挿入できるコンポーネントはありません。", "このドキュメントにリンクされているライブラリのリビジョンを使用してください。"],
  "ko": ["로컬 라이브러리 게시", "로컬 라이브러리를 게시했습니다:", "이 문서에는 게시할 수 있는 라이브러리 에셋이 없습니다.", "에셋", "삽입", "이 라이브러리에는 삽입할 컴포넌트가 없습니다.", "이 문서에 연결된 라이브러리 리비전을 사용하세요."],
  "pl": ["Opublikuj lokalną bibliotekę", "Opublikowano lokalną bibliotekę:", "Ten dokument nie zawiera zasobów biblioteki do opublikowania.", "Zasoby", "Wstaw", "Ta biblioteka nie zawiera komponentów do wstawienia.", "Użyj wersji biblioteki powiązanej z tym dokumentem."],
  "pt-BR": ["Publicar biblioteca local", "Biblioteca local publicada:", "Este documento não tem recursos de biblioteca que possam ser publicados.", "Recursos", "Inserir", "Esta biblioteca não tem componentes para inserir.", "Use a revisão da biblioteca vinculada a este documento."],
  "ru": ["Опубликовать локальную библиотеку", "Локальная библиотека опубликована:", "В этом документе нет ресурсов библиотеки для публикации.", "Ресурсы", "Вставить", "В этой библиотеке нет компонентов для вставки.", "Используйте версию библиотеки, связанную с этим документом."],
  "zh-CN": ["发布本地组件库", "已发布本地组件库：", "此文档没有可发布的组件库资源。", "资源", "插入", "此组件库没有可插入的组件。", "请使用与此文档关联的组件库版本。"],
};

export const libraryLabels = Object.fromEntries(Object.entries(libraryAssetLabels).map(
  ([code, [publish, published, empty, assets, insert, noAssets, otherRevision]]) =>
    [code, { ...libraryReviewLabels[code], publish, published, empty, assets, insert, noAssets, otherRevision }]
));
