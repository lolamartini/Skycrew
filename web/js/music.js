// Music for the film: the shape of the sound, and where its beats fall. Pure: numbers in, numbers out.
//
// `settings.music` = { id, file, dur, start, skip, volume, peaks }: `start` is when in the film it begins, `skip` how
// much of its beginning is left out. `settings.marks` = [{ t }]: moments of the film to cut or move on.

import { shotDuration } from './model.js';

// The loudness of the track in `n` slices, 0 to 99, for drawing.
export function peaksOf(samples, n = 400) {
  const out = [], step = samples.length / n;
  let top = 1e-6;
  for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * step), e = Math.floor((i + 1) * step), s = Math.max(1, Math.floor(step / 200)); j < e; j += s) m = Math.max(m, Math.abs(samples[j])); out.push(m); top = Math.max(top, m); }
  return out.map((v) => Math.round((v / top) * 99));
}

// Finds a steady beat: how far apart the beats are and when the first one falls, in seconds. `sure` runs from 0 to 1.
// It listens for sudden rises in loudness, finds the spacing that lines up best with them, then refines it over the
// whole track. Music without a steady pulse gives a low `sure`, and null when there is nothing to hear.
export function findBeats(samples, rate) {
  const hop = Math.round(rate / 100), n = Math.floor(samples.length / hop);
  if (n < 300) return null;
  const on = new Float32Array(n);
  let was = 0, mean = 0;
  for (let i = 0; i < n; i++) { let e = 0; for (let j = i * hop; j < (i + 1) * hop; j++) e += samples[j] * samples[j]; const l = Math.log(1e-5 + e / hop); on[i] = i ? Math.max(0, l - was) : 0; was = l; mean += on[i]; }
  mean /= n;
  if (!(mean > 1e-4)) return null;
  for (let i = 0; i < n; i++) on[i] = Math.min(on[i], mean * 12);
  const smooth = on.map((v, i) => v * 0.5 + ((on[i - 1] || 0) + (on[i + 1] || 0)) * 0.25);
  let lag = 0, best = -1;
  for (let L = 30; L <= 100; L++) { let s = 0; for (let i = L; i < n; i++) s += smooth[i] * smooth[i - L]; s = (s / (n - L)) * Math.exp(-0.5 * (Math.log2(L / 52) / 0.8) ** 2); if (s > best) { best = s; lag = L; } }
  const comb = (T, p) => { let s = 0, c = 0; for (let x = p; x < n - 1; x += T, c++) { const i = Math.floor(x), f = x - i; s += smooth[i] * (1 - f) + smooth[i + 1] * f; } return s / Math.max(1, c); };
  let T = lag, P = 0, top = -1;
  for (let t = lag - 1; t <= lag + 1.001; t += 0.02) for (let p = 0; p < t; p += 1) { const s = comb(t, p); if (s > top) { top = s; T = t; P = p; } }
  let all = 0; for (const v of smooth) all += v;
  return { period: T / 100, first: P / 100, sure: Math.min(1, Math.max(0, (top / (all / n) - 1) / 5)) };
}

// When a shot starts in the film.
export function shotStart(project, shot) {
  let t = 0;
  for (const s of project.shots) { if (s === shot) return t; t += shotDuration(s); }
  return t;
}
// The marks that fall inside a shot, as times within it.
export function marksIn(project, shot) {
  const at = shotStart(project, shot), d = shotDuration(shot);
  return (project.settings.marks || []).map((m) => m.t - at).filter((t) => t >= -1e-6 && t <= d * 1.5 + 1e-6);
}
// The nearest mark to a time, if there is one within reach.
export function snapTo(times, t, reach) {
  let best = t, d = reach;
  for (const m of times) if (Math.abs(m - t) <= d) { d = Math.abs(m - t); best = m; }
  return best;
}
// Marks on every beat (or every 2nd, 4th…) for as long as the film and the music last.
export function beatMarks(beats, music, filmLength, every = 1) {
  const out = [], step = beats.period * every, end = Math.min(filmLength, music.start + music.dur - music.skip);
  for (let t = beats.first; out.length < 1000; t += step) { const at = music.start + t - music.skip; if (at > end) break; if (at >= 0) out.push({ t: Math.round(at * 100) / 100 }); }
  return out;
}
// How loud the music is at moment T of the film: fades in from where it starts, and out towards the end of the film or of
// the sound, whichever comes first.
export function loudness(m, T, filmEnd) {
  const end = Math.min(filmEnd, m.start + m.dur - m.skip), up = m.fadeIn > 0 ? (T - m.start) / m.fadeIn : 1, down = m.fadeOut > 0 ? (end - T) / m.fadeOut : 1;
  return m.volume * Math.min(1, Math.max(0, up)) * Math.min(1, Math.max(0, down));
}
