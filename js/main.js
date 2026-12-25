/**
 * main.js
 * Pengendali Intro 3-Babak Disjoint Berbasis Gulir, Koreografi Seksi Sinkron,
 * Pipeline 6-Tahap Live, serta Portal Studio 3-Kolom dengan File Mengambang.
 */

const $ = (id) => document.getElementById(id);

const EDGE_KERNELS = {
  sobel: {
    x: [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]],
    y: [[-1, -2, -1], [0, 0, 0], [1, 2, 1]]
  },
  prewitt: {
    x: [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]],
    y: [[-1, -1, -1], [0, 0, 0], [1, 1, 1]]
  }
};

const VIEW_LABELS = {
  overlay: 'Overlay Merah',
  mask: 'Mask Biner',
  edge: 'Peta Tepi',
  enh: 'Citra Diperbaiki'
};

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const RING_CIRCUMFERENCE = 2 * Math.PI * 104; // 653.451 (viewBox 220x220, r=104)
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoothRange = (p, a, b) => clamp01((p - a) / (b - a));

/* ==========================================================================
   TOAST KONFIRMASI AKSI
   ========================================================================== */
const actionToast = $('actionToast');
const actionToastText = $('actionToastText');
let toastTimer = null;

function showToast(message) {
  if (!actionToast || !actionToastText) return;
  actionToastText.textContent = message;
  actionToast.hidden = false;
  void actionToast.offsetWidth;
  actionToast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    actionToast.classList.remove('is-visible');
    setTimeout(() => {
      if (!actionToast.classList.contains('is-visible')) {
        actionToast.hidden = true;
      }
    }, 240);
  }, 2600);
}

/* ==========================================================================
   1. DISJOINT 3-ACT SCROLL-DRIVEN INTRO EXPERIENCE
   ========================================================================== */
const introScreen = $('introScreen');
const introBgImg = $('introBgImg');
const introAct1 = $('introAct1');
const introAct2 = $('introAct2');
const introAct3 = $('introAct3');
const introScanCanvas = $('introScanCanvas');
const introScanCtx = introScanCanvas ? introScanCanvas.getContext('2d') : null;
const introScanBeam = $('introScanBeam');
const introRailFill = $('introRailFill');
const introActCounter = $('introActCounter');
const introScrollCue = $('introScrollCue');
const railDots = Array.from(document.querySelectorAll('.rail-dot'));

const siteShell = $('siteShell');
const enterBtn = $('enterBtn');
const enterBtnFinal = $('enterBtnFinal');
const skipIntroBtn = $('skipIntroBtn');
const replayIntroBtn = $('replayIntroBtn');

let introActive = true;
let introScanCache = null;
let introTargetP = 0;
let introDisplayP = 0;
let introRafId = 0;

function computeCrackPipeline(rgba, w, h, params) {
  const {
    enhMode = 'stretch',
    gammaVal = 1.0,
    fltMode = 'g5',
    opMode = 'sobel',
    thrMode = 'adaptive',
    manVal = 60,
    blk = 31,
    cc = 26,
    clkSize = 5,
    opkSize = 3,
    minSize = 120
  } = params;

  const gray = IP.gray(rgba, w, h);

  let enhanced = gray;
  if (enhMode === 'stretch') enhanced = IP.stretch(gray);
  else if (enhMode === 'eq') enhanced = IP.equalize(gray);
  else if (enhMode === 'gamma') enhanced = IP.gamma(gray, gammaVal);

  let smoothed = enhanced;
  if (fltMode === 'g3') smoothed = IP.conv(enhanced, w, h, IP.G3, 16);
  else if (fltMode === 'g5') smoothed = IP.conv(enhanced, w, h, IP.G5, 256);
  else if (fltMode === 'mean3') smoothed = IP.conv(enhanced, w, h, IP.M3, 9);
  else if (fltMode === 'm3') smoothed = IP.median(enhanced, w, h);

  const kernel = EDGE_KERNELS[opMode] || null;
  let edgeMap;
  if (opMode === 'laplacian') edgeMap = IP.laplacian(smoothed, w, h);
  else if (opMode === 'canny') edgeMap = IP.canny(smoothed, w, h);
  else edgeMap = IP.edge(smoothed, w, h, EDGE_KERNELS[opMode]);

  const otsuT = IP.otsu(smoothed);
  let rawBinary;
  let threshSummary;
  if (thrMode === 'otsu') {
    const t = IP.otsu(edgeMap);
    rawBinary = IP.threshold(edgeMap, t);
    threshSummary = `Otsu (${t})`;
  } else if (thrMode === 'manual') {
    rawBinary = IP.threshold(edgeMap, manVal);
    threshSummary = `Manual (${manVal})`;
  } else if (thrMode === 'adaptive-edge') {
    rawBinary = IP.adaptive(edgeMap, w, h, blk, cc, false);
    threshSummary = `Adaptif Tepi (${blk}×${blk}, C=${cc})`;
  } else {
    rawBinary = IP.adaptive(smoothed, w, h, blk, cc, true);
    threshSummary = `Adaptif Gelap (${blk}×${blk}, C=${cc})`;
  }

  let binaryMask = IP.close(rawBinary, w, h, clkSize);
  binaryMask = IP.open(binaryMask, w, h, opkSize);

  const useEdgeValidation = thrMode === 'adaptive';
  const minEdgeMean = opMode === 'canny' ? 6 : 16;
  const labeled = IP.label(
    binaryMask,
    w,
    h,
    minSize,
    useEdgeValidation ? edgeMap : null,
    minEdgeMean
  );

  return {
    gray,
    enhanced,
    smoothed,
    edgeMap,
    rawBinary,
    binaryMask,
    kernel,
    threshSummary,
    labeled,
    otsuT
  };
}

function getCurrentPipelineParams() {
  return {
    enhMode: $('enh').value,
    gammaVal: +$('gamma').value,
    fltMode: $('flt').value,
    opMode: $('op').value,
    thrMode: $('thr').value,
    manVal: +$('man').value,
    blk: +$('blk').value,
    cc: +$('cc').value,
    clkSize: +$('clk').value,
    opkSize: +$('opk').value,
    minSize: +$('minsz').value
  };
}

function buildIntroScanCache() {
  if (!introScanCtx || !window.SAMPLE_PRESETS || !window.SAMPLE_PRESETS[1]) return;

  const img = new Image();
  img.onload = () => {
    const w = 640;
    const h = Math.round((img.height / img.width) * w);
    introScanCanvas.width = w;
    introScanCanvas.height = h;
    const scanFrame = introScanCanvas.closest('.intro-scan-frame');
    if (scanFrame && h > 0) {
      scanFrame.style.setProperty('--scan-ratio', (w / h).toFixed(6));
    }

    introScanCtx.drawImage(img, 0, 0, w, h);
    const origData = introScanCtx.getImageData(0, 0, w, h);
    const rgba = origData.data;

    const { labeled } = computeCrackPipeline(rgba, w, h, {
      enhMode: 'stretch',
      fltMode: 'g5',
      opMode: 'sobel',
      thrMode: 'adaptive',
      blk: 31,
      cc: 26,
      clkSize: 5,
      opkSize: 3,
      minSize: 120
    });

    const procRgba = new Uint8ClampedArray(rgba.length);
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      if (labeled.mask[i]) {
        procRgba[idx] = rgba[idx] * 0.24 + 235 * 0.76;
        procRgba[idx + 1] = rgba[idx + 1] * 0.24 + 86 * 0.76;
        procRgba[idx + 2] = rgba[idx + 2] * 0.24 + 70 * 0.76;
      } else {
        procRgba[idx] = rgba[idx] * 0.84;
        procRgba[idx + 1] = rgba[idx + 1] * 0.85;
        procRgba[idx + 2] = rgba[idx + 2] * 0.88;
      }
      procRgba[idx + 3] = 255;
    }

    introScanCache = { w, h, origRgba: rgba, procRgba };
    drawIntroScanSplit(0.08);
  };
  img.src = window.SAMPLE_PRESETS[1].dataUrl;
}

