const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
let dots = [];
let startTime = 0;

// ===== इथे बदल करून पाहा =====
const FILL_W = 0.92;   // आकृती canvas ची किती रुंदी व्यापेल (मोठी हवी तर 1.0)
const FILL_H = 0.74;   // आकृती canvas ची किती उंची व्यापेल (मोठी हवी तर 0.85)
const STEP = 16;       // पार्श्वभूमी कापण्याची ताकद (आकृतीही कापली गेली तर 10, पार्श्वभूमी राहिली तर 26)
const REF_TOL = 70;    // पार्श्वभूमीच्या रंगाशी किती साम्य चालेल (पार्श्वभूमी राहिली तर 110)

// ===== पार्श्वभूमीचा ग्रेडियंट =====
const bg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, H * 0.65);
bg.addColorStop(0, '#12090a');
bg.addColorStop(0.55, '#08070b');
bg.addColorStop(1, '#040407');

// ===== फोटो लोड करा =====
const img = new Image();
img.onload = () => { makeDots(img); startTime = performance.now(); requestAnimationFrame(animate); };
img.src = 'photo.png';   // फोटोचे नाव (jpg असेल तर photo.jpg)

// ===== फोटोतून आकृती (mask) शोधा =====
function analyze(left, top, w, h, hasAlpha, off, o) {
  o.clearRect(0, 0, W, H);
  o.drawImage(img, left, top, w, h);
  const data = o.getImageData(0, 0, W, H).data;
  const isBg = new Uint8Array(W * H);

  const x0 = Math.max(0, Math.floor(left)), x1 = Math.min(W - 1, Math.ceil(left + w) - 1);
  const y0 = Math.max(0, Math.floor(top)),  y1 = Math.min(H - 1, Math.ceil(top + h) - 1);

  if (hasAlpha) {
    // पारदर्शक PNG: पारदर्शक भाग म्हणजेच पार्श्वभूमी
    for (let p = 0; p < W * H; p++) isBg[p] = data[p * 4 + 3] < 60 ? 1 : 0;
  } else {
    // फोटोच्या बाहेरचा भाग पार्श्वभूमी
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (x < x0 || x > x1 || y < y0 || y > y1) isBg[y * W + x] = 1;
      }
    }
    // वरच्या दोन कोपऱ्यांचा सरासरी रंग = पार्श्वभूमीचा रंग
    let rr = 0, gg = 0, bb = 0, n = 0;
    for (let dy = 0; dy < 8; dy++) {
      for (let dx = 0; dx < 8; dx++) {
        for (const cx of [x0 + 2 + dx, x1 - 2 - dx]) {
          const i = ((y0 + 2 + dy) * W + cx) * 4;
          rr += data[i]; gg += data[i + 1]; bb += data[i + 2]; n++;
        }
      }
    }
    const ref = [rr / n, gg / n, bb / n];
    const distRef = (i) => Math.abs(data[i] - ref[0]) + Math.abs(data[i + 1] - ref[1]) + Math.abs(data[i + 2] - ref[2]);

    const stack = [];
    const seed = (p) => {
      if (!isBg[p] && distRef(p * 4) < REF_TOL) { isBg[p] = 1; stack.push(p); }
    };
    // वरची रांग + डावी-उजवी बाजू (वरचा अर्धा भाग) यातून सुरुवात
    for (let x = x0; x <= x1; x++) seed(y0 * W + x);
    for (let y = y0; y <= y0 + (y1 - y0) * 0.5; y++) { seed(Math.floor(y) * W + x0); seed(Math.floor(y) * W + x1); }

    // पार्श्वभूमी आत पसरवा (उजेडाचा ग्रेडियंट सांभाळून)
    while (stack.length) {
      const p = stack.pop();
      const x = p % W, y = (p - x) / W;
      const i = p * 4;
      const tryN = (q) => {
        if (isBg[q]) return;
        const j = q * 4;
        const step = Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]);
        if (step <= STEP || distRef(j) < REF_TOL) { isBg[q] = 1; stack.push(q); }
      };
      if (x > 0) tryN(p - 1);
      if (x < W - 1) tryN(p + 1);
      if (y > 0) tryN(p - W);
      if (y < H - 1) tryN(p + W);
    }
  }

  // आकृतीची सीमा (bounding box), छोटे ठिपके दुर्लक्षित
  const col = new Uint16Array(W), row = new Uint16Array(H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isBg[y * W + x]) { col[x]++; row[y]++; }
    }
  }
  let minx = 0, maxx = W - 1, miny = 0, maxy = H - 1;
  while (minx < W - 1 && col[minx] < 4) minx++;
  while (maxx > 0 && col[maxx] < 4) maxx--;
  while (miny < H - 1 && row[miny] < 4) miny++;
  while (maxy > 0 && row[maxy] < 4) maxy--;

  return { data, isBg, minx, maxx, miny, maxy };
}

