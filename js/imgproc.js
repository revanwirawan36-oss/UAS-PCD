/**
 * imgproc.js
 * Kumpulan algoritma Pengolahan Citra Digital (PCD) manual berbasis manipulasi piksel
 * (array RGBA & Uint8ClampedArray) tanpa pustaka eksternal.
 */

const IP = {};

// Kernel filter Gaussian 3x3 (/16), Gaussian 5x5 (/256), Mean 3x3 (/9), Laplacian 3x3
IP.G3 = [
  [1, 2, 1],
  [2, 4, 2],
  [1, 2, 1]
];

IP.G5 = [
  [1,  4,  6,  4, 1],
  [4, 16, 24, 16, 4],
  [6, 24, 36, 24, 6],
  [4, 16, 24, 16, 4],
  [1,  4,  6,  4, 1]
];

IP.M3 = [
  [1, 1, 1],
  [1, 1, 1],
  [1, 1, 1]
];

IP.LAPLACIAN = [
  [0, -1, 0],
  [-1, 4, -1],
  [0, -1, 0]
];

/**
 * 1. Konversi Ruang Warna: RGB ke Grayscale (metode Luminance)
 * Rumus: Y = Math.round(0.299*R + 0.587*G + 0.114*B)
 */
IP.gray = (rgbaData, width, height) => {
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    gray[i] = Math.round(
      0.299 * rgbaData[idx] +
      0.587 * rgbaData[idx + 1] +
      0.114 * rgbaData[idx + 2]
    );
  }
  return gray;
};

/**
 * 2. Analisis Histogram: menghitung frekuensi intensitas 0..255
 */
IP.hist = (gray) => {
  const histogram = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) {
    histogram[gray[i]]++;
  }
  return histogram;
};

/**
 * 3. Perbaikan Citra: Histogram Equalization berbasis CDF (Cumulative Distribution Function)
 */
IP.equalize = (gray) => {
  const histogram = IP.hist(gray);
  const totalPixels = gray.length;
  const cdf = new Array(256);
  let cumulative = 0;
  let cdfMin = 0;

  for (let i = 0; i < 256; i++) {
    cumulative += histogram[i];
    cdf[i] = cumulative;
    if (!cdfMin && cumulative > 0) {
      cdfMin = cumulative;
    }
  }

  const denom = (totalPixels - cdfMin) || 1;
  const lut = cdf.map(v => Math.round(((v - cdfMin) / denom) * 255));

  const out = new Uint8ClampedArray(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    out[i] = lut[gray[i]];
  }
  return out;
};

/**
 * 4. Perbaikan Citra: Gamma Correction
 * Rumus: s = 255 * (r / 255)^gamma
 */
IP.gamma = (gray, gammaValue) => {
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = Math.round(255 * Math.pow(i / 255, gammaValue));
  }

  const out = new Uint8ClampedArray(gray.length);
  for (let i = 0; i < gray.length; i++) {
    out[i] = lut[gray[i]];
  }
  return out;
};

/**
 * 4b. Perbaikan Citra: Contrast Stretching (Min-Max Linear Mapping)
 * Rumus: s = Math.round(255 * (r - rmin) / (rmax - rmin))
 */
IP.stretch = (gray) => {
  let rmin = 255;
  let rmax = 0;
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] < rmin) rmin = gray[i];
    if (gray[i] > rmax) rmax = gray[i];
  }
  if (rmax === rmin) {
    return new Uint8ClampedArray(gray);
  }
  const out = new Uint8ClampedArray(gray.length);
  const range = rmax - rmin;
  for (let i = 0; i < gray.length; i++) {
    out[i] = Math.round((255 * (gray[i] - rmin)) / range);
  }
  return out;
};

/**
 * 5. Penyaringan Spasial Linear: Konvolusi 2D (kernel diputar 180° + replikasi tepi)
 */
IP.conv = (gray, width, height, kernel, divisor) => {
  const size = kernel.length;
  const radius = size >> 1;
  const out = new Uint8ClampedArray(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let ky = -radius; ky <= radius; ky++) {
        const yy = Math.min(height - 1, Math.max(0, y + ky));
        const kernelRow = size - 1 - (ky + radius);
        for (let kx = -radius; kx <= radius; kx++) {
          const xx = Math.min(width - 1, Math.max(0, x + kx));
          const kernelCol = size - 1 - (kx + radius);
          sum += gray[yy * width + xx] * kernel[kernelRow][kernelCol];
        }
      }
      out[y * width + x] = Math.min(255, Math.max(0, Math.round(sum / divisor)));
    }
  }
  return out;
};

/**
 * 6. Penyaringan Spasial Nonlinear: Median Filter 3x3
 */
