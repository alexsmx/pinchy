// Pinchy's body: an original pixel crab-bot drawn procedurally so every mood can animate it.
const P = 6;                      // pixel size
const GW = 18, GH = 14;           // sprite grid
export const BOX = { x: (340 - GW * P) / 2, y: 270 - GH * P - 2, w: GW * P, h: GH * P };

const C = { body: '#E2714B', shade: '#B9532F', dark: '#2B1B17', white: '#FFF6EC', teal: '#4FD1C5', pink: '#FF9E9E', red: '#FF4D4D', green: '#7CFF6B', yellow: '#FFD84D', blue: '#7EC8FF' };

export function drawPet(ctx, st, t) {
  const m = st.mood;
  ctx.clearRect(0, 0, 340, 270);
  // ---- animation parameters
  let bob = Math.sin(t / 500) * 1.2, shakeX = 0, rot = 0, jump = 0, squash = 1;
  let eyes = 'open', lookX = st.dir || 0, lookY = 0, mouth = null;
  let clawL = 0, clawR = 0, legPhase = -1, ant = C.teal, cheeks = false;
  const beat = st.bpm > 50 ? 60000 / st.bpm : 480;
  const blink = (t % 4200) < 130;
  const k = (ms) => Math.floor(t / ms) % 2;        // 2-frame toggler
  const props = [];

  if (st.moving) legPhase = Math.floor(t / (st.fast ? 70 : 130)) % 2;
  switch (m) {
    case 'work': lookY = 0; eyes = 'focus'; clawL = k(160) ? 1 : 0; clawR = k(160) ? 0 : 1; ant = k(500) ? C.teal : C.blue; props.push(['dots']); break;
    case 'alert': jump = Math.abs(Math.sin(t / 160)) * 10; clawR = 4; eyes = 'wide'; ant = k(200) ? C.red : C.yellow; mouth = 'o'; props.push(['bang']); break;
    case 'stretch': { const u = (Math.sin(t / 450) + 1) / 2; clawL = clawR = Math.round(u * 5); squash = 1 + u * 0.12; eyes = 'happy'; ant = C.green; props.push(['arrows']); break; }
    case 'happy': jump = Math.abs(Math.sin(t / 180)) * 8; eyes = 'happy'; clawL = clawR = 3; cheeks = true; mouth = 'smile'; break;
    case 'celebrate': jump = Math.abs(Math.sin(t / 150)) * 16; eyes = 'happy'; clawL = k(150) ? 5 : 2; clawR = k(150) ? 2 : 5; cheeks = true; mouth = 'smile'; ant = k(120) ? C.yellow : C.green; props.push(['sparkle']); break;
    case 'judgy': eyes = 'squint'; lookX = Math.sin(t / 900) > 0 ? 1 : -1; mouth = 'flat'; clawL = 1; break;
    case 'anxious': shakeX = (Math.random() - 0.5) * 5; eyes = 'wide'; lookX = k(220) ? 1 : -1; clawL = clawR = 5; mouth = 'wavy'; ant = k(150) ? C.red : C.teal; props.push(['sweat']); break;
    case 'dance': { const ph = Math.floor(t / (beat / 2)) % 4; bob = (ph % 2) * -5; shakeX = [-(P), 0, P, 0][ph]; clawL = ph < 2 ? 5 : 1; clawR = ph < 2 ? 1 : 5; eyes = 'happy'; mouth = 'smile'; cheeks = true; legPhase = ph % 2; ant = [C.teal, C.yellow, C.pink, C.green][ph]; props.push(['notes']); break; }
    case 'tired': bob = Math.sin(t / 1100) * 1.5 + 2; eyes = 'half'; clawL = clawR = -1; mouth = 'flat'; ant = '#77877f'; props.push(['battery']); break;
    case 'desperate': eyes = 'wide'; lookX = st.dir || (k(300) ? 1 : -1); clawL = clawR = k(140) ? 5 : 3; mouth = 'o'; ant = k(160) ? C.red : C.yellow; props.push(['sweat'], ['qmark']); if (!st.moving) shakeX = (Math.random() - 0.5) * 3; break;
    case 'sleep': bob = Math.sin(t / 1400) * 2 + 3; eyes = 'closed'; clawL = clawR = -1; ant = '#5a6964'; squash = 0.94; props.push(['zzz']); break;
    case 'sleepy': { const yawn = (t % 9000) < 1600; bob = Math.sin(t / 1200) * 2 + 2; eyes = yawn ? 'closed' : 'half'; mouth = yawn ? 'o' : null; clawR = yawn ? 4 : -1; ant = '#6c8a84'; if ((t % 9000) > 5000) props.push(['zzz', 0.5]); break; }
    case 'hungry': eyes = 'half'; lookY = 1; mouth = 'wavy'; clawL = clawR = 0; bob += 1; props.push(['cookie-think']); break;
    case 'eat': eyes = 'happy'; mouth = k(140) ? 'o' : 'flat'; clawL = clawR = 4; cheeks = true; props.push(['crumbs']); break;
    case 'love': eyes = 'heart'; cheeks = true; mouth = 'smile'; bob = Math.sin(t / 200) * 2; clawL = clawR = 2; ant = C.pink; props.push(['hearts']); break;
    case 'sad': eyes = 'sad'; mouth = 'frown'; clawL = clawR = -1; bob = 3; ant = C.blue; break;
    case 'lookup': eyes = 'open'; lookY = -1; clawR = 5; mouth = 'o'; break;
    case 'think': eyes = 'open'; lookY = -1; lookX = 1; clawR = 3; ant = k(180) ? C.yellow : C.teal; props.push(['dots']); break;
    case 'count': { const tk = Math.floor(Date.now() / 500) % 2; eyes = 'focus'; clawL = tk ? 3 : 0; clawR = tk ? 0 : 3; bob = tk ? -2 : 0; ant = tk ? C.yellow : C.teal; props.push(['number']); break; }
    case 'alarm': jump = Math.abs(Math.sin(t / 110)) * 34; shakeX = Math.sin(t / 40) * 4; eyes = 'wide'; mouth = 'o'; clawL = k(90) ? 5 : 2; clawR = k(90) ? 2 : 5; ant = k(100) ? C.red : C.yellow; legPhase = k(90); props.push(['bang'], ['sparkle'], ['ring']); break;
    case 'spin': case 'jump': { const u = Math.min(1, (st.moodAge || 0) / (m === 'spin' ? 1400 : 700)); jump = Math.sin(u * Math.PI) * 78; if (m === 'spin') rot = u * Math.PI * 4; eyes = u < 1 ? 'happy' : 'dizzyok'; clawL = clawR = 5; mouth = 'smile'; cheeks = true; squash = u < 0.08 ? 0.8 : 1; ant = C.yellow; if (u >= 1) props.push(['sparkle']); break; }
    default: if (st.listening) ant = k(300) ? C.green : C.teal;
  }
  // curious about typing: lean in and watch the keyboard (which is below the screen, whatever wall we are on)
  if (st.peek && ['idle', 'work', 'sleepy', 'tired', 'hungry', 'judgy', 'think'].includes(m)) {
    const dart = [-1, 0, 1, 0, 1, -1][Math.floor(t / 230) % 6], sf = st.surf || 'floor';
    eyes = 'curious'; mouth = Math.floor(t / 1400) % 3 === 0 ? 'o' : null;
    if (sf === 'floor') { lookY = 1; lookX = dart; } else if (sf === 'ceiling') { lookY = -1; lookX = dart; }
    else { lookX = sf === 'left' ? 1 : -1; lookY = dart; }
    rot = Math.sin(t / 600) * 0.07; bob = 2 + Math.sin(t / 300); clawL = clawR = 1; ant = k(260) ? C.yellow : C.teal;
    if ((st.moodAge || 0) % 6000 < 1800) props.push(['qmark']);
  }
  if (st.dragging) { eyes = 'wide'; clawL = clawR = 5; mouth = 'o'; legPhase = Math.floor(t / 90) % 2; }
  else if (st.airborne && m !== 'spin' && m !== 'jump') { clawL = clawR = 4; legPhase = Math.floor(t / 90) % 2; }
  if (st.listening && m !== 'alert') ant = k(300) ? C.green : ant;
  if (st.thinking) { ant = k(150) ? C.yellow : C.teal; }
  if (blink && eyes === 'open') eyes = 'closed';
  if (st.speaking && !mouth) mouth = k(110) ? 'o' : 'flat';

  // ---- shadow
  const cx = BOX.x + BOX.w / 2, base = BOX.y + BOX.h;
  if (!st.airborne && !st.dragging) {
    ctx.fillStyle = `rgba(0,0,0,${0.16 - Math.min(0.1, jump / 600)})`;
    ctx.beginPath(); ctx.ellipse(cx + shakeX, base - 1, 40 - jump / 6, 5, 0, 0, Math.PI * 2); ctx.fill();
  }
  // ---- body transform
  ctx.save();
  ctx.translate(Math.round(cx + shakeX), Math.round(base - jump + bob * (squash < 1 ? 0.3 : 1)));
  if (rot) { ctx.translate(0, -BOX.h / 2); ctx.rotate(rot); ctx.translate(0, BOX.h / 2); }
  ctx.scale(1 / Math.sqrt(squash), squash);
  ctx.translate(-BOX.w / 2, -BOX.h);
  const px = (x, y, w = 1, h = 1, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x * P), Math.round(y * P), Math.ceil(w * P), Math.ceil(h * P)); };

  // legs
  [4, 7, 10, 13].forEach((x, i) => {
    const up = legPhase >= 0 && (i % 2 === legPhase);
    px(x + (up ? (st.dir || 0) * 0.3 : 0), 11, 1, up ? 1.2 : 2.6, C.shade);
  });
  // antenna
  const sway = Math.round(Math.sin(t / 300) * (m === 'anxious' || m === 'desperate' ? 1 : 0.4));
  px(9, 1.2, 1, 2, C.shade); px(8.5 + sway * 0.5, 0, 2, 1.6, C.dark); px(8.8 + sway * 0.5, 0.25, 1.4, 1.1, ant);
  // arms + pincers
  const claw = (side, raise) => {
    const y = 6 - raise * 0.8, x0 = side < 0 ? 0 : 16, armX = side < 0 ? 2 : 15;
    px(armX, Math.min(7.5, y + 1.6), 1, 1.2, C.shade);
    px(x0, y - 0.5, 2, 3, C.body);
    px(side < 0 ? 0 : 17, y + 0.5, 1, 1, 'rgba(0,0,0,0)');
    ctx.clearRect(Math.round((side < 0 ? 0 : 17) * P), Math.round((y + 0.6) * P), P, Math.round(P * 0.8));
    px(side < 0 ? 1 : 16, y + 2.2, 1, 0.5, C.shade);
  };
  claw(-1, clawL); claw(1, clawR);
  // body
  px(3, 3, 12, 8, C.body); px(3, 10, 12, 1, C.shade); px(3, 3, 12, 0.5, '#EE8B66');
  px(3, 3, 0.5, 0.5, 'rgba(0,0,0,0)'); ctx.clearRect(3 * P, 3 * P, 3, 3); ctx.clearRect(15 * P - 3, 3 * P, 3, 3);
  // belly panel (robot seam)
  px(7, 9.2, 4, 0.4, C.shade);
  // eyes
  const eye = (ex) => {
    const x = ex + lookX * 0.5, y = 5 + lookY * 0.5;
    switch (eyes) {
      case 'closed': px(x - 0.2, y + 1, 2.4, 0.6, C.dark); break;
      case 'half': px(x, y + 0.8, 2, 1.2, C.dark); px(x - 0.2, y + 0.4, 2.4, 0.5, C.shade); break;
      case 'happy': px(x, y + 0.6, 0.7, 1.2, C.dark); px(x + 0.6, y, 0.8, 0.8, C.dark); px(x + 1.3, y + 0.6, 0.7, 1.2, C.dark); break;
      case 'squint': px(x - 0.2, y + 0.7, 2.4, 0.9, C.dark); break;
      case 'focus': px(x, y + 0.3, 2, 1.7, C.dark); px(x + 0.3, y + 0.5, 0.6, 0.6, C.white); break;
      case 'curious': px(ex - 0.5, 4.5, 3, 3, C.white); px(ex + 0.9 + lookX * 0.8 - 0.1, 5.4 + lookY * 0.8, 1.3, 1.3, C.dark); break;
      case 'wide': px(x - 0.4, y - 0.4, 2.8, 2.8, C.white); px(x + 0.4 + lookX * 0.4, y + 0.4, 1.2, 1.2, C.dark); break;
      case 'heart': px(x - 0.2, y, 1, 1, C.red); px(x + 1.2, y, 1, 1, C.red); px(x - 0.2, y + 0.6, 2.4, 0.9, C.red); px(x + 0.4, y + 1.4, 1.2, 0.7, C.red); break;
      case 'sad': px(x, y + 0.6, 2, 1.6, C.dark); px(x, y + 0.2, 1, 0.6, C.body); px(x + 0.3, y + 2.4, 0.6, 1, C.blue); break;
      case 'dizzyok': px(x, y, 2, 2, C.dark); px(x + 0.6, y + 0.6, 0.8, 0.8, C.white); break;
      default: px(x, y, 2, 2, C.dark); px(x + 0.25, y + 0.25, 0.7, 0.7, C.white);
    }
  };
  eye(5.5); eye(10.5);
  if (cheeks) { px(4, 7.6, 1.2, 0.8, C.pink); px(12.8, 7.6, 1.2, 0.8, C.pink); }
  switch (mouth) {
    case 'o': px(8.4, 7.6, 1.2, 1.3, C.dark); break;
    case 'smile': px(8, 7.6, 0.6, 0.6, C.dark); px(8.4, 8.1, 1.2, 0.6, C.dark); px(9.4, 7.6, 0.6, 0.6, C.dark); break;
    case 'flat': px(8.2, 8, 1.6, 0.5, C.dark); break;
    case 'frown': px(8, 8.4, 0.6, 0.6, C.dark); px(8.4, 7.9, 1.2, 0.6, C.dark); px(9.4, 8.4, 0.6, 0.6, C.dark); break;
    case 'wavy': px(7.6, 8, 0.8, 0.5, C.dark); px(8.4, 8.4, 0.8, 0.5, C.dark); px(9.2, 8, 0.8, 0.5, C.dark); break;
  }
  ctx.restore();

  // ---- props (not rotated)
  const top = BOX.y - jump + bob;
  const txt = (s, x, y, size, col, a = 1) => { ctx.globalAlpha = Math.max(0, a); ctx.font = `900 ${size}px ui-monospace, Menlo, monospace`; ctx.lineWidth = 3; ctx.strokeStyle = C.dark; ctx.strokeText(s, x, y); ctx.fillStyle = col; ctx.fillText(s, x, y); ctx.globalAlpha = 1; };
  for (const [p, arg] of props) {
    if (p === 'zzz') for (let i = 0; i < 3; i++) { const u = ((t / 2400) + i / 3) % 1; txt('z', cx + 26 + u * 26, top + 10 - u * 46, 11 + u * 12, C.white, (1 - u) * (arg || 1)); }
    if (p === 'notes') for (let i = 0; i < 3; i++) { const u = ((t / 1500) + i / 3) % 1; txt(i % 2 ? '♪' : '♫', cx + (i - 1) * 46 + Math.sin(u * 6 + i) * 8, top + 8 - u * 50, 18, [C.teal, C.yellow, C.pink][i], 1 - u); }
    if (p === 'hearts') for (let i = 0; i < 3; i++) { const u = ((t / 1600) + i / 3) % 1; txt('♥', cx + (i - 1) * 34 + Math.sin(u * 5 + i) * 6, top + 6 - u * 48, 16, C.red, 1 - u); }
    if (p === 'sweat') for (let i = 0; i < 2; i++) { const u = ((t / 700) + i / 2) % 1; ctx.fillStyle = C.blue; ctx.globalAlpha = 1 - u; ctx.fillRect(cx + (i ? 44 : -50) + (i ? u : -u) * 12, top + 16 + u * 22, 5, 7); ctx.globalAlpha = 1; }
    if (p === 'number' && st.timer) {
      const now = Date.now(), left = Math.max(0, Math.ceil((st.timer.end - now) / 1000)), up = Math.max(0, Math.floor((now - st.timer.start) / 1000) + 1);
      const v = st.timer.mode === 'count' ? (now < st.timer.start ? '' : String(Math.min(up, Math.round((st.timer.end - st.timer.start) / 1000)))) : (left >= 60 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : String(left));
      const pop = 1 + Math.max(0, 1 - ((now - st.timer.start) % 1000) / 180) * 0.35;
      ctx.textAlign = 'center'; txt(v, cx, top - 6, Math.round((v.length > 3 ? 26 : 38) * pop), C.yellow); ctx.textAlign = 'start';
    }
    if (p === 'ring') { for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) { ctx.strokeStyle = C.yellow; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx + sx * 50, top + 36, 14 + i * 9 + (t / 40) % 9, sx > 0 ? -0.6 : Math.PI - 0.6, sx > 0 ? 0.6 : Math.PI + 0.6); ctx.stroke(); } }
    if (p === 'bang') txt('!', cx + 44, top + 4 + Math.sin(t / 100) * 3, 34, C.red);
    if (p === 'qmark') txt('?', cx - 60, top + 8 + Math.sin(t / 240) * 4, 26, C.yellow);
    if (p === 'dots') { const n = Math.floor(t / 350) % 4; txt('.'.repeat(n), cx + 36, top + 6, 26, C.white); }
    if (p === 'arrows') { const u = (t / 900) % 1; txt('↑', cx - 66, top + 40 - u * 30, 24, C.green, 1 - u); txt('↑', cx + 52, top + 40 - u * 30, 24, C.green, 1 - u); }
    if (p === 'sparkle') for (let i = 0; i < 5; i++) { const u = ((t / 900) + i / 5) % 1, a = i * 1.26; txt('✦', cx + Math.cos(a) * (30 + u * 40) - 6, top + 40 + Math.sin(a) * (20 + u * 36), 14, [C.yellow, C.white, C.teal][i % 3], 1 - u); }
    if (p === 'battery') { ctx.fillStyle = C.dark; ctx.fillRect(cx + 34, top - 4, 30, 16); ctx.fillRect(cx + 64, top + 1, 3, 6); ctx.fillStyle = C.white; ctx.fillRect(cx + 37, top - 1, 24, 10); ctx.fillStyle = k(500) ? C.red : C.white; ctx.fillRect(cx + 38, top, 5, 8); }
    if (p === 'cookie-think') { ctx.fillStyle = C.white; ctx.strokeStyle = C.dark; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx + 96, top - 4, 19, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(cx + 72, top + 18, 4, 0, 7); ctx.fill(); ctx.stroke(); cookie(ctx, cx + 96, top - 4, 11); }
    if (p === 'crumbs') { cookie(ctx, cx, top + 62 - Math.abs(Math.sin(t / 140)) * 3, 9, (st.moodAge || 0) / 4500); for (let i = 0; i < 4; i++) { const u = ((t / 500) + i / 4) % 1; ctx.fillStyle = '#C98A3B'; ctx.fillRect(cx + (i - 1.5) * 12, top + 62 + u * 24, 3, 3); } }
  }
}
function cookie(ctx, x, y, r, eaten = 0) {
  ctx.fillStyle = '#C98A3B'; ctx.strokeStyle = '#2B1B17'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, eaten * Math.PI * 1.6, Math.PI * 2); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#4A2A14'; if (eaten < 0.3) ctx.fillRect(x + 2, y - 5, 3, 3); if (eaten < 0.7) ctx.fillRect(x - 5, y + 1, 3, 3); ctx.fillRect(x + 1, y + 3, 3, 3);
}
