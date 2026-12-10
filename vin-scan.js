// Scan a VIN barcode with the phone's camera (door jamb, windshield or auction sticker).
// Used by dealers.html and shops.html: GMCScanVin(vin => ...) opens a full-screen camera
// view and calls back with a 17-character VIN.
//
// Two readers:
// - The browser's own BarcodeDetector where it exists (Chrome on Android): fast and good
//   at thin 1D codes.
// - Otherwise @zxing/browser (about 400 KB, loaded only the first time someone taps Scan),
//   told to look only for the barcode types VIN labels use and to "try harder", which it
//   needs for the narrow Code 39 barcodes on door-jamb stickers.
// A read only counts if it is a valid VIN (17 characters, no I/O/Q, correct check digit),
// so a misread or some other barcode on the sticker is never filled in.
(function (root) {
  const ZXING = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/umd/zxing-browser.min.js';
  let loading = null;
  const load = () => loading || (loading = new Promise((ok, fail) => {
    if (root.ZXingBrowser) return ok();
    const s = document.createElement('script');
    s.src = ZXING; s.onload = ok; s.onerror = () => { loading = null; fail(new Error('Couldn\'t load the scanner. Check your connection.')); };
    document.head.appendChild(s);
  }));

  // VIN check digit (position 9), required on every car sold in North America since 1981
  const VAL = { A:1,B:2,C:3,D:4,E:5,F:6,G:7,H:8,J:1,K:2,L:3,M:4,N:5,P:7,R:9,S:2,T:3,U:4,V:5,W:6,X:7,Y:8,Z:9 };
  const WT = [8,7,6,5,4,3,2,10,0,9,8,7,6,5,4,3,2];
  function checkDigitOk(v) {
    let sum = 0;
    for (let i = 0; i < 17; i++) { const c = v[i]; sum += (/\d/.test(c) ? +c : VAL[c]) * WT[i]; }
    const r = sum % 11;
    return v[8] === (r === 10 ? 'X' : String(r));
  }
  // Code 39 VIN labels often carry a leading "I" (import) or a trailing check character,
  // so look at every 17-character window and keep the one that is a valid VIN
  function toVin(text) {
    const t = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (let i = 0; i + 17 <= t.length; i++) {
      const w = t.slice(i, i + 17);
      if (/^[A-HJ-NPR-Z0-9]{17}$/.test(w) && checkDigitOk(w)) return w;
    }
    return null;
  }

  const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && root.isSecureContext !== false;

  const CAMERA = {
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1920 }, height: { ideal: 1080 },
      advanced: [{ focusMode: 'continuous' }]
    }
  };

  // Native reader (Android Chrome): returns a stop function
  async function startNative(video, onText) {
    const want = ['code_39', 'code_128', 'data_matrix', 'qr_code'];
    const have = await root.BarcodeDetector.getSupportedFormats();
    const formats = want.filter(f => have.includes(f));
    if (!formats.length) throw new Error('no formats');
    const detector = new root.BarcodeDetector({ formats });
    const stream = await navigator.mediaDevices.getUserMedia(CAMERA);
    video.srcObject = stream;
    await video.play();
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2) for (const b of await detector.detect(video)) onText(b.rawValue);
      } catch (e) {}
      if (!stopped) setTimeout(tick, 120);
    };
    tick();
    return () => { stopped = true; stream.getTracks().forEach(t => t.stop()); };
  }

  // ZXing on one frame. A hand-held phone is rarely level, and a 1D barcode only reads when
  // one row of pixels crosses every bar, so each frame is also tried slightly rotated.
  // The angle list cycles across frames to keep each attempt fast.
  const ANGLES = [0, -5, 5, -10, 10, -15, 15];
  let reader = null, angleIdx = 0;
  const work = document.createElement('canvas');
  function makeReader() {
    const Z = root.ZXingBrowser, F = Z.BarcodeFormat;
    // DecodeHintType isn't exported by the UMD build: 2 = POSSIBLE_FORMATS, 3 = TRY_HARDER
    const hints = new Map([[2, [F.CODE_39, F.CODE_128, F.DATA_MATRIX, F.QR_CODE]], [3, true]]);
    return new Z.BrowserMultiFormatReader(hints);
  }
  function decodeFrame(src, w, h, angles) {
    reader = reader || makeReader();
    for (const a of angles) {
      const rad = a * Math.PI / 180;
      work.width = w; work.height = h;
      const g = work.getContext('2d', { willReadFrequently: true });
      g.save(); g.translate(w / 2, h / 2); g.rotate(rad); g.drawImage(src, -w / 2, -h / 2, w, h); g.restore();
      try { return reader.decodeFromCanvas(work).getText(); } catch (e) {}
    }
    return null;
  }

  // ZXing reader (iPhone and everything else): returns a stop function
  async function startZxing(video, onText) {
    await load();
    const stream = await navigator.mediaDevices.getUserMedia(CAMERA);
    video.srcObject = stream;
    await video.play();
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const angles = [0, ANGLES[1 + (angleIdx++ % (ANGLES.length - 1))]];
        const text = decodeFrame(video, video.videoWidth, video.videoHeight, angles);
        if (text) onText(text);
      }
      if (!stopped) setTimeout(tick, 60);
    };
    tick();
    return () => { stopped = true; stream.getTracks().forEach(t => t.stop()); };
  }

  function open(onVin) {
    const wrap = document.createElement('div');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', 'Scan VIN barcode');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:100;background:#000;display:flex;flex-direction:column;font-family:Inter,-apple-system,sans-serif';
    wrap.innerHTML = `
      <div style="position:relative;flex:1;overflow:hidden">
        <video playsinline muted autoplay style="width:100%;height:100%;object-fit:cover"></video>
        <div style="position:absolute;left:4%;right:4%;top:40%;height:20%;border:3px solid #818CF8;border-radius:12px;box-shadow:0 0 0 9999px rgba(0,0,0,.45)"></div>
      </div>
      <div style="background:#0B1220;color:#E2E8F0;padding:16px 18px calc(16px + env(safe-area-inset-bottom));display:grid;gap:10px">
        <div data-s style="font-size:14px;line-height:1.45">Starting camera…</div>
        <div style="font-size:12px;color:#94A3B8">Fill the box with the VIN barcode (door jamb, windshield sticker or auction label). Hold the phone sideways for long barcodes, about 6 inches away, and keep it still.</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button data-t style="border:1px solid #334155;border-radius:10px;padding:12px;font:600 15px Inter,sans-serif;background:transparent;color:#E2E8F0;cursor:pointer">Type it instead</button>
          <button data-x style="border:0;border-radius:10px;padding:12px;font:600 15px Inter,sans-serif;background:#fff;color:#0B1220;cursor:pointer">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const video = wrap.querySelector('video');
    const status = t => { wrap.querySelector('[data-s]').textContent = t; };
    let stop = null, done = false, wrongTimer = null;
    const close = () => {
      done = true;
      clearTimeout(wrongTimer);
      try { stop && stop(); } catch (e) {}
      wrap.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    wrap.querySelector('[data-x]').onclick = close;
    wrap.querySelector('[data-t]').onclick = () => {
      close();
      const box = document.getElementById('vin');
      if (box) box.focus();
    };

    const onText = text => {
      if (done) return;
      const vin = toVin(text);
      if (!vin) {
        status('That barcode isn\'t a VIN. Try the one on the door jamb or the auction label.');
        clearTimeout(wrongTimer);
        wrongTimer = setTimeout(() => { if (!done) status('Hold steady over the VIN barcode…'); }, 2500);
        return;
      }
      if (navigator.vibrate) navigator.vibrate(60);
      close();
      onVin(vin);
    };

    const start = ('BarcodeDetector' in root)
      ? startNative(video, onText).catch(() => startZxing(video, onText))
      : startZxing(video, onText);
    start.then(s => {
      stop = s;
      if (done) { s(); return; }
      status('Hold steady over the VIN barcode…');
      // After 15 s without a read, point to the typed fallback
      setTimeout(() => { if (!done) status('Still looking. Try more light or a little farther away, or tap Type it instead.'); }, 15000);
    }).catch(err => {
      const denied = err && /NotAllowed|Permission/i.test(err.name + err.message);
      status(denied ? 'Camera access is off. Allow the camera for this site in your browser settings, or type the VIN.' : (err.message || 'Couldn\'t start the camera. Type the VIN instead.'));
    });
  }

  // _decode is for testing: decode a canvas the way a camera frame is decoded (all angles)
  root.GMCScanVin = Object.assign(open, {
    supported, toVin,
    _decode: async c => { await load(); return decodeFrame(c, c.width, c.height, ANGLES); }
  });
})(window);
