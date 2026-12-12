// Camera sense: face presence / head turn (BlazeFace) and hand gestures (MediaPipe Gesture Recognizer).
// Everything runs on-device in this window; frames are never stored or sent anywhere.
import { FilesetResolver, FaceDetector, GestureRecognizer, PoseLandmarker } from '/vendor/vision_bundle.mjs';

const GEST = { Open_Palm: 'wave', Thumb_Up: 'thumbs_up', Thumb_Down: 'thumbs_down', Victory: 'victory', ILoveYou: 'love', Closed_Fist: 'fist', Pointing_Up: 'point' };

export class Eyes {
  constructor(video, onSense, onGesture) { this.video = video; this.onSense = onSense; this.onGesture = onGesture; this.on = false; this.streak = { name: null, n: 0 }; }
  // The camera stream dies when the lid closes, the Mac sleeps, or the camera is unplugged / taken away.
  // Nothing brings it back by itself, so a watchdog restarts it whenever frames stop arriving.
  watch() {
    if (this.dog) return;
    this.dog = setInterval(() => this.check(), 2000);
    navigator.mediaDevices.addEventListener('devicechange', () => { if (this.want && !this.on) this.retryIn(1500); });
  }
  check() {
    if (!this.want || !this.on || !this.stream) return;      // off, or still starting
    const now = performance.now(), t = this.stream.getVideoTracks()[0], ct = this.video.currentTime;
    if (ct !== this.lastCt) { this.lastCt = ct; this.frameAt = now; }
    if (!t || t.readyState === 'ended' || now - this.frameAt > 6000) this.restart(!t || t.readyState === 'ended' ? 'track ended' : 'no frames');
  }
  retryIn(ms) { clearTimeout(this.retry); this.retry = setTimeout(() => { if (this.want && !this.on) this.start(); }, ms); }
  restart(why) {
    if (!this.want) return;
    console.log('camera restart: ' + why);
    this.halt(); this.retryIn(why === 'wake' ? 2500 : 1000);
  }
  setLow(low) {
    if (low === !!this.low) return; this.low = low;
    if (this.timer && this.on && this.stream) { clearInterval(this.timer); this.timer = setInterval(() => this.tick(), low ? 1000 : 250); }
  }
  async start() {
    this.want = true; this.watch(); clearTimeout(this.retry);
    if (this.on) return; this.on = true;
    try {
      this.stream = null;
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, aspectRatio: { ideal: 16 / 9 }, frameRate: { ideal: 8, max: 10 } }, audio: false });
      if (!this.on) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.video.srcObject = stream; await this.video.play();
      if (!this.face) {
        const fs = await FilesetResolver.forVisionTasks('/vendor/wasm');
        this.face = await FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite', delegate: 'CPU' }, runningMode: 'VIDEO', minDetectionConfidence: 0.35 });
        try { this.hands = await GestureRecognizer.createFromOptions(fs, { baseOptions: { modelAssetPath: '/models/gesture_recognizer.task', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 1 }); }
        catch (e) { console.log('gestures unavailable: ' + e.message); }
        // body pose: finds you even when you sit off to the side or face another monitor, where face detection fails
        try { this.pose = await PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3 }); }
        catch (e) { console.log('pose unavailable: ' + e.message); }
      }
      if (!this.on) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream; this.frameAt = performance.now(); this.lastCt = -1; this.fails = 0;
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (this.stream === stream) this.restart('track ended'); });
      clearInterval(this.timer);
      this.n = 0; this.small = document.createElement('canvas'); this.small.width = 32; this.small.height = 24; this.sctx = this.small.getContext('2d', { willReadFrequently: true }); this.prevLum = null; this.motionAt = 0; this.handAt = 0;
      this.timer = setInterval(() => this.tick(), this.low ? 1000 : 250);
      console.log('camera on');
    } catch (e) {
      console.log('camera failed: ' + e.message); this.halt();
      this.fails = (this.fails || 0) + 1;
      if (this.want) this.retryIn(Math.min(60000, 5000 * this.fails));     // e.g. lid closed: keep trying, gently
    }
  }
  stop() { this.want = false; clearTimeout(this.retry); this.halt(); }
  halt() {
    this.on = false; clearInterval(this.timer);
    if (this.video.srcObject && this.video.srcObject !== this.stream) this.video.srcObject.getTracks().forEach((t) => t.stop());
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null; this.video.srcObject = null;
    this.onSense({ camOk: false, face: false, faces: 0 });
  }
  tick() {
    const v = this.video; if (!this.on || v.readyState < 2) return;
    const now = performance.now(), low = this.low; this.n++;
    try {
      if (this.hands && !low) {
        const r = this.hands.recognizeForVideo(v, now);
        const g = r.gestures && r.gestures[0] && r.gestures[0][0];
        const name = g && g.score > 0.5 ? GEST[g.categoryName] : null;
        if (window.__dbg && g) console.log('gesture ' + g.categoryName + ' ' + g.score.toFixed(2));
        if (r.landmarks && r.landmarks.length) this.handAt = now;
        if (name && name === this.streak.name) this.streak.n++; else this.streak = { name, n: name ? 1 : 0 };
        if (name && this.streak.n === 2) this.onGesture(name);
      }
      // movement in the picture also counts as "someone is here" (face detection misses you when you look down or lean away)
      this.sctx.drawImage(v, 0, 0, 32, 24);
      const px = this.sctx.getImageData(0, 0, 32, 24).data, lum = new Uint8Array(768);
      let changed = 0;
      for (let i = 0; i < 768; i++) { lum[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10; if (this.prevLum && Math.abs(lum[i] - this.prevLum[i]) > 16) changed++; }
      this.prevLum = lum;
      if (changed >= 12 && changed < 500) this.motionAt = now;      // >500 = whole-frame change (exposure/lighting), not a person
      if (this.pose && this.n % (low ? 2 : 4) === 1) {
        const p = this.pose.detectForVideo(v, now + 2), lm = p.landmarks && p.landmarks[0];
        if (lm && [0, 11, 12].some((i) => lm[i] && lm[i].visibility > 0.5)) this.bodyAt = now;
      }
      if (low || this.n % 2 === 0) {
        const r = this.face.detectForVideo(v, now + 1);
        const d = r.detections || [];
        let yaw = 0;
        if (d[0] && d[0].keypoints && d[0].keypoints.length >= 3) {
          const [re, le, nose] = d[0].keypoints; const mid = (re.x + le.x) / 2, dist = Math.abs(le.x - re.x) || 1e-3;
          yaw = (nose.x - mid) / dist;
        }
        this.onSense({ camOk: true, face: d.length > 0, faces: d.length, yaw, motion: now - this.motionAt < (low ? 3500 : 1500), hand: now - this.handAt < 1500, body: now - (this.bodyAt || -1e9) < (low ? 5000 : 2500) });
      }
    } catch (e) { console.log('vision error: ' + e.message); }
  }
}
