// NoteScan (offline-friendly) — uses Tesseract.js v2 (cdn)
// Works with camera or uploaded images. Preprocesses images (resize + grayscale + contrast).

// UI elements
const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');
const previewImg = document.getElementById('preview');
const previewCanvas = document.getElementById('previewCanvas');
const startBtn = document.getElementById('startBtn');
const progressEl = document.getElementById('progress');
const langSelect = document.getElementById('langSelect');
const resultText = document.getElementById('resultText');
const copyBtn = document.getElementById('copyBtn');
const downloadBtn = document.getElementById('downloadBtn');
const clearBtn = document.getElementById('clearBtn');
const yearEl = document.getElementById('year');

yearEl.textContent = new Date().getFullYear();

// Helpers: image preprocessing (draw to canvas, grayscale, increase contrast)
function preprocessImage(file, maxWidth = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // calculate size
      const scale = Math.min(1, maxWidth / img.width);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      previewCanvas.width = w;
      previewCanvas.height = h;
      const ctx = previewCanvas.getContext('2d');

      // draw original
      ctx.drawImage(img, 0, 0, w, h);

      // get image data
      let imageData = ctx.getImageData(0, 0, w, h);
      const data = imageData.data;

      // simple contrast & grayscale:
      // convert to grayscale then apply contrast stretch
      // compute histogram
      const lum = new Uint8ClampedArray(w*h);
      let min = 255, max = 0;
      for (let i = 0, p=0; i < data.length; i += 4, p++) {
        // luminance
        const l = Math.round(0.299*data[i] + 0.587*data[i+1] + 0.114*data[i+2]);
        lum[p] = l;
        if (l < min) min = l;
        if (l > max) max = l;
      }

      // scale contrast: map [min,max] -> [0,255]
      const range = max - min || 1;
      for (let i = 0, p=0; i < data.length; i += 4, p++) {
        const v = Math.round((lum[p] - min) * 255 / range);
        data[i] = data[i+1] = data[i+2] = v;
        // keep alpha
      }

      // put back
      ctx.putImageData(imageData, 0, 0);

      // show canvas preview
      previewCanvas.style.display = 'block';
      previewImg.style.display = 'none';

      previewCanvas.toBlob(blob => {
        resolve({ blob, width: w, height: h });
      }, 'image/png', 0.92);
    };
    img.onerror = (e) => reject(e);
    img.src = URL.createObjectURL(file);
  });
}

// show simple image preview (without preprocess) for quick feedback
function showRawPreview(file) {
  const url = URL.createObjectURL(file);
  previewImg.onload = () => {
    previewImg.style.display = 'block';
    previewCanvas.style.display = 'none';
    URL.revokeObjectURL(url);
  };
  previewImg.src = url;
}

// file input change
fileInput.addEventListener('change', (e)=>{
  const f = e.target.files[0];
  if(!f) return;
  showRawPreview(f);
});

// drag & drop visuals
['dragenter','dragover'].forEach(ev => {
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('drag'); });
});
['dragleave','drop'].forEach(ev => {
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('drag'); });
});
dropzone.addEventListener('drop', (e)=>{
  const f = e.dataTransfer.files[0];
  if(!f) return;
  fileInput.files = e.dataTransfer.files;
  showRawPreview(f);
});

// OCR runner using Tesseract.js worker
async function runOCR() {
  const file = fileInput.files[0];
  if (!file) { alert('Please upload or take a photo first.'); return; }
  progressEl.textContent = 'Preparing image...';

  // preprocess image for better OCR
  let pre;
  try {
    pre = await preprocessImage(file);
  } catch (err) {
    console.warn('Preprocess failed, falling back to raw preview', err);
    // fallback to raw
    progressEl.textContent = 'Using raw image...';
    const url = URL.createObjectURL(file);
    pre = { blob: file, width: 0, height: 0, url };
  }

  // choose language
  const lang = langSelect.value || 'eng';

  // initialize Tesseract worker
  progressEl.textContent = 'Initializing OCR engine... (first run downloads models)';
  const worker = Tesseract.createWorker({
    logger: m => {
      // m: { status, progress }
      if (m && m.status) {
        const p = m.progress ? ` ${(m.progress*100).toFixed(0)}%` : '';
        progressEl.textContent = `${m.status}${p}`;
      }
    }
  });

  try {
    await worker.load();
    await worker.loadLanguage(lang);
    await worker.initialize(lang);

    // use blob URL or pre.blob
    const blobUrl = pre.blob && pre.blob instanceof Blob ? URL.createObjectURL(pre.blob) : pre.url;
    progressEl.textContent = 'Recognizing text...';
    const { data: { text } } = await worker.recognize(blobUrl);

    resultText.value = text.trim();
    progressEl.textContent = '✅ Done';
    // cleanup
    if (blobUrl && blobUrl.startsWith('blob:')) URL.revokeObjectURL(blobUrl);
    await worker.terminate();
  } catch (err) {
    console.error(err);
    progressEl.textContent = '❌ OCR failed';
    alert('OCR failed: ' + (err.message || err));
  }
}

// Start button
startBtn.addEventListener('click', (ev) => {
  ev.preventDefault();
  runOCR();
});

// Copy / download / clear
copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(resultText.value || '');
    alert('Copied to clipboard');
  } catch {
    alert('Copy failed');
  }
});

downloadBtn.addEventListener('click', () => {
  const text = resultText.value || '';
  const blob = new Blob([text], {type:'text/plain'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'notes.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
});

clearBtn.addEventListener('click', () => {
  if (confirm('Clear recognized text?')) resultText.value = '';
});