IP.median = (gray, width, height) => {
  const out = new Uint8ClampedArray(width * height);
  const windowVals = new Array(9);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let n = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = Math.min(height - 1, Math.max(0, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const xx = Math.min(width - 1, Math.max(0, x + kx));
          windowVals[n++] = gray[yy * width + xx];
        }
      }
      windowVals.sort((a, b) => a - b);
      out[y * width + x] = windowVals[4];
    }
  }
  return out;
};

/**
 * 7. Pelacakan Tepi (Edge Detection): Magnitudo Gradien sqrt(Gx^2 + Gy^2)
 * Dinormalisasi ke rentang 0..255 (mendukung operator Sobel dan Prewitt)
 */
IP.edge = (gray, width, height, operatorKernel) => {
  const magnitude = new Float32Array(width * height);
  let maxMag = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let gx = 0;
      let gy = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = Math.min(height - 1, Math.max(0, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const xx = Math.min(width - 1, Math.max(0, x + kx));
          const val = gray[yy * width + xx];
          gx += val * operatorKernel.x[ky + 1][kx + 1];
          gy += val * operatorKernel.y[ky + 1][kx + 1];
        }
      }
      const mag = Math.sqrt(gx * gx + gy * gy);
      magnitude[y * width + x] = mag;
      if (mag > maxMag) maxMag = mag;
    }
  }

  const out = new Uint8ClampedArray(width * height);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round((magnitude[i] / maxMag) * 255);
  }
  return out;
};

/**
 * 7b. Pelacakan Tepi: Operator Laplacian 3x3 (Turunan Kedua)
 */
IP.laplacian = (gray, width, height) => {
  const magnitude = new Float32Array(width * height);
  let maxMag = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = Math.min(height - 1, Math.max(0, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const xx = Math.min(width - 1, Math.max(0, x + kx));
          sum += gray[yy * width + xx] * IP.LAPLACIAN[ky + 1][kx + 1];
        }
      }
      const mag = Math.abs(sum);
      magnitude[y * width + x] = mag;
      if (mag > maxMag) maxMag = mag;
    }
  }

  const out = new Uint8ClampedArray(width * height);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round((magnitude[i] / maxMag) * 255);
  }
  return out;
};

/**
 * 7c. Pelacakan Tepi: Algoritma Canny (Simplified NMS — Pertemuan 10)
 * Sobel Gx/Gy + Arah Gradien + Non-Maximum Suppression 4 Arah
 */
IP.canny = (gray, width, height) => {
  const sobelX = [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]];
  const sobelY = [[-1, -2, -1], [0, 0, 0], [1, 2, 1]];
  const magnitude = new Float32Array(width * height);
  const angle = new Float32Array(width * height);
  let maxMag = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let gx = 0;
      let gy = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = Math.min(height - 1, Math.max(0, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const xx = Math.min(width - 1, Math.max(0, x + kx));
          const val = gray[yy * width + xx];
          gx += val * sobelX[ky + 1][kx + 1];
          gy += val * sobelY[ky + 1][kx + 1];
        }
      }
      const mag = Math.sqrt(gx * gx + gy * gy);
      const idx = y * width + x;
      magnitude[idx] = mag;
      if (mag > maxMag) maxMag = mag;
      let deg = Math.atan2(gy, gx) * (180 / Math.PI);
      if (deg < 0) deg += 180;
      angle[idx] = deg;
    }
  }

  const out = new Uint8ClampedArray(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const mag = magnitude[idx];
      const deg = angle[idx];
      let n1 = 0;
      let n2 = 0;

      if (deg < 22.5 || deg >= 157.5) {
        n1 = magnitude[y * width + (x - 1)];
        n2 = magnitude[y * width + (x + 1)];
      } else if (deg < 67.5) {
        n1 = magnitude[(y - 1) * width + (x + 1)];
        n2 = magnitude[(y + 1) * width + (x - 1)];
      } else if (deg < 112.5) {
        n1 = magnitude[(y - 1) * width + x];
        n2 = magnitude[(y + 1) * width + x];
      } else {
        n1 = magnitude[(y - 1) * width + (x - 1)];
        n2 = magnitude[(y + 1) * width + (x + 1)];
      }

      if (mag >= n1 && mag >= n2) {
        out[idx] = Math.round((mag / maxMag) * 255);
      }
    }
  }
  return out;
};

/**
 * 8. Segmentasi: Otsu Thresholding (memaksimalkan between-class variance)
 */
