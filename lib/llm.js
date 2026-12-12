// Tiny Ollama client: turns situations into short, in-character captions. Always optional.
async function ollamaModels(base) {
  try {
    const r = await fetch(base + '/api/tags', { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return (j.models || []).filter((m) => !(m.details && /bert/i.test(m.details.family || '')) && !/embed/i.test(m.name) && !(m.capabilities || []).includes('vision')).map((m) => m.name);
  } catch { return []; }
}

const PERSONA = (lang) => `You are Pinchy, a tiny orange pixel crab-robot that lives on the user's desktop. You speak in beeps; your words appear as a caption.
Rules: reply with ONE short caption in ${lang}, max 14 words, playful and warm, a bit dramatic. No emojis, no quotes, no hashtags, never mention being an AI.`;

async function caption(cfg, situation, opts = {}) {
  const base = cfg.ollamaUrl;
  const models = await ollamaModels(base);
  if (!models.length) return null;
  const model = models.includes(cfg.ollamaModel) ? cfg.ollamaModel : models[0];
  try {
    const r = await fetch(base + '/api/chat', {
      method: 'POST',
      signal: AbortSignal.timeout(opts.timeoutMs || 12000),
      body: JSON.stringify({
        model, stream: false, keep_alive: '30m',
        options: { temperature: 0.9, num_predict: 48 },
        messages: [
          { role: 'system', content: PERSONA(cfg.language) + (opts.chat ? ' The user is talking to you directly; answer helpfully but in character, max 30 words.' : '') },
          { role: 'user', content: situation },
        ],
      }),
    });
    const j = await r.json();
    let t = (j.message && j.message.content || '').trim().split('\n')[0].replace(/^["'“]+|["'”]+$/g, '').trim();
    return t ? t.slice(0, opts.chat ? 220 : 120) : null;
  } catch { return null; }
}
async function visionModels(base) {
  try {
    const j = await (await fetch(base + '/api/tags', { signal: AbortSignal.timeout(2000) })).json();
    return (j.models || []).filter((m) => (m.capabilities || []).includes('vision')).map((m) => m.name);
  } catch { return []; }
}
// Streams an answer about an image from a local vision model. Returns the full text.
async function visionStream(cfg, model, prompt, b64, onChunk) {
  const r = await fetch(cfg.ollamaUrl + '/api/chat', {
    method: 'POST', signal: AbortSignal.timeout(180000),
    body: JSON.stringify({ model, stream: true, keep_alive: '10m', options: { temperature: 0.4, num_predict: 500 }, messages: [{ role: 'user', content: prompt, images: [b64] }] }),
  });
  if (!r.ok) throw new Error('Ollama said ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const dec = new TextDecoder(); let buf = '', full = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) { if (!line.trim()) continue; try { const j = JSON.parse(line); if (j.error) throw new Error(j.error); const t = j.message && j.message.content; if (t) { full += t; onChunk(t); } } catch (e) { if (!(e instanceof SyntaxError)) throw e; } }
  }
  return full;
}
// Is Ollama reachable at all? (models can still be missing)
async function ollamaUp(base) {
  try { return (await fetch(base + '/api/version', { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}
// Downloads a model through Ollama, reporting progress as 0..100.
async function pull(base, model, onProgress) {
  const r = await fetch(base + '/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }) });
  if (!r.ok) throw new Error('Ollama said ' + r.status);
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const j = JSON.parse(line);
      if (j.error) throw new Error(j.error);
      if (j.total && j.completed != null) onProgress(Math.floor(100 * j.completed / j.total));
    }
  }
}
module.exports = { caption, ollamaModels, visionModels, visionStream, ollamaUp, pull };
