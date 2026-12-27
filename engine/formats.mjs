import { BUILTIN_IO_FORMATS, IORegistry } from "@open-pencil/core/io";

const io = new IORegistry(BUILTIN_IO_FORMATS);

export const READABLE_DOCUMENT_FORMATS = Object.freeze(io.listReadableFormats().map(({ id }) => id));
export const WRITABLE_DOCUMENT_FORMATS = Object.freeze(io.listWritableFormats().map(({ id }) => id));

export function findDocumentReader(name = "", mimeType) {
  return io.findReader(name, mimeType)?.id ?? null;
}

export function readDocument(input, context) {
  return io.readDocument(input, context);
}

export function writeDocument(format, graph, options, context) {
  return io.writeDocument(format, graph, options, context);
}