IP.otsu = (gray) => {
  const histogram = IP.hist(gray);
  const total = gray.length;
  let totalSum = 0;
  for (let i = 0; i < 256; i++) {
    totalSum += i * histogram[i];
  }

  let weightBg = 0;
  let sumBg = 0;
  let maxVariance = 0;
  let bestThreshold = 0;

  for (let t = 0; t < 256; t++) {
    weightBg += histogram[t];
    if (weightBg === 0) continue;

    const weightFg = total - weightBg;
    if (weightFg === 0) break;

    sumBg += t * histogram[t];
    const meanBg = sumBg / weightBg;
    const meanFg = (totalSum - sumBg) / weightFg;
    const variance = weightBg * weightFg * (meanBg - meanFg) ** 2;

    if (variance > maxVariance) {
      maxVariance = variance;
      bestThreshold = t;
    }
  }
  return bestThreshold;
};

/**
 * Segmentasi: Global Thresholding (mengembalikan mask biner 0/1)
 */
IP.threshold = (gray, t) => {
  const mask = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    mask[i] = gray[i] > t ? 1 : 0;
  }
  return mask;
};

/**
 * Segmentasi: Adaptive Mean Thresholding berbasis Integral Image (Summed Area Table)
 * detectDark = true -> T(x, y) = localMean - C (mendeteksi celah retak gelap sesuai Pertemuan 12)
 */
IP.adaptive = (gray, width, height, blockSize, constantC, detectDark = false) => {
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }

  const radius = blockSize >> 1;
  const mask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height, y + radius + 1);

      const areaSum =
        integral[y1 * stride + x1] -
        integral[y0 * stride + x1] -
        integral[y1 * stride + x0] +
        integral[y0 * stride + x0];

      const localMean = areaSum / ((x1 - x0) * (y1 - y0));
      mask[y * width + x] = detectDark
        ? (gray[y * width + x] < localMean - constantC ? 1 : 0)
        : (gray[y * width + x] > localMean + constantC ? 1 : 0);
    }
  }
  return mask;
};

/**
 * 9. Morfologi Citra Biner: Dilation & Erosion menggunakan Structuring Element persegi k x k
 */
IP.morph = (mask, width, height, kernelSize, isDilate) => {
  const radius = kernelSize >> 1;
  const out = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let result = isDilate ? 0 : 1;
      for (let ky = -radius; ky <= radius && result === (isDilate ? 0 : 1); ky++) {
        for (let kx = -radius; kx <= radius; kx++) {
          const yy = y + ky;
          const xx = x + kx;
          const val = (yy < 0 || yy >= height || xx < 0 || xx >= width)
            ? 0
            : mask[yy * width + xx];

          if (isDilate && val) {
            result = 1;
            break;
          }
          if (!isDilate && !val) {
            result = 0;
            break;
          }
        }
      }
      out[y * width + x] = result;
    }
  }
  return out;
};

// Closing = Dilation diikuti Erosion (menutup celah kecil pada retakan)
IP.close = (mask, width, height, k) =>
  k < 2 ? mask : IP.morph(IP.morph(mask, width, height, k, true), width, height, k, false);

// Opening = Erosion diikuti Dilation (menghilangkan noise bintik kecil)
IP.open = (mask, width, height, k) =>
  k < 2 ? mask : IP.morph(IP.morph(mask, width, height, k, false), width, height, k, true);

/**
 * 10. Connected Component Labeling (BFS, 8-tetangga)
 * Menyaring objek noise yang luasnya < minSize piksel dan menguji kekuatan tepi rata-rata (jika edgeMap diberikan).
 */
IP.label = (mask, width, height, minSize, edgeMap = null, minEdgeMean = 0) => {
  const visited = new Uint8Array(width * height);
  const filteredMask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let count = 0;
  let longest = 0;

  for (let start = 0; start < width * height; start++) {
    if (!mask[start] || visited[start]) continue;

    let head = 0;
    let tail = 0;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    let edgeSum = 0;

    queue[tail++] = start;
    visited[start] = 1;

    while (head < tail) {
      const pos = queue[head++];
      const px = pos % width;
      const py = (pos / width) | 0;
      if (edgeMap) edgeSum += edgeMap[pos];

      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbor = ny * width + nx;
          if (mask[neighbor] && !visited[neighbor]) {
            visited[neighbor] = 1;
            queue[tail++] = neighbor;
          }
        }
      }
    }

    const avgEdge = edgeMap && tail > 0 ? edgeSum / tail : 0;
    if (tail >= minSize && (!edgeMap || avgEdge >= minEdgeMean)) {
      for (let i = 0; i < tail; i++) {
        filteredMask[queue[i]] = 1;
      }
      count++;
      const diagLength = Math.hypot(maxX - minX + 1, maxY - minY + 1);
      if (diagLength > longest) longest = diagLength;
    }
  }

  return { mask: filteredMask, count, longest };
};
