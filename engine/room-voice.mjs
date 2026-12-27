// Microphone lifecycle for a room. A request outlived by leaving stops its tracks.
export function createRoomVoice(requestMicrophone, isConnected) {
  let status = "idle", muted = false, tracks = [], request, generation = 0;
  return {
    async join() {
      if (!isConnected()) return false;
      if (status === "active") return true;
      if (request) return request;
      if (typeof requestMicrophone !== "function") {
        status = "unavailable";
        return false;
      }
      const current = ++generation;
      status = "requesting";
      request = Promise.resolve().then(async () => {
        if (current !== generation) return false;
        try {
          const acquired = (await requestMicrophone()).getTracks();
          if (current !== generation) {
            for (const track of acquired) track.stop();
            return false;
          }
          tracks = acquired;
          status = tracks.length ? "active" : "unavailable";
          return tracks.length > 0;
        } catch (error) {
          if (current === generation) status = error?.name === "NotAllowedError" ? "denied" : "unavailable";
          return false;
        } finally {
          if (current === generation) request = undefined;
        }
      });
      return request;
    },
    leave() {
      generation++;
      request = undefined;
      status = "idle";
      muted = false;
      const acquired = tracks;
      tracks = [];
      for (const track of acquired) track.stop();
    },
    setMuted(value) {
      if (status !== "active") return false;
      muted = Boolean(value);
      for (const track of tracks) track.enabled = !muted;
      return true;
    },
    state: () => ({ status, muted }),
  };
}
