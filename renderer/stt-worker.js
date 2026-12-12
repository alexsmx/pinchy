// On-device speech-to-text (Whisper tiny, English) via transformers.js. Model (~40 MB) is downloaded once and cached.
import { pipeline, env } from '/hf/transformers.min.js';
env.allowLocalModels = false;
try { env.backends.onnx.wasm.wasmPaths = '/ort/'; } catch {}
let asr = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', { dtype: 'q8', device: 'wasm' });
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'audio') {
      if (!asr) return self.postMessage({ type: 'text', text: '' });
      const out = await asr(m.pcm);
      self.postMessage({ type: 'text', text: out.text });
    }
  } catch (err) { self.postMessage({ type: 'error', error: String(err && err.message || err) }); }
};