// ===== ठिपके बनवा =====
function makeDots(img) {
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const o = off.getContext('2d', { willReadFrequently: true });

  // फोटो पारदर्शक आहे का?
  const t = document.createElement('canvas');
  t.width = 20; t.height = 20;
  const tg = t.getContext('2d', { willReadFrequently: true });
  tg.drawImage(img, 0, 0, 20, 20);
  const hasAlpha = tg.getImageData(0, 0, 1, 1).data[3] < 50;

  // पहिला टप्पा: फोटो मध्यभागी बसवून आकृती शोधा
  const s1 = Math.min(W * 0.9 / img.width, H * 0.8 / img.height);
  const w1 = img.width * s1, h1 = img.height * s1;
  const l1 = (W - w1) / 2, t1 = (H - h1) / 2;
  const a1 = analyze(l1, t1, w1, h1, hasAlpha, off, o);

  // दुसरा टप्पा: आकृती मोठी करून मध्यभागी आणा
  const bw = Math.max(1, a1.maxx - a1.minx), bh = Math.max(1, a1.maxy - a1.miny);
  const s2 = s1 * Math.min(W * FILL_W / bw, H * FILL_H / bh);
  const bx = ((a1.minx + a1.maxx) / 2 - l1) / s1;   // आकृतीचे केंद्र (फोटोच्या पिक्सेलमध्ये)
  const by = ((a1.miny + a1.maxy) / 2 - t1) / s1;
  const w2 = img.width * s2, h2 = img.height * s2;
  const a2 = analyze(W / 2 - bx * s2, H / 2 - by * s2, w2, h2, hasAlpha, off, o);

  const data = a2.data, isBg = a2.isBg;
  const light = (x, y) => {
    const i = (y * W + x) * 4;
    return 0.3 * data[i] + 0.6 * data[i + 1] + 0.1 * data[i + 2];
  };
  const figureHere = (x, y) => (isBg[y * W + x] ? 0 : 100);

  dots = [];

  // १. तारे (सर्वात मागे)
  for (let i = 0; i < 120; i++) {
    const x = Math.random() * W, y = Math.random() * H;
    dots.push({ tx: x, ty: y, x, y, color: '#ffe8b0',
      size: 1 + Math.random() * 1.3, phase: Math.random() * 6.28, twinkle: true });
  }

  // २. मागची नक्षीदार फिरती वर्तुळे
  const rings = [
    { radius: 300, wave: 18, dir:  1, color: '#8a4512' },
    { radius: 340, wave: 24, dir: -1, color: '#d9791a' },
    { radius: 385, wave: 30, dir:  1, color: '#ff9f1c' },
    { radius: 430, wave: 36, dir: -1, color: '#b85c12' },
    { radius: 480, wave: 42, dir:  1, color: '#7a3a10' }
  ];
  for (const r of rings) {
    const count = Math.floor(r.radius * 1.6);
    for (let i = 0; i < count; i++) {
      dots.push({
        ring: true, a: i / count * Math.PI * 2,
        radius: r.radius, wave: r.wave, dir: r.dir, light: figureHere,
        tx: 0, ty: 0, x: Math.random() * W, y: Math.random() * H,
        color: r.color, size: 2, phase: i * 0.3
      });
    }
  }

  // ३. फक्त आकृतीचे ठिपके (नारिंगी; बाह्यरेषा आणि कडा पांढऱ्या)
  const palette = ['#ff9f1c', '#ffb347', '#ff7a00', '#e8651a', '#ffc470'];
  for (let y = 3; y < H - 6; y += 3) {
    for (let x = 3; x < W - 6; x += 3) {
      if (isBg[y * W + x]) continue;                        // पार्श्वभूमी वगळा
      const b = light(x, y);
      const outline = isBg[y * W + x + 4] || isBg[y * W + x - 4] ||
                      isBg[(y + 4) * W + x] || isBg[(y - 4) * W + x];
      const inner = Math.abs(b - light(x + 3, y)) + Math.abs(b - light(x, y + 3));
      const isEdge = outline || inner > 60;
      if (!isEdge && Math.random() > 0.2 + 0.35 * b / 255) continue;
      dots.push({
        tx: x + Math.random() * 3, ty: y + Math.random() * 3,
        x: Math.random() * W, y: Math.random() * H,
        color: isEdge ? '#fff1c9' : palette[Math.floor(Math.random() * palette.length)],
        size: isEdge ? 2.2 : 1.8,
        phase: Math.random() * 6.28
      });
    }
  }

  // ४. वर उडणारे चमकते कण (सर्वात पुढे)
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * W, y = Math.random() * H;
    dots.push({ dust: true, tx: x, ty: y, x, y,
      speed: 0.3 + Math.random() * 0.8, sway: Math.random() * 6.28,
      color: Math.random() < 0.5 ? '#ffb347' : '#ffe0a0',
      size: 1 + Math.random() * 1.8, phase: Math.random() * 6.28 });
  }
}

