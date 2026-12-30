import { createSocket } from "node:dgram";
import { once } from "node:events";

export async function startStunServer() {
  const cookie = 0x2112a442;
  const socket = createSocket("udp4");
  const stats = { requests: 0, responses: 0 };
  const errors = [];
  socket.on("error", error => errors.push(error.message));
  socket.on("message", (request, peer) => {
    if (peer.address !== "127.0.0.1" || request.length < 20 ||
        request.readUInt16BE(0) !== 0x0001 || request.readUInt32BE(4) !== cookie ||
        request.readUInt16BE(2) !== request.length - 20) return;
    stats.requests++;
    const response = Buffer.alloc(32);
    request.copy(response, 4, 4, 20);
    response.writeUInt16BE(0x0101, 0);
    response.writeUInt16BE(12, 2);
    response.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
    response.writeUInt16BE(8, 22);
    response[25] = 1;
    response.writeUInt16BE(peer.port ^ (cookie >>> 16), 26);
    response.writeUInt32BE((0x7f000001 ^ cookie) >>> 0, 28);
    socket.send(response, peer.port, peer.address, error => {
      if (error) errors.push(error.message);
      else stats.responses++;
    });
  });
  try {
    socket.bind(0, "127.0.0.1");
    await once(socket, "listening");
  } catch (error) {
    socket.close();
    throw error;
  }
  return { url: "stun:127.0.0.1:" + socket.address().port, stats, errors,
    close: () => new Promise(resolve => socket.close(resolve)) };
}
