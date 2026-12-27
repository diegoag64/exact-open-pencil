import assert from "node:assert/strict";
import { createHash } from "node:crypto";

function frame(opcode, payload) {
  if (payload.length < 126) return Buffer.concat([Buffer.of(0x80 | opcode, payload.length), payload]);
  const header = Buffer.of(0x80 | opcode, 126, 0, 0);
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

// Loopback fixture for Trystero's MQTT 3.1.1 QoS 0, exact-topic traffic.
export function attachMqttRelay(server) {
  const clients = new Set();
  const errors = [];
  const stats = { connects: 0, publications: 0, deliveries: 0 };
  const relay = { stats, errors, paused: false, close: () => {
    for (const client of clients) client.socket.destroy();
  } };
  server.on("upgrade", (req, socket, head) => {
    const key = req.headers["sec-websocket-key"];
    if (req.url !== "/mqtt" || typeof key !== "string" ||
        req.headers["sec-websocket-protocol"] !== "mqtt") return socket.destroy();
    const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: mqtt\r\n\r\n`);
    const client = { socket, topics: new Set() };
    clients.add(client);
    socket.on("close", () => clients.delete(client));
    socket.on("error", error => errors.push(error.message));
    let ws = Buffer.alloc(0), mqtt = Buffer.alloc(0), connected = false;
    const send = bytes => socket.write(frame(2, Buffer.from(bytes)));

    function packet(header, data, raw) {
      if (!connected) {
        assert.equal(header, 0x10, "first MQTT packet must be CONNECT");
        assert.deepEqual(data.subarray(0, 7), Buffer.of(0, 4, 77, 81, 84, 84, 4), "expected MQTT 3.1.1");
        connected = true;
        stats.connects++;
        return send([0x20, 2, 0, 0]);
      }
      let offset = header === 0x82 || header === 0xa2 ? 2 : 0;
      const topic = () => {
        const end = offset + 2 + data.readUInt16BE(offset);
        assert.ok(end <= data.length, "truncated MQTT topic");
        const value = data.toString("utf8", offset + 2, end);
        offset = end;
        return value;
      };
      switch (header) {
        case 0x82: {
          const grants = [];
          while (offset < data.length) {
            client.topics.add(topic());
            assert.equal(data[offset++], 0, "expected QoS 0 subscription");
            grants.push(0);
          }
          return send([0x90, 2 + grants.length, ...data.subarray(0, 2), ...grants]);
        }
        case 0xa2:
          while (offset < data.length) client.topics.delete(topic());
          return send([0xb0, 2, ...data.subarray(0, 2)]);
        case 0x30: {
          const name = topic();
          stats.publications++;
          if (!relay.paused) for (const peer of clients) {
            if (!peer.topics.has(name) || !peer.socket.writable) continue;
            peer.socket.write(frame(2, raw));
            if (peer !== client) stats.deliveries++;
          }
          return;
        }
        case 0xc0: return send([0xd0, 0]);
        case 0xe0: return socket.end(frame(8, Buffer.alloc(0)));
        default: throw Error(`unsupported MQTT packet 0x${header.toString(16)}`);
      }
    }

    function receiveMqtt(payload) {
      mqtt = Buffer.concat([mqtt, payload]);
      while (mqtt.length >= 2) {
        let offset = 1, remaining = 0, shift = 0;
        while (true) {
          if (offset === mqtt.length) return;
          const byte = mqtt[offset++];
          remaining += (byte & 0x7f) << shift;
          if (!(byte & 0x80)) break;
          shift += 7;
          assert.ok(shift < 28, "invalid MQTT length");
        }
        assert.ok(offset + remaining <= 0xffff, "oversize fixture MQTT packet");
        if (mqtt.length < offset + remaining) return;
        const raw = mqtt.subarray(0, offset + remaining);
        mqtt = mqtt.subarray(raw.length);
        packet(raw[0], raw.subarray(offset), raw);
      }
    }

    function receive(chunk) {
      try {
        ws = Buffer.concat([ws, chunk]);
        while (ws.length >= 2) {
          assert.equal(ws[0] & 0xf0, 0x80, "expected an unfragmented WebSocket frame");
          assert.ok(ws[1] & 0x80, "expected a masked client frame");
          let length = ws[1] & 0x7f, offset = 2;
          assert.notEqual(length, 127, "oversize fixture WebSocket frame");
          if (length === 126) {
            if (ws.length < 4) return;
            length = ws.readUInt16BE(2);
            offset = 4;
          }
          const end = offset + 4 + length;
          if (ws.length < end) return;
          const opcode = ws[0] & 0x0f, mask = ws.subarray(offset, offset + 4);
          const payload = ws.subarray(offset + 4, end);
          ws = ws.subarray(end);
          for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
          if (opcode === 8) {
            if (socket.writable) socket.end(frame(8, payload));
            return;
          }
          if (opcode === 9) socket.write(frame(10, payload));
          else if (opcode === 2) receiveMqtt(payload);
          else assert.equal(opcode, 10, "expected a binary WebSocket frame");
        }
      } catch (error) {
        errors.push(error.message);
        socket.destroy();
      }
    }
    socket.on("data", receive);
    receive(head);
  });
  return relay;
}