function drawIntroScanSplit(splitRatio) {
  if (!introScanCache || !introScanCtx) return;
  const { w, h, origRgba, procRgba } = introScanCache;
  const splitX = Math.round(clamp01(splitRatio) * w);
  const frame = introScanCtx.createImageData(w, h);
  const dst = frame.data;

  for (let y = 0; y < h; y++) {
    const rowStart = y * w;
    for (let x = 0; x < w; x++) {
      const idx = (rowStart + x) * 4;
      const src = x < splitX ? procRgba : origRgba;
      dst[idx] = src[idx];
      dst[idx + 1] = src[idx + 1];
      dst[idx + 2] = src[idx + 2];
      dst[idx + 3] = 255;
    }
  }
  introScanCtx.putImageData(frame, 0, 0);

  if (introScanBeam) {
    const exactRatio = splitX / w;
    introScanBeam.style.left = `${(exactRatio * 100).toFixed(4)}%`;
    introScanBeam.classList.toggle('tag-left', exactRatio > 0.72);
  }
}

function applyActState(el, opacity, translateY, scale) {
  const visible = opacity > 0.01;
  el.style.opacity = visible ? opacity.toFixed(3) : '0';
  el.style.visibility = visible ? 'visible' : 'hidden';
  el.style.pointerEvents = opacity > 0.35 ? 'auto' : 'none';
  el.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
  el.setAttribute('aria-hidden', String(!visible));
}

function applyIntroProgress(p) {
  if (!introActive || !introScreen) return;

  if (introRailFill) {
    introRailFill.style.height = `${(12 + p * 88).toFixed(1)}%`;
  }

  const activeAct = p < 0.27 ? 0 : p < 0.74 ? 1 : 2;
  railDots.forEach((dot, idx) => dot.classList.toggle('active', idx === activeAct));
  if (introActCounter) {
    introActCounter.textContent = `0${activeAct + 1} / 03`;
  }

  if (introScrollCue) {
    introScrollCue.style.opacity = String(1 - smoothRange(p, 0.70, 0.84));
  }

  if (prefersReducedMotion) return;

  // Parallax lembut latar belakang beton
  if (introBgImg) {
    const scale = 1.04 + p * 0.08;
    const shiftY = -p * 30;
    introBgImg.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    introBgImg.style.opacity = (0.72 - p * 0.16).toFixed(2);
  }

  // BABAK 1: 0.00 -> 0.25 (tahan 0..0.11, keluar 0.11..0.25; mati total >= 0.25)
  if (p < 0.25) {
    const out1 = smoothRange(p, 0.11, 0.25);
    applyActState(introAct1, 1 - out1, out1 * -44, 1 - out1 * 0.03);
  } else {
    applyActState(introAct1, 0, -44, 0.97);
  }

  // DEADBAND 1: 0.25 -> 0.29 (0 overlap!)

  // BABAK 2: 0.29 -> 0.72 (masuk 0.29..0.37, sapuan 0.37..0.61, tahan 0.61..0.65, keluar 0.65..0.72)
  if (p > 0.29 && p < 0.72) {
    const in2 = smoothRange(p, 0.29, 0.37);
    const out2 = smoothRange(p, 0.65, 0.72);
    const op2 = Math.min(in2, 1 - out2);
    const y2 = (1 - in2) * 36 - out2 * 36;
    const sc2 = 0.95 + in2 * 0.05 - out2 * 0.04;
    applyActState(introAct2, op2, y2, sc2);

    const scanT = smoothRange(p, 0.37, 0.61);
    drawIntroScanSplit(0.08 + scanT * 0.86);
  } else {
    applyActState(introAct2, 0, p <= 0.29 ? 36 : -36, 0.95);
  }

  // DEADBAND 2: 0.72 -> 0.76 (0 overlap!)

  // BABAK 3: 0.76 -> 1.00 (masuk 0.76..0.88, tahan stabil 0.88..1.00)
  if (p > 0.76) {
    const in3 = smoothRange(p, 0.76, 0.88);
    applyActState(introAct3, in3, (1 - in3) * 32, 0.97 + in3 * 0.03);
  } else {
    applyActState(introAct3, 0, 32, 0.97);
  }
}

function stepIntroScroll() {
  introRafId = 0;
  if (!introActive || !introScreen) return;
  const maxScroll = Math.max(1, introScreen.scrollHeight - introScreen.clientHeight);
  introTargetP = clamp01(introScreen.scrollTop / maxScroll);
  const diff = introTargetP - introDisplayP;
  if (Math.abs(diff) < 0.0006 || prefersReducedMotion) {
    introDisplayP = introTargetP;
  } else {
    introDisplayP += diff * 0.16;
    introRafId = requestAnimationFrame(stepIntroScroll);
  }
  applyIntroProgress(introDisplayP);
}

function updateIntroScroll(immediate = false) {
  if (!introActive || !introScreen) return;
  const maxScroll = Math.max(1, introScreen.scrollHeight - introScreen.clientHeight);
  introTargetP = clamp01(introScreen.scrollTop / maxScroll);
  if (immediate || prefersReducedMotion) {
    if (introRafId) {
      cancelAnimationFrame(introRafId);
      introRafId = 0;
    }
    introDisplayP = introTargetP;
    applyIntroProgress(introDisplayP);
    return;
  }
  if (!introRafId) {
    introRafId = requestAnimationFrame(stepIntroScroll);
  }
}

if (introScreen) {
  introScreen.addEventListener('scroll', () => {
    updateIntroScroll(false);
  }, { passive: true });
}

railDots.forEach((dot) => {
  dot.addEventListener('click', () => {
    if (!introScreen) return;
    const act = Number(dot.dataset.introAct);
    const maxScroll = Math.max(0, introScreen.scrollHeight - introScreen.clientHeight);
    const targets = [0, 0.50, 0.92];
    introScreen.scrollTo({
      top: maxScroll * (targets[act] || 0),
      behavior: prefersReducedMotion ? 'auto' : 'smooth'
    });
  });
});

function enterSite() {
  if (!introActive) return;
  introActive = false;
  introScreen.classList.add('is-leaving');
  document.documentElement.classList.remove('intro-locked');
  document.body.classList.remove('intro-locked');
  siteShell.classList.add('is-entered');
  siteShell.setAttribute('aria-hidden', 'false');
  window.scrollTo({ top: 0, behavior: 'auto' });

  setTimeout(() => {
    positionNavIndicator();
    positionSegIndicator();
    updateOnScroll();
  }, 60);

  setTimeout(() => {
    if (!introActive) {
      introScreen.style.display = 'none';
    }
  }, 760);
}

function replayIntro(e) {
  introActive = true;
  clearTimeout(toastTimer);
  if (actionToast) {
    actionToast.classList.remove('is-visible');
    actionToast.hidden = true;
  }
  introScreen.style.display = 'block';
  introScreen.scrollTop = 0;
  void introScreen.offsetWidth;
  introScreen.classList.remove('is-leaving');
  document.documentElement.classList.add('intro-locked');
  document.body.classList.add('intro-locked');
  siteShell.classList.remove('is-entered');
  siteShell.setAttribute('aria-hidden', 'true');
  window.scrollTo({ top: 0, behavior: 'auto' });
  updateIntroScroll(true);
  if (!e || e.detail === 0) {
    enterBtn.focus();
  }
}

[enterBtn, enterBtnFinal, skipIntroBtn].forEach((btn) => {
  if (btn) btn.addEventListener('click', enterSite);
});

if (replayIntroBtn) {
  replayIntroBtn.addEventListener('click', replayIntro);
}

document.addEventListener('keydown', (e) => {
  if (introActive && e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
    e.preventDefault();
    enterSite();
  }
});

/* ==========================================================================
   2. NAVIGATION INDICATOR & SYNCHRONIZED SCROLL CHOREOGRAPHY
   ========================================================================== */
const navToggle = $('navToggle');
const mobileDrawer = $('mobileDrawer');
const scrollProgress = $('scrollProgress');
const heroParallaxImg = $('heroParallaxImg');
const heroContent = $('heroContent');
const heroTelemetry = $('heroTelemetry');
const parallaxFrames = Array.from(document.querySelectorAll('[data-parallax]'));
const navLinksContainer = $('navLinks');
const navIndicator = $('navIndicator');
const navLinks = Array.from(document.querySelectorAll('.nav-links a'));
const trackedSections = ['hero', 'story', 'pipeline', 'specimens', 'studio', 'lab']
  .map((id) => $(id))
  .filter(Boolean);

