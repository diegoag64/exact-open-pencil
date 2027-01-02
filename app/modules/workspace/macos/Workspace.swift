import AppKit
import JavaScriptCore
import ExactAppModules

typealias VectorizeProvider = @MainActor (Data) async throws -> String

final class RoomControls: NSView, NSSearchFieldDelegate {
  private unowned let board: Board
  private let toggle = RoomButton(title: "Share", target: nil, action: nil)
  private let share = RoomButton(title: "", target: nil, action: nil)
  private let copy = RoomButton(title: "", target: nil, action: nil)
  private let leave = RoomButton(title: "", target: nil, action: nil)
  private let join = RoomButton(title: "", target: nil, action: nil)
  private let input = NSTextField()
  private let guestName = NSTextField()
  private let peersTitle = NSTextField(labelWithString: "")
  private let peerScroll = NSScrollView()
  private let peerList = NSStackView()
  private var peerButtons: [String: RoomButton] = [:]
  private var presenceRoom: String?
  private var peerHeight: NSLayoutConstraint!
  private let link = NSTextField(labelWithString: "")
  private let disclosure = NSTextField(wrappingLabelWithString: "")
  private let status = NSTextField(labelWithString: "")
  private let commentTitle = NSTextField(labelWithString: "")
  private let commentSort = RoomThreadPicker(frame: .zero, pullsDown: false)
  private lazy var commentHeader = NSStackView(views: [commentTitle, commentSort])
  private let commentSearch = NSSearchField()
  private var searches: [String: (room: String, query: String)] = [:]
  private let showResolved = RoomButton(title: "", target: nil, action: nil)
  private let onlyMine = RoomButton(title: "", target: nil, action: nil)
  private let onlyPage = RoomButton(title: "", target: nil, action: nil)
  private let hideComments = RoomButton(title: "", target: nil, action: nil)
  private lazy var filters = NSStackView(views: [commentSearch, showResolved, onlyMine, onlyPage, hideComments])
  private let commentInput = NSTextField()
  private let commentSend = RoomButton(title: "", target: nil, action: nil)
  private let commentError = NSTextField(wrappingLabelWithString: "")
  private let commentScroll = NSTextView.scrollableTextView()
  private lazy var commentList = commentScroll.documentView as! NSTextView
  private lazy var commentRow = NSStackView(views: [commentInput, commentSend])
  private let replyThread = RoomThreadPicker(frame: .zero, pullsDown: false)
  private var restorePickerFocus = false
  private let moreActions = RoomActionButton(title: "", target: nil, action: nil)
  private let resolveThread = RoomButton(title: "", target: nil, action: nil)
  private let closeThread = RoomActionButton(title: "", target: nil, action: nil)
  private let resolutionError = NSTextField(wrappingLabelWithString: "")
  private lazy var threadRow = NSStackView(views: [replyThread, moreActions, resolveThread, closeThread])
  private let replyScroll = NSScrollView()
  private let replyList = NSStackView()
  private var replyListHeight: NSLayoutConstraint!
  private let replyInput = NSTextField()
  private let replySend = RoomButton(title: "", target: nil, action: nil)
  private let replyError = NSTextField(wrappingLabelWithString: "")
  private lazy var replyRow = NSStackView(views: [replyInput, replySend])
  private lazy var comments = NSStackView(views: [commentHeader, filters, commentScroll, commentRow, commentError,
                                                  threadRow, resolutionError, replyScroll, replyRow, replyError])
  private struct ReplyPage: Hashable {
    let tab, room, page: String
  }
  private struct ReplyTarget: Hashable {
    let page: ReplyPage
    let thread: String
  }
  private struct ReplyAction: Hashable {
    let target: ReplyTarget
    let view: String
    let visit: Int
    let id: String
  }
  private var replyButtons: [ReplyAction: RoomButton] = [:]
  private var replyTarget: ReplyTarget?
  private var selectedThreads: [ReplyPage: String] = [:]
  private var replyDrafts: [ReplyTarget: String] = [:]
  private var replyRequests: [ReplyTarget: UUID] = [:]
  private var resolutionRequests: [ReplyTarget: UUID] = [:]
  private var resolutionFailure: String?
  private var replyChoices: [(id: String, number: Int)] = []
  private var commentPage: ReplyPage?
  private var commentDrafts: [ReplyPage: String] = [:]
  private var commentRequests: [ReplyPage: UUID] = [:]
  private lazy var roomRow = NSStackView(views: [share, link, copy, leave, status])
  private lazy var joinRow = NSStackView(views: [input, join])
  private lazy var presence = NSStackView(views: [guestName, peersTitle, peerScroll])
  private lazy var details = NSStackView(views: [disclosure, roomRow, joinRow, presence, comments])
  private var open = false
  private var labels = [String: String]()
  var layoutChanged: (() -> Void)?
  var traverse: ((NSEvent, NSView) -> Bool)?

