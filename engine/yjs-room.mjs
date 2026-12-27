// An account-free room on the pinned OpenPencil Yjs protocol and shared tree.
import { COLLAB_ACTIONS, openCollabRoom } from "@open-pencil/collab";
import { createRoomVoice } from "./room-voice.mjs";
import { isRoomId, LOCAL_ORIGIN } from "./rooms.mjs";

export function openYjsRoom({ roomId, session, joinRoom, seed = false, requestMicrophone }) {
  if (!isRoomId(roomId) || typeof joinRoom !== "function") throw new TypeError("invalid room");
  let room, left = false;
  const voice = createRoomVoice(requestMicrophone, () => !left);
  const awaiting = () => !seed && !room?.hasDocument();
  const document = session.bindCollabEditor({
    seed,
    isReadOnly: awaiting,
    // Editing before the room's document arrives keeps the draft and gives up the room.
    onEdit(origin) {
      if (origin === LOCAL_ORIGIN && awaiting()) leave();
    },
    onClose: leave,
  });

  // The pinned room sends variable edits even from a read-only editor, so hold them back here.
  function join(id) {
    const transport = joinRoom(id);
    const makeAction = transport.makeAction.bind(transport);
    transport.makeAction = namespace => {
      const [send, receive] = makeAction(namespace);
      if (namespace !== COLLAB_ACTIONS.yjsUpdate) return [send, receive];
      return [(...message) => { if (!awaiting()) return send(...message); }, receive];
    };
    return transport;
  }

  function leave() {
    if (left) return;
    left = true;
    voice.leave();
    try {
      room?.dispose();
    } finally {
      document.close();
    }
  }

  function setPresence(field, value) {
    if (left) return false;
    room.awareness.setLocalStateField(field, value);
    return true;
  }

  try {
    if (seed) document.loadPages();
    room = openCollabRoom({ roomId, editor: document.editor, joinRoom: join });
    room.ydoc.on("afterTransaction", transaction => {
      if (!left && !transaction.local && transaction.changed.size) document.adopt();
    });
    if (seed) room.shareDocument();
  } catch (error) {
    leave();
    throw error;
  }

  return {
    roomId,
    leave,
    hasDocument: () => !left && room.hasDocument(),
    setComment(thread) {
      if (left || awaiting()) throw new Error("room document unavailable");
      document.setComment(thread);
    },
    setGuestName: name => setPresence("user", { name: String(name).trim().slice(0, 64) || "Guest" }),
    setCursor: ({ x, y }, pageId) => Number.isFinite(x) && Number.isFinite(y) && setPresence("cursor", { x, y, pageId }),
    joinVoice: voice.join,
    leaveVoice: voice.leave,
    setMuted: voice.setMuted,
    getVoiceState: voice.state,
  };
}