let currentSectionId = 'hero';
let hoveredNavLink = null;

function positionNavIndicator(targetLink) {
  if (!navIndicator || !navLinksContainer) return;
  const link = targetLink || navLinks.find((a) => a.classList.contains('is-current')) || navLinks[0];
  if (!link || link.offsetWidth === 0) {
    navIndicator.style.opacity = '0';
    return;
  }
  const containerRect = navLinksContainer.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  navIndicator.style.opacity = '1';
  navIndicator.style.width = `${linkRect.width.toFixed(1)}px`;
  navIndicator.style.transform = `translateX(${(linkRect.left - containerRect.left).toFixed(1)}px)`;
}

navLinks.forEach((link) => {
  link.addEventListener('mouseenter', () => {
    hoveredNavLink = link;
    positionNavIndicator(link);
  });
});

if (navLinksContainer) {
  navLinksContainer.addEventListener('mouseleave', () => {
    hoveredNavLink = null;
    positionNavIndicator();
  });
}

if (navToggle && mobileDrawer) {
  navToggle.addEventListener('click', () => {
    const isOpen = !mobileDrawer.hidden;
    mobileDrawer.hidden = isOpen;
    navToggle.setAttribute('aria-expanded', String(!isOpen));
  });

  mobileDrawer.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      mobileDrawer.hidden = true;
      navToggle.setAttribute('aria-expanded', 'false');
    });
  });
}

