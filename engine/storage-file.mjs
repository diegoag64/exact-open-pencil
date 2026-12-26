import { createHash, randomUUID } from "node:crypto";
import { closeSync, fchmodSync, fsyncSync, linkSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { StorageError } from "./storage.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function read(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

function flush(path) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function remove(path) {
  try {
    unlinkSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return;
  }
  flush(dirname(path));
}

function publish(path, bytes, commit, mode) {
  const directory = dirname(path);
  const temporary = join(directory, `.pencil-${randomUUID()}.partial`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, bytes);
      if (mode !== undefined) fchmodSync(fd, mode);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    commit(temporary);
    flush(directory);
  } finally {
    remove(temporary);
  }
}

// Supply a host-owned, existing records directory and one opaque ID per canonical granted path.
// Use one provider per records directory; cross-process exclusion belongs to the host.
export function fileStorage(records, grants) {
  const record = id => join(records, digest(id));
  const file = id => {
    const path = grants.get(id);
    if (!path) throw new StorageError("revoked-scope");
    return resolve(path);
  };
  return {
    read: id => read(file(id)),
    get: id => read(record(id)),
    put(id, bytes) {
      const path = record(id);
      publish(path, bytes, temporary => renameSync(temporary, path));
    },
    remove: id => remove(record(id)),
    replace(id, expected, bytes) {
      const path = file(id);
      const existing = expected === null ? null : statSync(path, { throwIfNoEntry: false });
      if (expected !== null && !existing) throw new StorageError("conflict");
      publish(path, bytes, temporary => {
        if (expected === null) {
          try {
            linkSync(temporary, path);
          } catch (error) {
            if (error.code === "EEXIST") throw new StorageError("conflict");
            throw error;
          }
          return;
        }
        // Keep the check next to rename. POSIX has no compare-and-replace for existing paths.
        const current = read(path);
        if (current === null || digest(current) !== expected) throw new StorageError("conflict");
        renameSync(temporary, path);
      }, existing ? existing.mode & 0o777 : undefined);
    },
  };
}
