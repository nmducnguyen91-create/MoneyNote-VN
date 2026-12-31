/* MoneyNote VN – lớp bổ sung chỉ dùng trong bản APK Android.
   WebView Android không hỗ trợ tải file blob (a.download) và navigator.share,
   nên ở đây chuyển các thao tác xuất CSV / sao lưu JSON / chia sẻ sang plugin native
   (Filesystem + Share): file được ghi vào bộ nhớ app rồi mở bảng chia sẻ của Android
   để lưu vào Drive, Zalo, Tải xuống... */
(function () {
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var P = C.Plugins || {};
  var FS = P.Filesystem, SH = P.Share;
  if (!FS || !SH) return;

  var blobs = new Map();
  var origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (obj) {
    var u = origCreate(obj);
    if (obj instanceof Blob) blobs.set(u, obj);
    return u;
  };

  function toBase64(blob) {
    return new Promise(function (ok, fail) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(',')[1] || ''); };
      r.onerror = fail;
      r.readAsDataURL(blob);
    });
  }
  function safeName(n) { return String(n || 'moneynote').replace(/[\\/:*?"<>|]+/g, '_'); }

  async function shareFiles(files, title, text) {
    var uris = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var res = await FS.writeFile({ path: safeName(f.name), data: await toBase64(f), directory: 'CACHE' });
      uris.push(res.uri);
    }
    await SH.share({ title: title || 'MoneyNote', text: text || undefined, files: uris, dialogTitle: 'Lưu hoặc gửi file' });
  }

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var href = this.href || '';
    if (this.hasAttribute('download') && href.indexOf('blob:') === 0 && blobs.has(href)) {
      var blob = blobs.get(href);
      var name = this.getAttribute('download') || 'moneynote';
      shareFiles([new File([blob], name, { type: blob.type })], name).catch(function (e) {
        if (!/cancel/i.test(String(e && e.message))) alert('Không lưu được file: ' + (e && e.message || e));
      });
      return;
    }
    return origClick.apply(this, arguments);
  };

  navigator.canShare = function () { return true; };
  navigator.share = async function (data) {
    data = data || {};
    try {
      if (data.files && data.files.length) return await shareFiles(data.files, data.title, data.text);
      await SH.share({ title: data.title, text: data.text, url: data.url, dialogTitle: 'Chia sẻ' });
    } catch (e) {
      if (/cancel/i.test(String(e && e.message))) { var err = new Error('Đã huỷ'); err.name = 'AbortError'; throw err; }
      throw e;
    }
  };
})();
