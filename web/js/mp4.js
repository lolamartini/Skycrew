// Writes an MP4 file from pictures (H.264) and sound (AAC or Opus) that the browser has already compressed. Pure: bytes in,
// bytes out. Only what a plain film needs: one picture track, at most one sound track, everything in memory.

const enc = new TextEncoder();
const join = (parts) => { let n = 0; for (const p of parts) n += p.length; const out = new Uint8Array(n); n = 0; for (const p of parts) { out.set(p, n); n += p.length; } return out; };
const u8 = (...v) => Uint8Array.from(v);
const u16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint16(i * 2, x)); return b; };
const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return b; };
const box = (type, ...parts) => { const body = join(parts); return join([u32(body.length + 8), enc.encode(type), body]); };
const full = (type, version, flags, ...parts) => box(type, u32((version << 24) | flags), ...parts);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
// Runs of equal numbers, the way MP4 tables like them.
const runs = (list) => { const out = []; for (const v of list) { const last = out[out.length - 1]; if (last && last[1] === v) last[0]++; else out.push([1, v]); } return out; };
const bytesOf = (b) => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));

// The sound's own description, wrapped as AAC ("esds") or Opus ("dOps").
function soundEntry(a) {
  const head = [u32(0, 1), u32(0, 0), u16(a.channels, 16, 0, 0), u32(a.rate * 65536)], d = bytesOf(a.description);
  if (a.codec === 'opus') {
    // an "OpusHead" is little-endian and carries its name; the box inside an MP4 is big-endian and does not
    const v = d.length >= 19 ? new DataView(d.buffer, d.byteOffset, d.byteLength) : null, skip = v ? v.getUint16(10, true) : 312;
    return box('Opus', ...head, box('dOps', u8(0, a.channels), u16(skip), u32(a.rate), u16(0), u8(0)));
  }
  const tag = (t, ...p) => { const body = join(p); return join([u8(t, body.length), body]); };
  return box('mp4a', ...head, full('esds', 0, 0, tag(3, u16(0), u8(0), tag(4, u8(0x40, 0x15, 0, 0, 0), u32(a.bitrate || 0, a.bitrate || 0), tag(5, d)), tag(6, u8(2)))));
}

// `video`: { width, height, fps, description, chunks: [{ data, key, at }] }, `at` is the picture's number in the film, in
// the order the compressor gave them. `audio` (or null): { codec, rate, channels, description, bitrate, chunks: [{ data, frames }] }.
export function writeMp4(video, audio = null) {
  const scale = video.fps * 512, tracks = [], movie = 1000;
  const lens = video.chunks.map((c) => c.data.length), secs = video.chunks.length / video.fps;
  tracks.push({ id: 1, kind: 'vide', scale, dur: video.chunks.length * 512, secs, chunks: video.chunks, times: video.chunks.map(() => 512), sizes: lens,
    keys: video.chunks.flatMap((c, i) => (c.key ? [i + 1] : [])), shift: video.chunks.map((c, i) => (c.at - i) * 512), w: video.width, h: video.height,
    entry: box('avc1', u32(0, 1), u32(0, 0, 0, 0), u16(video.width, video.height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', bytesOf(video.description))) });
  if (audio && audio.chunks.length) {
    const n = audio.chunks.reduce((s, c) => s + c.frames, 0);
    tracks.push({ id: 2, kind: 'soun', scale: audio.rate, dur: n, secs: n / audio.rate, chunks: audio.chunks, times: audio.chunks.map((c) => c.frames), sizes: audio.chunks.map((c) => c.data.length), entry: soundEntry(audio) });
  }
  // The data is laid down in half-second pieces, a piece of picture and a piece of sound in turn, so players need not jump about.
  const pieces = [];
  for (const t of tracks) { t.offsets = []; t.per = []; t.next = 0; t.clock = 0; }
  for (let end = 0.5; tracks.some((t) => t.next < t.chunks.length); end += 0.5) for (const t of tracks) {
    const from = t.next;
    while (t.next < t.chunks.length && t.clock / t.scale < end) { t.clock += t.times[t.next]; t.next++; }
    if (t.next > from) { t.per.push(t.next - from); pieces.push({ t, from, to: t.next }); }
  }
  const trak = (t) => {
    const per = []; t.per.forEach((n, i) => { if (!i || t.per[i - 1] !== n) per.push([i + 1, n, 1]); });
    const stts = runs(t.times), ctts = t.shift && t.shift.some((v) => v) ? runs(t.shift) : null, dur = Math.round(t.secs * movie);
    return box('trak', full('tkhd', 0, 3, u32(0, 0, t.id, 0, dur, 0, 0), u16(0, 0, t.kind === 'soun' ? 0x100 : 0, 0), MATRIX, u32((t.w || 0) * 65536, (t.h || 0) * 65536)),
      box('mdia', full('mdhd', 0, 0, u32(0, 0, t.scale, t.dur), u16(0x55c4, 0)),
        full('hdlr', 0, 0, u32(0), enc.encode(t.kind), u32(0, 0, 0), enc.encode('Swoopera\0')),
        box('minf', t.kind === 'soun' ? full('smhd', 0, 0, u32(0)) : full('vmhd', 0, 1, u32(0, 0)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl', full('stsd', 0, 0, u32(1), t.entry), full('stts', 0, 0, u32(stts.length, ...stts.flat())),
            ...(ctts ? [full('ctts', 1, 0, u32(ctts.length, ...ctts.flat()))] : []),
            ...(t.keys ? [full('stss', 0, 0, u32(t.keys.length), u32(...t.keys))] : []),
            full('stsc', 0, 0, u32(per.length, ...per.flat())), full('stsz', 0, 0, u32(0, t.sizes.length), u32(...t.sizes)),
            full('stco', 0, 0, u32(t.per.length), u32(...(t.offsets.length ? t.offsets : t.per.map(() => 0))))))));
  };
  const moov = () => box('moov', full('mvhd', 0, 0, u32(0, 0, movie, Math.round(Math.max(...tracks.map((t) => t.secs)) * movie), 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, 3)), ...tracks.map(trak));
  const ftyp = box('ftyp', enc.encode('isom'), u32(0x200), enc.encode('isomiso2avc1mp41'));
  let at = ftyp.length + moov().length + 8; // the tables come first, so a film starts playing before it is all there
  const first = at;
  for (const p of pieces) { p.t.offsets.push(at); for (let i = p.from; i < p.to; i++) at += p.t.sizes[i]; }
  return [ftyp, moov(), u32(at - first + 8), enc.encode('mdat'), ...pieces.flatMap((p) => p.t.chunks.slice(p.from, p.to).map((c) => c.data))];
}
