// Downloads the tiny (~230KB) BlazeFace face-detection model used locally for presence detection.
const fs = require('fs');
const path = require('path');
const https = require('https');
const B = 'https://storage.googleapis.com/mediapipe-models/';
const MODELS = { 'blaze_face_short_range.tflite': B + 'face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
  'gesture_recognizer.task': B + 'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
  'pose_landmarker_lite.task': B + 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task' };
for (const [name, URL] of Object.entries(MODELS)) {
const dest = path.join(__dirname, '..', 'models', name);
if (fs.existsSync(dest) && fs.statSync(dest).size > 100000) continue;
fs.mkdirSync(path.dirname(dest), { recursive: true });
https.get(URL, (res) => {
  if (res.statusCode !== 200) { console.error('model download failed', res.statusCode); return; }
  const out = fs.createWriteStream(dest);
  res.pipe(out);
  out.on('finish', () => { out.close(); console.log('face model ->', dest); });
}).on('error', (e) => { console.error('model download error (camera presence disabled until fixed):', e.message); });
}