let scrollTicking = false;
function updateOnScroll() {
  scrollTicking = false;
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const ratio = clamp01(scrollTop / maxScroll);

  if (scrollProgress) {
    scrollProgress.style.width = `${(ratio * 100).toFixed(2)}%`;
  }

  const probeY = scrollTop + window.innerHeight * 0.35;
  let nextId = 'hero';
  for (const sec of trackedSections) {
    if (sec.offsetTop <= probeY) {
      nextId = sec.id;
    }
  }
  if (nextId !== currentSectionId) {
    currentSectionId = nextId;
    navLinks.forEach((a) => {
      a.classList.toggle('is-current', a.getAttribute('href') === `#${currentSectionId}`);
    });
    if (!hoveredNavLink) {
      positionNavIndicator();
    }
  }

  if (prefersReducedMotion) return;

  // Parallax hero + handoff exit lembut menuju Seksi Tentang
  const vh = Math.max(1, window.innerHeight);
  if (heroParallaxImg) {
    if (window.innerWidth > 680 && scrollTop < vh * 1.3) {
      const shift = scrollTop * 0.16;
      heroParallaxImg.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0) scale(1.06)`;
    } else if (window.innerWidth <= 680) {
      heroParallaxImg.style.transform = '';
    }
  }

  if (heroContent && heroTelemetry && siteShell.classList.contains('is-entered')) {
    const exitT = smoothRange(scrollTop, vh * 0.15, vh * 0.85);
    if (window.innerWidth > 680) {
      heroContent.style.opacity = String(1 - exitT * 0.72);
      heroContent.style.transform = `translate3d(0, ${(-exitT * 28).toFixed(1)}px, 0)`;
      heroTelemetry.style.opacity = String(1 - exitT * 0.8);
    } else {
      heroContent.style.opacity = '';
      heroContent.style.transform = '';
      heroTelemetry.style.opacity = '';
    }
  }

  if (window.innerWidth > 980) {
    const viewMid = vh * 0.5;
    parallaxFrames.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.bottom < -120 || rect.top > vh + 120) return;
      const strength = Number(el.dataset.parallax) || 0;
      const centerOffset = (rect.top + rect.height * 0.5 - viewMid) / vh;
      el.style.transform = `translate3d(0, ${(centerOffset * strength).toFixed(1)}px, 0)`;
    });
  } else {
    parallaxFrames.forEach((el) => {
      el.style.transform = '';
    });
  }
}

window.addEventListener('scroll', () => {
  if (!scrollTicking) {
    scrollTicking = true;
    requestAnimationFrame(updateOnScroll);
  }
}, { passive: true });

window.addEventListener('resize', () => {
  positionNavIndicator();
  positionSegIndicator();
});

// Reveal hanya aktif saat seksi benar-benar masuk area pandang utama (cegah kemunculan prematur)
const revealEls = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window && !prefersReducedMotion) {
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.18, rootMargin: '0px 0px -18% 0px' }
  );
  revealEls.forEach((el) => revealObserver.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add('is-visible'));
}

/* ==========================================================================
   3. STICKY 6-STAGE PIPELINE STORYTELLING ENGINE (#storyCanvas)
   ========================================================================== */
const storyCanvas = $('storyCanvas');
const storyCtx = storyCanvas ? storyCanvas.getContext('2d') : null;
const storySteps = Array.from(document.querySelectorAll('.story-step'));
const storyPills = Array.from(document.querySelectorAll('#storyStagePills .stage-pill'));

const STORY_STAGE_META = [
  { name: 'Grayscale Luminance', formula: 'Y = round(0.299·R + 0.587·G + 0.114·B)' },
  { name: 'Contrast Stretching (Min-Max)', formula: 's = round(255 × (r − rmin) / (rmax − rmin))' },
  { name: 'Penyaringan Spasial Gaussian 5×5', formula: 'O(x,y) = round((1/256) · Σ Σ G5(j,i) · I(x+i, y+j))' },
  { name: 'Pelacakan Tepi (Sobel / Canny)', formula: 'G = √(Gx² + Gy²) → validasi tepi kontur retak' },
  { name: 'Segmentasi Adaptif Celah Gelap', formula: 'I(x,y) < μ_31×31(x,y) − 26  (Integral Image)' },
  { name: 'Morfologi & Pelabelan Objek', formula: 'Closing(5×5) → Opening(3×3) → BFS ≥ 120 px' }
];

let storyBuffers = null;
let activeStoryStep = 0;

function initStoryPipeline() {
  if (!storyCtx || !window.SAMPLE_PRESETS || !window.SAMPLE_PRESETS[1]) return;

  const img = new Image();
  img.onload = () => {
    const w = 640;
    const h = Math.round((img.height / img.width) * w);
    storyCanvas.width = w;
    storyCanvas.height = h;

    storyCtx.drawImage(img, 0, 0, w, h);
    const rgba = storyCtx.getImageData(0, 0, w, h).data;

    const { gray, enhanced, smoothed, edgeMap, otsuT, rawBinary, labeled } = computeCrackPipeline(rgba, w, h, {
      enhMode: 'stretch',
      fltMode: 'g5',
      opMode: 'sobel',
      thrMode: 'adaptive',
      blk: 31,
      cc: 26,
      clkSize: 5,
      opkSize: 3,
      minSize: 120
    });

    storyBuffers = {
      w,
      h,
      rgba,
      gray,
      equalized: enhanced,
      smoothed,
      edgeMap,
      otsuT,
      binary: rawBinary,
      finalMask: labeled.mask,
      crackCount: labeled.count
    };

    const otsuCode = $('storyOtsuCode');
    if (otsuCode) {
      otsuCode.textContent = `IP.adaptive(smoothed, w, h, 31, 26, true)  (Otsu ref: ${otsuT})`;
    }

    renderStoryStage(activeStoryStep);
  };
  img.src = window.SAMPLE_PRESETS[1].dataUrl;
}

function renderStoryStage(stepIndex) {
  activeStoryStep = stepIndex;
  const meta = STORY_STAGE_META[stepIndex];

  if ($('storyStepBadge')) $('storyStepBadge').textContent = `TAHAP 0${stepIndex + 1} / 06`;
  if ($('storyStageName')) $('storyStageName').textContent = meta.name;
  if ($('storyFormula')) {
    if (stepIndex === 4 && storyBuffers) {
      $('storyFormula').textContent = `${meta.formula}  |  Otsu ref = ${storyBuffers.otsuT}`;
    } else if (stepIndex === 5 && storyBuffers) {
      $('storyFormula').textContent = `${meta.formula}  |  ${storyBuffers.crackCount} komponen`;
    } else {
      $('storyFormula').textContent = meta.formula;
    }
  }

  storySteps.forEach((el, idx) => el.classList.toggle('is-active', idx === stepIndex));
  storyPills.forEach((btn, idx) => btn.classList.toggle('active', idx === stepIndex));

  if (!storyBuffers || !storyCtx) return;

  const { w, h, rgba, gray, equalized, smoothed, edgeMap, binary, finalMask } = storyBuffers;
  const out = storyCtx.createImageData(w, h);
  const o = out.data;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    let r, g, b;

    if (stepIndex === 0) r = g = b = gray[i];
    else if (stepIndex === 1) r = g = b = equalized[i];
    else if (stepIndex === 2) r = g = b = smoothed[i];
    else if (stepIndex === 3) r = g = b = edgeMap[i];
    else if (stepIndex === 4) r = g = b = binary[i] ? 255 : 0;
    else {
      r = rgba[idx];
      g = rgba[idx + 1];
      b = rgba[idx + 2];
      if (finalMask[i]) {
        r = r * 0.25 + 235 * 0.75;
        g = g * 0.25 + 86 * 0.75;
        b = b * 0.25 + 70 * 0.75;
      }
    }

    o[idx] = r;
    o[idx + 1] = g;
    o[idx + 2] = b;
    o[idx + 3] = 255;
  }

  storyCtx.putImageData(out, 0, 0);
}

storyPills.forEach((btn) => {
  btn.addEventListener('click', () => renderStoryStage(Number(btn.dataset.step)));
});

storySteps.forEach((card) => {
  card.addEventListener('click', () => renderStoryStage(Number(card.dataset.step)));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      renderStoryStage(Number(card.dataset.step));
    }
  });
});

if ('IntersectionObserver' in window && storySteps.length > 0) {
  const stepObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          renderStoryStage(Number(entry.target.dataset.step));
        }
      });
    },
    { rootMargin: '-38% 0px -38% 0px', threshold: 0.1 }
  );
  storySteps.forEach((el) => stepObserver.observe(el));
}

/* ==========================================================================
   4. 3-COLUMN STUDIO PORTAL STATE MACHINE & FLOATING FILE ANIMATIONS
   ========================================================================== */
const studioPortal = $('studioPortal');
const uploadCenterBtn = $('uploadCenterBtn');
const uploadProgressRing = $('uploadProgressRing');
const centerPercent = $('centerPercent');
const centerBtnTitle = $('centerBtnTitle');
const centerBtnSub = $('centerBtnSub');

const portalCenter = $('portalCenter');
const flyingFileToken = $('flyingFileToken');
const flyingTokenImg = $('flyingTokenImg');
const flyingTokenLabel = $('flyingTokenLabel');
const sourceFileOrigin = $('sourceFileOrigin');
const originSubText = $('originSubText');
const flightArcPath = $('flightArcPath');
const portalAbsorbVfx = $('portalAbsorbVfx');

const fileInput = $('fileInput');
const uploadThumb = $('uploadThumb');
const uploadFileName = $('uploadFileName');
const uploadTypeBadge = $('uploadTypeBadge');
const metaFileSize = $('metaFileSize');
const metaResolution = $('metaResolution');
const metaDuration = $('metaDuration');

const uploadProgressFill = $('uploadProgressFill');
const uploadStageText = $('uploadStageText');
const uploadPercent = $('uploadPercent');
const cancelUploadBtn = $('cancelUploadBtn');
const replaceFileBtn = $('replaceFileBtn');
const uploadDownloadBtn = $('uploadDownloadBtn');
const uploadErrorTitle = $('uploadErrorTitle');
const uploadErrorDesc = $('uploadErrorDesc');
const retryUploadBtn = $('retryUploadBtn');
const errorReplaceBtn = $('errorReplaceBtn');
const jumpUploadBtn = $('jumpUploadBtn');

const origCanvas = $('orig');
const resCanvas = $('res');
const origCtx = origCanvas.getContext('2d', { willReadFrequently: true });
const resCtx = resCanvas.getContext('2d');

let sourceImageData = null;
let activeView = 'overlay';
let debounceTimer = null;

let currentUploadJob = null;
let lastAttemptedFile = null;
let lastErrorRecoverable = false;
let stateBeforeDrag = 'idle';
let dragDepth = 0;

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return 'Spesimen';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtBadge(file) {
  if (!file) return 'JPG';
  if (file.type === 'image/png' || /\.png$/i.test(file.name)) return 'PNG';
  return 'JPG';
}

function isValidImageFile(file) {
  if (!file) return false;
  if (/^image\/(png|jpeg)$/.test(file.type)) return true;
  return /\.(png|jpe?g)$/i.test(file.name);
}

function setRingProgress(pct) {
  if (!uploadProgressRing) return;
  const clamped = Math.min(100, Math.max(0, pct));
  const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
  uploadProgressRing.style.strokeDashoffset = offset.toFixed(2);
}

function stopFlightVisuals(job) {
  if (job && job.absorbTimer) {
    clearTimeout(job.absorbTimer);
    job.absorbTimer = 0;
  }
  if (job && job.flightAnim) {
    try { job.flightAnim.cancel(); } catch {}
    job.flightAnim = null;
  }
  if (job && job.arcAnim) {
    try { job.arcAnim.cancel(); } catch {}
    job.arcAnim = null;
  }
  if (job && job.progressRaf) {
    cancelAnimationFrame(job.progressRaf);
    job.progressRaf = 0;
  }
  if (flyingFileToken) {
    flyingFileToken.style.opacity = '0';
  }
  if (flightArcPath) {
    flightArcPath.style.opacity = '0';
  }
  if (portalAbsorbVfx) {
    portalAbsorbVfx.classList.remove('is-absorbing');
  }
  if (sourceFileOrigin) sourceFileOrigin.classList.remove('is-launching');
  if (originSubText) originSubText.textContent = 'Siap diunggah';
}

function triggerPortalAbsorbVfx() {
  if (!portalAbsorbVfx || prefersReducedMotion) return;
  portalAbsorbVfx.classList.remove('is-absorbing');
  void portalAbsorbVfx.offsetWidth;
  portalAbsorbVfx.classList.add('is-absorbing');
}

function animateFileFlight(name, thumbSrc, job) {
  if (!flyingFileToken || !sourceFileOrigin || !uploadCenterBtn || prefersReducedMotion || typeof flyingFileToken.animate !== 'function') {
    return Promise.resolve();
  }

  flyingTokenLabel.textContent = name || 'citra.jpg';
  if (thumbSrc) {
    flyingTokenImg.src = thumbSrc;
    flyingTokenImg.style.display = 'block';
  } else {
    flyingTokenImg.removeAttribute('src');
    flyingTokenImg.style.display = 'none';
  }

  const originRect = sourceFileOrigin.getBoundingClientRect();
  const targetRect = uploadCenterBtn.getBoundingClientRect();
  const tokenW = flyingFileToken.offsetWidth || 168;
  const tokenH = flyingFileToken.offsetHeight || 42;

  const startX = originRect.left + originRect.width / 2 - tokenW / 2;
  const startY = originRect.top + originRect.height / 2 - tokenH / 2;
  const endX = targetRect.left + targetRect.width / 2 - tokenW / 2;
  const endY = targetRect.top + targetRect.height / 2 - tokenH / 2;
  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2;

  sourceFileOrigin.classList.add('is-launching');
  if (originSubText) originSubText.textContent = 'Mengirim ke Studio...';

  const duration = 2000;
  const startTime = performance.now();

  if (flightArcPath && portalCenter && typeof flightArcPath.animate === 'function') {
    const portalRect = portalCenter.getBoundingClientRect();
    const sx = originRect.left + originRect.width / 2 - portalRect.left;
    const sy = originRect.top + originRect.height / 2 - portalRect.top;
    const ex = targetRect.left + targetRect.width / 2 - portalRect.left;
    const ey = targetRect.top + targetRect.height / 2 - portalRect.top;
    const c1x = sx - 74;
    const c1y = sy - 58;
    const c2x = ex - 68;
    const c2y = ey + 56;
    flightArcPath.setAttribute(
      'd',
      `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`
    );
    const arcAnim = flightArcPath.animate(
      [
        { opacity: 0, strokeDashoffset: '0px', offset: 0 },
        { opacity: 0.9, strokeDashoffset: '-18px', offset: 0.16 },
        { opacity: 0.78, strokeDashoffset: '-68px', offset: 0.72 },
        { opacity: 0, strokeDashoffset: '-110px', offset: 1 }
      ],
      { duration, easing: 'linear', fill: 'none' }
    );
    if (job) job.arcAnim = arcAnim;
  }

  if (job) {
    job.absorbTimer = setTimeout(() => {
      if (!job.cancelled) triggerPortalAbsorbVfx();
    }, 1380);
  }

  const tickFlightProgress = (now) => {
    if (!job || job.cancelled) return;
    const elapsed = Math.min(duration, now - startTime);
    const t = elapsed / duration;
    const visualPct = Math.round(12 + t * 80);
    if (studioPortal.dataset.state === 'processing' || studioPortal.dataset.state === 'selected') {
      const shownPct = Math.max(Number(centerPercent.textContent.replace('%', '')) || 0, visualPct);
      const clamped = Math.min(92, shownPct);
      setRingProgress(clamped);
      centerPercent.textContent = `${clamped}%`;
      uploadProgressFill.style.width = `${clamped}%`;
      uploadPercent.textContent = `${clamped}%`;
    }
    if (elapsed < duration && (!job.pixelDone || elapsed < duration)) {
      job.progressRaf = requestAnimationFrame(tickFlightProgress);
    }
  };
  job.progressRaf = requestAnimationFrame(tickFlightProgress);

  const anim = flyingFileToken.animate(
    [
      { opacity: 0, transform: `translate3d(${startX}px, ${startY}px, 0) scale(0.86)`, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', offset: 0 },
      { opacity: 1, transform: `translate3d(${startX - 46}px, ${startY - 38}px, 0) scale(1.04)`, easing: 'cubic-bezier(0.42, 0, 0.58, 1)', offset: 0.14 },
      { opacity: 1, transform: `translate3d(${midX - 66}px, ${midY - 8}px, 0) scale(1.06)`, easing: 'cubic-bezier(0.42, 0, 0.58, 1)', offset: 0.48 },
      { opacity: 1, transform: `translate3d(${endX - 18}px, ${endY + 34}px, 0) scale(0.92)`, easing: 'cubic-bezier(0.32, 0, 0.68, 1)', offset: 0.72 },
      { opacity: 0.84, transform: `translate3d(${endX}px, ${endY}px, 0) scale(0.54)`, easing: 'ease-in', offset: 0.88 },
      { opacity: 0, transform: `translate3d(${endX}px, ${endY}px, 0) scale(0.18)`, offset: 1 }
    ],
    {
      duration,
      easing: 'linear',
      fill: 'none'
    }
  );
  if (job) job.flightAnim = anim;

  return anim.finished
    .catch(() => {})
    .finally(() => {
      stopFlightVisuals(job);
    });
}

function setUploadState(state, opts = {}) {
  if (!studioPortal) return;
  studioPortal.dataset.state = state;

  if (state === 'idle') {
    setRingProgress(0);
    centerBtnTitle.textContent = 'Unggah Citra';
    centerBtnSub.textContent = 'Klik atau seret file';
    $('rightIdleTitle').textContent = 'Belum ada berkas';
    $('rightIdleDesc').textContent = 'Pilih file melalui tombol di tengah atau klik salah satu spesimen di sebelah kiri.';
  } else if (state === 'dragging') {
    setRingProgress(100);
    centerBtnTitle.textContent = 'Lepaskan File';
    centerBtnSub.textContent = 'Siap diproses instan';
    $('rightIdleTitle').textContent = 'Berkas terdeteksi';
    $('rightIdleDesc').textContent = 'Lepaskan file di atas area Studio untuk memulai inspeksi piksel.';
  } else if (state === 'selected' || state === 'processing') {
    if (opts.name) uploadFileName.textContent = opts.name;
    if (opts.badge) uploadTypeBadge.textContent = opts.badge;
    if (opts.sizeText) metaFileSize.textContent = opts.sizeText;
    if (opts.resolutionText) metaResolution.textContent = opts.resolutionText;
    if (opts.durationText) metaDuration.textContent = opts.durationText;
    if (opts.thumbSrc) uploadThumb.src = opts.thumbSrc;

    const pct = typeof opts.progress === 'number' ? Math.min(100, Math.max(0, Math.round(opts.progress))) : 0;
    setRingProgress(pct);
    centerPercent.textContent = `${pct}%`;
    centerBtnTitle.textContent = state === 'selected' ? 'Menyiapkan' : 'Memproses';
    centerBtnSub.textContent = opts.stage || 'Membaca piksel...';
    uploadProgressFill.style.width = `${pct}%`;
    uploadPercent.textContent = `${pct}%`;
    if (opts.stage) uploadStageText.textContent = opts.stage;
  } else if (state === 'success') {
    if (opts.name) uploadFileName.textContent = opts.name;
    if (opts.badge) uploadTypeBadge.textContent = opts.badge;
    if (opts.sizeText) metaFileSize.textContent = opts.sizeText;
    if (opts.resolutionText) metaResolution.textContent = opts.resolutionText;
    if (opts.durationText) metaDuration.textContent = opts.durationText;
    if (opts.thumbSrc) uploadThumb.src = opts.thumbSrc;
    setRingProgress(100);
    centerBtnTitle.textContent = 'Ganti Citra';
    centerBtnSub.textContent = 'Klik atau seret lagi';
  } else if (state === 'error') {
    setRingProgress(100);
    centerBtnTitle.textContent = 'Coba Lagi';
    centerBtnSub.textContent = 'Berkas gagal dimuat';
    if (opts.title) uploadErrorTitle.textContent = opts.title;
    if (opts.desc) uploadErrorDesc.textContent = opts.desc;
    if (retryUploadBtn) {
      retryUploadBtn.textContent = opts.recoverable ? 'Coba Lagi' : 'Pilih Ulang';
    }
    lastErrorRecoverable = Boolean(opts.recoverable);
  }
}

function cancelActiveJob() {
  if (currentUploadJob) {
    currentUploadJob.cancelled = true;
    stopFlightVisuals(currentUploadJob);
    if (currentUploadJob.reader && currentUploadJob.reader.readyState === 1) {
      currentUploadJob.reader.abort();
    }
    currentUploadJob = null;
  }
}

function yieldFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

async function processImageIntoStudio(img, metaInfo, job) {
  if (job && job.cancelled) return;

  const maxWidth = 640;
  const scale = Math.min(1, maxWidth / img.width);
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);

  origCanvas.width = resCanvas.width = w;
  origCanvas.height = resCanvas.height = h;
  origCtx.drawImage(img, 0, 0, w, h);

  sourceImageData = origCtx.getImageData(0, 0, w, h);

  $('origFrame').classList.add('has-image');
  $('resFrame').classList.add('has-image');
  $('dimOrig').textContent = `${w} × ${h} px`;
  $('downloadBtn').disabled = false;

  setUploadState('processing', {
    progress: 56,
    resolutionText: `${w} × ${h} px`,
    stage: 'Menyiapkan piksel & kontras...'
  });
  await yieldFrame();
  if (job && job.cancelled) return;

  const t0 = performance.now();
  const { data } = sourceImageData;
  const params = getCurrentPipelineParams();
  const res = computeCrackPipeline(data, w, h, params);

  renderOutput(w, h, data, res.enhanced, res.edgeMap, res.labeled.mask, activeView);
  const elapsed = (performance.now() - t0).toFixed(1);

  updateDiagnosticsUI(
    w,
    h,
    res.gray,
    res.enhanced,
    res.labeled,
    res.threshSummary,
    elapsed,
    params.opMode,
    res.kernel,
    params.fltMode,
    params.clkSize,
    params.opkSize,
    params.enhMode
  );
  if (job) job.pixelDone = true;

  if (job && job.flightPromise) {
    await job.flightPromise;
    if (job.cancelled) return;
  }

  setUploadState('success', {
    name: metaInfo.name,
    badge: metaInfo.badge,
    sizeText: metaInfo.sizeText,
    resolutionText: `${w} × ${h} px`,
    durationText: `${elapsed} ms`,
    thumbSrc: metaInfo.thumbSrc
  });

  if (metaInfo.announce) {
    showToast(`Berhasil memuat ${metaInfo.name}`);
  }
}

function handleFileUpload(file, announce = true) {
  if (!file) return;
  cancelActiveJob();
  lastAttemptedFile = file;

  document.querySelectorAll('#studioPresetPills .preset-pill').forEach((b) => b.classList.remove('active'));

  if (!isValidImageFile(file)) {
    setUploadState('error', {
      title: 'Format file tidak didukung',
      desc: `"${file.name}" bukan gambar PNG, JPG, atau JPEG yang valid.`,
      recoverable: false
    });
    return;
  }

  if (file.size > MAX_FILE_BYTES) {
    setUploadState('error', {
      title: 'Ukuran file melebihi batas',
      desc: `"${file.name}" berukuran ${formatBytes(file.size)}. Maksimal yang didukung adalah 15 MB.`,
      recoverable: false
    });
    return;
  }

  const job = { cancelled: false, reader: new FileReader(), pixelDone: false };
  currentUploadJob = job;
  const badge = getFileExtBadge(file);
  const sizeText = formatBytes(file.size);

  setUploadState('selected', {
    name: file.name,
    badge,
    sizeText,
    resolutionText: 'Membaca...',
    durationText: '—',
    progress: 10,
    stage: 'Membaca berkas...',
    thumbSrc: ''
  });

  if (announce) {
    job.flightPromise = animateFileFlight(file.name, '', job);
  }

  job.reader.onprogress = (ev) => {
    if (job.cancelled) return;
    if (ev.lengthComputable) {
      const pct = 10 + (ev.loaded / ev.total) * 32;
      setUploadState('processing', {
        progress: pct,
        stage: 'Membaca data citra...'
      });
    }
  };

  job.reader.onerror = () => {
    if (job.cancelled) return;
    job.cancelled = true;
    stopFlightVisuals(job);
    setUploadState('error', {
      title: 'Gagal membaca berkas',
      desc: `Browser tidak dapat membaca "${file.name}". Coba muat ulang atau pilih berkas lain.`,
      recoverable: true
    });
  };

  job.reader.onload = () => {
    if (job.cancelled) return;
    const dataUrl = job.reader.result;
    if (flyingTokenImg && dataUrl) {
      flyingTokenImg.src = dataUrl;
      flyingTokenImg.style.display = 'block';
    }
    setUploadState('processing', {
      thumbSrc: dataUrl,
      progress: 45,
      stage: 'Mendekode piksel gambar...'
    });

    const img = new Image();
    img.onerror = () => {
      if (job.cancelled) return;
      job.cancelled = true;
      stopFlightVisuals(job);
      setUploadState('error', {
        title: 'Berkas gambar rusak atau tidak terbaca',
        desc: `"${file.name}" tidak dapat didekode sebagai citra PNG/JPEG yang sah.`,
        recoverable: true
      });
    };
    img.onload = () => {
      processImageIntoStudio(
        img,
        { name: file.name, badge, sizeText, thumbSrc: dataUrl, announce },
        job
      );
    };
    img.src = dataUrl;
  };

  job.reader.readAsDataURL(file);
}

// Interaksi hover pada tombol tengah menggerakkan file mengambang secara halus
if (uploadCenterBtn && studioPortal) {
  uploadCenterBtn.addEventListener('mouseenter', () => studioPortal.classList.add('is-hover'));
  uploadCenterBtn.addEventListener('mouseleave', () => studioPortal.classList.remove('is-hover'));
  uploadCenterBtn.addEventListener('click', () => {
    if (studioPortal.dataset.state === 'error' && lastErrorRecoverable && lastAttemptedFile) {
      handleFileUpload(lastAttemptedFile, true);
    } else {
      fileInput.click();
    }
  });
}

if (sourceFileOrigin) {
  sourceFileOrigin.addEventListener('click', () => {
    if (fileInput) fileInput.click();
  });
}

if (fileInput) {
  fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleFileUpload(file, true);
    fileInput.value = '';
  });
}

if (cancelUploadBtn) {
  cancelUploadBtn.addEventListener('click', () => {
    cancelActiveJob();
    setUploadState('idle');
    showToast('Pemuatan berkas dibatalkan');
  });
}

if (replaceFileBtn) replaceFileBtn.addEventListener('click', () => fileInput.click());
if (errorReplaceBtn) errorReplaceBtn.addEventListener('click', () => fileInput.click());

if (retryUploadBtn) {
  retryUploadBtn.addEventListener('click', () => {
    if (lastErrorRecoverable && lastAttemptedFile) {
      handleFileUpload(lastAttemptedFile, true);
    } else {
      fileInput.click();
    }
  });
}

if (uploadDownloadBtn) {
  uploadDownloadBtn.addEventListener('click', downloadResultPng);
}

// Drag-and-drop global + tombol pusat
function hasFilePayload(e) {
  const types = e.dataTransfer?.types;
  if (!types) return true;
  return Array.from(types).includes('Files');
}

window.addEventListener('dragenter', (e) => {
  if (introActive || !hasFilePayload(e)) return;
  e.preventDefault();
  if (dragDepth === 0) {
    stateBeforeDrag = studioPortal.dataset.state || 'idle';
    setUploadState('dragging');
  }
  dragDepth++;
});

window.addEventListener('dragover', (e) => {
  if (introActive || !hasFilePayload(e)) return;
  e.preventDefault();
});

window.addEventListener('dragleave', () => {
  if (introActive) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0 && studioPortal.dataset.state === 'dragging') {
    setUploadState(stateBeforeDrag === 'dragging' ? 'idle' : stateBeforeDrag);
  }
});

window.addEventListener('drop', (e) => {
  if (introActive) return;
  e.preventDefault();
  dragDepth = 0;
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    handleFileUpload(file, true);
  } else if (studioPortal.dataset.state === 'dragging') {
    setUploadState(stateBeforeDrag === 'dragging' ? 'idle' : stateBeforeDrag);
  }
});

if (jumpUploadBtn) {
  jumpUploadBtn.addEventListener('click', () => {
    $('studio').scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    if (uploadCenterBtn) {
      setTimeout(() => uploadCenterBtn.focus({ preventScroll: true }), 450);
    }
  });
}

/* ==========================================================================
   5. PRESET SPESIMEN & GENERATOR SINTETIS
   ========================================================================== */
async function loadPreset(index, announce = false) {
  if (!window.SAMPLE_PRESETS || !window.SAMPLE_PRESETS[index]) return;
  cancelActiveJob();
  const job = { cancelled: false };
  currentUploadJob = job;

  const preset = window.SAMPLE_PRESETS[index];
  document.querySelectorAll('#studioPresetPills .preset-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === String(index));
  });

  if (announce) {
    job.flightPromise = animateFileFlight(preset.title, preset.dataUrl, job);
  }

  setUploadState('processing', {
    name: preset.title,
    badge: 'JPG',
    sizeText: 'Spesimen Uji',
    resolutionText: 'Memuat...',
    durationText: '—',
    thumbSrc: preset.dataUrl,
    progress: 35,
    stage: 'Memuat citra spesimen...'
  });

  const img = new Image();
  img.onload = () => {
    processImageIntoStudio(
      img,
      {
        name: preset.title,
        badge: 'JPG',
        sizeText: 'Spesimen Uji',
        thumbSrc: preset.dataUrl,
        announce
      },
      job
    );
  };
  img.src = preset.dataUrl;
}

$('sampleBtn').addEventListener('click', () => {
  cancelActiveJob();
  const job = { cancelled: false };
  currentUploadJob = job;

  document.querySelectorAll('#studioPresetPills .preset-pill').forEach((b) => b.classList.remove('active'));
  $('sampleBtn').classList.add('active');

  const w = 560;
  const h = 380;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const imgData = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const noise = (Math.random() - 0.5) * 30;
      const lighting = 170 - x * 0.05 - y * 0.03 + noise;
      imgData.data[idx] = lighting;
      imgData.data[idx + 1] = lighting - 2;
      imgData.data[idx + 2] = lighting - 8;
      imgData.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.strokeStyle = '#141414';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.6;

  let px = 140 + Math.random() * 80;
  let py = 18;
  let branchPt = null;
  ctx.beginPath();
  ctx.moveTo(px, py);
  while (py < h - 18) {
    px += (Math.random() - 0.46) * 24;
    py += 11 + Math.random() * 9;
    ctx.lineTo(px, py);
    if (!branchPt && py > h * 0.42) branchPt = { x: px, y: py };
  }
  ctx.stroke();

  if (branchPt) {
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(branchPt.x, branchPt.y);
    let bx = branchPt.x;
    let by = branchPt.y;
    for (let k = 0; k < 9; k++) {
      bx += 12 + Math.random() * 14;
      by += (Math.random() - 0.25) * 18;
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
  }

  const dataUrl = c.toDataURL('image/png');
  setUploadState('processing', {
    name: 'Permukaan Sintetis',
    badge: 'PNG',
    sizeText: 'Kanvas Generator',
    resolutionText: `${w} × ${h} px`,
    durationText: '—',
    thumbSrc: dataUrl,
    progress: 40,
    stage: 'Menyiapkan kanvas sintetis...'
  });
  job.flightPromise = animateFileFlight('Sintetis.png', dataUrl, job);

  const img = new Image();
  img.onload = () => {
    processImageIntoStudio(
      img,
      {
        name: 'Permukaan Sintetis',
        badge: 'PNG',
        sizeText: 'Kanvas Generator',
        thumbSrc: dataUrl,
        announce: true
      },
      job
    );
  };
  img.src = dataUrl;
});

document.querySelectorAll('[data-load-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.loadPreset);
    $('studio').scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    setTimeout(() => loadPreset(idx, true), prefersReducedMotion ? 0 : 420);
  });
});

document.querySelectorAll('#studioPresetPills [data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => loadPreset(Number(btn.dataset.preset), true));
});

function downloadResultPng() {
  if (!sourceImageData) return;
  const link = document.createElement('a');
  link.download = `cracksense-${activeView}.png`;
  link.href = resCanvas.toDataURL('image/png');
  link.click();
  showToast(`Gambar hasil (${VIEW_LABELS[activeView]}) diunduh`);
}

$('downloadBtn').addEventListener('click', downloadResultPng);

/* ==========================================================================
   6. KONTROL PIPELINE, SEGMENTED INDICATOR & DIAGNOSTIK
   ========================================================================== */
const viewTabs = $('viewTabs');
const segIndicator = $('segIndicator');
const quickAdjustDock = $('quickAdjustDock');
const quickMetricsPill = $('quickMetricsPill');
const quickResetBtn = $('quickResetBtn');
const quickDockToggle = $('quickDockToggle');

function positionSegIndicator() {
  if (!segIndicator || !viewTabs) return;
  const activeBtn = viewTabs.querySelector('.seg-btn.active');
  if (!activeBtn || activeBtn.offsetWidth === 0) return;
  segIndicator.style.width = `${activeBtn.offsetWidth}px`;
  segIndicator.style.transform = `translateX(${activeBtn.offsetLeft - 4}px)`;
}

function syncControlsUI() {
  const gammaVal = Number($('gamma').value).toFixed(1);
  const manVal = $('man').value;
  const blkVal = $('blk').value;
  const ccVal = $('cc').value;
  const clkVal = $('clk').value;
  const opkVal = $('opk').value;
  const minszVal = $('minsz').value;

  $('gammaVal').textContent = gammaVal;
  $('manVal').textContent = manVal;
  $('blkVal').textContent = `${blkVal}×${blkVal}`;
  $('ccVal').textContent = ccVal;
  $('clkVal').textContent = `${clkVal}×${clkVal}`;
  $('opkVal').textContent = `${opkVal}×${opkVal}`;
  $('minszVal').textContent = `${minszVal} px`;

  if ($('qGamma')) {
    $('qGamma').value = $('gamma').value;
    $('qGammaVal').textContent = gammaVal;
  }
  if ($('qMan')) {
    $('qMan').value = manVal;
    $('qManVal').textContent = manVal;
  }
  if ($('qBlk')) {
    $('qBlk').value = blkVal;
    $('qBlkVal').textContent = `${blkVal}×${blkVal}`;
  }
  if ($('qCc')) {
    $('qCc').value = ccVal;
    $('qCcVal').textContent = ccVal;
  }
  if ($('qClk')) {
    $('qClk').value = clkVal;
    $('qClkVal').textContent = `${clkVal}×${clkVal}`;
  }
  if ($('qOpk')) {
    $('qOpk').value = opkVal;
    $('qOpkVal').textContent = `${opkVal}×${opkVal}`;
  }
  if ($('qMinsz')) {
    $('qMinsz').value = minszVal;
    $('qMinszVal').textContent = `${minszVal} px`;
  }

  const enhMode = $('enh').value;
  const thrMode = $('thr').value;
  const isAdapt = thrMode === 'adaptive' || thrMode === 'adaptive-edge';

  $('gammaField').classList.toggle('hidden', enhMode !== 'gamma');
  $('manField').classList.toggle('hidden', thrMode !== 'manual');
  $('blkField').classList.toggle('hidden', !isAdapt);
  $('ccField').classList.toggle('hidden', !isAdapt);

  if ($('qGammaWrap')) $('qGammaWrap').classList.toggle('hidden', enhMode !== 'gamma');
  if ($('qManWrap')) $('qManWrap').classList.toggle('hidden', thrMode !== 'manual');
  if ($('qBlkWrap')) $('qBlkWrap').classList.toggle('hidden', !isAdapt);
  if ($('qCcWrap')) $('qCcWrap').classList.toggle('hidden', !isAdapt);
}

function scheduleRun() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runPipeline, 80);
}

document.querySelectorAll('#controlForm input, #controlForm select').forEach((el) => {
  el.addEventListener('input', () => {
    syncControlsUI();
    scheduleRun();
  });
});

[
  ['qGamma', 'gamma'],
  ['qMan', 'man'],
  ['qBlk', 'blk'],
  ['qCc', 'cc'],
  ['qClk', 'clk'],
  ['qOpk', 'opk'],
  ['qMinsz', 'minsz']
].forEach(([quickId, mainId]) => {
  const quickEl = $(quickId);
  const mainEl = $(mainId);
  if (!quickEl || !mainEl) return;
  quickEl.addEventListener('input', () => {
    mainEl.value = quickEl.value;
    syncControlsUI();
    scheduleRun();
  });
});

if (quickResetBtn) {
  quickResetBtn.addEventListener('click', () => {
    $('controlForm').reset();
  });
}

if (quickDockToggle && quickAdjustDock) {
  quickDockToggle.addEventListener('click', () => {
    const collapsed = quickAdjustDock.classList.toggle('is-collapsed');
    quickDockToggle.textContent = collapsed ? 'Buka' : 'Lipat';
    quickDockToggle.setAttribute('aria-expanded', String(!collapsed));
  });
}

viewTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  activeView = btn.dataset.view;
  viewTabs.querySelectorAll('.seg-btn').forEach((b) => {
    const isActive = b === btn;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', String(isActive));
  });
  positionSegIndicator();
  $('outModeLabel').textContent = VIEW_LABELS[activeView];
  runPipeline();
});

$('procBtn').addEventListener('click', () => {
  runPipeline();
  showToast('Analisis piksel diperbarui');
});

$('controlForm').addEventListener('reset', () => {
  setTimeout(() => {
    activeView = 'overlay';
    viewTabs.querySelectorAll('.seg-btn').forEach((b) => {
      const isActive = b.dataset.view === 'overlay';
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', String(isActive));
    });
    positionSegIndicator();
    syncControlsUI();
    restoreOutputToOriginal();
    showToast('Direset ke citra awal');
  }, 0);
});

function restoreOutputToOriginal() {
  if (!sourceImageData) return;

  resCtx.putImageData(sourceImageData, 0, 0);
  $('outModeLabel').textContent = 'Kondisi Awal (Reset)';
  $('timeBadge').textContent = 'Reset';

  const statusPill = $('statusPill');
  statusPill.classList.remove('ready');
  statusPill.classList.add('reset');
  $('statusText').textContent = 'Direset ke citra awal';
  metaDuration.textContent = 'Reset';

  $('verdictCard').className = 'verdict-card';
  $('verdictTitle').textContent = 'Citra dikembalikan ke kondisi awal — klik Proses Citra untuk menganalisis ulang';
  $('meterFill').style.width = '0%';

  $('kpiDensity').textContent = '—';
  $('kpiCount').textContent = '—';
  $('kpiLongest').textContent = '—';
  $('kpiThresh').textContent = 'Reset';
  $('kpiPixels').textContent = 'Belum dianalisis ulang';
  if (quickMetricsPill) quickMetricsPill.textContent = 'Direset ke citra awal';

  const gray = IP.gray(sourceImageData.data, sourceImageData.width, sourceImageData.height);
  drawHistogram(gray, gray);
  updateKernelPanel(
    $('op').value,
    EDGE_KERNELS[$('op').value] || null,
    $('flt').value,
    +$('clk').value,
    +$('opk').value,
    $('enh').value
  );
}

function runPipeline() {
  if (!sourceImageData) return;

  const t0 = performance.now();
  const { width: w, height: h, data } = sourceImageData;
  const params = getCurrentPipelineParams();
  const res = computeCrackPipeline(data, w, h, params);

  renderOutput(w, h, data, res.enhanced, res.edgeMap, res.labeled.mask, activeView);
  const elapsed = (performance.now() - t0).toFixed(1);

  updateDiagnosticsUI(
    w,
    h,
    res.gray,
    res.enhanced,
    res.labeled,
    res.threshSummary,
    elapsed,
    params.opMode,
    res.kernel,
    params.fltMode,
    params.clkSize,
    params.opkSize,
    params.enhMode
  );
}

function updateDiagnosticsUI(w, h, gray, enhanced, labeled, threshSummary, elapsed, opMode, kernel, fltMode, clkSize, opkSize, enhMode) {
  let crackPixels = 0;
  for (let i = 0; i < labeled.mask.length; i++) {
    crackPixels += labeled.mask[i];
  }
  const density = (crackPixels / labeled.mask.length) * 100;
  const severity = density < 2 ? 'Ringan' : density < 6 ? 'Sedang' : 'Berat';

  const statusPill = $('statusPill');
  statusPill.classList.remove('reset');
  statusPill.classList.add('ready');
  $('statusText').textContent = `Selesai · ${elapsed} ms`;
  $('outModeLabel').textContent = VIEW_LABELS[activeView];
  $('timeBadge').textContent = `${elapsed} ms`;
  if (metaDuration && studioPortal.dataset.state === 'success') {
    metaDuration.textContent = `${elapsed} ms`;
  }

  $('verdictCard').className = `verdict-card ${severity}`;
  $('verdictTitle').textContent = `Tingkat Keparahan: ${severity} (Crack Density ${density.toFixed(2)}%)`;
  $('meterFill').style.width = `${Math.min(100, (density / 10) * 100)}%`;

  $('kpiDensity').textContent = `${density.toFixed(2)}%`;
  $('kpiCount').textContent = `${labeled.count}`;
  $('kpiLongest').textContent = `${Math.round(labeled.longest)} px`;
  $('kpiThresh').textContent = threshSummary;
  $('kpiPixels').textContent = `${crackPixels.toLocaleString('id-ID')} piksel terdeteksi`;
  if (quickMetricsPill) {
    quickMetricsPill.textContent = `Density ${density.toFixed(2)}% · ${labeled.count} retakan · ${threshSummary}`;
  }

  updateKernelPanel(opMode, kernel, fltMode, clkSize, opkSize, enhMode);
  drawHistogram(gray, enhanced);
}

function renderOutput(w, h, origRgba, enhanced, edgeMap, mask, mode) {
  const out = resCtx.createImageData(w, h);
  const o = out.data;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    let r, g, b;

    if (mode === 'overlay') {
      r = origRgba[idx];
      g = origRgba[idx + 1];
      b = origRgba[idx + 2];
      if (mask[i]) {
        r = r * 0.25 + 235 * 0.75;
        g = g * 0.25 + 86 * 0.75;
        b = b * 0.25 + 70 * 0.75;
      }
    } else if (mode === 'mask') {
      r = g = b = mask[i] ? 255 : 0;
    } else if (mode === 'edge') {
      r = g = b = edgeMap[i];
    } else {
      r = g = b = enhanced[i];
    }

    o[idx] = r;
    o[idx + 1] = g;
    o[idx + 2] = b;
    o[idx + 3] = 255;
  }

  resCtx.putImageData(out, 0, 0);
}

function formatMatrix(mat) {
  return mat.map((row) => row.map((n) => String(n).padStart(3)).join(' ')).join('\n');
}

function updateKernelPanel(opMode, kernel, fltMode, clkSize, opkSize, enhMode) {
  let edgeText;
  if (opMode === 'laplacian') {
    edgeText = `Operator Tepi: LAPLACIAN (3×3)\n${formatMatrix(IP.LAPLACIAN)}`;
  } else if (opMode === 'canny') {
    edgeText =
      `Operator Tepi: CANNY (Simplified NMS + Sobel 3×3)\n` +
      `   Gx             Gy\n` +
      EDGE_KERNELS.sobel.x
        .map((row, idx) =>
          row.map((n) => String(n).padStart(2)).join(' ') +
          '      ' +
          EDGE_KERNELS.sobel.y[idx].map((n) => String(n).padStart(2)).join(' ')
        )
        .join('\n');
  } else {
    edgeText =
      `Operator Tepi: ${opMode.toUpperCase()} (3×3)\n` +
      `   Gx             Gy\n` +
      kernel.x
        .map((row, idx) =>
          row.map((n) => String(n).padStart(2)).join(' ') +
          '      ' +
          kernel.y[idx].map((n) => String(n).padStart(2)).join(' ')
        )
        .join('\n');
  }

  let filterText = 'Filter Spasial: Tanpa Filter';
  if (fltMode === 'g3') {
    filterText = `Filter Spasial: Gaussian 3×3 (/16)\n${formatMatrix(IP.G3)}`;
  } else if (fltMode === 'g5') {
    filterText = `Filter Spasial: Gaussian 5×5 (/256)\n${formatMatrix(IP.G5)}`;
  } else if (fltMode === 'mean3') {
    filterText = `Filter Spasial: Mean 3×3 (/9)\n${formatMatrix(IP.M3)}`;
  } else if (fltMode === 'm3') {
    filterText = 'Filter Spasial: Median 3×3 (Nonlinear, urutan piksel ke-5 dari 9 tetangga)';
  }

  const morphText =
    `Morfologi (SE Persegi): Closing ${clkSize}×${clkSize}, Opening ${opkSize}×${opkSize}`;

  const enhLabel =
    enhMode === 'stretch' ? 'Stretch'
    : enhMode === 'eq' ? 'HistEq'
    : enhMode === 'gamma' ? `Gamma ${$('gamma').value}`
    : 'Raw';
  $('activePipelineTag').textContent = `${enhLabel} → ${fltMode.toUpperCase()} → ${opMode.toUpperCase()}`;
  $('kern').textContent = `${edgeText}\n\n${filterText}\n\n${morphText}`;
}

function drawHistogram(origGray, enhGray) {
  const canvas = $('hist');
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 252, 246, 0.08)';
  ctx.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach((ratio) => {
    const y = Math.round(h * ratio) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  });

  const series = [
    [IP.hist(origGray), 'rgba(166, 165, 159, 0.6)'],
    [IP.hist(enhGray), 'rgba(235, 86, 70, 0.7)']
  ];

  series.forEach(([hist, color]) => {
    const maxVal = Math.max(...hist) || 1;
    ctx.fillStyle = color;
    for (let i = 0; i < 256; i++) {
      const barHeight = (hist[i] / maxVal) * (h - 4);
      ctx.fillRect(i, h - barHeight, 1, barHeight);
    }
  });
}

// Inisialisasi awal
syncControlsUI();
buildIntroScanCache();
updateIntroScroll(true);
initStoryPipeline();
loadPreset(1, false);
updateOnScroll();
