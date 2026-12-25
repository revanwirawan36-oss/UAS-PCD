/**
 * lab.js
 * Lab PCD: konversi warna, operasi piksel, histogram, geometri,
 * penapisan spasial, dan pemampatan citra. Semua dihitung manual per piksel.
 * Memakai IP.gray, IP.hist, IP.otsu, IP.threshold, IP.adaptive dari imgproc.js.
 */
(() => {
  'use strict';

  const root = document.getElementById('labRoot');
  if (!root) return;

  /* ---------------------------------------------------------------- dasar */
  const make = (w, h) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let i = 3; i < d.length; i += 4) d[i] = 255;
    return { w, h, d };
  };

  // Operasi titik per kanal warna
  const mapRGB = (a, fn) => {
    const o = make(a.w, a.h);
    for (let i = 0; i < a.d.length; i += 4) {
      for (let c = 0; c < 3; c++) o.d[i + c] = fn(a.d[i + c], i + c);
    }
    return o;
  };

  const fromGray = (g, w, h) => {
    const o = make(w, h);
    for (let i = 0; i < g.length; i++) o.d[i * 4] = o.d[i * 4 + 1] = o.d[i * 4 + 2] = g[i];
    return o;
  };

  const grayOf = (a) => IP.gray(a.d, a.w, a.h);
  const binarize = (g, t) => g.map((v) => (v > t ? 255 : 0));

  /* ------------------------------------------------------- konversi warna */
  // H dalam derajat 0..360, S dan V dalam 0..1
  const rgb2hsv = (r, g, b) => {
    const R = r / 255, G = g / 255, B = b / 255;
    const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
    let h = 0;
    if (d) {
      if (max === R) h = 60 * (((G - B) / d) % 6);
      else if (max === G) h = 60 * ((B - R) / d + 2);
      else h = 60 * ((R - G) / d + 4);
    }
    if (h < 0) h += 360;
    return [h, max ? d / max : 0, max];
  };

  // YCbCr rentang penuh (standar JPEG/JFIF)
  const rgb2ycbcr = (r, g, b) => [
    0.299 * r + 0.587 * g + 0.114 * b,
    128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
    128 + 0.5 * r - 0.418688 * g - 0.081312 * b
  ];

  const convertChannels = (a) => {
    const n = a.w * a.h;
    const ch = Array.from({ length: 6 }, () => new Uint8ClampedArray(n));
    for (let i = 0; i < n; i++) {
      const r = a.d[i * 4], g = a.d[i * 4 + 1], b = a.d[i * 4 + 2];
      const [h, s, v] = rgb2hsv(r, g, b);
      const [y, cb, cr] = rgb2ycbcr(r, g, b);
      ch[0][i] = (h / 360) * 255;
      ch[1][i] = s * 255;
      ch[2][i] = v * 255;
      ch[3][i] = y;
      ch[4][i] = cb;
      ch[5][i] = cr;
    }
    return ch;
  };

  /* -------------------------------------------- aritmetika, logika, titik */
  const arithmetic = (a, b, k) => ({
    add: mapRGB(a, (v, i) => v + b.d[i]),
    sub: mapRGB(a, (v, i) => v - b.d[i]),
    mul: mapRGB(a, (v, i) => (v * b.d[i]) / 255),
    div: mapRGB(a, (v, i) => (k * v) / Math.max(1, b.d[i]))
  });

  const logic = (a, b) => ({
    and: mapRGB(a, (v, i) => v & b.d[i]),
    or: mapRGB(a, (v, i) => v | b.d[i]),
    xor: mapRGB(a, (v, i) => v ^ b.d[i]),
    not: mapRGB(a, (v) => 255 - v)
  });

  const brightness = (a, beta) => mapRGB(a, (v) => v + beta);
  const contrast = (a, alpha) => mapRGB(a, (v) => alpha * (v - 128) + 128);
  const negative = (a) => mapRGB(a, (v) => 255 - v);

  /* ------------------------------------------------------------ histogram */
  const cdfOf = (hist, n) => {
    let sum = 0;
    return hist.map((v) => (sum += v) / n);
  };

  // Stretching dengan opsi memotong p persen piksel di tiap ujung
  const stretchLimits = (gray, clipPct) => {
    const cdf = cdfOf(IP.hist(gray), gray.length);
    const p = clipPct / 100;
    const lo = cdf.findIndex((v) => v > p);
    let hi = cdf.findIndex((v) => v >= 1 - p - 1e-12);
    if (hi < 0) hi = 255;
    return [lo, hi];
  };

  // Matching: z = level terkecil dengan CDF acuan >= CDF sumber
  const matchHistogram = (src, ref) => {
    const cs = cdfOf(IP.hist(src), src.length);
    const cr = cdfOf(IP.hist(ref), ref.length);
    const lut = new Uint8ClampedArray(256);
    let z = 0;
    for (let r = 0; r < 256; r++) {
      while (z < 255 && cr[z] < cs[r] - 1e-12) z++;
      lut[r] = z;
    }
    return src.map((v) => lut[v]);
  };

  /* ------------------------------------------------------------- geometri */
  // Pemetaan balik: tiap piksel keluaran mencari asalnya di citra masukan
  const warp = (a, ow, oh, inverse, bilinear) => {
    const o = make(ow, oh);
    const { w, h, d } = a;
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) {
        const [sx, sy] = inverse(x, y);
        if (sx < -0.5 || sy < -0.5 || sx >= w - 0.5 || sy >= h - 0.5) continue;
        const j = (y * ow + x) * 4;
        if (!bilinear) {
          const i = (Math.round(sy) * w + Math.round(sx)) * 4;
          o.d[j] = d[i];
          o.d[j + 1] = d[i + 1];
          o.d[j + 2] = d[i + 2];
          continue;
        }
        const x0 = Math.max(0, Math.floor(sx)), y0 = Math.max(0, Math.floor(sy));
        const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
        const fx = Math.max(0, sx - x0), fy = Math.max(0, sy - y0);
        for (let c = 0; c < 3; c++) {
          const top = d[(y0 * w + x0) * 4 + c] * (1 - fx) + d[(y0 * w + x1) * 4 + c] * fx;
          const bot = d[(y1 * w + x0) * 4 + c] * (1 - fx) + d[(y1 * w + x1) * 4 + c] * fx;
          o.d[j + c] = top * (1 - fy) + bot * fy;
        }
      }
    }
    return o;
  };

  const translate = (a, tx, ty) => warp(a, a.w, a.h, (x, y) => [x - tx, y - ty], false);

  // Sudut positif = searah jarum jam, pusat di tengah citra
  const rotate = (a, deg, bilinear) => {
    const t = (deg * Math.PI) / 180;
    const cos = Math.cos(t), sin = Math.sin(t);
    const cx = (a.w - 1) / 2, cy = (a.h - 1) / 2;
    return warp(a, a.w, a.h, (x, y) => [
      cos * (x - cx) + sin * (y - cy) + cx,
      -sin * (x - cx) + cos * (y - cy) + cy
    ], bilinear);
  };

  const scaleImage = (a, sx, sy, bilinear) => {
    const ow = Math.max(1, Math.round(a.w * sx)), oh = Math.max(1, Math.round(a.h * sy));
    return warp(a, ow, oh, (x, y) => [
      Math.min(a.w - 1, Math.max(0, (x + 0.5) / sx - 0.5)),
      Math.min(a.h - 1, Math.max(0, (y + 0.5) / sy - 0.5))
    ], bilinear);
  };

  const flip = (a, mode) => warp(a, a.w, a.h, (x, y) => [
    mode === 'v' ? x : a.w - 1 - x,
    mode === 'h' ? y : a.h - 1 - y
  ], false);

  /* --------------------------------------------------- penapisan spasial */
  const boxKernel = (n) => Array.from({ length: n }, () => new Array(n).fill(1 / (n * n)));

  const gaussianKernel = (n, sigma) => {
    const r = n >> 1;
    let sum = 0;
    const k = Array.from({ length: n }, (_, j) =>
      Array.from({ length: n }, (_, i) => {
        const v = Math.exp(-((i - r) ** 2 + (j - r) ** 2) / (2 * sigma * sigma));
        sum += v;
        return v;
      }));
    return k.map((row) => row.map((v) => v / sum));
  };

  const LAPLACE4 = [[0, -1, 0], [-1, 4, -1], [0, -1, 0]];
  const LAPLACE8 = [[-1, -1, -1], [-1, 8, -1], [-1, -1, -1]];

  // Konvolusi per kanal, tepi direplikasi, hasil bertanda (belum dipotong)
  const convolve = (a, kernel) => {
    const { w, h, d } = a;
    const n = kernel.length, r = n >> 1;
    const out = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s0 = 0, s1 = 0, s2 = 0;
        for (let j = 0; j < n; j++) {
          const yy = Math.min(h - 1, Math.max(0, y + j - r));
          for (let i = 0; i < n; i++) {
            const xx = Math.min(w - 1, Math.max(0, x + i - r));
            const p = (yy * w + xx) * 4;
            const k = kernel[n - 1 - j][n - 1 - i];
            s0 += d[p] * k;
            s1 += d[p + 1] * k;
            s2 += d[p + 2] * k;
          }
        }
        const q = (y * w + x) * 4;
        out[q] = s0;
        out[q + 1] = s1;
        out[q + 2] = s2;
      }
    }
    return out;
  };

  // Pembangkit acak berbenih agar noise sama setiap dijalankan
  const seeded = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const addNoise = (a, type) => {
    if (type === 'none') return a;
    const rand = seeded(7);
    const o = mapRGB(a, (v) => v);
    for (let i = 0; i < o.d.length; i += 4) {
      if (type === 'sp') {
        const u = rand();
        if (u < 0.05) o.d[i] = o.d[i + 1] = o.d[i + 2] = u < 0.025 ? 0 : 255;
      } else {
        const z = Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
        for (let c = 0; c < 3; c++) o.d[i + c] = a.d[i + c] + 20 * z;
      }
    }
    return o;
  };

  const psnr = (a, b) => {
    let se = 0;
    for (let i = 0; i < a.d.length; i += 4) {
      for (let c = 0; c < 3; c++) se += (a.d[i + c] - b.d[i + c]) ** 2;
    }
    const mse = se / (a.w * a.h * 3);
    return { mse, psnr: mse ? 10 * Math.log10((255 * 255) / mse) : Infinity };
  };

  // Ukuran ketajaman: varians respons Laplacian pada grayscale
  const sharpness = (a) => {
    const r = convolve(fromGray(grayOf(a), a.w, a.h), LAPLACE4);
    let sum = 0, sq = 0;
    const n = a.w * a.h;
    for (let i = 0; i < n; i++) {
      sum += r[i * 4];
      sq += r[i * 4] ** 2;
    }
    return sq / n - (sum / n) ** 2;
  };

  /* --------------------------------------------------------- pemampatan */
  const rleEncode = (data) => {
    const out = [];
    for (let i = 0; i < data.length;) {
      let run = 1;
      while (run < 255 && data[i + run] === data[i]) run++;
      out.push(run, data[i]);
      i += run;
    }
    return Uint8Array.from(out);
  };

  const rleDecode = (code, n) => {
    const out = new Uint8ClampedArray(n);
    let p = 0;
    for (let i = 0; i < code.length; i += 2) {
      out.fill(code[i + 1], p, p + code[i]);
      p += code[i];
    }
    return out;
  };

  // Huffman kanonik: tabel cukup disimpan sebagai 256 panjang kode
  const canonicalCodes = (lengths) => {
    const order = [...lengths.keys()]
      .filter((s) => lengths[s])
      .sort((a, b) => lengths[a] - lengths[b] || a - b);
    const codes = new Array(256).fill('');
    let code = 0, prev = 0;
    order.forEach((s) => {
      code *= 2 ** (lengths[s] - prev);
      prev = lengths[s];
      codes[s] = code.toString(2).padStart(prev, '0');
      code++;
    });
    return codes;
  };

  const huffmanEncode = (data) => {
    const freq = IP.hist(data);
    const nodes = freq.map((f, s) => ({ f, s })).filter((x) => x.f);
    const lengths = new Array(256).fill(0);
    while (nodes.length > 1) {
      nodes.sort((a, b) => b.f - a.f);
      const l = nodes.pop(), r = nodes.pop();
      nodes.push({ f: l.f + r.f, l, r });
    }
    const walk = (node, depth) => {
      if (node.l) {
        walk(node.l, depth + 1);
        walk(node.r, depth + 1);
      } else lengths[node.s] = Math.max(1, depth);
    };
    walk(nodes[0], 0);

    const codes = canonicalCodes(lengths);
    let bits = 0;
    freq.forEach((f, s) => { bits += f * lengths[s]; });
    const bytes = new Uint8Array(Math.ceil(bits / 8));
    let p = 0;
    for (let i = 0; i < data.length; i++) {
      const c = codes[data[i]];
      for (let j = 0; j < c.length; j++, p++) {
        if (c[j] === '1') bytes[p >> 3] |= 128 >> (p & 7);
      }
    }
    return { bytes, bits, lengths, codes, freq };
  };

  const huffmanDecode = ({ bytes, lengths }, n) => {
    const table = new Map(canonicalCodes(lengths).map((c, s) => [c, s]).filter(([c]) => c));
    const out = new Uint8ClampedArray(n);
    let code = '', k = 0;
    for (let p = 0; k < n; p++) {
      code += bytes[p >> 3] & (128 >> (p & 7)) ? '1' : '0';
      if (table.has(code)) {
        out[k++] = table.get(code);
        code = '';
      }
    }
    return out;
  };

  /* ---------------------------------- lossy: DCT 8x8 + quantization */
  const QTABLE = [
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99
  ];
  const COS = Array.from({ length: 8 }, (_, u) =>
    Array.from({ length: 8 }, (_, x) =>
      (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16)));
  // Urutan zigzag: dari frekuensi rendah ke tinggi
  const ZIGZAG = [...Array(64).keys()].sort((a, b) => {
    const sa = (a >> 3) + (a & 7), sb = (b >> 3) + (b & 7);
    if (sa !== sb) return sa - sb;
    return sa % 2 ? (a >> 3) - (b >> 3) : (b >> 3) - (a >> 3);
  });

  const quantTable = (quality) => {
    const s = quality < 50 ? 5000 / quality : 200 - 2 * quality;
    return QTABLE.map((q) => Math.min(255, Math.max(1, Math.floor((q * s + 50) / 100))));
  };

  // DCT 2D (atau inversnya) pada satu blok 8x8
  const dct8 = (block, inverse) => {
    const tmp = new Float64Array(64), out = new Float64Array(64);
    const c = (k, n) => (inverse ? COS[n][k] : COS[k][n]);
    for (let y = 0; y < 8; y++) {
      for (let u = 0; u < 8; u++) {
        for (let x = 0; x < 8; x++) tmp[y * 8 + u] += block[y * 8 + x] * c(u, x);
      }
    }
    for (let u = 0; u < 8; u++) {
      for (let v = 0; v < 8; v++) {
        for (let y = 0; y < 8; y++) out[v * 8 + u] += tmp[y * 8 + u] * c(v, y);
      }
    }
    return out;
  };

  // Aliran byte: selisih DC (2 byte), lalu (jumlah nol, nilai 2 byte), ditutup 255
  const dctEncode = (gray, w, h, quality) => {
    const q = quantTable(quality);
    const stream = [];
    const put = (v) => stream.push((v >> 8) & 255, v & 255);
    let prevDC = 0;
    for (let by = 0; by < h; by += 8) {
      for (let bx = 0; bx < w; bx += 8) {
        const block = Float64Array.from({ length: 64 }, (_, i) =>
          gray[Math.min(h - 1, by + (i >> 3)) * w + Math.min(w - 1, bx + (i & 7))] - 128);
        const coef = dct8(block, false).map((v, i) => Math.round(v / q[i]));
        put(coef[0] - prevDC);
        prevDC = coef[0];
        let run = 0;
        for (let z = 1; z < 64; z++) {
          const v = coef[ZIGZAG[z]];
          if (!v) run++;
          else {
            stream.push(run);
            put(v);
            run = 0;
          }
        }
        stream.push(255);
      }
    }
    return Uint8Array.from(stream);
  };

  const dctDecode = (stream, w, h, quality) => {
    const q = quantTable(quality);
    const out = new Uint8ClampedArray(w * h);
    let p = 0, prevDC = 0;
    const get = () => {
      const v = (stream[p] << 8) | stream[p + 1];
      p += 2;
      return (v << 16) >> 16;
    };
    for (let by = 0; by < h; by += 8) {
      for (let bx = 0; bx < w; bx += 8) {
        const coef = new Float64Array(64);
        prevDC += get();
        coef[0] = prevDC * q[0];
        let z = 1;
        while (stream[p] !== 255) {
          z += stream[p++];
          coef[ZIGZAG[z]] = get() * q[ZIGZAG[z]];
          z++;
        }
        p++;
        const block = dct8(coef, true);
        for (let y = 0; y < 8 && by + y < h; y++) {
          for (let x = 0; x < 8 && bx + x < w; x++) out[(by + y) * w + bx + x] = block[y * 8 + x] + 128;
        }
      }
    }
    return out;
  };

  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  // Dipakai untuk pengujian dari konsol
  window.LAB = {
    make, rgb2hsv, rgb2ycbcr, arithmetic, logic, brightness, contrast, negative,
    stretchLimits, matchHistogram, translate, rotate, scaleImage, flip,
    boxKernel, gaussianKernel, convolve, psnr,
    rleEncode, rleDecode, huffmanEncode, huffmanDecode, dctEncode, dctDecode
  };

  /* ------------------------------------------------------- sumber citra */
  const presets = [];
  const uploads = { a: null, b: null };
  let sourceA = null;
  let useStudio = true;

  const loadImage = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

  const toImage = (img, w, h) => {
    const c = document.createElement('canvas');
    if (!w) {
      const s = Math.min(1, 640 / img.width);
      w = Math.max(1, Math.round(img.width * s));
      h = Math.max(1, Math.round(img.height * s));
    }
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    return { w, h, d: ctx.getImageData(0, 0, w, h).data };
  };

  // Citra B selalu disamakan ukurannya dengan citra A
  const imageB = (kind, a) => {
    if (kind === 'upload') return uploads.b ? toImage(uploads.b, a.w, a.h) : null;
    if (kind.startsWith('s')) return presets[+kind.slice(1)] ? toImage(presets[+kind.slice(1)], a.w, a.h) : null;
    const g = new Uint8ClampedArray(a.w * a.h);
    const rad = 0.38 * Math.min(a.w, a.h);
    for (let y = 0; y < a.h; y++) {
      for (let x = 0; x < a.w; x++) {
        let v;
        if (kind === 'gradient') v = (x / (a.w - 1)) * 255;
        else if (kind === 'circle') v = Math.hypot(x - a.w / 2, y - a.h / 2) < rad ? 255 : 0;
        else v = Math.abs(x - a.w / 2) < a.w / 4 && Math.abs(y - a.h / 2) < a.h / 4 ? 255 : 0;
        g[y * a.w + x] = v;
      }
    }
    return fromGray(g, a.w, a.h);
  };

  const B_OPTIONS = [
    ['circle', 'Lingkaran (mask)'], ['rect', 'Persegi (mask)'], ['gradient', 'Gradasi horizontal'],
    ['s0', 'Aspal Longitudinal'], ['s1', 'Aspal Bercabang'], ['s2', 'Jaringan Beton'], ['s3', 'Trotoar Beton'],
    ['upload', 'Unggah sendiri']
  ];

  /* --------------------------------------------------------- komponen UI */
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  const panel = (title, image, opts = {}) => {
    const box = el('figure', `lab-panel${opts.wide ? ' is-wide' : ''}`);
    const head = el('figcaption', 'lab-panel-head');
    head.append(el('strong', '', title), el('span', '', `${image.w} × ${image.h}`));
    const frame = el('div', `lab-frame${opts.actualSize ? ' is-actual' : ''}`);
    const canvas = el('canvas');
    canvas.width = image.w;
    canvas.height = image.h;
    canvas.getContext('2d').putImageData(new ImageData(image.d, image.w, image.h), 0, 0);
    canvas.setAttribute('aria-label', title);
    frame.append(canvas);
    const save = el('button', 'lab-link', 'Unduh PNG');
    save.type = 'button';
    save.addEventListener('click', () => {
      const a = el('a');
      a.download = `lab-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    });
    box.append(head, frame);
    if (opts.note) box.append(el('p', 'lab-note', opts.note));
    box.append(save);
    return box;
  };

  const gpanel = (title, gray, w, h, opts) => panel(title, fromGray(gray, w, h), opts);

  const chart = (title, series, opts = {}) => {
    const box = el('figure', 'lab-panel');
    const head = el('figcaption', 'lab-panel-head');
    head.append(el('strong', '', title), el('span', '', series.map((s) => s.name).join(' / ')));
    const c = el('canvas', 'lab-chart');
    c.width = 580;
    c.height = 240;
    const ctx = c.getContext('2d');
    const max = Math.max(...series.map((s) => Math.max(...s.values))) || 1;
    const left = 58, base = 212, height = 196;
    ctx.font = '11px monospace';
    ctx.fillStyle = '#a6a59f';
    ctx.strokeStyle = 'rgba(255,252,246,0.14)';
    ctx.textAlign = 'right';
    for (let k = 0; k <= 2; k++) {
      const y = base - (height * k) / 2;
      const v = (max * k) / 2;
      ctx.fillText(opts.normalized ? v.toFixed(4) : Math.round(v), left - 6, y + 4);
      ctx.beginPath();
      ctx.moveTo(left, y + 0.5);
      ctx.lineTo(left + 512, y + 0.5);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    [0, 64, 128, 192, 255].forEach((v) => ctx.fillText(v, left + v * 2, base + 18));
    series.forEach((s) => {
      ctx.fillStyle = s.color;
      s.values.forEach((v, i) => {
        const bh = (v / max) * height;
        ctx.fillRect(left + i * 2, base - bh, 2, bh);
      });
    });
    box.append(head, c);
    if (opts.note) box.append(el('p', 'lab-note', opts.note));
    return box;
  };

  const grayChart = (title, g, opts) =>
    chart(title, [{ name: 'gray', values: IP.hist(g), color: 'rgba(215,213,207,0.85)' }], opts);

  const table = (rows) => {
    const wrap = el('div', 'lab-table-wrap');
    const t = el('table', 'lab-table');
    rows.forEach((row, i) => {
      const tr = el('tr');
      row.forEach((cell) => tr.append(el(i ? 'td' : 'th', '', String(cell))));
      t.append(tr);
    });
    wrap.append(t);
    return wrap;
  };

  const kernelText = (name, k) =>
    `${name}\n${k.map((r) => r.map((v) => (Number.isInteger(v) ? String(v).padStart(2) : v.toFixed(4))).join('  ')).join('\n')}`;

  /* ---------------------------------------------------------- kontrol */
  const range = (id, label, min, max, value, step = 1, show) =>
    ({ type: 'range', id, label, min, max, step, value, show });
  const select = (id, label, options, value, show) =>
    ({ type: 'select', id, label, options, value: value || options[0][0], show });
  const uploadB = { type: 'file', id: 'fileB', label: 'Berkas citra B', show: (p) => p.bsrc === 'upload' };

  /* ------------------------------------------------------------- tab */
  const TABS = [
    {
      id: 'warna',
      label: 'Konversi Warna',
      controls: [
        select('tmode', 'Ambang biner', [['manual', 'Manual'], ['otsu', 'Otsu (otomatis)']]),
        range('t', 'Threshold T', 0, 255, 128, 1, (p) => p.tmode === 'manual')
      ],
      theory: 'Grayscale: Y = 0.299R + 0.587G + 0.114B.\nBiner: g = 255 jika Y > T, selain itu 0.\nHSV: V = max(R,G,B); S = (max - min) / max; H = sudut warna 0 sampai 360 derajat berdasarkan kanal terbesar.\nYCbCr (JPEG): Y = luminansi; Cb = 128 - 0.1687R - 0.3313G + 0.5B; Cr = 128 + 0.5R - 0.4187G - 0.0813B.\nPeta H, S, V, Cb, Cr ditampilkan sebagai keabuan 0 sampai 255.\nKlik citra asli untuk membaca nilai satu piksel.',
      render(a, p, out) {
        const g = grayOf(a);
        const t = p.tmode === 'otsu' ? IP.otsu(g) : p.t;
        const [h, s, v, y, cb, cr] = convertChannels(a);
        out.add(
          gpanel('Grayscale', g, a.w, a.h),
          gpanel(`Biner T=${t}`, binarize(g, t), a.w, a.h),
          gpanel('HSV Hue', h, a.w, a.h),
          gpanel('HSV Saturation', s, a.w, a.h),
          gpanel('HSV Value', v, a.w, a.h),
          gpanel('YCbCr Y', y, a.w, a.h),
          gpanel('YCbCr Cb', cb, a.w, a.h),
          gpanel('YCbCr Cr', cr, a.w, a.h)
        );
      }
    },
    {
      id: 'aritmetika',
      label: 'Aritmetika',
      controls: [
        select('bsrc', 'Citra B', B_OPTIONS, 'gradient'), uploadB,
        range('k', 'Skala pembagian k', 1, 255, 128)
      ],
      theory: 'Dihitung per piksel dan per kanal, hasil dipotong ke 0 sampai 255.\nPenjumlahan: C = A + B (cenderung makin terang).\nPengurangan: C = A - B (menonjolkan selisih, nilai negatif jadi 0).\nPerkalian: C = A × B / 255 (B putih mempertahankan A, B hitam menghapus).\nPembagian: C = k × A / max(B, 1).',
      render(a, p, out) {
        const b = imageB(p.bsrc, a);
        if (!b) return out.message('Unggah citra B dulu.');
        const r = arithmetic(a, b, p.k);
        out.add(panel('Citra A', a), panel('Citra B', b),
          panel('A + B', r.add), panel('A - B', r.sub), panel('A × B', r.mul), panel('A ÷ B', r.div));
      }
    },
    {
      id: 'logika',
      label: 'Logika',
      controls: [
        select('bsrc', 'Citra B', B_OPTIONS, 'circle'), uploadB,
        select('mode', 'Jenis operan', [['bin', 'Citra biner'], ['bit', 'Bitwise 8-bit']]),
        range('t', 'Threshold biner', 0, 255, 128, 1, (p) => p.mode === 'bin')
      ],
      theory: 'AND: bernilai 1 hanya jika A dan B bernilai 1 (irisan).\nOR: bernilai 1 jika salah satu bernilai 1 (gabungan).\nXOR: bernilai 1 jika A dan B berbeda.\nNOT: membalik nilai A.\nMode 8-bit menerapkan operasi yang sama pada tiap bit dari nilai 0 sampai 255.',
      render(a, p, out) {
        let b = imageB(p.bsrc, a);
        if (!b) return out.message('Unggah citra B dulu.');
        let x = a;
        if (p.mode === 'bin') {
          x = fromGray(binarize(grayOf(a), p.t), a.w, a.h);
          b = fromGray(binarize(grayOf(b), p.t), a.w, a.h);
        }
        const r = logic(x, b);
        out.add(panel('Operan A', x), panel('Operan B', b),
          panel('A AND B', r.and), panel('A OR B', r.or), panel('A XOR B', r.xor), panel('NOT A', r.not));
      }
    },
    {
      id: 'intensitas',
      label: 'Intensitas',
      controls: [
        range('beta', 'Brightness', -150, 150, 50),
        range('alpha', 'Contrast', 0.2, 3, 1.5, 0.1)
      ],
      theory: 'Brightness: g = f + β (menggeser histogram ke kanan atau kiri).\nContrast: g = α(f - 128) + 128 (α > 1 meregangkan, α < 1 merapatkan).\nImage negative: g = 255 - f.',
      render(a, p, out) {
        const br = brightness(a, p.beta), co = contrast(a, p.alpha), ne = negative(a);
        out.add(panel('Citra Asli', a), panel(`Brightness ${p.beta}`, br),
          panel(`Contrast ${p.alpha}`, co), panel('Image Negative', ne),
          grayChart('Histogram Asli', grayOf(a)), grayChart('Histogram Brightness', grayOf(br)),
          grayChart('Histogram Contrast', grayOf(co)), grayChart('Histogram Negative', grayOf(ne)));
      }
    },
    {
      id: 'ambang',
      label: 'Ambang',
      controls: [
        select('tmode', 'Global', [['manual', 'Manual'], ['otsu', 'Otsu (otomatis)']]),
        range('t', 'Threshold global T', 0, 255, 128, 1, (p) => p.tmode === 'manual'),
        range('blk', 'Ukuran blok adaptif', 3, 71, 31, 2),
        range('c', 'Konstanta C', -30, 60, 15)
      ],
      theory: 'Global: satu ambang T untuk seluruh citra. g = 255 jika f > T.\nAdaptive mean: ambang tiap piksel T(x,y) = rata-rata blok di sekitarnya - C. g = 255 jika f ≥ T(x,y).\nGlobal cocok untuk pencahayaan rata. Adaptive lebih tahan bayangan dan cahaya tidak merata.',
      render(a, p, out) {
        const g = grayOf(a);
        const t = p.tmode === 'otsu' ? IP.otsu(g) : p.t;
        const dark = IP.adaptive(g, a.w, a.h, p.blk, p.c, true);
        out.add(gpanel('Grayscale', g, a.w, a.h),
          gpanel(`Global T=${t}`, binarize(g, t), a.w, a.h),
          gpanel(`Adaptive ${p.blk}x${p.blk} C=${p.c}`, Uint8ClampedArray.from(dark, (v) => (v ? 0 : 255)), a.w, a.h),
          grayChart('Histogram Grayscale', g));
      }
    },
    {
      id: 'histogram',
      label: 'Analisis Histogram',
      controls: [],
      theory: 'Histogram: h(rk) = nk, jumlah piksel pada intensitas rk.\nHistogram RGB: dihitung terpisah untuk tiap kanal.\nHistogram normalisasi: p(rk) = nk / (M × N), peluang tiap intensitas. Jumlah seluruh p sama dengan 1.',
      render(a, p, out) {
        const g = grayOf(a);
        const hist = IP.hist(g);
        const prob = hist.map((v) => v / g.length);
        const channels = [0, 1, 2].map((c) => IP.hist(Uint8ClampedArray.from(g, (_, i) => a.d[i * 4 + c])));
        const colors = ['rgba(248,113,113,0.6)', 'rgba(52,211,153,0.5)', 'rgba(96,165,250,0.5)'];
        const mean = prob.reduce((s, v, i) => s + i * v, 0);
        const std = Math.sqrt(prob.reduce((s, v, i) => s + (i - mean) ** 2 * v, 0));
        out.add(panel('Citra Asli', a),
          grayChart('Histogram Grayscale', g),
          chart('Histogram RGB', channels.map((values, i) => ({ name: 'RGB'[i], values, color: colors[i] }))),
          chart('Histogram Normalisasi', [{ name: 'p(rk)', values: prob, color: 'rgba(251,191,36,0.85)' }], { normalized: true }));
        out.wide(table([
          ['Jumlah piksel', 'Rata-rata', 'Simpangan baku', 'Total p(rk)'],
          [g.length, mean.toFixed(2), std.toFixed(2), prob.reduce((s, v) => s + v, 0).toFixed(4)]
        ]));
      }
    },
    {
      id: 'stretch',
      label: 'Stretching & Matching',
      controls: [
        range('clip', 'Potong ujung stretching (%)', 0, 10, 2, 0.5),
        select('bsrc', 'Citra acuan matching', B_OPTIONS, 's2'), uploadB
      ],
      theory: 'Stretching: s = 255 × (r - rmin) / (rmax - rmin). Jika citra sudah punya piksel 0 dan 255, hasil tanpa pemotongan tidak berubah, karena itu tersedia pemotongan persentil.\nMatching (specification): hitung CDF sumber s = T(r) dan CDF acuan G(z), lalu petakan z = G⁻¹(T(r)) agar bentuk histogram sumber mengikuti acuan.',
      render(a, p, out) {
        const g = grayOf(a);
        const [lo, hi] = stretchLimits(g, p.clip);
        const st = hi > lo ? Uint8ClampedArray.from(g, (v) => Math.round((255 * (v - lo)) / (hi - lo))) : g;
        out.add(gpanel('Sumber Grayscale', g, a.w, a.h),
          gpanel('Hasil Stretching', st, a.w, a.h, { note: `rmin = ${lo}, rmax = ${hi}` }),
          grayChart('Histogram Sumber', g), grayChart('Histogram Stretching', st));
        const b = imageB(p.bsrc, a);
        if (!b) return out.message('Unggah citra acuan dulu.');
        const ref = grayOf(b);
        const m = matchHistogram(g, ref);
        out.add(gpanel('Citra Acuan', ref, a.w, a.h), gpanel('Hasil Matching', m, a.w, a.h),
          grayChart('Histogram Acuan', ref), grayChart('Histogram Matching', m));
      }
    },
    {
      id: 'geometri',
      label: 'Geometri',
      controls: [
        range('tx', 'Translasi X', -300, 300, 80),
        range('ty', 'Translasi Y', -300, 300, 40),
        range('deg', 'Rotasi (derajat)', -180, 180, 30),
        range('sx', 'Skala X', 0.25, 2, 0.5, 0.05),
        range('sy', 'Skala Y', 0.25, 2, 0.5, 0.05),
        select('flip', 'Flipping', [['h', 'Horizontal'], ['v', 'Vertikal'], ['both', 'Keduanya']]),
        select('interp', 'Interpolasi', [['bilinear', 'Bilinear'], ['nearest', 'Nearest neighbor']])
      ],
      theory: "Translasi: x' = x + tx, y' = y + ty.\nRotasi terhadap pusat: x' = cosθ(x - cx) - sinθ(y - cy) + cx, y' = sinθ(x - cx) + cosθ(y - cy) + cy. Sudut positif berarti searah jarum jam.\nScaling: x' = sx × x, y' = sy × y.\nFlipping horizontal: x' = W - 1 - x. Vertikal: y' = H - 1 - y.\nImplementasi memakai pemetaan balik (inverse mapping) supaya tidak ada piksel bolong.",
      render(a, p, out) {
        const bi = p.interp === 'bilinear';
        out.add(panel('Citra Asli', a),
          panel(`Translasi (${p.tx}, ${p.ty})`, translate(a, p.tx, p.ty)),
          panel(`Rotasi ${p.deg} derajat`, rotate(a, p.deg, bi)),
          panel(`Flipping ${p.flip === 'h' ? 'horizontal' : p.flip === 'v' ? 'vertikal' : 'keduanya'}`, flip(a, p.flip)),
          panel(`Scaling ${p.sx} x ${p.sy}`, scaleImage(a, p.sx, p.sy, bi), { wide: true, actualSize: true, note: 'Ditampilkan pada ukuran piksel sebenarnya.' }));
      }
    },
    {
      id: 'spasial',
      label: 'Penapisan Spasial',
      controls: [
        select('noise', 'Noise uji', [['gauss', 'Gaussian (σ = 20)'], ['sp', 'Salt and pepper (5%)'], ['none', 'Tanpa noise']]),
        select('lpf', 'Low-pass filter', [['gaussian', 'Gaussian'], ['mean', 'Mean'], ['box', 'Box']]),
        select('n', 'Ukuran kernel', [['3', '3 × 3'], ['5', '5 × 5'], ['7', '7 × 7']], '5'),
        range('sigma', 'Sigma Gaussian', 0.5, 3, 1.2, 0.1, (p) => p.lpf === 'gaussian'),
        select('hpk', 'Kernel high-pass', [['4', 'Laplacian 4 tetangga'], ['8', 'Laplacian 8 tetangga']]),
        range('k', 'Kekuatan sharpening k', 0, 2, 0.5, 0.1),
        select('hsrc', 'Sharpening diterapkan pada', [['clean', 'Citra asli'], ['lpf', 'Hasil low-pass']])
      ],
      theory: 'Konvolusi: g(x,y) = Σ Σ w(i,j) × f(x - i, y - j), tepi citra direplikasi.\nLow-pass meratakan perubahan cepat sehingga noise berkurang, tetapi tepi ikut kabur.\nGaussian: bobot terbesar di tengah, w ∝ exp(-(i² + j²) / 2σ²). Mean dan Box: semua bobot sama (1/n²). Box yang dinormalisasi identik dengan Mean.\nHigh-pass sharpening: g = f + k × (Laplacian * f). Komponen frekuensi tinggi ditambahkan kembali sehingga tepi lebih tegas, noise juga ikut menguat.\nMSE dan PSNR dibandingkan terhadap citra asli tanpa noise. PSNR lebih tinggi berarti lebih mirip.\nPada permukaan bertekstur (aspal kasar), PSNR hasil low-pass bisa turun karena tekstur asli ikut terhapus. Pada permukaan halus, PSNR naik.',
      render(a, p, out) {
        const n = +p.n;
        const kernel = p.lpf === 'gaussian' ? gaussianKernel(n, p.sigma) : boxKernel(n);
        const noisy = addNoise(a, p.noise);
        const f1 = convolve(noisy, kernel);
        const low = mapRGB(noisy, (_, i) => f1[i]);
        const src = p.hsrc === 'lpf' ? low : a;
        const lap = p.hpk === '8' ? LAPLACE8 : LAPLACE4;
        const hp = convolve(src, lap);
        const high = mapRGB(src, (_, i) => hp[i] + 128);
        const sharp = mapRGB(src, (v, i) => v + p.k * hp[i]);
        const name = { gaussian: 'Gaussian', mean: 'Mean', box: 'Box' }[p.lpf];
        out.add(panel('Citra Asli', a),
          panel(p.noise === 'none' ? 'Masukan low-pass' : 'Citra Bernoise', noisy),
          panel(`Low-pass ${name} ${n}x${n}`, low),
          panel('Masukan sharpening', src),
          panel('Komponen High-pass', high, { note: 'Abu-abu 128 berarti respons nol.' }),
          panel(`Hasil Sharpening k=${p.k}`, sharp));
        const fmt = (v) => (Number.isFinite(v) ? v.toFixed(2) : '∞');
        const rows = [['Citra', 'MSE', 'PSNR (dB)', 'Varians Laplacian']];
        [['Masukan low-pass', noisy], ['Hasil low-pass', low], ['Hasil sharpening', sharp]].forEach(([label, img]) => {
          const m = psnr(a, img);
          rows.push([label, fmt(m.mse), fmt(m.psnr), sharpness(img).toFixed(1)]);
        });
        const pre = el('pre', 'lab-kernel', `${kernelText(`Kernel low-pass ${name}`, kernel)}\n\n${kernelText('Kernel high-pass', lap)}`);
        out.wide(table(rows));
        out.wide(pre);
      }
    },
    {
      id: 'kompresi',
      label: 'Pemampatan (Bonus)',
      controls: [
        select('src', 'Data yang dimampatkan', [['gray', 'Grayscale 8-bit'], ['bin', 'Biner (Otsu)']]),
        range('q', 'Kualitas DCT (lossy)', 1, 95, 50)
      ],
      theory: 'RLE dan Huffman bersifat lossless: hasil dekompresi sama persis dengan aslinya.\nDCT + Quantization bersifat lossy: citra dipecah jadi blok 8×8, diubah ke domain frekuensi, koefisien dibagi tabel kuantisasi JPEG lalu dibulatkan (di sini informasi hilang), diurutkan zigzag, dan diberi kode Huffman.\nRLE: deretan piksel bernilai sama disimpan sebagai pasangan (jumlah, nilai), 2 byte per deretan. Efektif untuk area seragam, bisa membesar pada foto bertekstur.\nHuffman: intensitas yang sering muncul diberi kode bit lebih pendek. Batas bawah panjang kode rata-rata adalah entropi H = -Σ p log2 p.\nRasio = ukuran asli / ukuran hasil. Ukuran Huffman dan DCT sudah termasuk tabel kode 256 byte.',
      render(a, p, out) {
        const g = grayOf(a);
        const data = p.src === 'bin' ? binarize(g, IP.otsu(g)) : g;
        const n = data.length;
        let t = performance.now();
        const rle = rleEncode(data);
        const rleBack = rleDecode(rle, n);
        const tr = performance.now() - t;
        t = performance.now();
        const huf = huffmanEncode(data);
        const hufBack = huffmanDecode(huf, n);
        const th = performance.now() - t;
        const hufSize = huf.bytes.length + 256;
        t = performance.now();
        const coded = huffmanEncode(dctEncode(data, a.w, a.h, p.q));
        const dctBack = dctDecode(huffmanDecode(coded, coded.freq.reduce((s, v) => s + v, 0)), a.w, a.h, p.q);
        const td = performance.now() - t;
        const dctSize = coded.bytes.length + 256;
        const quality = psnr(fromGray(data, a.w, a.h), fromGray(dctBack, a.w, a.h)).psnr;
        const row = (name, size, back, ms) => [name, n, size, `${(n / size).toFixed(2)} : 1`,
          `${((1 - size / n) * 100).toFixed(1)}%`,
          same(data, back) ? 'Identik' : `Lossy, PSNR ${quality.toFixed(2)} dB`, `${ms.toFixed(0)} ms`];
        out.add(gpanel('Data Asli', data, a.w, a.h), gpanel('Dekompresi RLE', rleBack, a.w, a.h), gpanel('Dekompresi Huffman', hufBack, a.w, a.h),
          gpanel(`DCT kualitas ${p.q}`, dctBack, a.w, a.h));
        out.wide(table([
          ['Metode', 'Asli (byte)', 'Hasil (byte)', 'Rasio', 'Penghematan', 'Verifikasi', 'Waktu'],
          row('Run-Length Encoding', rle.length, rleBack, tr),
          row('Huffman Coding', hufSize, hufBack, th),
          row('DCT + Quantization', dctSize, dctBack, td)
        ]));
        const entropy = huf.freq.reduce((s, f) => (f ? s - (f / n) * Math.log2(f / n) : s), 0);
        out.wide(el('p', 'lab-note', `Entropi ${entropy.toFixed(3)} bit/piksel, rata-rata kode Huffman ${(huf.bits / n).toFixed(3)} bit/piksel.`));
        const top = huf.freq.map((f, s) => [s, f]).filter(([, f]) => f).sort((x, y) => y[1] - x[1]).slice(0, 8);
        out.wide(table([['Intensitas', 'Frekuensi', 'Kode Huffman'], ...top.map(([s, f]) => [s, f, huf.codes[s]])]));
      }
    }
  ];

  /* ----------------------------------------------------------- kerangka */
  const sourceBar = el('div', 'lab-source');
  const sourceLabel = el('span', 'lab-source-label', 'Citra A: mengikuti Studio');
  const fileA = el('input');
  fileA.type = 'file';
  fileA.accept = 'image/png,image/jpeg';
  fileA.hidden = true;
  fileA.id = 'labFileA';
  const pickA = el('button', 'btn-outline btn-sm', 'Unggah citra untuk Lab');
  pickA.type = 'button';
  const backA = el('button', 'btn-outline btn-sm', 'Pakai citra Studio');
  backA.type = 'button';
  backA.hidden = true;
  sourceBar.append(sourceLabel, pickA, backA, fileA);

  const tabBar = el('div', 'lab-tabs');
  tabBar.setAttribute('role', 'tablist');
  const controlBox = el('div', 'lab-controls');
  const theoryBox = el('details', 'lab-theory');
  theoryBox.open = true;
  const theoryText = el('p');
  theoryBox.append(el('summary', '', 'Teori dan rumus'), theoryText);
  const inspect = el('p', 'lab-inspect');
  const grid = el('div', 'lab-grid');
  root.append(sourceBar, tabBar, controlBox, theoryBox, inspect, grid);

  let current = TABS[0];
  let timer = 0;

  const values = (tab) => {
    if (!tab.values) {
      tab.values = {};
      tab.controls.forEach((c) => { tab.values[c.id] = c.value; });
    }
    return tab.values;
  };

  const out = {
    add: (...nodes) => grid.append(...nodes),
    wide: (node) => {
      const box = el('div', 'lab-wide');
      box.append(node);
      grid.append(box);
    },
    message: (text) => out.wide(el('p', 'lab-message', text))
  };

  const render = () => {
    grid.textContent = '';
    if (!sourceA) return out.message('Menunggu citra...');
    current.render(sourceA, values(current), out);
    if (current.id === 'warna') {
      const orig = panel('Citra Asli (klik)', sourceA);
      grid.prepend(orig);
      const canvas = orig.querySelector('canvas');
      canvas.style.cursor = 'crosshair';
      canvas.addEventListener('click', (e) => {
        const rect = canvas.getBoundingClientRect();
        const x = Math.min(sourceA.w - 1, Math.floor(((e.clientX - rect.left) / rect.width) * sourceA.w));
        const y = Math.min(sourceA.h - 1, Math.floor(((e.clientY - rect.top) / rect.height) * sourceA.h));
        const i = (y * sourceA.w + x) * 4;
        const [r, g, b] = sourceA.d.slice(i, i + 3);
        const [h, s, v] = rgb2hsv(r, g, b);
        const [yy, cb, cr] = rgb2ycbcr(r, g, b);
        inspect.textContent = `Piksel (${x}, ${y})  RGB ${r}, ${g}, ${b}  |  Gray ${Math.round(yy)}  |  HSV ${h.toFixed(0)}°, ${(s * 100).toFixed(0)}%, ${(v * 100).toFixed(0)}%  |  YCbCr ${Math.round(yy)}, ${Math.round(cb)}, ${Math.round(cr)}`;
      });
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(render, 90);
  };

  const buildControls = () => {
    controlBox.textContent = '';
    const p = values(current);
    const items = [];
    const refresh = () => items.forEach(([c, field]) => { field.hidden = Boolean(c.show) && !c.show(p); });
    current.controls.forEach((c) => {
      const field = el('label', 'lab-field');
      const name = el('span', '', c.label);
      let input;
      if (c.type === 'select') {
        input = el('select');
        c.options.forEach(([v, text]) => {
          const o = el('option', '', text);
          o.value = v;
          input.append(o);
        });
        input.value = p[c.id];
        field.append(name, input);
      } else if (c.type === 'range') {
        input = el('input');
        input.type = 'range';
        input.min = c.min;
        input.max = c.max;
        input.step = c.step;
        input.value = p[c.id];
        const val = el('em', '', String(p[c.id]));
        name.append(val);
        input.addEventListener('input', () => { val.textContent = input.value; });
        field.append(name, input);
      } else {
        input = el('input');
        input.type = 'file';
        input.accept = 'image/png,image/jpeg';
        field.append(name, input);
      }
      input.dataset.id = c.id;
      input.addEventListener(c.type === 'range' ? 'input' : 'change', async () => {
        if (c.type === 'file') {
          const img = await readFile(input.files[0]);
          if (img) uploads.b = img;
        } else {
          p[c.id] = c.type === 'range' ? +input.value : input.value;
        }
        refresh();
        schedule();
      });
      items.push([c, field]);
      controlBox.append(field);
    });
    refresh();
  };

  const openTab = (tab) => {
    current = tab;
    [...tabBar.children].forEach((b) => {
      const active = b.dataset.tab === tab.id;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    theoryText.textContent = tab.theory;
    inspect.textContent = '';
    buildControls();
    render();
  };

  TABS.forEach((tab) => {
    const b = el('button', 'lab-tab', tab.label);
    b.type = 'button';
    b.dataset.tab = tab.id;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => openTab(tab));
    tabBar.append(b);
  });

  function readFile(file) {
    return new Promise((resolve) => {
      if (!file) return resolve(null);
      const fail = () => {
        window.alert('Berkas tidak bisa dibaca. Pakai gambar PNG atau JPG.');
        resolve(null);
      };
      const reader = new FileReader();
      reader.onload = () => loadImage(reader.result).then(resolve, fail);
      reader.onerror = fail;
      reader.readAsDataURL(file);
    });
  }

  const takeStudio = () => {
    const c = document.getElementById('orig');
    const portal = document.getElementById('studioPortal');
    if (!useStudio || !c || !portal || portal.dataset.state !== 'success') return;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    sourceA = { w: c.width, h: c.height, d };
    render();
  };

  pickA.addEventListener('click', () => fileA.click());
  fileA.addEventListener('change', async () => {
    const file = fileA.files[0];
    const img = await readFile(file);
    fileA.value = '';
    if (!img) return;
    useStudio = false;
    sourceA = toImage(img);
    sourceLabel.textContent = `Citra A: ${file.name}`;
    backA.hidden = false;
    render();
  });
  backA.addEventListener('click', () => {
    useStudio = true;
    backA.hidden = true;
    sourceLabel.textContent = 'Citra A: mengikuti Studio';
    takeStudio();
  });

  const portal = document.getElementById('studioPortal');
  if (portal) new MutationObserver(takeStudio).observe(portal, { attributes: true, attributeFilter: ['data-state'] });

  openTab(TABS[0]);

  const samples = window.SAMPLE_PRESETS || [];
  Promise.all(samples.map((s) => loadImage(s.dataUrl))).then((imgs) => {
    presets.push(...imgs);
    if (!sourceA && imgs[1]) sourceA = toImage(imgs[1]);
    takeStudio();
    render();
  });
})();