  init(board: Board) {
    self.board = board
    super.init(frame: .zero)
    setAccessibilityIdentifier("room-controls")
    toggle.identifier = .init("room-panel")
    share.identifier = .init("room-share")
    copy.identifier = .init("room-copy")
    leave.identifier = .init("room-leave")
    join.identifier = .init("room-join")
    input.identifier = .init("room-input")
    link.identifier = .init("room-link")
    disclosure.identifier = .init("room-disclosure")
    commentSend.identifier = .init("room-comment-send")
    replySend.identifier = .init("room-reply-send")
    showResolved.identifier = .init("room-show-resolved")
    showResolved.setButtonType(.switch)
    onlyMine.identifier = .init("room-only-mine")
    onlyMine.setButtonType(.switch)
    onlyMine.state = board.onlyMyThreads ? .on : .off
    onlyPage.identifier = .init("room-only-page")
    onlyPage.setButtonType(.switch)
    onlyPage.state = board.onlyCurrentPage ? .on : .off
    hideComments.identifier = .init("room-hide-comments")
    hideComments.setButtonType(.switch)
    moreActions.identifier = .init("room-more-actions")
    resolveThread.identifier = .init("room-resolve-thread")
    closeThread.identifier = .init("room-close-thread")
    for (button, action) in [(toggle, #selector(toggleDetails)), (share, #selector(shareRoom)),
                             (copy, #selector(copyRoom)), (leave, #selector(leaveRoom)), (join, #selector(joinRoom)),
                             (commentSend, #selector(sendRoomComment)), (replySend, #selector(sendRoomReply)),
                             (showResolved, #selector(toggleResolvedComments)), (onlyMine, #selector(toggleOnlyMine)),
                             (onlyPage, #selector(toggleOnlyPage)), (hideComments, #selector(toggleHideComments)),
                             (moreActions, #selector(showThreadActions)), (resolveThread, #selector(changeThreadResolution)),
                             (closeThread, #selector(dismissThread))] {
      button.setAccessibilityIdentifier(button.identifier!.rawValue)
      button.target = self
      button.action = action
      button.traverse = { [weak self, weak button] event in
        guard let self, let button else { return false }
        return traverse?(event, button) ?? false
      }
    }
    input.setAccessibilityIdentifier("room-input")
    input.delegate = self
    input.target = self
    input.action = #selector(joinRoom)
    input.widthAnchor.constraint(equalToConstant: 230).isActive = true
    guestName.identifier = .init("room-guest-name")
    guestName.setAccessibilityIdentifier("room-guest-name")
    guestName.delegate = self
    guestName.target = self
    guestName.action = #selector(commitGuestName)
    guestName.widthAnchor.constraint(equalToConstant: 230).isActive = true
    commentSort.identifier = .init("room-comment-sort")
    commentSort.setAccessibilityIdentifier("room-comment-sort")
    commentSort.addItems(withTitles: ["Newest first", "Oldest first"])
    commentSort.selectItem(at: board.oldestCommentsFirst ? 1 : 0)
    commentSort.target = self
    commentSort.action = #selector(changeCommentSort)
    commentSort.traverse = { [weak self] event in
      guard let self else { return false }
      return traverse?(event, commentSort) ?? false
    }
    commentSearch.identifier = .init("room-comment-search")
    commentSearch.setAccessibilityIdentifier("room-comment-search")
    commentSearch.delegate = self
    commentSearch.widthAnchor.constraint(equalToConstant: 230).isActive = true
    commentInput.identifier = .init("room-comment-input")
    commentInput.setAccessibilityIdentifier("room-comment-input")
    commentInput.delegate = self
    commentInput.target = self
    commentInput.action = #selector(sendRoomComment)
    commentInput.widthAnchor.constraint(equalToConstant: 230).isActive = true
    replyInput.identifier = .init("room-reply-input")
    replyInput.setAccessibilityIdentifier("room-reply-input")
    replyInput.delegate = self
    replyInput.widthAnchor.constraint(equalToConstant: 230).isActive = true
    replyThread.identifier = .init("room-reply-thread")
    replyThread.setAccessibilityIdentifier("room-reply-thread")
    replyThread.addItem(withTitle: "Reply")
    replyThread.target = self
    replyThread.action = #selector(selectReplyThread)
    replyThread.traverse = { [weak self] event in
      guard let self else { return false }
      return traverse?(event, replyThread) ?? false
    }
    replyThread.widthAnchor.constraint(equalToConstant: 230).isActive = true
    replyError.textColor = .systemRed
    replyError.isHidden = true
    resolutionError.textColor = .systemRed
    resolutionError.isHidden = true
    commentList.identifier = .init("room-comment-list")
    commentList.setAccessibilityIdentifier("room-comment-list")
    commentList.isEditable = false
    commentList.isRichText = false
    commentList.drawsBackground = false
    commentList.textContainerInset = NSSize(width: 4, height: 3)
    commentScroll.drawsBackground = false
    commentScroll.heightAnchor.constraint(equalToConstant: 78).isActive = true
    commentScroll.widthAnchor.constraint(equalTo: comments.widthAnchor).isActive = true
    replyScroll.hasVerticalScroller = true
    replyScroll.drawsBackground = false
    replyScroll.documentView = replyList
    replyListHeight = replyScroll.heightAnchor.constraint(equalToConstant: 0)
    replyListHeight.isActive = true
    replyScroll.widthAnchor.constraint(equalTo: comments.widthAnchor).isActive = true
    comments.widthAnchor.constraint(equalTo: details.widthAnchor).isActive = true
    commentError.textColor = .systemRed
    commentError.isHidden = true
    peerScroll.identifier = .init("room-peer-list")
    peerScroll.setAccessibilityIdentifier("room-peer-list")
    peerScroll.hasVerticalScroller = true
    peerScroll.drawsBackground = false
    peerScroll.documentView = peerList
    peerHeight = peerScroll.heightAnchor.constraint(equalToConstant: 0)
    peerHeight.isActive = true
    peerScroll.widthAnchor.constraint(equalTo: presence.widthAnchor).isActive = true
    presence.widthAnchor.constraint(equalTo: details.widthAnchor).isActive = true
    for stack in [presence, peerList, comments, replyList] {
      stack.orientation = .vertical
      stack.alignment = .leading
      stack.spacing = 3
    }
    link.isSelectable = true
    link.lineBreakMode = .byTruncatingMiddle
    link.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    disclosure.textColor = .secondaryLabelColor
    details.orientation = .vertical
    details.alignment = .leading
    details.spacing = 4
    [roomRow, joinRow, commentRow, threadRow, replyRow].forEach { $0.spacing = 8 }
    addSubview(toggle)
    addSubview(details)
    configure([:], arabic: false)
  }

  required init?(coder: NSCoder) { nil }
  override var isFlipped: Bool { true }

  private var replyDeleteStops: [NSControl] {
    replyList.arrangedSubviews.compactMap { ($0 as? NSStackView)?.arrangedSubviews.first as? NSControl }
  }

  var stops: [NSView] {
    guard !isHidden else { return [] }
    let fields: [NSControl] = [share, copy, leave, input, join, guestName]
    let peers = peerList.arrangedSubviews.compactMap { $0 as? NSControl }
    return [toggle] + (open ? (fields + peers + [commentSort, commentSearch, showResolved, onlyMine, onlyPage, hideComments,
                                                commentInput, commentSend, replyThread, moreActions, resolveThread,
                                                closeThread] + replyDeleteStops + [replyInput, replySend])
      .filter { !$0.isHiddenOrHasHiddenAncestor && $0.isEnabled } : [])
  }

  func configure(_ labels: [String: String], arabic: Bool) {
    self.labels = labels
    board.roomLabels = labels
    userInterfaceLayoutDirection = arabic ? .rightToLeft : .leftToRight
    toggle.title = labels["share"] ?? "Share"
    share.title = labels["shareThisFile"] ?? "Share this file"
    copy.title = labels["copyLink"] ?? "Copy link"
    leave.title = labels["leaveRoom"] ?? "Leave room"
    join.title = labels["join"] ?? "Join"
    let hint = labels["pasteRoomLinkOrId"] ?? "Paste room link or ID"
    input.placeholderString = hint
    input.setAccessibilityLabel(hint)
    guestName.placeholderString = labels["enterYourName"] ?? "Enter your name"
    guestName.setAccessibilityLabel(labels["yourName"] ?? "Your name")
    peersTitle.stringValue = labels["inThisRoom"] ?? "In this room"
    commentTitle.stringValue = labels["comments"] ?? "Comments"
    commentSort.setAccessibilityLabel(labels["filterAndSort"] ?? "Filter and sort")
    commentSort.item(at: 0)?.title = labels["newestFirst"] ?? "Newest first"
    commentSort.item(at: 1)?.title = labels["oldestFirst"] ?? "Oldest first"
    commentSearch.placeholderString = labels["searchComments"] ?? "Search comments"
    commentSearch.setAccessibilityLabel(commentSearch.placeholderString)
    showResolved.title = labels["showResolved"] ?? "Show resolved comments"
    onlyMine.title = labels["onlyMine"] ?? "Only my threads"
    onlyPage.title = labels["onlyPage"] ?? "Only current page"
    hideComments.title = labels["hideComments"] ?? "Hide comments"
    commentInput.placeholderString = labels["addComment"] ?? "Add a comment"
    commentInput.setAccessibilityLabel(commentInput.placeholderString)
    commentSend.title = labels["postComment"] ?? "Post comment"
    commentList.setAccessibilityLabel(commentTitle.stringValue)
    commentError.stringValue = labels["commentError"] ?? "Could not post the comment. Try again."
    replyInput.placeholderString = labels["reply"] ?? "Reply"
    replyInput.setAccessibilityLabel(replyInput.placeholderString)
    replyThread.setAccessibilityLabel(replyInput.placeholderString)
    replyThread.item(at: 0)?.title = replyInput.placeholderString ?? ""
    moreActions.title = labels["moreActions"] ?? "More actions"
    moreActions.toolTip = moreActions.title
    moreActions.setAccessibilityLabel(moreActions.title)
    closeThread.title = labels["close"] ?? "Close"
    replySend.title = labels["postReply"] ?? "Post reply"
    replyError.stringValue = commentError.stringValue
    for view in [details, presence, peerList, roomRow, joinRow, guestName, peersTitle,
                 comments, commentRow, commentInput, commentHeader, commentTitle, commentSort, commentList, commentError,
                 filters, commentSearch, showResolved, onlyMine, onlyPage, hideComments, threadRow, replyThread,
                 moreActions, resolveThread, closeThread, resolutionError, replyRow, replyInput, replyError] {
      view.userInterfaceLayoutDirection = userInterfaceLayoutDirection
    }
    link.setAccessibilityLabel(labels["roomLink"] ?? "Room link")
    disclosure.stringValue = labels["disclosure"] ?? "Anyone holding this link can edit this document."
    refresh()
  }

  func refresh() {
    let room = board.room
    isHidden = board.state?.tour == true
    details.isHidden = !open
    share.isHidden = room != nil
    share.isEnabled = board.canShareRoom
    link.isHidden = room == nil
    link.stringValue = room?.link ?? ""
    copy.isHidden = room == nil
    leave.isHidden = room == nil
    leave.isEnabled = board.canShareRoom
    join.isEnabled = board.canJoinRoom
    status.isHidden = room?.hasDocument != false
    status.stringValue = labels["joiningTitle"] ?? "Joining the room…"
    refreshPresence(room)
    refreshComments(room)
    needsLayout = true
    layoutChanged?()
  }

  // Match the pinned searchFold and listCommentThreads, one field at a time.
  private func searchFold(_ text: String) -> String {
    text.lowercased().replacingOccurrences(of: "i\u{0307}", with: "i", options: .literal)
      .replacingOccurrences(of: "ı", with: "i", options: .literal)
  }

  private func refreshComments(_ room: RoomStatus?) {
    let tab = board.roomCommentTab
    let openTabIds = board.openTabIds
    searches = searches.filter { openTabIds.contains($0.key) && ($0.key != tab || $0.value.room == room?.id) }
    let page = room.flatMap { room in
      room.hasDocument && openTabIds.contains(tab) ? board.roomCommentPage.map { ReplyPage(tab: tab, room: room.id, page: $0) } : nil
    }
    if commentPage?.room != page?.room || commentPage?.tab != page?.tab {
      commentSearch.abortEditing()
      commentSearch.stringValue = searches[tab]?.query ?? ""
    }
    if commentPage != page {
      if let commentPage { commentDrafts[commentPage] = commentDraft.isEmpty ? nil : commentDraft }
      commentInput.abortEditing()
      commentPage = page
      commentInput.stringValue = page.flatMap { commentDrafts[$0] } ?? ""
      commentError.isHidden = true
    }
    comments.isHidden = room?.hasDocument != true
    showResolved.state = board.showResolvedRoomComments ? .on : .off
    hideComments.state = board.hideRoomComments ? .on : .off
    // The room supplies oldest first. Sort only Share, keeping ties in the same order in both directions.
    var threads = board.listedRoomComments
    if !board.oldestCommentsFirst {
      threads.sort { $1.createdAt.utf16.lexicographicallyPrecedes($0.createdAt.utf16) }
    }
    let query = searchFold(commentSearch.stringValue.trimmingCharacters(in: .whitespacesAndNewlines))
    let author = room?.guestName ?? ""
    let matches = threads.filter { thread in
      if board.onlyMyThreads {
        // The room snapshot contains live replies. Match names exactly, without search folding.
        func mine(_ name: String) -> Bool { name.utf8.elementsEqual(author.utf8) }
        guard !author.isEmpty, mine(thread.author) || thread.replies.contains(where: { mine($0.author) }) else { return false }
      }
      if query.isEmpty { return true }
      func contains(_ text: String) -> Bool { searchFold(text).range(of: query, options: .literal) != nil }
      return contains(thread.text) || contains(thread.author) || contains(thread.pageName ?? "") ||
        contains(thread.nodeName ?? "") || thread.replies.contains { contains($0.text) || contains($0.author) }
    }
    let body = matches.map { thread in
      let place = "#\(thread.number) · \u{2068}\(thread.displayPageName ?? "")\u{2069}"
      return (["\(place)   \u{2068}\(thread.author)\u{2069}: \(thread.text)"] + thread.replies.map {
        "    \u{2068}\($0.author)\u{2069}: \($0.text)"
      }).joined(separator: "\n")
    }.joined(separator: "\n\n")
    let filtered = board.onlyCurrentPage || board.onlyMyThreads || !query.isEmpty
    let message = filtered && matches.isEmpty ? labels["noMatches"] ?? "No comments match." : body
    if commentList.string != message { commentList.string = message }
    commentScroll.isHidden = message.isEmpty
    refreshCommentSend()
    // An earlier thread arriving on another page can change numbers without changing these IDs.
    let choices = threads.map { (id: $0.id, number: $0.number) }
    if !replyChoices.elementsEqual(choices, by: ==) {
      replyChoices = choices
      replyThread.removeAllItems()
      replyThread.addItem(withTitle: labels["reply"] ?? "Reply")
      for thread in threads {
        let excerpt = String((thread.text.split(whereSeparator: \.isNewline).first ?? "").prefix(48))
        let item = NSMenuItem(title: "#\(thread.number) \u{2068}\(thread.author)\u{2069}: \u{2068}\(excerpt)\u{2069}",
                              action: nil, keyEquivalent: "")
        replyThread.menu?.addItem(item)
      }
    }
    // List filters narrow the menu without changing the selected pin or its reply target.
    let visible = Set(matches.map(\.id))
    for (item, choice) in zip(replyThread.itemArray.dropFirst(), choices) {
      item.isHidden = !visible.contains(choice.id)
    }
    let actionFocused = window?.firstResponder === moreActions || window?.firstResponder === closeThread
    let lostFocus = window?.firstResponder === resolveThread || replyButtons.values.contains { window?.firstResponder === $0 } ||
      (replyInput.currentEditor().map { window?.firstResponder === $0 } ?? false)
    let previousTarget = replyTarget
    if let thread = board.hiddenRoomThread, let index = threads.firstIndex(where: { $0.id == thread }) {
      replyThread.selectItem(at: index + 1)
      setReplyTarget(nil)
    } else if let page, let thread = selectedThreads[page],
       let index = threads.firstIndex(where: { $0.pageId == page.page && $0.id == thread }) {
      replyThread.selectItem(at: index + 1)
      setReplyTarget(ReplyTarget(page: page, thread: thread))
    } else {
      if let page, let selected = selectedThreads[page],
         room?.comments?.threads.contains(where: { $0.pageId == page.page && $0.id == selected && $0.resolved }) == true {
        selectedThreads[page] = nil
      }
      replyThread.selectItem(at: 0)
      setReplyTarget(nil)
    }
    let selected = threads.first { $0.id == replyTarget?.thread }
    resolveThread.title = selected?.resolved == true ? labels["reopen"] ?? "Reopen" : labels["resolve"] ?? "Resolve"
    resolveThread.isEnabled = replyTarget.map { board.canPostRoomComment && resolutionRequests[$0] == nil } ?? false
    moreActions.isHidden = selected == nil
    resolveThread.isHidden = selected == nil
    closeThread.isHidden = selected == nil
    replyThread.isHidden = matches.isEmpty && selected == nil
    // AppKit moves focus to the window when navigation disables the picker.
    if replyThread.isEnabled && !board.canPostRoomComment {
      restorePickerFocus = window?.firstResponder === replyThread && board.hiddenRoomThread != nil
    }
    replyThread.isEnabled = board.canPostRoomComment
    if restorePickerFocus && replyThread.isEnabled {
      restorePickerFocus = false
      if open, !replyThread.isHidden, let window, window.firstResponder === window {
        window.makeFirstResponder(replyThread)
      }
    }
    replyRow.isHidden = replyTarget == nil
    refreshReplyActions(selected)
    board.retainRoomPin(for: open ? replyTarget?.thread : nil)
    threadRow.isHidden = replyThread.isHidden
    resolutionError.stringValue = resolutionFailure.map {
      labels[$0] ?? ($0 == "reopenError" ? "Could not reopen the comment. Try again." :
        "Could not resolve the comment. Try again.")
    } ?? ""
    resolutionError.isHidden = resolutionFailure == nil
    if actionFocused && replyTarget == nil {
      window?.makeFirstResponder(board)
    } else if lostFocus && previousTarget != nil && replyTarget == nil && !details.isHidden && !comments.isHidden {
      window?.makeFirstResponder(replyThread.isHidden ? showResolved : replyThread)
    }
    func isOpen(_ page: ReplyPage) -> Bool {
      openTabIds.contains(page.tab) && (page.tab != tab || page.room == room?.id)
    }
    selectedThreads = selectedThreads.filter { isOpen($0.key) }
    commentDrafts = commentDrafts.filter { isOpen($0.key) }
    commentRequests = commentRequests.filter { isOpen($0.key) }
    replyDrafts = replyDrafts.filter { isOpen($0.key.page) }
    replyRequests = replyRequests.filter { isOpen($0.key.page) }
    resolutionRequests = resolutionRequests.filter { isOpen($0.key.page) }
  }

  private var replyDraft: String { replyInput.currentEditor()?.string ?? replyInput.stringValue }

  private func setReplyTarget(_ target: ReplyTarget?) {
    if target != replyTarget {
      if let replyTarget { replyDrafts[replyTarget] = replyDraft.isEmpty ? nil : replyDraft }
      replyInput.abortEditing()
      replyTarget = target
      replyInput.stringValue = target.flatMap { replyDrafts[$0] } ?? ""
      replyError.isHidden = true
      resolutionFailure = nil
    }
    refreshReplySend()
  }

  @objc private func selectReplyThread() {
    let index = replyThread.indexOfSelectedItem - 1
    guard replyChoices.indices.contains(index) else { selectThread(nil); return }
    let id = replyChoices[index].id
    guard let thread = board.listedRoomComments.first(where: { $0.id == id }) else { refresh(); return }
    if thread.pageId == board.roomCommentPage {
      focusThread(id)
    } else {
      // Keep the current picker and editor paired until the destination visit succeeds.
      refresh()
      board.visitRoomThread(thread) { [weak self] in
        guard let self, open else { return }
        // A page visit can restore its previous Reply row. Measure Fit before
        // opening the requested reply, just as for a fresh destination.
        if replyTarget != nil { selectThread(nil) }
        window?.contentView?.layoutSubtreeIfNeeded()
        focusThread(id)
      }
    }
  }

  private func focusThread(_ thread: String) {
    // Showing Reply can reduce a height-fitted pane's scale.
    let zoom = board.scale
    selectThread(board.hideRoomComments ? nil : thread)
    if board.hideRoomComments { window?.makeFirstResponder(replyThread) }
    board.centerRoomPin(thread, zoom: zoom)
  }

  func openPinThread(_ thread: String?) {
    if thread != nil { open = true }
    selectThread(thread)
    if thread == nil { window?.makeFirstResponder(board) }
  }

  private func selectThread(_ thread: String?) {
    guard let room = board.room, room.hasDocument, let page = board.roomCommentPage else { return }
    board.clearHiddenRoomPin()
    selectedThreads[ReplyPage(tab: board.roomCommentTab, room: room.id, page: page)] = thread
    refresh()
    if !replyInput.isHiddenOrHasHiddenAncestor {
      window?.contentView?.layoutSubtreeIfNeeded()
      window?.makeFirstResponder(replyInput)
    }
  }

  @objc private func toggleResolvedComments() {
    board.showResolvedRoomComments = showResolved.state == .on
    refresh()
  }

  @objc private func toggleOnlyMine() {
    board.onlyMyThreads = onlyMine.state == .on
    refresh()
  }

  @objc private func toggleOnlyPage() {
    board.onlyCurrentPage = onlyPage.state == .on
    refresh()
  }

  @objc private func toggleHideComments() {
    board.toggleRoomComments()
  }

  @objc private func changeCommentSort() {
    board.oldestCommentsFirst = commentSort.indexOfSelectedItem == 1
    refresh()
  }

  @objc private func showThreadActions() {
    board.showThreadActions(from: moreActions)
  }

  @objc private func dismissThread() {
    openPinThread(nil)
  }

  @objc private func changeThreadResolution() {
    guard resolveThread.isEnabled, let target = replyTarget, let visit = board.state?.visit,
          let thread = board.roomComments.first(where: { $0.id == target.thread }) else { return }
    let request = UUID()
    resolutionRequests[target] = request
    resolutionFailure = nil
    refresh()
    Task { @MainActor [weak self] in
      guard let self, resolutionRequests[target] == request else { return }
      let changed = (try? await board.setRoomCommentResolved(!thread.resolved, tab: target.page.tab,
        roomId: target.page.room, pageId: target.page.page, visit: visit, threadId: target.thread)) == true
      guard resolutionRequests[target] == request else { return }
      resolutionRequests[target] = nil
      if !changed && replyTarget == target && board.state?.visit == visit {
        resolutionFailure = thread.resolved ? "reopenError" : "resolveError"
      }
      refresh()
    }
  }

  private func refreshReplyActions(_ thread: RoomComment?) {
    var actions: [ReplyAction] = []
    if open, let target = replyTarget, let state = board.state, let thread {
      actions = thread.replies.map { ReplyAction(target: target, view: state.view, visit: state.visit, id: $0.id) }
    }
    // A held button belongs to its original visit and reply, never to the next row at that position.
    let live = Set(actions)
    for (action, button) in replyButtons where !live.contains(action) {
      if window?.firstResponder === button, replyTarget != nil {
        let next: NSControl? = actions.compactMap { replyButtons[$0] }.first(where: { $0.isEnabled })
        window?.makeFirstResponder(next ?? replyInput)
      }
      button.superview?.removeFromSuperview()
      replyButtons.removeValue(forKey: action)
    }
    replyScroll.isHidden = actions.isEmpty
    replyListHeight.constant = CGFloat(min(actions.count, 2) * 28)
    guard let thread else { return }
    for (index, action) in actions.enumerated() {
      let reply = thread.replies[index]
      let title = labels["deleteReply"] ?? "Delete reply"
      let message = "\u{2068}\(reply.author)\u{2069}: \(reply.text)"
      let button: RoomButton
      if let existing = replyButtons[action] {
        button = existing
      } else {
        button = RoomActionButton(title: title, target: self, action: #selector(deleteReply(_:)))
        let identifier = "room-delete-reply-" + reply.id
        button.identifier = .init(identifier)
        button.setAccessibilityIdentifier(identifier)
        button.traverse = { [weak self, weak button] event in
          guard let self, let button else { return false }
          return traverse?(event, button) ?? false
        }
        button.scrollToFocus = true
        let label = NSTextField(labelWithString: message)
        label.usesSingleLineMode = true
        label.lineBreakMode = .byTruncatingTail
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let row = NSStackView(views: [button, label])
        replyList.insertArrangedSubview(row, at: index)
        row.widthAnchor.constraint(lessThanOrEqualTo: replyList.widthAnchor).isActive = true
        replyButtons[action] = button
      }
      button.title = title
      button.toolTip = message
      button.setAccessibilityLabel(title + " — " + message)
    }
  }

  @objc private func deleteReply(_ sender: RoomButton) {
    guard sender.isEnabled, !sender.isHiddenOrHasHiddenAncestor, board.canPostRoomComment,
          let action = replyButtons.first(where: { $0.value === sender })?.key else { return }
    if window?.firstResponder === sender {
      let next = replyDeleteStops.first { $0 !== sender && $0.isEnabled }
      window?.makeFirstResponder(next ?? replyInput)
    }
    sender.isEnabled = false
    replyError.isHidden = true
    Task { @MainActor [weak self] in
      guard let self, replyButtons[action] === sender else { return }
      let page = action.target.page
      let deleted = (try? await board.deleteRoomReply(tab: page.tab, roomId: page.room, pageId: page.page,
        view: action.view, visit: action.visit, threadId: action.target.thread, replyId: action.id)) == true
      guard !deleted, replyButtons[action] === sender else { return }
      sender.isEnabled = true
      replyError.stringValue = labels["deleteReplyError"] ?? "Could not delete the reply. Try again."
      replyError.isHidden = false
      layoutChanged?()
    }
  }

  private func refreshReplySend() {
    replySend.isEnabled = replyTarget.map { board.canPostRoomComment && replyRequests[$0] == nil &&
      !replyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? false
  }

  @objc private func sendRoomReply() {
    refreshReplySend()
    guard replySend.isEnabled, let target = replyTarget, let visit = board.state?.visit,
          let thread = board.roomComments.first(where: { $0.id == target.thread }),
          (replyInput.currentEditor() as? NSTextView)?.hasMarkedText() != true else { return }
    let draft = replyDraft, request = UUID()
    replyRequests[target] = request
    replyError.isHidden = true
    refreshReplySend()
    Task { @MainActor [weak self] in
      guard let self, replyRequests[target] == request else { return }
      let sent = (try? await board.addRoomReply(text: draft, tab: target.page.tab, roomId: target.page.room,
                                              pageId: target.page.page, visit: visit, threadId: target.thread,
                                              replyToResolved: thread.resolved)) == true
      guard replyRequests[target] == request else { return }
      replyRequests[target] = nil
      if sent {
        if replyTarget == target, replyDraft == draft {
          replyInput.currentEditor()?.string = ""
          replyInput.stringValue = ""
        }
        if replyDrafts[target] == draft { replyDrafts[target] = nil }
      } else if replyTarget == target {
        replyError.stringValue = commentError.stringValue
        replyError.isHidden = false
      }
      refresh()
    }
  }

  private var commentDraft: String { commentInput.currentEditor()?.string ?? commentInput.stringValue }

  private func refreshCommentSend() {
    commentSend.isEnabled = commentPage.map { board.canPostRoomComment && commentRequests[$0] == nil &&
      !commentDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? false
  }

  @objc private func sendRoomComment() {
    refreshCommentSend()
    guard commentSend.isEnabled, let page = commentPage, let visit = board.state?.visit else { return }
    let draft = commentDraft, request = UUID()
    commentRequests[page] = request
    commentError.isHidden = true
    refreshCommentSend()
    Task { @MainActor [weak self] in
      guard let self, commentRequests[page] == request else { return }
      var sent = false
      if commentPage == page, board.state?.visit == visit {
        sent = (try? await board.addRoomComment(text: draft)) == true
      }
      guard commentRequests[page] == request else { return }
      commentRequests[page] = nil
      if sent {
        if commentPage == page, commentDraft == draft {
          commentInput.currentEditor()?.string = ""
          commentInput.stringValue = ""
        }
        if commentDrafts[page] == draft { commentDrafts[page] = nil }
      } else if commentPage == page {
        commentError.isHidden = false
      }
      refresh()
    }
  }

  private func refreshPresence(_ room: RoomStatus?) {
    if presenceRoom != room?.id {
      guestName.abortEditing()
      presenceRoom = room?.id
    }
    presence.isHidden = room == nil
    if guestName.currentEditor() == nil { guestName.stringValue = room?.guestName ?? "" }
    let peers = room?.peers ?? []
    let ids = Set(peers.map(\.peerId))
    for (id, button) in peerButtons where !ids.contains(id) {
      if window?.firstResponder === button { window?.makeFirstResponder(guestName) }
      peerList.removeArrangedSubview(button)
      button.removeFromSuperview()
      peerButtons.removeValue(forKey: id)
    }
    for (index, peer) in peers.enumerated() {
      let id = peer.peerId
      let button: RoomButton
      if let existing = peerButtons[id] {
        button = existing
      } else {
        button = RoomButton(title: "", target: self, action: #selector(togglePeer(_:)))
        button.identifier = .init("room-follow-" + id)
        button.setAccessibilityIdentifier("room-follow-" + id)
        button.traverse = { [weak self, weak button] event in
          guard let self, let button else { return false }
          return traverse?(event, button) ?? false
        }
        button.scrollToFocus = true
        peerButtons[id] = button
        peerList.insertArrangedSubview(button, at: index)
      }
      button.userInterfaceLayoutDirection = userInterfaceLayoutDirection
      let following = room?.followedPeerId == id
      let name = "\u{2068}" + peer.presence.name + "\u{2069}"
      let key = following ? "followingPerson" : "follow"
      let format = labels[key] ?? (following ? "Following {name}" : "Follow {name}")
      let title = format.replacingOccurrences(of: "{name}", with: name)
      if button.title != title { button.title = title }
      let action = labels["stopFollowing"] ?? "Stop following {name}"
      button.setAccessibilityLabel(following ? action.replacingOccurrences(of: "{name}", with: name) : title)
      button.setAccessibilityValue(NSNumber(value: following))
    }
    peerScroll.isHidden = peers.isEmpty
    peerHeight.constant = CGFloat(min(peers.count, 3) * 26)
  }

  @objc private func commitGuestName() {
    guard let room = board.room, room.id == presenceRoom, room.guestName != guestName.stringValue else { return }
    board.setRoomGuestName(guestName.stringValue)
  }

  func controlTextDidEndEditing(_ note: Notification) {
    if note.object as? NSTextField === guestName { commitGuestName() }
    if note.object as? NSTextField === commentInput { refreshCommentSend() }
    if note.object as? NSTextField === replyInput { refreshReplySend() }
  }

  func controlTextDidChange(_ note: Notification) {
    if note.object as? NSTextField === commentSearch, let page = commentPage {
      searches[page.tab] = (page.room, commentSearch.stringValue)
      refresh()
    }
    if note.object as? NSTextField === commentInput { refreshCommentSend() }
    if note.object as? NSTextField === replyInput {
      if !replyError.isHidden {
        replyError.isHidden = true
        layoutChanged?()
      }
      refreshReplySend()
    }
  }

  @objc private func togglePeer(_ button: RoomButton) {
    guard let id = peerButtons.first(where: { $0.value === button })?.key else { return }
    board.followRoomPeer(board.room?.followedPeerId == id ? nil : id)
  }

  func control(_ control: NSControl, textView: NSTextView, doCommandBy command: Selector) -> Bool {
    if control === commentSearch, command == #selector(NSResponder.insertNewline(_:)), !textView.hasMarkedText() {
      return true
    }
    if control === commentInput, command == #selector(NSResponder.insertNewline(_:)), !textView.hasMarkedText() {
      sendRoomComment()
      return true
    }
    if control === replyInput, command == #selector(NSResponder.insertNewline(_:)), !textView.hasMarkedText() {
      sendRoomReply()
      return true
    }
    if command == #selector(NSResponder.insertTab(_:)) || command == #selector(NSResponder.insertBacktab(_:)),
       let event = NSApp.currentEvent {
      return traverse?(event, control) ?? false
    }
    return false
  }

  func height(for width: CGFloat) -> CGFloat {
    guard !isHidden else { return 0 }
    let presenceHeight = presence.isHidden ? 0 : 48 + peerHeight.constant
    let replyHeight = (threadRow.isHidden ? 0 : 29) + (replyRow.isHidden ? 0 : 29) + (replyError.isHidden ? 0 : 36)
    let commentRows = 49 + (commentScroll.isHidden ? 0 : 81) + (commentError.isHidden ? 0 : 36) +
      (replyScroll.isHidden ? 0 : Int(replyListHeight.constant) + 3) +
      (resolutionError.isHidden ? 0 : 36) + replyHeight
    let commentHeight = comments.isHidden ? 0 : CGFloat(commentRows) + filters.fittingSize.height + comments.spacing +
      commentHeader.fittingSize.height - commentTitle.fittingSize.height
    return open ? 102 + presenceHeight + commentHeight + disclosure.cell!.cellSize(forBounds: CGRect(x: 0, y: 0, width: max(1, width - 24), height: 100)).height : 32
  }

  override func layout() {
    super.layout()
    let width = max(0, bounds.width - 24)
    let size = toggle.fittingSize
    toggle.frame = CGRect(x: userInterfaceLayoutDirection == .rightToLeft ? 12 : max(12, bounds.width - size.width - 12),
                          y: 4, width: size.width, height: size.height)
    details.frame = CGRect(x: 12, y: 30, width: width, height: max(0, bounds.height - 34))
    peerList.frame.size = CGSize(width: peerScroll.contentSize.width, height: peerList.fittingSize.height)
    replyList.frame.size = CGSize(width: replyScroll.contentSize.width, height: replyList.fittingSize.height)
  }

  override func draw(_ dirtyRect: NSRect) {
    NSColor.windowBackgroundColor.setFill()
    dirtyRect.intersection(bounds).fill()
  }

  @objc private func toggleDetails() {
    open.toggle()
    refresh()
    if !open { window?.makeFirstResponder(toggle) }
  }
  @objc private func shareRoom() { board.shareRoom() }
  @objc private func copyRoom() {
    guard let room = board.room else { return }
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(room.link, forType: .string)
  }
  @objc private func leaveRoom() { board.leaveRoom() }
  @objc private func joinRoom() {
    board.joinRoom(input.stringValue) { [weak self] in
      self?.input.stringValue = ""
    }
  }
}

private class RoomButton: NSButton {
  var traverse: ((NSEvent) -> Bool)?
  var scrollToFocus = false
  override var acceptsFirstResponder: Bool { true }
  override func becomeFirstResponder() -> Bool {
    let focused = super.becomeFirstResponder()
    if focused && scrollToFocus { scrollToVisible(bounds) }
    return focused
  }
  override func keyDown(with event: NSEvent) {
    if traverse?(event) != true { super.keyDown(with: event) }
  }
}

// Activate on release so a held Space or Return cannot repeat into the
// next Delete reply button or the draft field when focus moves.
private final class RoomActionButton: RoomButton {
  private var pressed: UInt16?

  override func keyDown(with event: NSEvent) {
    guard [36, 49, 76].contains(event.keyCode),
          event.modifierFlags.isDisjoint(with: [.command, .option, .control, .shift]) else {
      super.keyDown(with: event)
      return
    }
    if !event.isARepeat { pressed = event.keyCode }
  }

  override func keyUp(with event: NSEvent) {
    guard event.keyCode == pressed else { super.keyUp(with: event); return }
    pressed = nil
    if window?.firstResponder === self { performClick(nil) }
  }

  override func resignFirstResponder() -> Bool {
    pressed = nil
    return super.resignFirstResponder()
  }
}

private final class RoomThreadPicker: NSPopUpButton {
  var traverse: ((NSEvent) -> Bool)?
  override var acceptsFirstResponder: Bool { true }
  override func keyDown(with event: NSEvent) {
    if traverse?(event) != true { super.keyDown(with: event) }
  }
}

final class WorkspaceModule: ExactModule {
  @MainActor static var vectorizeProvider: VectorizeProvider?

  override class var views: [String: ExactNativeFactory] {
    [Drawing.tag: Drawing.factory { _, events in Drawing(events: events) }]
  }
}

private final class Drawing: LocalWorkspace_DrawingView {
  private let board: Board = {
    let board = Board()
    board.vectorizeProvider = { WorkspaceModule.vectorizeProvider }
    return board
  }()
  private lazy var workspace = WorkspaceView(board: board)
  private lazy var rank: JSValue? = {
    let script = Bundle.main.resourceURL!.appendingPathComponent("Engine.bundle/palette.js")
    guard let source = try? String(contentsOf: script, encoding: .utf8),
          let context = JSContext() else { return nil }
    context.evaluateScript(source)
    return context.objectForKeyedSubscript("Palette")?.forProperty("rank")
  }()
  private lazy var localeModule: JSValue? = {
    let script = Bundle.main.resourceURL!.appendingPathComponent("Engine.bundle/locale.js")
    guard let source = try? String(contentsOf: script, encoding: .utf8),
          let context = JSContext() else { return nil }
    context.evaluateScript(source)
    return context.objectForKeyedSubscript("PencilLocale")
  }()
  // Settings also works from Home, without an open document. A temporary
  // engine runs the same installed-first lookup without editing any tab.
  private var fallbackEngine: Engine?
  private func downloadFallbacks() {
    guard fallbackEngine == nil, OnlineFonts.allowed else { return }
    let engine = Engine()
    fallbackEngine = engine
    try? emitFallbackStatus("busy")
    Task { [weak self] in
      defer { engine.close() }
      var ready = false
      do {
        try await engine.start()
        guard self?.fallbackEngine === engine else { return }
        ready = try await engine.request(["op": "fallbacks"])
      } catch { }
      guard let self, fallbackEngine === engine else { return }
      fallbackEngine = nil
      try? emitFallbackStatus(ready ? "done" : "failed")
      refreshCache()
    }
  }
  private func stopFallbacks() {
    guard let engine = fallbackEngine else { return }
    fallbackEngine = nil
    engine.stopOnlineFonts()
    engine.close()
    try? emitFallbackStatus("")
  }

  private lazy var reportBuilder: JSValue? = {
    let script = Bundle.main.resourceURL!.appendingPathComponent("Engine.bundle/report.js")
    guard let source = try? String(contentsOf: script, encoding: .utf8),
          let context = JSContext() else { return nil }
    context.evaluateScript(source)
    return context.objectForKeyedSubscript("Report")
  }()
  private var reportSnapshot: Task<[Data], Never>?
  private var reportUpdate: Task<Void, Never>?

  private func watchReport(_ shown: Bool) {
    reportUpdate?.cancel()
    reportUpdate = nil
    reportSnapshot?.cancel()
    reportSnapshot = shown ? board.reportActivity.snapshot() : nil
  }

  private func previewReport(_ note: String, includeActivity: Bool, email: String) {
    guard let reportSnapshot else { return }
    reportUpdate?.cancel()
    let invalid = reportBuilder?.invokeMethod("invalidReportEmail", withArguments: [email])
    try? emitReportEmailInvalid(invalid?.toBool() ?? false)
    reportUpdate = Task { [weak self] in
      let data = includeActivity ? await reportSnapshot.value : []
      guard !Task.isCancelled, let self else { return }
      let events = data.compactMap { try? JSONSerialization.jsonObject(with: $0) }
      #if arch(arm64)
      let architecture = "arm64"
      #else
      let architecture = "x64"
      #endif
      let build = ["app": "desktop", "platform": "macos", "arch": architecture, "browser": "unknown"]
      let preview = reportBuilder?.invokeMethod("problemPreview", withArguments: [note, events, build, email])
      try? emitReportPreview(preview?.isString == true ? preview?.toString() ?? "" : "")
    }
  }

  private var diagnosticsUpdate: Task<Void, Never>?
  private var displayedRetention: Int?
  private static let diagnosticsPageSize = 20
  private var diagnosticMessages: [String: String] = [:]
  private var displayedDiagnostics: DiagnosticsPage?

  private struct DiagnosticsPage {
    let stats: ScopedFileRecords.DiagnosticsStats
    let level: String
    let category: String
    let categories: [String]
    let matches: [ScopedFileRecords.DiagnosticRow]
    var limit: Int

    init(_ stats: ScopedFileRecords.DiagnosticsStats, level: String, category: String, limit: Int) {
      self.stats = stats
      self.level = level
      self.category = category
      self.limit = limit
      var seen = Set<String>()
      var choices = stats.recent.map(\.category).filter { seen.insert($0).inserted }
      // Pruning can remove the last event of the selected category.
      if category != "all" && !seen.contains(category) { choices.append(category) }
      categories = choices
      matches = stats.recent.filter {
        (level == "all" || $0.level == "warning" || $0.level == "error") &&
          (category == "all" || $0.category == category)
      }
    }
  }

  private func diagnosticText(_ summary: ScopedFileRecords.DiagnosticRow.Summary) -> (String, String) {
    func label(_ key: String) -> String { diagnosticMessages[key] ?? "" }
    switch summary {
    case .document(let name): return (label("documentFailed"), name)
    case .preparation(let result):
      let detail: String
      switch result.outcome {
      case .completed: detail = label("preparationCompleted")
      case .failed: detail = label("preparationFailed").replacingOccurrences(of: "{code}", with: result.failure)
      case .cancelled: detail = label("preparationCancelled").replacingOccurrences(of: "{reason}", with: "tab-closed")
      }
      let title = switch result.kind {
      case .documentOpen: "preparationDocumentOpen"
      case .recoveryRestore: "preparationRecoveryRestore"
      case .pageSwitch: "preparationPageSwitch"
      case .fontRetry: "preparationFontRetry"
      }
      return (label(title), detail.replacingOccurrences(of: "{duration}", with: result.bucket.label))
    case .runtime(let name): return (label("runtimeError").replacingOccurrences(of: "{name}", with: name), "")
    case .chatCompleted(let reason): return (label("chatCompleted"), reason)
    case .chatStopped: return (label("chatStopped"), "")
    case .chatFailed: return (label("chatFailed"), "AgentTurnError")
    case .tool(let tool, let duration, let failed):
      let detail = duration.map { label("durationMs").replacingOccurrences(of: "{ms}", with: String($0)) }
      let title = label(failed ? "toolFailed" : "toolCompleted")
      return (title.replacingOccurrences(of: "{tool}", with: tool), detail ?? "")
    case .rendererSample: return ("renderer.sample", "")
    }
  }

  private func publishDiagnostics(status: String, offset: Int = 0) {
    guard let page = displayedDiagnostics else { return }
    let clock = DateFormatter()
    clock.locale = Locale(identifier: settingsLanguage)
    clock.timeStyle = .medium
    let more = page.matches.count > page.limit ? String(page.matches.count) : ""
    let options = page.categories.map { id in
      let key = id == "ai" ? "AI" : id.capitalized
      return "\(id):\(diagnosticMessages["category" + key] ?? id)"
    }
    let header = [status, String(page.stats.count), String(page.stats.sizeKB), more, page.level, page.category]
    let summary = (header + options).joined(separator: "|")
    // Contract accepts at most 20 rows per message. Stage a refreshed prefix
    // in batches, but append only the new page on Show more.
    let end = min(page.limit, page.matches.count)
    var start = offset
    repeat {
      let next = min(start + Self.diagnosticsPageSize, end)
      let rows = page.matches[start..<next].map { row in
        let (label, detail) = diagnosticText(row.summary)
        return [row.id, clock.string(from: row.date), row.level, label, detail].joined(separator: "|")
      }
      try? emitDiagnosticsLog(([next < end ? "partial" : summary] + rows).joined(separator: "\n"))
      start = next
    } while start < end
  }

  @objc private func refreshDiagnostics(_ change: Notification? = nil) {
    let cleared = change?.object as? Drawing === self
    // Reset every watching panel before the read, even if an immediate
    // refill supersedes the empty snapshot.
    if change?.userInfo?["cleared"] as? Bool == true {
      displayedDiagnostics = nil
    }
    diagnosticsUpdate?.cancel()
    diagnosticsUpdate = Task { [weak self] in
      let (limit, stats, retryUnreadable) = await ScopedFileRecords.shared.diagnosticsSnapshot()
      guard !Task.isCancelled, let self else { return }
      let previous = displayedDiagnostics
      displayedDiagnostics = nil
      // A new event or Clear must not discard an in-progress custom edit.
      if limit == nil || displayedRetention != limit {
        displayedRetention = limit
        try? emitDiagnosticsRetention(limit.map(String.init) ?? "unavailable")
      }
      guard let stats else {
        try? emitDiagnosticsLog(retryUnreadable ? "unreadable" : "")
        return
      }
      let filters = stats.count > 0 ? previous : nil
      displayedDiagnostics = DiagnosticsPage(stats, level: filters?.level ?? "all",
                                            category: filters?.category ?? "all",
                                            limit: filters?.limit ?? Self.diagnosticsPageSize)
      let status: String
      if let limit, stats.count > limit {
        status = "overflow"
      } else {
        status = stats.count == 0 ? (cleared ? "cleared" : "empty") : "ready"
      }
      publishDiagnostics(status: status)
    }
  }

  private var settingsLanguage = "en"
  private var watchingCache = false
  private var cacheNote = ""
  private var cacheUpdate: Task<Void, Never>?

  @objc private func refreshCache() {
    guard watchingCache else { return }
    cacheUpdate?.cancel()
    cacheUpdate = Task { [weak self] in
      let (files, bytes) = await FontCache.shared.usage()
      guard !Task.isCancelled, let self, let module = localeModule,
            let forms = module.forProperty("keptFontCounts")?.forProperty(settingsLanguage),
            let count = module.forProperty("plural")?.call(withArguments: [settingsLanguage, forms, files])?.toString() else { return }
      if files > 0 && cacheNote == "cleared" { cacheNote = "" }
      let size = bytes == 0 ? "0" : String(format: "%.1f", Double(bytes) / 1048576)
      try? emitFontCache([String(files), count + " · " + size + " MB", cacheNote].joined(separator: "|"))
    }
  }

  private func localize(_ languages: [String], _ saved: String, persist: Bool) {
    guard let module = localeModule,
          let code = module.forProperty("resolveLocale")?.call(withArguments: [languages, saved])?.toString(),
          let label = module.forProperty("searchLabels")?.forProperty(code), label.isString,
          let clear = module.forProperty("clearLabels")?.forProperty(code), clear.isString,
          let empty = module.forProperty("noMatchLabels")?.forProperty(code), empty.isString,
          let panel = module.forProperty("savePanelLabels")?.call(withArguments: [code])?.toDictionary() as? [String: String],
          let prompt = panel["prompt"], let suffix = panel["suffix"], let message = panel["message"],
          let operations = module.forProperty("operationLabels")?.forProperty(code)?.toDictionary() as? [String: String],
          let intro = module.forProperty("homeIntro")?.forProperty(code)?.toDictionary() as? [String: String],
          let homeTab = intro["home"],
          let homeTitle = intro["title"], let pickerTitle = intro["newTab"], let homeHint = intro["hint"],
          let documents = module.forProperty("tabLabels")?.forProperty(code), documents.isString,
          let chapters = module.forProperty("tourLabels")?.forProperty(code), chapters.isString,
          let onboarding = module.forProperty("welcomeLabels")?.forProperty(code), onboarding.isString,
          let closing = module.forProperty("closeLabels")?.forProperty(code), closing.isString,
          let toggle = module.forProperty("toggleLabels")?.forProperty(code), toggle.isString,
          let restore = module.forProperty("showUiLabels")?.forProperty(code), restore.isString,
          let theme = module.forProperty("themeLabels")?.forProperty(code), theme.isString,
          let motion = module.forProperty("motionLabels")?.forProperty(code), motion.isString,
          let diagnostics = module.forProperty("diagnosticsLabels")?.forProperty(code), diagnostics.isString,
          let preferences = module.forProperty("settingsLabels")?.forProperty(code), preferences.isString,
          let palette = module.forProperty("paletteLabels")?.forProperty(code), palette.isString,
          let files = module.forProperty("fileLabels")?.forProperty(code), files.isString,
          let views = module.forProperty("viewLabels")?.forProperty(code), views.isString,
          let edits = module.forProperty("editLabels")?.forProperty(code)?.toDictionary() as? [String: String],
          let rectangle = edits["rectangle"], let polygon = edits["polygon"], let star = edits["star"],
          let undo = edits["undo"], let redo = edits["redo"],
          let selectAll = edits["selectAll"], let selectInverse = edits["selectInverse"],
          let actions = module.forProperty("homeActions")?.forProperty(code)?.toDictionary() as? [String: String],
          let newDesign = actions["newDesign"], let open = actions["open"], let close = actions["close"],
          let settings = actions["settings"], let tour = actions["tour"],
          let recent = module.forProperty("recentLabels")?.forProperty(code)?.toDictionary() as? [String: String],
          let grid = recent["gridView"], let list = recent["listView"],
          let recentActions = recent["actions"],
          let remove = recent["remove"], let location = recent["macLocation"],
          let heading = recent["heading"], let title = recent["empty"], let hint = recent["desktop"],
          let clearText = clear.toString(), let emptyText = empty.toString(),
          let text = label.toString(), !persist || code == saved else {
      try? emitLanguage("unavailable")
      return
    }
    board.arabic = code == "ar"
    board.savePanel = .init(prompt: prompt, suffix: suffix, message: message)
    if let labels = module.forProperty("iconLabels")?.forProperty(code)?.toArray() as? [String], labels.count == 5 {
      board.configureIconPicker(labels)
    }
    if let labels = module.forProperty("photoLabels")?.forProperty(code)?.toArray() as? [String], labels.count == 10 {
      board.configurePhotoPicker(labels)
    }
    if let labels = module.forProperty("assetExportLabels")?.forProperty(code)?.toArray() as? [String], labels.count == 7 {
      board.configureSVGExport(label: labels[0], warning: labels[6])
    }
    if let labels = module.forProperty("imageCropLabels")?.forProperty(code)?.toArray() as? [String], labels.count == 8 {
      board.configureImageCrop(labels)
    }
    if let labels = module.forProperty("imageReplacementLabels")?.forProperty(code)?.toArray() as? [String], labels.count == 2 {
      board.configureImageReplacement(label: labels[0], failure: labels[1])
    }
    board.operationLabels = operations
    if let title = module.forProperty("panelLabels")?.forProperty(code)?.forProperty("layers")?.toString() {
      board.layersTitle = title
    }
    board.documentErrors = module.forProperty("documentErrors")?.forProperty(code)?.toDictionary() as? [String: String] ?? [:]
    if let labels = module.forProperty("minimapLabels")?.forProperty(code)?.toArray() as? [String], labels.count == 2 {
      board.minimapLabels = labels
      try? emitMinimapLabel(labels[0])
    }
    if let labels = module.forProperty("canvasAidLabels")?.forProperty(code), labels.isString {
      try? emitCanvasAidLabels(labels.toString())
    }
    if let label = module.forProperty("pixelSnapLabels")?.forProperty(code), label.isString {
      board.pixelSnapLabel = label.toString()
    }
    workspace.describe = { issues in
      let list = issues.map { issue in
        ["family": issue.family, "name": issue.name, "status": issue.status, "substitute": issue.substitute ?? "",
         "unsupported": issue.unsupported, "layers": issue.layers] as [String: Any]
      }
      guard let value = module.forProperty("fontNotice")?.call(withArguments: [code, list]), value.isObject,
            let json = value.context.objectForKeyedSubscript("JSON")?.invokeMethod("stringify", withArguments: [value]),
            let text = json.toString() else { return nil }
      return try? JSONDecoder().decode(FontNoticeText.self, from: Data(text.utf8))
    }
    var rooms = module.forProperty("nativeRoomLabels")?.forProperty(code)?.toDictionary() as? [String: String] ?? [:]
    if let comments = module.forProperty("roomCommentLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["comments", "addComment", "postComment", "commentError"], comments) { rooms[key] = label }
    }
    if let replies = module.forProperty("roomReplyLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["reply", "postReply"], replies) { rooms[key] = label }
    }
    if let resolve = module.forProperty("roomResolveLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["resolve", "resolveError"], resolve) { rooms[key] = label }
    }
    if let reopen = module.forProperty("roomReopenLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["reopen", "reopenError", "showResolved"], reopen) { rooms[key] = label }
    }
    if let search = module.forProperty("roomSearchLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["searchComments", "noMatches", "onlyMine", "onlyPage"], search) { rooms[key] = label }
    }
    rooms["close"] = close
    rooms["moreActions"] = module.forProperty("roomMoreActionsLabels")?.forProperty(code)?.toString()
    rooms["copyText"] = module.forProperty("roomCopyTextLabels")?.forProperty(code)?.toString()
    if let deleteReply = module.forProperty("roomDeleteReplyLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["deleteReply", "deleteReplyError"], deleteReply) { rooms[key] = label }
    }
    if let delete = module.forProperty("roomDeleteLabels")?.forProperty(code)?.toArray() as? [String] {
      let keys = ["delete", "deleteComment", "deleteDescription", "commentDeleted", "deleteError"]
      for (key, label) in zip(keys, delete) { rooms[key] = label }
    }
    let boardTools = module.forProperty("boardWorkspaceLabels")?.forProperty(code)?.toArray() as? [String]
    if let boardTools, boardTools.count == 10 { rooms["cancel"] = boardTools[8] }
    rooms["hideComments"] = module.forProperty("roomHideLabels")?.forProperty(code)?.toString()
    if let sort = module.forProperty("roomSortLabels")?.forProperty(code)?.toArray() as? [String] {
      for (key, label) in zip(["filterAndSort", "newestFirst", "oldestFirst"], sort) { rooms[key] = label }
    }
    workspace.rooms.configure(rooms, arabic: code == "ar")
    let names = module.forProperty("paneNames")
    board.paneNames = { path in
      names?.call(withArguments: [code, path])?.toDictionary() as? [String: String] ?? [:]
    }
    let formatter = module.forProperty("editorFormatter")?.call(withArguments: [code])
    board.formatEditor = { revision, nodes in
      guard let value = formatter?.call(withArguments: [revision, nodes]), value.isString else { return nil }
      return value.toString()
    }
    if let labels = module.forProperty("underlineLengthLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureLengthModes(labels)
      board.evaluateNumber = { text, current, minimum, maximum, step, direction, modifiers in
        var options: [String: Any] = ["current": current ?? 0, "mixed": current == nil]
        options["max"] = maximum
        guard !text.contains("\0"), let result = module.forProperty("evaluateNumberExpression")?
          .call(withArguments: [text, options]) else { return nil }
        let parsed = result.forProperty("ok")?.toBool() == true ? result.forProperty("value")?.toDouble() : nil
        let number: Double?
        if direction == 0 {
          guard let parsed, parsed.isFinite else { return nil }
          number = module.forProperty("normalizeNumberValue")?.call(withArguments: [min(maximum ?? .infinity, max(minimum, parsed))])?.toDouble()
        } else {
          let flags = ["shiftKey": modifiers.contains(.shift), "altKey": modifiers.contains(.option)]
          number = module.forProperty("stepNumberValue")?
            .call(withArguments: [parsed ?? current ?? 0, direction, step, flags, minimum, maximum ?? Double.infinity])?.toDouble()
        }
        guard let number, Float(number).isFinite else { return nil }
        return number
      }
    }
    if let names = module.forProperty("pickerLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configurePicker(names)
      board.readChannels = { color, format in
        let paint = ["r": color.r, "g": color.g, "b": color.b, "a": color.a]
        return module.forProperty("channelValues")?.call(withArguments: [paint, format])?.toArray() as? [Double]
      }
      board.editChannel = { color, format, key, value in
        let paint = ["r": color.r, "g": color.g, "b": color.b, "a": color.a]
        let draft: [String: Any] = ["color": paint, "format": format, "channel": key]
        guard let result = module.forProperty("channelPaint")?.call(withArguments: [draft, value]),
              let channels = result.toDictionary() as? [String: Double],
              let r = channels["r"], let g = channels["g"], let b = channels["b"], let a = channels["a"] else { return nil }
        return DecorationColor(r: r, g: g, b: b, a: a)
      }
    }
    if let labels = module.forProperty("decorationColorLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureDecorationColor(labels)
      board.parseDecorationHex = { text, alpha, preview in
        let parser = preview ? "tryParseColor" : "parseColor"
        guard let result = module.forProperty(parser)?.call(withArguments: [text.hasPrefix("#") ? text : "#" + text]),
              !result.isNull,
              let channels = result.toDictionary() as? [String: Double],
              let r = channels["r"], let g = channels["g"], let b = channels["b"] else { return nil }
        return DecorationColor(r: r, g: g, b: b, a: alpha)
      }
    }
    if let labels = module.forProperty("underlineLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureUnderline(labels)
    }
    if let labels = module.forProperty("faceLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureFaces(labels)
    }
    if let labels = module.forProperty("decorationLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureDecorations(labels)
    }
    if let labels = module.forProperty("featureLabels")?.forProperty(code)?.toArray() as? [String],
       let title = module.forProperty("openTypeLabels")?.forProperty(code)?.toString() {
      board.detailLabels = module.forProperty("detailLabels")?.forProperty(code)?.toDictionary() as? [String: String] ?? [:]
      board.setLabels = module.forProperty("setLabels")?.forProperty(code)?.toArray() as? [String] ?? []
      board.figureLabels = module.forProperty("figureLabels")?.forProperty(code)?.toDictionary() as? [String: String] ?? [:]
      board.configureFeatures(title, labels)
    }
    if let label = module.forProperty("fontFamilyLabels")?.forProperty(code)?.toString() {
      board.configureFontFamily(label)
    }
    if let label = module.forProperty("fontWeightLabels")?.forProperty(code)?.toString() {
      board.configureFontFace(label)
    }
    if let label = module.forProperty("sizeLabels")?.forProperty(code)?.toString() {
      board.configureFontSize(label)
    }
    if let labels = module.forProperty("axisLabels")?.forProperty(code)?.toDictionary() as? [String: String] {
      board.axisLabels = labels
    }
    if let labels = module.forProperty("textLengthLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureTextLengths(labels)
    }
    if let labels = module.forProperty("spacingLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureSpacing(labels)
    }
    if let labels = module.forProperty("listLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureLists(labels)
    }
    if let labels = module.forProperty("resizeLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureTextResize(labels)
    }
    if let labels = module.forProperty("truncationLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureTruncation(labels)
    }
    if let labels = module.forProperty("textBoxLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureTextBox(labels)
    }
    if let labels = module.forProperty("alignmentLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureAlignment(labels)
    }
    if let labels = module.forProperty("textCaseLabels")?.forProperty(code)?.toArray() as? [String] {
      board.configureCases(labels)
    }
    if let labels = module.forProperty("textLinkLabels")?.forProperty(code)?.toArray() as? [String],
       labels.count == 3, let parser = module.forProperty("linkFromInput") {
      board.configureLinks(labels) { value in
        !value.contains("\0") && parser.call(withArguments: [value])?.isUndefined == false
      }
    }
    if persist { board.saveLanguage(code) }
    try? emitLanguage(code)
    try? emitHomeNewLabel(newDesign)
    if let label = module.forProperty("newBoardLabels")?.forProperty(code), label.isString {
      try? emitHomeBoardLabel(label.toString())
    }
    if let boardTools { board.configureBoardTools(boardTools) }
    try? emitTabLabels(documents.toString())
    try? emitTourLabels(chapters.toString())
    try? emitWelcomeLabels(onboarding.toString())
    try? emitCloseLabels(closing.toString())
    try? emitThemeLabels(theme.toString())
    try? emitMotionLabels(motion.toString())
    diagnosticMessages = module.forProperty("diagnosticMessages")?.forProperty(code.lowercased())?
      .toDictionary() as? [String: String] ?? [:]
    let filters = ["filterLevel", "filterAll", "filterProblems", "filterCategory", "allCategories", "noMatchingEvents"]
    let report = module.forProperty("reportLabels")?.forProperty(code)?.toString() ?? ""
    let contact = ["reportEmail", "reportEmailHint", "reportEmailInvalid"]
    var labels = [diagnostics.toString() ?? ""] + filters.map { diagnosticMessages[$0] ?? "" }
    labels.append(report)
    labels.append(contentsOf: contact.map { diagnosticMessages[$0] ?? "" })
    try? emitDiagnosticsLabels(labels.joined(separator: "|"))
    try? emitFallbackLabels(module.forProperty("fallbackLabels")?.forProperty(code)?.toString() ?? "")
    settingsLanguage = code
    if let displayedDiagnostics, !displayedDiagnostics.categories.isEmpty {
      // Reformat the same rows without replacing a failed Clear or pending Retry.
      publishDiagnostics(status: "filtered")
    }
    try? emitFontCacheLabels(module.forProperty("fontCacheLabels")?.forProperty(code)?.toString() ?? "")
    refreshCache()
    if let labels = module.forProperty("onlineFontLabels")?.forProperty(code), labels.isString {
      try? emitOnlineFontLabels(labels.toString())
    }
    if let labels = module.forProperty("zoomSpeedLabels")?.call(withArguments: [code]), labels.isString {
      try? emitZoomSpeedLabels(labels.toString())
    }
    try? emitSettingsLabels(preferences.toString())
    try? emitPaletteLabels(palette.toString())
    try? emitFileLabels(files.toString())
    board.restorePanels.title = restore.toString().replacingOccurrences(of: "{shortcut}", with: "⌘ + Backslash")
    board.needsLayout = true
    try? emitToggleLabel(toggle.toString())
    try? emitModalIsolation(true)
    try? emitToggleAvailable(true)
    try? emitViewLabels(views.toString())
    try? emitRectangleLabel(rectangle)
    try? emitPolygonLabel(polygon)
    try? emitStarLabel(star)
    if let labels = module.forProperty("vectorLabels")?.forProperty(code), labels.isString {
      try? emitVectorLabels(labels.toString())
      if let inspector = module.forProperty("vectorInspectorLabels")?.forProperty(code), inspector.isString,
         let swap = labels.toString().split(separator: "|").dropFirst(7).first {
        board.configureVectorInspector(inspector.toString().components(separatedBy: "|"), swap: String(swap), locale: code)
      }
    }
    try? emitUndoLabel(undo)
    try? emitRedoLabel(redo)
    try? emitSelectLabels("\(selectAll)|\(selectInverse)")
    try? emitCloseTabLabel(close)
    try? emitHomeOpenLabel(open)
    try? emitHomeSettingsLabel(settings)
    try? emitHomeTourLabel(tour)
    try? emitHomeTabLabel(homeTab)
    try? emitHomeTitle(homeTitle)
    try? emitPickerTitle(pickerTitle)
    try? emitHomeHint(homeHint)
    try? emitSearchLabel(text)
    try? emitClearLabel(clearText)
    try? emitNoMatchLabel(emptyText)
    try? emitRecentHeading(heading)
    try? emitRecentEmpty(title)
    try? emitRecentHint(hint)
    try? emitRecentViews(grid + "|" + list)
    try? emitRecentActions(recentActions)
    try? emitRecentRemove(remove)
    try? emitRecentLocation(location)
  }
  override var view: NSView { workspace }
  override func update(_ props: Props) {
    board.welcome = { [weak self] value in try? self?.emitWelcome(value) }
    board.recents = { [weak self] value in try? self?.emitRecents(value) }
    board.themeChanged = { [weak self] value in try? self?.emitTheme(value) }
    board.recentViewChanged = { [weak self] value in try? self?.emitRecentView(value) }
    board.zoomSpeedChanged = { [weak self] value in try? self?.emitZoomSpeed(value) }
    board.motionChanged = { [weak self] value in try? self?.emitMotion(value) }
    NotificationCenter.default.addObserver(self, selector: #selector(refreshCache), name: FontStore.changed, object: nil)
    board.onlineFontsChanged = { [weak self] value in try? self?.emitOnlineFonts(value) }
    board.onAutomationConsent = { [weak self] value in try? self?.emitAutomationConsent(value) }
    board.mirrorChanged = { [weak self] value in try? self?.emitMirror(value) }
    board.limitChanged = { [weak self] value in try? self?.emitRecentLimit(value) }
    board.focusToolbar = { [weak self] id in try? self?.emitToolbarFocus(id) }
    board.focusHome = { [weak self] in try? self?.emitSearchFocus("") }
    board.localize = { [weak self] languages, saved in
      self?.localize(languages, saved, persist: false)
    }
    board.hasLayers = { [weak self] value in try? self?.emitHasLayers(value) }
    board.boardModeChanged = { [weak self] value in try? self?.emitBoardMode(value) }
    board.hasSelection = { [weak self] value in try? self?.emitHasSelection(value) }
    board.canvasAids = { [weak self] value in try? self?.emitCanvasAids(value) }
    board.runShortcut = { [weak self] id in try? self?.emitShortcut(id) }
    board.minimapChanged = { [weak self] shown in try? self?.emitMinimapShown(shown) }
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    var report = URLComponents()
    report.queryItems = [
      URLQueryItem(name: "platform", value: "Not sure"),
      URLQueryItem(name: "version", value: version.map { "\($0) (Exact port)" } ?? "Exact port"),
      URLQueryItem(name: "logs", value: "Host: desktop app\nOS: macos \(ProcessInfo.processInfo.operatingSystemVersionString)")
    ]
    if let query = report.percentEncodedQuery { try? emitReportContext("&" + query) }
    board.startRecents()
    board.openLaunch(props.launch)
    board.picker = { [weak self] id, focusTab in
      try? self?.emitPicker(id)
      if focusTab { try? self?.emitTabFocus(id) }
      else { try? self?.emitSearchFocus(id) }
    }
    board.selected = { [weak self] id, focusTab in
      try? self?.emitSelected(id)
      if focusTab { try? self?.emitTabFocus(id) }
      else if id.isEmpty { try? self?.emitSearchFocus(id) }
    }
    board.unsaved = { [weak self] value in try? self?.emitUnsaved(value) }
    board.removed = { [weak self] id in try? self?.emitRemoved(id) }
    board.canSplit = { [weak self] value in try? self?.emitCanSplit(value) }
    board.historyState = { [weak self] value in try? self?.emitHistory(value) }
    board.tourStatus = { [weak self] text in try? self?.emitTourTab(text) }
    board.documentStatus = { [weak self] name, dirty in
      if dirty { try? self?.emitDirtyTab(name) }
      else { try? self?.emitSavedTab(name) }
    }
  }
  override func perform(_ command: Command) throws {
    if case .setTheme(let value) = command { board.setTheme(value); return }
    if case .setRecentView(let value) = command { board.setRecentView(value); return }
    if case .setZoomSpeed(let value) = command { board.setZoomSpeed(value); return }
    if case .setMotion(let value) = command { board.setMotion(value); return }
    if case .watchReport(let shown) = command { watchReport(shown); return }
    if case .previewReport(let note, let includeActivity, let email) = command {
      previewReport(note, includeActivity: includeActivity, email: email)
      return
    }
    if case .watchDiagnostics(let shown) = command {
      let changed = ScopedFileRecords.diagnosticsChanged
      NotificationCenter.default.removeObserver(self, name: changed, object: nil)
      diagnosticsUpdate?.cancel()
      displayedDiagnostics = nil
      if shown {
        displayedRetention = nil
        try emitDiagnosticsState(board.diagnosticsEnabled ? "on" : "off")
        NotificationCenter.default.addObserver(self, selector: #selector(refreshDiagnostics), name: changed, object: nil)
        refreshDiagnostics()
      }
      return
    }
    if case .filterDiagnostics(let level, let category) = command {
      guard let page = displayedDiagnostics, level == "all" || level == "problems",
            category == "all" || page.categories.contains(category),
            level != page.level || category != page.category else { return }
      displayedDiagnostics = DiagnosticsPage(page.stats, level: level, category: category, limit: Self.diagnosticsPageSize)
      publishDiagnostics(status: "filtered")
      return
    }
    if case .showMoreDiagnostics = command {
      guard let page = displayedDiagnostics, page.limit < page.matches.count else { return }
      displayedDiagnostics?.limit += Self.diagnosticsPageSize
      publishDiagnostics(status: "added", offset: page.limit)
      return
    }
    if case .inspectDiagnostic(let id) = command {
      if let page = displayedDiagnostics, let row = page.matches.prefix(page.limit).first(where: { $0.id == id }) {
        try emitDiagnosticFields(row.fields)
      }
      return
    }
    if case .setDiagnostics(let enabled) = command {
      board.diagnosticsEnabled = enabled
      try emitDiagnosticsState(board.diagnosticsEnabled == enabled ? (enabled ? "on" : "off") : "unavailable")
      return
    }
    if case .setDiagnosticsRetention(let value) = command {
      Task { [weak self] in
        let result = await ScopedFileRecords.shared.setDiagnosticsRetention(value)
        switch result {
        case .invalid: try? self?.emitDiagnosticsRetention("invalid")
        case .unavailable: try? self?.emitDiagnosticsRetention("unavailable")
        case .saved, .overflow:
          self?.displayedRetention = nil
          NotificationCenter.default.post(name: ScopedFileRecords.diagnosticsChanged, object: nil)
        }
      }
      return
    }
    if case .clearDiagnostics = command {
      diagnosticsUpdate?.cancel()
      diagnosticsUpdate = Task { [weak self] in
        do {
          try await ScopedFileRecords.shared.clearDiagnostics()
          // Refresh every open panel even if the initiating panel has closed.
          NotificationCenter.default.post(name: ScopedFileRecords.diagnosticsChanged,
                                          object: Task.isCancelled ? nil : self, userInfo: ["cleared": true])
        } catch {
          if !Task.isCancelled { try? self?.emitDiagnosticsLog("failed") }
        }
      }
      return
    }
    if case .downloadFallbacks = command { downloadFallbacks(); return }
    if case .setOnlineFonts(let value) = command {
      if value == "off" { stopFallbacks() }
      board.setOnlineFonts(value)
      return
    }
    if case .watchFontCache(let shown) = command {
      watchingCache = shown
      cacheNote = ""
      cacheUpdate?.cancel()
      refreshCache()
      return
    }
    if case .clearFontCache = command {
      Task {
        do {
          try await FontCache.shared.clear()
          FontStore.version += 1
          cacheNote = "cleared"
          NotificationCenter.default.post(name: FontStore.changed, object: nil)
        } catch {
          cacheNote = "failed"
          refreshCache()
        }
      }
      return
    }
    if case .setMirror(let value) = command { board.setMirror(value); return }
    if case .setLanguage(let value) = command { localize([], value, persist: true); return }
    if case .finishWelcome = command { board.finishWelcome(); return }
    if case .setRecentLimit(let value) = command { board.setRecentLimit(value); return }
    // Like their keys, these need no reply from the engine.
    if case .toggleCanvasAid(let id) = command {
      board.window?.makeFirstResponder(board)
      board.toggleCanvasAid(id)
      return
    }
    if case .rank(let query, let entries) = command {
      guard let ids = rank?.call(withArguments: [query, entries])?.toString() else {
        throw Failure("Command search unavailable")
      }
      try emitRanked(ids)
      return
    }
    // changePage also handles inspector commits and can wait for history.
    if case .previousPage = command { board.changePage(next: false); return }
    if case .nextPage = command { board.changePage(next: true); return }
    if case .activate(let key, let focusTab) = command {
      board.requestActivation(key, focusTab: focusTab)
      return
    }
    // History can interleave with more formatting before layout replies.
    if case .undo = command, board.queueLabelHistory("undo") { return }
    if case .redo = command, board.queueLabelHistory("redo") { return }
    let closingTab: Bool
    if case .closeTab = command { closingTab = true } else { closingTab = false }
    board.afterInspector(interruptingTransfer: closingTab) { [weak board] in
      guard let board else { return }
      switch command {
      case .toggleMinimap:
        board.toggleMinimap(nil)
        board.window?.makeFirstResponder(board)
      case .toggleUI: board.toggleUI()
      case .watchReport, .previewReport: break
      case .setDiagnostics, .setDiagnosticsRetention, .watchDiagnostics, .filterDiagnostics, .inspectDiagnostic, .showMoreDiagnostics, .clearDiagnostics, .downloadFallbacks, .keepFonts, .toggleCanvasAid, .scrollTabs, .setInterfaceScale, .setRecentView, .setZoomSpeed, .setMotion, .setOnlineFonts, .allowSystemFonts, .watchFontCache, .clearFontCache, .setTheme, .setMirror, .setLanguage, .finishWelcome, .setRecentLimit, .rank: break
      case .activate: break
      case .closeTab(let fromMenu):
        if fromMenu {
          board.closeTab { [weak self] name in try? self?.emitMenuUnsaved(name) }
        } else {
          board.closeTab()
        }
      case .closeInactive(let key): board.closeInactive(key)
      case .resolveClose(let choice): board.resolveClose(choice)
      case .resolveAutomationConsent(let choice): board.resolveAutomationConsent(choice)
      case .tour: board.tour()
      case .nextChapter: board.chapter(forward: true)
      case .previousChapter: board.chapter(forward: false)
      case .newTab: board.newTab()
      case .newDesign: board.newDesign()
      case .newBoard: board.newBoard()
      case .reopen(let token): board.reopen(token)
      case .forget(let token): board.forget(token)
      case .choose: board.choose()
      case .zoom100: board.zoomActive(to: 1)
      case .previousPage, .nextPage: break
      case .zoomFit: board.zoomActive(to: nil)
      case .selectAll: board.selectLayers("selectAll")
      case .selectInverse: board.selectLayers("selectInverse")
      case .zoomSelection: board.frameCommand("zoomSelection")
      case .previousFrame: board.frameCommand("previousFrame")
      case .nextFrame: board.frameCommand("nextFrame")
      case .zoomIn: board.stepZoom(out: false)
      case .zoomOut: board.stepZoom(out: true)
      case .splitRight: board.split(down: false)
      case .splitDown: board.split(down: true)
      case .rectangle: board.insert()
      case .polygon: board.armPolygon()
      case .star: board.armStar()
      case .pen: board.armVector(.pen)
      case .pencil: board.armVector(.pencil)
      case .booleanUnion: board.vectorBoolean("UNION")
      case .booleanSubtract: board.vectorBoolean("SUBTRACT")
      case .booleanIntersect: board.vectorBoolean("INTERSECT")
      case .booleanExclude: board.vectorBoolean("EXCLUDE")
      case .flatten: board.vectorCommand("flatten")
      case .swapStrokeEndpoints: board.vectorCommand("swapStrokeEndpoints")
      case .reverseOpenPath: board.vectorCommand("reverseOpenPath")
      case .componentCreate, .componentSetCreate, .instanceCreate, .instanceReset, .instanceDetach: break
      case .undo(let fromPalette): board.history("undo", fromPalette: fromPalette)
      case .redo(let fromPalette): board.history("redo", fromPalette: fromPalette)
      case .saveCopy: board.saveCopy()
      }
    }
  }
  override func destroy() {
    stopFallbacks()
    NotificationCenter.default.removeObserver(self)
    watchReport(false)
    diagnosticsUpdate?.cancel()
    watchingCache = false
    cacheUpdate?.cancel()
    board.dispose()
  }
}
