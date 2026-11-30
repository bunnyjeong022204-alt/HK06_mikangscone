/* 사진 파일 읽기: 형식 판별, HEIC·TIFF 변환, 메모에 넣을 크기로 줄이기 (app.js에서 분리) */
(function (root) {
  'use strict';
  const api = () => root.api || {};   // 미리보기에서는 나중에 끼워 넣으므로 쓸 때마다 읽는다
  const IMG_EXT = /\.(jpe?g|jfif|pjpeg|pjp|png|apng|gif|webp|bmp|dib|svg|avif|heic|heif|ico|cur|tiff?)$/i;
  const isImageFile = (f) => !!f && ((f.type || '').startsWith('image/') || IMG_EXT.test(f.name || ''));
  const imageFiles = (list) => [...(list || [])].filter(isImageFile);
  function readFileURL(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('파일을 읽지 못했어요')); r.readAsDataURL(file); });
  }
  const loadImg = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('decode')); im.src = src; });
  // 브라우저가 바로 못 여는 형식(HEIC·TIFF)은 변환 도구를 필요할 때만 불러온다
  const LIBS = {
    heic2any: { global: 'heic2any', path: '../node_modules/heic2any/dist/heic2any.min.js', cdn: 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js' },
    utif: { global: 'UTIF', path: '../node_modules/utif/UTIF.js', cdn: 'https://cdn.jsdelivr.net/npm/utif@3.1.0/UTIF.js' },
  };
  const libP = {};
  function loadLib(name) {
    const L = LIBS[name];
    if (window[L.global]) return Promise.resolve(window[L.global]);
    if (!libP[name]) libP[name] = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = api().libSrc ? api().libSrc(L) : L.path;
      sc.onload = () => (window[L.global] ? res(window[L.global]) : rej(new Error('변환 도구를 불러오지 못했어요')));
      sc.onerror = () => { libP[name] = null; rej(new Error('변환 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요')); };
      document.head.append(sc);
    });
    return libP[name];
  }
  const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('사진을 여는 데 시간이 너무 오래 걸려요')), ms))]);
  async function decodeImage(file) {
    const kind = (file.type || '') + ' ' + (file.name || '');
    try { const src = await readFileURL(file); return { img: await loadImg(src), src }; }
    catch (e) { if (!/heic|heif|tiff?/i.test(kind)) throw e; }
    if (/heic|heif/i.test(kind)) {
      if (api().convertHeic) { // 데스크톱 앱: 메인 프로세스에서 변환
        const out = await api().convertHeic(await file.arrayBuffer());
        const src = await readFileURL(new Blob([out], { type: 'image/jpeg' }));
        return { img: await loadImg(src), src };
      }
      const heic2any = await loadLib('heic2any').catch(() => { throw new Error('이 브라우저에서는 HEIC 사진을 열 수 없어요. 데스크톱 앱이나 Safari에서 넣어주세요'); });
      const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.85 });
      const src = await readFileURL(Array.isArray(out) ? out[0] : out);
      return { img: await loadImg(src), src };
    }
    const UTIF = await loadLib('utif');
    const buf = await file.arrayBuffer(), ifds = UTIF.decode(buf); UTIF.decodeImage(buf, ifds[0]);
    const rgba = UTIF.toRGBA8(ifds[0]), c = document.createElement('canvas'); c.width = ifds[0].width; c.height = ifds[0].height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), c.width, c.height), 0, 0);
    const src = c.toDataURL('image/png');
    return { img: await loadImg(src), src };
  }
  async function readPhoto(file, max = 1024) {
    if (!isImageFile(file)) throw new Error('사진 파일이 아니에요');
    if (file.size > 60 * 1024 * 1024) throw new Error('60MB보다 큰 사진은 넣을 수 없어요');
    let d;
    try { d = await withTimeout(decodeImage(file), 30000); }
    catch (e) { throw new Error(/변환 도구|HEIC|시간/.test(e && e.message) ? e.message : '이 사진은 열 수 없어요 (파일이 손상됐거나 이 컴퓨터가 지원하지 않는 형식)'); }
    const { img, src } = d;
    // 작은 PNG·GIF·WebP·SVG는 원본 그대로 둔다 (투명 배경, 움직이는 GIF 유지)
    if (/^data:image\/(png|gif|webp|svg\+xml)/.test(src) && src.length < 700000 && Math.max(img.width, img.height) <= 1600) return src;
    const k = Math.min(1, max / Math.max(img.width || max, img.height || max)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.width || max) * k)); c.height = Math.max(1, Math.round((img.height || max) * k));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  }
  root.MemoPhoto = { IMG_EXT, isImageFile, imageFiles, readFileURL, loadImg, decodeImage, readPhoto };
})(typeof self !== 'undefined' ? self : this);
