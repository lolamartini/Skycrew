// The open app's side of working together with an AI agent. tools/mcp.mjs opens Swoopera at an address with ?agent=port.secret; this
// listens to that port on this same computer, carries out what is asked, and shows a bar that says so, with a button that ends it.
// Without that address nothing here runs, and no address other than this computer's own can be given.

export function startAgentLink({ bar, does, toast }) {
  const m = /^(\d{2,5})\.([\w-]{16,64})$/.exec(new URLSearchParams(location.search).get('agent') || ''); if (!m || Number(m[1]) > 65535) return null;
  const base = `http://localhost:${m[1]}/agent/`, key = `?key=${m[2]}`, forget = () => { const u = new URL(location.href); u.searchParams.delete('agent'); history.replaceState(null, '', u); };
  const say = (text, on = true) => { bar.hidden = false; bar.classList.toggle('off', !on); bar.querySelector('span').textContent = text; };
  let line = Promise.resolve(), over = false;
  const src = new EventSource(base + 'jobs' + key);
  const stop = (text) => { over = true; src.close(); forget(); bar.hidden = true; if (text) toast(text); };
  src.onopen = () => say('An AI agent is working on this film with you.');
  src.onerror = () => { if (!over) say(src.readyState === 2 ? 'The AI agent is not there any more.' : 'Waiting for the AI agent…', false); };
  src.addEventListener('replaced', () => stop('The AI agent now works in another Swoopera window.'));
  src.onmessage = (e) => {
    const job = JSON.parse(e.data);
    line = line.then(async () => { // one at a time
      if (over) return;
      let out; try { out = { id: job.id, result: await does(job.tool, job.args || {}) }; } catch (err) { out = { id: job.id, error: err.message || String(err) }; }
      if (out.result && out.result.say) say(`AI agent: ${out.result.say.length > 110 ? out.result.say.slice(0, 107) + '…' : out.result.say}`);
      await fetch(base + 'done' + key, { method: 'POST', body: JSON.stringify(out) }).catch(() => {});
    });
  };
  bar.querySelector('button').onclick = () => stop('The AI agent can no longer reach this film. What it did stays; Undo takes it back step by step.');
  return { stop };
}
