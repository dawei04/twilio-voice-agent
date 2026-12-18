'use strict';
/**
 * Minimal RFC 6455 WebSocket server (zero dependencies).
 *
 * Just enough for Twilio Conversation Relay: text JSON frames in both
 * directions, fragmentation reassembly, ping/pong, and close. Client
 * frames must be masked (per spec); server frames are unmasked.
 * Payloads are capped so a broken/hostile peer cannot grow memory.
 */
const crypto = require('node:crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;

function acceptKey(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

function encodeFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, data.length]);
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  return Buffer.concat([header, data]);
}

/**
 * Upgrade an HTTP request to a WebSocket.
 * onMessage(text), onClose() callbacks. Returns a conn with send/close,
 * or null if the handshake was invalid (socket already answered).
 */
function upgrade(req, socket, head, { onMessage, onClose }) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.write('HTTP/1.1 400 Bad Request\r\nContent-Type: text/plain\r\n\r\nExpected a WebSocket upgrade.\r\n');
    socket.destroy();
    return null;
  }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n'
    + 'Upgrade: websocket\r\nConnection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
  );
  socket.setNoDelay(true);

  let buffer = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
  let fragments = [];
  let closed = false;

  const conn = {
    send(text) {
      if (!closed && socket.writable) socket.write(encodeFrame(0x1, text));
    },
    close() {
      if (closed) return;
      closed = true;
      try { socket.write(encodeFrame(0x8, Buffer.alloc(0))); } catch { /* gone */ }
      socket.end();
    },
    get closed() { return closed; },
  };

  function fail() {
    if (!closed) { closed = true; socket.destroy(); }
    if (onClose) onClose();
  }

  function drain() {
    for (;;) {
      if (buffer.length < 2) return;
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < offset + 2) return;
        len = buffer.readUInt16BE(offset); offset += 2;
      } else if (len === 127) {
        if (buffer.length < offset + 8) return;
        const big = buffer.readBigUInt64BE(offset); offset += 8;
        if (big > BigInt(MAX_PAYLOAD)) return fail();
        len = Number(big);
      }
      if (len > MAX_PAYLOAD) return fail();
      let mask = null;
      if (masked) {
        if (buffer.length < offset + 4) return;
        mask = buffer.subarray(offset, offset + 4); offset += 4;
      }
      if (buffer.length < offset + len) return;
      let payload = Buffer.from(buffer.subarray(offset, offset + len));
      buffer = buffer.subarray(offset + len);
      if (mask) {
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      }
      if (opcode === 0x8) { // close
        conn.close();
        if (onClose) onClose();
        return;
      }
      if (opcode === 0x9) { // ping -> pong
        if (socket.writable) socket.write(encodeFrame(0xa, payload));
        continue;
      }
      if (opcode === 0xa) continue; // pong
      if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        fragments.push(payload);
        const total = fragments.reduce((n, f) => n + f.length, 0);
        if (total > MAX_PAYLOAD) return fail();
        if (fin) {
          const text = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          try { onMessage(text); } catch { /* handler errors must not kill the socket loop */ }
        }
        continue;
      }
      return fail(); // unknown opcode
    }
  }

  socket.on('data', (chunk) => { buffer = Buffer.concat([buffer, chunk]); drain(); });
  socket.on('error', fail);
  socket.on('close', () => { if (!closed) { closed = true; if (onClose) onClose(); } });
  if (buffer.length) drain();
  return conn;
}

module.exports = { upgrade, acceptKey, encodeFrame };
