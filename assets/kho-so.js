/* Kho số theo ngày — lưu trên CHÍNH MÁY NÀY (IndexedDB), không gửi lên mạng.
 * Mỗi bản = 1 ngày × 1 kỳ (realtime | luyke) × 1 siêu thị; cùng ngày thì bản chụp mới hơn đè bản cũ.
 * doc-so.html / nv.html (qua DriveRelay.ghiGoiXuat) / tra-cuu.html gọi KhoSo.luuGoi(GOI) mỗi khi có gói mới.
 * Siêu thị ẩn ở doc-so (⚙ Siêu thị → dmxsnap_anst_v1) không được lưu.
 * NV chính: cùng quy tắc doc-so — tích tay (dmxsnap_nvphu_v1) thắng; còn lại = có mã NV và (chưa có giờ công
 * hoặc có ngày làm "BP All In One" tại đúng siêu thị đó). Không bao giờ xét doanh thu. */
(function (W) {
  var TEN_DB = 'dmxsnap_kho', BANG = 'ban';
  function jget(k, mac) { try { return JSON.parse(W.localStorage.getItem(k) || 'null') || mac; } catch (e) { return mac; } }
  var dbHua = null;
  function mo() {
    if (dbHua) return dbHua;
    dbHua = new Promise(function (ok, loi) {
      if (!W.indexedDB) return loi(new Error('Trình duyệt không có IndexedDB'));
      var r = W.indexedDB.open(TEN_DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(BANG, { keyPath: 'id' }); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { dbHua = null; loi(r.error); };
    });
    return dbHua;
  }
  function docLuc(s) {
    var m = /^(\d\d):(\d\d):(\d\d) (\d\d)\/(\d\d)\/(\d{4})$/.exec(s || '');
    return m ? new Date(+m[6], m[5] - 1, +m[4], +m[1], +m[2], +m[3]) : new Date(s);
  }
  // "3/11/2026" → 20261103 (để xếp ngày)
  function khoaNgay(ngay) { var p = String(ngay || '').split('/'); return p.length === 3 ? (+p[2]) * 10000 + (+p[1]) * 100 + (+p[0]) : 0; }

  function banGoi(goiCap) {
    var D = W.DmxSnap; if (!D) return [];
    var anST = jget('dmxsnap_anst_v1', {}), tay = jget('dmxsnap_nvphu_v1', {});
    var gcGoi = ['realtime', 'luyke'].map(function (k) { return goiCap[k]; }).filter(function (g) { return g && g.gioCong; })
      .sort(function (a, b) { return docLuc(b.luc) - docLuc(a.luc); })[0];
    var gc = gcGoi ? D.docGioCong(gcGoi.gioCong) : null;
    var ra = [];
    ['realtime', 'luyke'].forEach(function (ky) {
      var g = goiCap[ky]; if (!g) return;
      var kq; try { kq = D.docGoi(g); } catch (e) { return; }
      if (kq.ky !== ky) return;
      var l = docLuc(g.luc), ngayGoi = l.getDate() + '/' + (l.getMonth() + 1) + '/' + l.getFullYear();
      kq.thuTu.forEach(function (ma) {
        if (anST[ma]) return;
        var s = kq.sieuThi[ma], t = s.tong, ngay = s.ngay || ngayGoi, bang = gc && gc.theoST[ma], tt = tay[ma] || {};
        if (!s.nv.length && !s.nganh.length) return;     // lượt hỏng: đừng đè bản tốt
        var chinh = function (n) {
          var o = tt[n.ma]; if (o === 'c') return true; if (o) return false;
          return !!n.chinhThuc && (!bang || !!(bang[n.ma] && bang[n.ma].aio));
        };
        ra.push({
          id: ngay + '|' + ky + '|' + ma, ngay: ngay, k: khoaNgay(ngay), ky: ky, ma: ma, ten: s.ten, luc: g.luc, capNhat: s.capNhat,
          tong: { dtqd: t.dtqd, target: t.target, ht: t.ht != null ? t.ht : (t.target ? t.dtqd / t.target * 100 : null), duBao: t.duBao, traGop: t.traGop, sl: t.sl },
          nganh: s.nganh.map(function (x) { return [x.ten, x.sl, x.dtqd]; }),
          nv: s.nv.map(function (n) {
            return { ma: n.ma, ten: n.ten, chinh: chinh(n), dtqd: n.dtqd, sl: n.sl, traGop: n.traGop,
              ng: n.nganh.filter(function (x) { return x.dtqd || x.sl; }).map(function (x) { return [x.ten, x.sl, x.dtqd]; }) };
          }),
          td: (s.thiDua || []).map(function (x) { return { ten: x.ten, loai: x.loai, th: x.th, target: x.target, ht: x.ht, duBao: x.duBao }; }),
          tdNV: s.tdNV || null
        });
      });
    });
    return ra;
  }

  // Ghi; bản cùng ngày/kỳ/siêu thị chỉ bị đè bởi bản chụp MỚI HƠN (app nạp lại gói cũ không làm lùi số).
  // Chỉ ghi bản MỚI HƠN. khongDay = bản kéo từ Supabase về: không đẩy ngược lên.
  function ghi(ds, khongDay) {
    return mo().then(function (db) {
      return new Promise(function (ok, loi) {
        var tx = db.transaction(BANG, 'readwrite'), b = tx.objectStore(BANG), moi = [];
        ds.forEach(function (x) {
          var r = b.get(x.id);
          r.onsuccess = function () {
            var cu = r.result;
            if (!cu || docLuc(x.luc) > docLuc(cu.luc)) { b.put(x); moi.push(x); }   // cùng lúc chụp = đã có, khỏi ghi/đẩy lại
          };
        });
        tx.oncomplete = function () {
          // bản mới → Supabase (chỉ siêu thị của tôi). Đẩy cả bản lần trước lỡ hỏng mạng (dayCho), không chỉ bản vừa ghi.
          if (moi.length && !khongDay && W.KhoMay && W.KhoMay.san()) W.KhoMay.dayCho().catch(function () {});
          ok(moi.length);
        };
        tx.onerror = function () { loi(tx.error); };
      });
    });
  }
  function luuGoi(goiCap) {
    var ds = banGoi(goiCap || jget('dmxsnap_goi_v1', {}));
    return ds.length ? ghi(ds) : Promise.resolve(0);
  }
  function tatCa() {
    return mo().then(function (db) {
      return new Promise(function (ok, loi) {
        var r = db.transaction(BANG).objectStore(BANG).getAll();
        r.onsuccess = function () { ok(r.result || []); };
        r.onerror = function () { loi(r.error); };
      });
    });
  }
  function xoa(ids) {
    return mo().then(function (db) {
      return new Promise(function (ok, loi) {
        var tx = db.transaction(BANG, 'readwrite'), b = tx.objectStore(BANG);
        ids.forEach(function (id) { b.delete(id); });
        tx.oncomplete = function () { ok(ids.length); };
        tx.onerror = function () { loi(tx.error); };
      });
    });
  }
  // Khôi phục từ tệp sao lưu: luôn đè theo quy tắc "mới hơn thắng"
  function nhap(ds) { return ghi((ds || []).filter(function (x) { return x && x.id && x.ma && x.ky; })); }

  W.KhoSo = { luuGoi: luuGoi, banGoi: banGoi, ghi: ghi, tatCa: tatCa, xoa: xoa, nhap: nhap, khoaNgay: khoaNgay, docLuc: docLuc };

  /* ---------- KhoMay: bản sao trên Supabase của anh (bảng kho_so, RLS theo tài khoản) ----------
   * QUY ĐỊNH: chỉ siêu thị anh/chị TỰ TÍCH "của tôi" (cfg.cua) mới được đưa lên; siêu thị ẩn (⚙ ở doc-so)
   * không bao giờ lên, kể cả đã tích. Không lưu mật khẩu — chỉ giữ phiên đăng nhập (token) trên máy. */
  var K_CFG = 'dmx_kho_may_v1', K_PHIEN = 'dmx_kho_may_phien_v1';
  // Dự án Supabase Free "kho-so" (publishable key — công khai được, RLS chặn người lạ). Máy chưa mở tra-cuu vẫn biết địa chỉ.
  var MAC = { url: 'https://aycqpmyqlsylikyfmpsd.supabase.co', key: 'sb_publishable_Gjj-fRYiZkt8cLdzAivN8A_qTCtRtA-' };
  function cfg() { var c = jget(K_CFG, {}); c.cua = c.cua || {}; if (!c.url) c.url = MAC.url; if (!c.key) c.key = MAC.key; return c; }
  function luuCfg(c) { W.localStorage.setItem(K_CFG, JSON.stringify(c)); }
  function phien() { return jget(K_PHIEN, null); }
  function goc() { return String(cfg().url || '').replace(/\/+$/, ''); }
  function san() { var c = cfg(); return !!(c.url && c.key && phien() && Object.keys(c.cua).length); }
  function duocLen(ma) { var c = cfg(), an = jget('dmxsnap_anst_v1', {}); return !!c.cua[ma] && !an[ma]; }
  function goiAuth(loai, than) {
    return fetch(goc() + '/auth/v1/token?grant_type=' + loai, {
      method: 'POST', headers: { apikey: cfg().key, 'Content-Type': 'application/json' }, body: JSON.stringify(than)
    }).then(function (r) { return r.json().then(function (j) {
      if (!r.ok || !j.access_token) { var e = new Error(j.error_description || j.msg || j.message || ('Đăng nhập lỗi ' + r.status)); e.trangThai = r.status; throw e; }
      var p = { access_token: j.access_token, refresh_token: j.refresh_token, het: Date.now() + (j.expires_in || 3600) * 1000, email: (j.user || {}).email || (phien() || {}).email };
      W.localStorage.setItem(K_PHIEN, JSON.stringify(p)); return p;
    }); });
  }
  /* 05/12: TÊN TÀI KHOẢN thay email. Supabase bắt buộc email, nên tên không có '@' (vd '14285', 'phong.396') được đổi
   * NGẦM thành '<tên>@tk.invalid' — đuôi .invalid không bao giờ tồn tại (RFC 2606) nên không thư nào đi ra ngoài.
   * Cần TẮT "Confirm email" trong Supabase (Authentication → Sign In / Providers → Email), nếu không tài khoản tên
   * sẽ kẹt chờ xác nhận. Gõ email thật vẫn dùng được như cũ. */
  var DUOI_TEN = '@tk.invalid';
  function emailTu(ten) {
    ten = String(ten || '').trim();
    if (ten.indexOf('@') >= 0) return ten;
    var t = ten.toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(t)) throw new Error('tên tài khoản 3–40 ký tự, chỉ chữ không dấu, số, dấu . _ - (vd 14285, phong.396)');
    return t + DUOI_TEN;
  }
  function tenHien(email) { email = String(email || ''); return email.slice(-DUOI_TEN.length) === DUOI_TEN ? email.slice(0, -DUOI_TEN.length) : email; }
  function dangNhap(ten, matKhau) {
    var email; try { email = emailTu(ten); } catch (e) { return Promise.reject(e); }
    return goiAuth('password', { email: email, password: matKhau }).catch(function (e) {
      if (/invalid login|invalid_credentials/i.test(e.message)) e.message = 'sai tên tài khoản hoặc mật khẩu';
      throw e;
    });
  }
  // 05/12: quản lý TỰ tạo tài khoản (nv.html). Supabase bật xác nhận email → trả {canXacNhan:true}, chưa có phiên;
  // tắt xác nhận → có phiên ngay. Mật khẩu chỉ đi thẳng tới Supabase, không lưu trên máy.
  function dangKy(ten, matKhau) {
    var email; try { email = emailTu(ten); } catch (e) { return Promise.reject(e); }
    return fetch(goc() + '/auth/v1/signup', {
      method: 'POST', headers: { apikey: cfg().key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, password: matKhau })
    }).then(function (r) { return r.json().then(function (j) {
      if (!r.ok) throw new Error(/already|registered|exists/i.test(j.msg || j.message || j.error_code || '') ? 'tên/email này đã có tài khoản — bấm Đăng nhập'
        : (j.msg || j.message || j.error_description || ('Tạo tài khoản lỗi ' + r.status)));
      if (j.access_token) {
        W.localStorage.setItem(K_PHIEN, JSON.stringify({ access_token: j.access_token, refresh_token: j.refresh_token, het: Date.now() + (j.expires_in || 3600) * 1000, email: email }));
        return { daVao: true };
      }
      return { canXacNhan: true };
    }); });
  }
  function dangXuat() { W.localStorage.removeItem(K_PHIEN); }
  function token() {
    var p = phien(); if (!p) return Promise.reject(new Error('Chưa đăng nhập Supabase'));
    if (p.het - Date.now() > 60000) return Promise.resolve(p.access_token);
    return goiAuth('refresh_token', { refresh_token: p.refresh_token }).then(function (q) { return q.access_token; })
      // chỉ đăng xuất khi Supabase từ chối phiên; rớt mạng thì giữ phiên, lần sau thử lại
      .catch(function (e) { if (e.trangThai === 400 || e.trangThai === 401) dangXuat(); throw e; });
  }
  function rest(duongDan, tuyChon) {
    return token().then(function (tk) {
      tuyChon = tuyChon || {};
      var h = { apikey: cfg().key, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' };
      Object.keys(tuyChon.headers || {}).forEach(function (k) { h[k] = tuyChon.headers[k]; });
      return fetch(goc() + '/rest/v1/' + duongDan, { method: tuyChon.method || 'GET', headers: h, body: tuyChon.body });
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('Supabase ' + r.status + ': ' + t.slice(0, 200)); });
      return r;
    });
  }
  /* 05/12: dùng chung theo cụm (supabase/kho_so_cum.sql). cfg().cum chỉ có sau khi vaoCum thành công
   * ⇒ máy chưa vào cụm (hoặc Supabase chưa chạy file SQL) thì dòng KHÔNG có cột cum, chạy như cũ. */
  function ganCum(d) { var cum = cfg().cum; if (cum) d.cum = cum; return d; }
  function vaoCum(cum) {
    return rest('rpc/vao_cum', { method: 'POST', body: JSON.stringify({ p_cum: String(cum || '').trim() }) })
      .then(function (r) { return r.json(); }).then(function (kq) {
        var c = cfg(); var moi = c.cum !== String(kq); c.cum = String(kq); luuCfg(c);
        if (moi) W.localStorage.setItem(K_DALEN, JSON.stringify({}));   // đẩy lại hết để mọi dòng mang mã cụm
        return dayCho().then(function (so) { return { cum: c.cum, so: so }; });
      });
  }
  /* 05/12 (bản 2): KHÔNG gõ gì. Cụm + siêu thị lấy từ gói DataSnap (app tự nhận cụm khi quét — goi.cum,
   * goi.lan[].sieuThi.ma). Tự tích "của tôi" mọi siêu thị trong gói, trừ siêu thị đã ẩn (⚙ doc-so).
   * Trả mã cụm (hoặc null). Gọi được nhiều lần: đã đúng cụm thì không gọi Supabase. */
  var MA_CUM = /^[0-9A-Za-z_-]{2,20}$/;
  function tuNhanCum(goi) {
    if (!phien() || !goi) return Promise.resolve(cfg().cum || null);
    var c = cfg(), an = jget('dmxsnap_anst_v1', {}), doi = false;
    (goi.lan || []).forEach(function (l) {
      var m = l.sieuThi && String(l.sieuThi.ma || '');
      if (/^\d{2,6}$/.test(m) && !an[m] && !c.cua[m]) { c.cua[m] = 1; doi = true; }
    });
    if (doi) luuCfg(c);
    var cum = String(goi.cum || '').trim();
    if (!MA_CUM.test(cum) || c.cum === cum) return Promise.resolve(c.cum || null);
    return vaoCum(cum).then(function (kq) { return kq.cum; });
  }
  // Máy mới (máy tính): chưa có gói trên máy → tìm gói thô mà điện thoại CÙNG TÀI KHOẢN đã đẩy lên.
  function timCum() {
    if (!phien()) return Promise.resolve(null);
    return rest('kho_so?select=ma,cumGoi:du_lieu->>cum&ky=eq.goi_luyke&order=cap_nhat.desc')
      .then(function (r) { return r.json(); }).then(function (ds) {
        var cum = null, lan = [];
        ds.forEach(function (d) { if (!cum && MA_CUM.test(d.cumGoi || '')) cum = d.cumGoi; });
        ds.forEach(function (d) { if (d.cumGoi === cum) lan.push({ sieuThi: { ma: d.ma } }); });
        return cum ? tuNhanCum({ cum: cum, lan: lan }) : null;
      });
  }
  /* 05/12: ảnh /bc /bcnv cho bot → Supabase Storage bucket 'anh-bot' (supabase/anh_bot.sql), ghi đè theo đường cố định.
   * durl = dataURL JPEG. Trả link công khai kèm ?v= (LINE giữ ảnh theo link, đổi v để nhận ảnh mới). */
  function taiAnh(duongDan, durl, v) {
    var b64 = String(durl).split(',')[1] || '', bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return token().then(function (tk) {
      return fetch(goc() + '/storage/v1/object/anh-bot/' + duongDan, {
        method: 'POST', headers: { apikey: cfg().key, Authorization: 'Bearer ' + tk, 'Content-Type': 'image/jpeg', 'x-upsert': 'true', 'Cache-Control': 'max-age=60' },
        body: new Blob([u8], { type: 'image/jpeg' })
      });
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('Supabase ảnh ' + r.status + ': ' + t.slice(0, 160)); });
      return goc() + '/storage/v1/object/public/anh-bot/' + duongDan + '?v=' + encodeURIComponent(v || Date.now());
    });
  }
  function roiCum() { var c = cfg(); delete c.cum; luuCfg(c); }
  // Đẩy lên (upsert theo id). Lọc lần cuối ở đây: siêu thị không phải "của tôi" bị bỏ, không ngoại lệ.
  function day(ds) {
    var len = (ds || []).filter(function (x) { return duocLen(x.ma); });
    if (!len.length) return Promise.resolve(0);
    var dong = len.map(function (x) { return ganCum({ id: x.id, ma: x.ma, ngay: x.ngay, ky: x.ky, k: x.k, luc: String(x.luc || ''), du_lieu: x }); });
    var phan = [], i; for (i = 0; i < dong.length; i += 50) phan.push(dong.slice(i, i + 50));
    return phan.reduce(function (p, lo) {
      return p.then(function () { return rest('kho_so?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(lo) }); });
    }, Promise.resolve()).then(function () {
      var c = cfg(); c.lanDay = new Date().toISOString(); delete c.loi; luuCfg(c);
      var dl = jget(K_DALEN, {}); len.forEach(function (x) { dl[x.id] = String(x.luc || ''); }); W.localStorage.setItem(K_DALEN, JSON.stringify(dl));
      return len.length;
    }, function (e) { var c = cfg(); c.loi = String(e && e.message || e).slice(0, 160); luuCfg(c); throw e; });
  }
  // Đẩy mọi bản (siêu thị của tôi) chưa lên hoặc đã có bản chụp mới hơn — gọi sau mỗi lần ghi và khi mở trang
  var K_DALEN = 'dmx_kho_may_dalen_v1';
  function dayCho() {
    if (!san()) return Promise.resolve(0);
    var dl = jget(K_DALEN, {});
    return tatCa().then(function (ds) { return day(ds.filter(function (x) { return duocLen(x.ma) && dl[x.id] !== String(x.luc || ''); })); });
  }
  // Kéo về máy (chia trang 500 dòng — Supabase trả tối đa 1000 dòng/lượt)
  function keo() {
    var ma = Object.keys(cfg().cua).filter(duocLen);
    if (!ma.length) return Promise.resolve(0);
    var tat = [];
    function trang(tu) {
      // chỉ số tra cứu (luyke/realtime) — bỏ gói thô + cài đặt nv.html (ky goi_luyke / caidat_nv, xem dưới)
      return rest('kho_so?select=du_lieu&ky=in.(luyke,realtime)&ma=in.(' + ma.map(encodeURIComponent).join(',') + ')&order=id', { headers: { Range: tu + '-' + (tu + 499) } })
        .then(function (r) { return r.json(); }).then(function (ds) {
          ds.forEach(function (d) { if (d.du_lieu && d.du_lieu.id) tat.push(d.du_lieu); });
          return ds.length === 500 ? trang(tu + 500) : null;
        });
    }
    return trang(0).then(function () {
      // bản trên Supabase coi như đã lên — khỏi đẩy lại (nếu máy có bản mới hơn thì lục khác ⇒ vẫn đẩy)
      var dl = jget(K_DALEN, {}); tat.forEach(function (x) { if (dl[x.id] == null) dl[x.id] = String(x.luc || ''); }); W.localStorage.setItem(K_DALEN, JSON.stringify(dl));
      return ghi(tat, true);
    });
  }
  // Đưa toàn bộ kho trên máy (của siêu thị của tôi) lên — dùng lần đầu
  function dayHet() { return tatCa().then(day); }

  /* ---- 19/11: trạm Supabase cho nv.html (điện thoại quét → Supabase → nv.html tự kéo về) ----
   * Cùng bảng kho_so, khác cột ky:
   *   ky 'goi_luyke' · id 'goi|luyke|<mã>'  — gói THÔ Lũy kế (dmxsnap/1) đã CẮT chỉ còn 1 siêu thị, 1 dòng/siêu thị (ghi đè)
   *   ky 'caidat_nv' · id 'caidat_nv|<mã>'  — cài đặt nv.html của siêu thị đó (target, phân bổ, sửa tay, lịch sử tháng này)
   * Vẫn qua duocLen: siêu thị không phải "của tôi" KHÔNG BAO GIỜ lên. */
  function catGoi(goi, ma) {
    var dau = ma + ' - ';
    var lan = (goi.lan || []).filter(function (l) { return l.sieuThi && String(l.sieuThi.ma) === ma; });
    if (!lan.length) return null;
    var gc = goi.gioCong ? JSON.parse(JSON.stringify(goi.gioCong)) : null;
    if (gc && gc.hang) { gc.hang = gc.hang.filter(function (h) { return String(h[2] || '').indexOf(dau) === 0; }); gc.tong = gc.hang.length; }
    return { dinhDang: goi.dinhDang, nguon: goi.nguon, luc: goi.luc, cum: goi.cum, lan: lan, gioCong: gc,
      sucKhoe: (goi.sucKhoe || []).filter(function (s) { return s.sieuThi && String(s.sieuThi.ma) === ma; }) };
  }
  function ngayCua(luc) { var d = new Date(docLuc(luc) || Date.now()); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); }
  function upsert(dong) {
    if (!dong.length) return Promise.resolve(0);
    return rest('kho_so?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(dong.map(ganCum)) })
      .then(function () { return dong.length; });
  }
  function dayGoiTho(goi) {
    if (!san() || !goi || !goi.lan) return Promise.resolve(0);
    var dsMa = [];
    goi.lan.forEach(function (l) { var m = l.sieuThi && String(l.sieuThi.ma); if (m && dsMa.indexOf(m) < 0 && duocLen(m)) dsMa.push(m); });
    var ngay = ngayCua(goi.luc);
    return upsert(dsMa.map(function (ma) {
      return { id: 'goi|luyke|' + ma, ma: ma, ngay: ngay, ky: 'goi_luyke', k: khoaNgay(ngay), luc: String(goi.luc || ''), du_lieu: catGoi(goi, ma) };
    }).filter(function (d) { return d.du_lieu; }));
  }
  // Ghép gói thô các siêu thị "của tôi" thành 1 gói (như gói app gửi). null = chưa có.
  function layGoiTho() {
    var ma = Object.keys(cfg().cua).filter(duocLen);
    if (!san() || !ma.length) return Promise.resolve(null);
    return rest('kho_so?select=du_lieu,luc&ky=eq.goi_luyke&ma=in.(' + ma.map(encodeURIComponent).join(',') + ')')
      .then(function (r) { return r.json(); }).then(function (ds) {
        var goi = null;
        ds.forEach(function (d) {
          var g = d.du_lieu; if (!g || !g.lan) return;
          if (!goi) goi = { dinhDang: g.dinhDang, nguon: g.nguon, luc: g.luc, cum: g.cum, lan: [], gioCong: g.gioCong ? { tu: g.gioCong.tu, den: g.gioCong.den, tieuDe: g.gioCong.tieuDe, hang: [] } : null, sucKhoe: [] };
          if (docLuc(g.luc) < docLuc(goi.luc)) goi.luc = g.luc;      // lúc chụp = siêu thị cũ nhất (để cảnh báo số cũ không bị che)
          goi.lan = goi.lan.concat(g.lan); goi.sucKhoe = goi.sucKhoe.concat(g.sucKhoe || []);
          if (goi.gioCong && g.gioCong) goi.gioCong.hang = goi.gioCong.hang.concat(g.gioCong.hang || []);
        });
        if (goi && goi.gioCong) goi.gioCong.tong = goi.gioCong.hang.length;
        return goi;
      });
  }
  function dayCaiDat(ma, duLieu) {
    if (!san() || !duocLen(ma)) return Promise.resolve(0);
    var ngay = ngayCua(duLieu && duLieu.luc);
    return upsert([{ id: 'caidat_nv|' + ma, ma: ma, ngay: ngay, ky: 'caidat_nv', k: khoaNgay(ngay), luc: String(duLieu.luc || ''), du_lieu: duLieu }]);
  }
  // {mã: du_lieu} cài đặt nv.html các siêu thị "của tôi"
  function layCaiDat() {
    var ma = Object.keys(cfg().cua).filter(duocLen);
    if (!san() || !ma.length) return Promise.resolve({});
    return rest('kho_so?select=ma,du_lieu&ky=eq.caidat_nv&ma=in.(' + ma.map(encodeURIComponent).join(',') + ')')
      .then(function (r) { return r.json(); }).then(function (ds) { var o = {}; ds.forEach(function (d) { o[d.ma] = d.du_lieu; }); return o; });
  }

  W.KhoMay = { cfg: cfg, luuCfg: luuCfg, phien: phien, san: san, duocLen: duocLen, dangNhap: dangNhap, dangKy: dangKy, tenHien: tenHien, dangXuat: dangXuat, day: day, dayCho: dayCho, keo: keo, dayHet: dayHet,
    dayGoiTho: dayGoiTho, layGoiTho: layGoiTho, dayCaiDat: dayCaiDat, layCaiDat: layCaiDat, catGoi: catGoi, vaoCum: vaoCum, roiCum: roiCum, tuNhanCum: tuNhanCum, timCum: timCum, taiAnh: taiAnh };
})(window);