// ===== ॲनिमेशन =====
function animate(now) {
  const t = now - startTime;
  ctx.globalAlpha = 1;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  for (const d of dots) {
    if (d.ring) {
      const a = d.a + d.dir * t * 0.00022;                  // फिरण्याचा वेग
      const r = d.radius + 8 * Math.sin(d.a * d.wave + t * 0.002);
      d.tx = W / 2 + r * Math.cos(a);
      d.ty = H / 2 + r * Math.sin(a);
    }
    if (d.dust) {
      d.y -= d.speed;
      d.x += Math.sin(t / 1000 + d.sway) * 0.4;
      if (d.y < 0) { d.y = H; d.x = Math.random() * W; }
      d.tx = d.x; d.ty = d.y;
    }

    d.x += (d.tx - d.x) * 0.035;
    d.y += (d.ty - d.y) * 0.035;

    // वर्तुळ आकृतीच्या मागे राहावे
    if (d.ring) {
      const px = Math.round(d.x), py = Math.round(d.y);
      if (px >= 0 && px < W && py >= 0 && py < H && d.light(px, py) > 30) continue;
    }

    ctx.globalAlpha = d.twinkle
      ? 0.4 + 0.6 * Math.sin(t / 500 + d.phase)
      : 0.8 + 0.2 * Math.sin(t / 400 + d.phase);
    ctx.fillStyle = d.color;
    ctx.fillRect(d.x, d.y, d.size, d.size);
  }
  requestAnimationFrame(animate);
}

// ===== रील रेकॉर्ड करा =====
const rec = document.getElementById('rec');
const label = rec.textContent;

rec.onclick = () => {
  const type = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
  const recorder = new MediaRecorder(canvas.captureStream(30), {
    mimeType: type, videoBitsPerSecond: 8000000
  });
  const parts = [];
  recorder.ondataavailable = e => parts.push(e.data);

  recorder.onstop = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(parts, { type }));
    link.download = 'reel.' + type.split('/')[1];
    link.click();
    rec.disabled = false;
    rec.textContent = label;
  };

  for (const d of dots) {
    if (d.twinkle) continue;
    d.x = Math.random() * W;
    d.y = Math.random() * H;
  }
  startTime = performance.now();

  rec.disabled = true;
  let left = 15;
  rec.textContent = 'रेकॉर्डिंग... ' + left + ' सेकंद';
  const timer = setInterval(() => {
    left--;
    rec.textContent = 'रेकॉर्डिंग... ' + left + ' सेकंद';
    if (left <= 0) clearInterval(timer);
  }, 1000);

  recorder.start();
  setTimeout(() => recorder.stop(), 15000);
};