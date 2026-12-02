/**
 * ============================================================================
 * SISTEM MANAJEMEN KOPERASI PEGAWAI MADRASAH — V6 FINAL (GITHUB PAGES)
 * Fitur V6: Enhance Kamera Default Mati, Tunai/Bon + Verifikasi Bayar,
 *           Link Deployment Dalam Pengelola, Anti-Inspect/Anti-Klik Kanan,
 *           Indikator Overflow Tab, Kasir HP 1 Layar & Tanggal Manual Admin,
 *           Scan Nota Kulakan AI, & Export/Import Excel Multi-Sheet (.xlsx)
 * ============================================================================
 */

// URL default Web App Apps Script Anda (dipertahankan dari versi sebelumnya)
const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbxZr1KLtzkby3CnYaOnpUpLn1fkpCgpk9didAaRR_ofRU9iWm78m5AWsnHBqvxyZ-7rPw/exec';
const API_URL_STORAGE_KEY = 'KOPERASI_V5_API_URL';
const LAST_MANUAL_DATE_KEY = 'KOPERASI_V6_LAST_MANUAL_DATE';

/**
 * ============================================================================
 * STATE GLOBAL, REGISTRY TOM SELECT, SCANNER & NOTA AI
 * ============================================================================
 */
let STATE = {
  isAdmin: false,
  perluMigrasiV6: false,
  periodeBulan: '',
  tahunPilih: '',
  barangList: [],
  stokMenipis: [],
  anggotaList: [],
  rekapWajib: [],
  rekapSHU: [],
  riwayatTransaksi: [],
  daftarVerifikasi: [],
  rekapBonBulanan: [],
  rekapBonSemua: [],
  logOperasional: [],
  logSimpanan: [],
  logOpname: [],
  riwayatHarga: [],
  ringkasanSHU: {},
  config: {
    NAMA_KOPERASI: 'Koperasi Pegawai Madrasah',
    WAJIB_BELANJA_BULANAN: 20000,
    PERSEN_SHU_ANGGOTA: 60,
    PERSEN_JASA_BELANJA: 70,
    PERSEN_JASA_SIMPANAN: 30,
    TAMPILKAN_SHU_PUBLIK: 'TIDAK',
    TAMPILKAN_WAJIB_PUBLIK: 'YA',
    TAMPILKAN_INFO_WAJIB_KASIR: 'YA',
    PESAN_WA_WAJIB: '',
    PESAN_WA_BON: '',
    HAS_GEMINI_API_KEY: false
  }
};

let PIN_PENGELOLA_AKTIF = '';
let KERANJANG = [];
let isBusy = false;

// Registry Tom Select (Searchable Dropdown)
const TS = {
  posAnggota: null,
  posPilihBarang: null,
  kulakCariBarang: null,
  selBarcodeBarang: null,
  simpAnggota: null
};

// State Live Barcode Scanner (Auto-Enhance DEFAULT MATI & Zoom 1x)
let liveStream = null;
let liveVideoEl = null;
let scanLoopTimer = null;
let scanSessionId = 0;
let isDecodingFrame = false;
let decodePassCounter = 0;
let activeScannerMode = null; // 'POS' | 'KULAK' | 'NOTA'
let activeCameraId = null;
let isCameraTransitioning = false;
let isTorchOn = false;
let autoEnhanceAktif = false; // DEFAULT MATI
let digitalZoomLevel = 1;
let lastScanTimestamp = 0;
let audioCtx = null;
let zxingDecoder = null;
let nativeBarcodeDetector = null;
let nativeDetectorChecked = false;
let enhanceCanvas = null;
let enhanceCtx = null;
const SCAN_COOLDOWN_MS = 1000;

// State Scan Nota Kulakan AI (Tidak Disimpan di Server)
let NOTA_IMAGE_BASE64 = '';
let NOTA_IMAGE_MIME = 'image/jpeg';
let NOTA_ITEMS = [];
let NOTA_SCAN_TARGET_INDEX = -1;

// State Preview Import Excel Multi-Sheet
let IMPORT_WORKBOOK_SHEETS = [];

/**
 * ============================================================================
 * PROTEKSI ANTI-KLIK KANAN & ANTI-INSPECT ELEMENT
 * ============================================================================
 */
function initProteksiAntiInspect() {
  // 1. Blokir klik kanan (kecuali saat berada di dalam input/textarea bila perlu paste)
  document.addEventListener('contextmenu', (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    e.preventDefault();
  });

  // 2. Blokir pintasan DevTools & View Source (F12, Ctrl+Shift+I/J/C, Ctrl+U, Cmd+Opt+I/J/C)
  document.addEventListener('keydown', (e) => {
    const key = (e.key || '').toUpperCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    const isF12 = key === 'F12' || e.keyCode === 123;
    const isInspectShortcut =
      (ctrlOrMeta && e.shiftKey && ['I', 'J', 'C', 'K'].includes(key)) ||
      (ctrlOrMeta && key === 'U') ||
      (ctrlOrMeta && key === 'S');

    if (isF12 || isInspectShortcut) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
  }, true);

  // 3. Blokir drag gambar/elemen
  document.addEventListener('dragstart', (e) => {
    if (e.target && e.target.tagName !== 'INPUT') e.preventDefault();
  });

  // 4. Deteksi DevTools terbuka di desktop (abaikan layar HP agar tidak bentrok keyboard virtual)
  window.addEventListener('resize', () => cekStatusDevTools(false));
  setInterval(() => cekStatusDevTools(false), 1800);
}

function cekStatusDevTools(manualTrigger) {
  const shield = document.getElementById('devtoolsShield');
  if (!shield) return;
  const isTouchMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || window.screen.width < 768;
  if (isTouchMobile) {
    shield.classList.remove('show');
    return;
  }

  const threshold = 165;
  const widthDiff = Math.abs(window.outerWidth - window.innerWidth);
  const heightDiff = Math.abs(window.outerHeight - window.innerHeight);
  const terbuka = (widthDiff > threshold) || (heightDiff > threshold);

  shield.classList.toggle('show', terbuka);
  if (manualTrigger && !terbuka) {
    showToast('Panel inspeksi tertutup. Akses dipulihkan.', 'success');
  }
}

/**
 * ============================================================================
 * INDIKATOR OVERFLOW TAB NAVIGASI (KIRI & KANAN)
 * ============================================================================
 */
function updateIndikatorOverflowTab() {
  const wrapper = document.getElementById('navScrollWrapper');
  const nav = document.getElementById('mainTab');
  if (!wrapper || !nav) return;

  const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
  const hasLeft = nav.scrollLeft > 6;
  const hasRight = maxScroll > 6 && nav.scrollLeft < (maxScroll - 6);

  wrapper.classList.toggle('has-left', hasLeft);
  wrapper.classList.toggle('has-right', hasRight);
}

function geserTabNav(arah) {
  const nav = document.getElementById('mainTab');
  if (!nav) return;
  const step = Math.max(180, Math.round(nav.clientWidth * 0.55));
  nav.scrollBy({ left: arah * step, behavior: 'smooth' });
  setTimeout(updateIndikatorOverflowTab, 320);
}

/**
 * ============================================================================
 * KLIEN API GOOGLE SHEET CONTAINER (LINK DEPLOYMENT KHUSUS DALAM PENGELOLA)
 * ============================================================================
 */
function getApiUrl() {
  const saved = (localStorage.getItem(API_URL_STORAGE_KEY) || '').trim();
  return saved || (DEFAULT_API_URL || '').trim();
}

function isValidApiUrl(url) {
  return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec(\?.*)?$/i.test(String(url || '').trim());
}

async function callServer(action, ...args) {
  const url = getApiUrl();
  if (!url) {
    tampilkanBannerApi(true);
    throw new Error('URL Server Google Sheet belum diatur. Login Pengelola lalu atur di Panel Admin.');
  }

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, args })
    });
  } catch (netErr) {
    throw new Error(
      'Gagal terhubung ke Apps Script. Pastikan Deployment menggunakan New version Code.gs V6, akses = Anyone, dan URL berakhiran /exec.'
    );
  }

  const rawText = await response.text();
  let json;
  try {
    json = JSON.parse(rawText);
  } catch (parseErr) {
    if (/accounts\.google\.com|ServiceLogin|<!DOCTYPE html/i.test(rawText)) {
      throw new Error('Server mengembalikan halaman Login. Pastikan Deploy Code.gs V6 diatur: Execute as = Me, Who has access = Anyone.');
    }
    throw new Error('Respons server tidak valid. Pastikan Code.gs V6 sudah di-deploy sebagai versi terbaru.');
  }

  if (!json || json.ok !== true) {
    throw new Error((json && json.error) ? json.error : 'Terjadi kesalahan pada server koperasi.');
  }
  return json.data;
}

function tampilkanBannerApi(tampil) {
  const banner = document.getElementById('bannerApiBelumDiatur');
  if (!banner) return;
  banner.classList.toggle('d-none', !tampil);
  banner.classList.toggle('d-flex', tampil);
}

async function simpanApiConfigAdmin() {
  if (!STATE.isAdmin) {
    showToast('Hanya pengelola yang dapat mengubah URL deployment.', 'danger');
    return;
  }
  const inp = document.getElementById('adminApiUrlInput');
  const url = (inp ? inp.value : '').trim();
  if (!isValidApiUrl(url)) {
    showToast('URL tidak valid. Harus diawali https://script.google.com/macros/s/... dan diakhiri /exec', 'warning');
    return;
  }

  localStorage.setItem(API_URL_STORAGE_KEY, url);
  tampilkanBannerApi(false);
  showToast('URL deployment disimpan di perangkat ini. Menghubungkan ulang...', 'info');
  await muatData('Menghubungkan ke server deployment...');
}

function resetApiConfigDefault() {
  if (!STATE.isAdmin) return;
  localStorage.removeItem(API_URL_STORAGE_KEY);
  const inp = document.getElementById('adminApiUrlInput');
  if (inp) inp.value = DEFAULT_API_URL || '';
  if (DEFAULT_API_URL) {
    showToast('Kembali menggunakan URL deployment default dari app.js.', 'info');
    muatData();
  } else {
    showToast('URL lokal dihapus. Masukkan URL Web App (/exec) baru.', 'warning');
  }
}

/**
 * ============================================================================
 * INISIALISASI APLIKASI & SEARCHABLE DROPDOWN (TOM SELECT)
 * ============================================================================
 */
function getLocalYearMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getLocalDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

window.addEventListener('DOMContentLoaded', () => {
  initProteksiAntiInspect();

  const blnNow = getLocalYearMonth();
  const thnNow = new Date().getFullYear();

  ['filterBulanInput', 'filterBulanVerif', 'filterBulanRiwayat', 'opsBulan', 'simpBulan', 'simpMassalBulan'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = blnNow;
  });

  ['filterTahunInput', 'filterTahunKeuangan', 'arsipTahunInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = thnNow;
  });

  const inpTglManual = document.getElementById('posTanggalManual');
  if (inpTglManual) inpTglManual.value = getLocalDateStr();

  initSearchableDropdowns();

  // Pantau overflow tab kiri/kanan saat scroll & resize
  const mainTab = document.getElementById('mainTab');
  if (mainTab) {
    mainTab.addEventListener('scroll', updateIndikatorOverflowTab, { passive: true });
  }
  window.addEventListener('resize', updateIndikatorOverflowTab);
  setTimeout(updateIndikatorOverflowTab, 120);

  // Matikan live scanner otomatis saat berpindah tab + pusatkan tab aktif ke dalam viewport
  document.querySelectorAll('#mainTab button[data-bs-toggle="pill"]').forEach(btn => {
    btn.addEventListener('shown.bs.tab', (ev) => {
      if (liveStream) hentikanScannerKamera();
      if (ev.target && ev.target.scrollIntoView) {
        ev.target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
      setTimeout(updateIndikatorOverflowTab, 260);
    });
  });

  // Matikan kamera otomatis jika Modal Scan Barcode Nota ditutup
  const modalScanNotaEl = document.getElementById('modalScanNotaBarcode');
  if (modalScanNotaEl) {
    modalScanNotaEl.addEventListener('hidden.bs.modal', () => {
      if (activeScannerMode === 'NOTA') hentikanScannerKamera();
      NOTA_SCAN_TARGET_INDEX = -1;
    });
  }

  // Auto-fokus kolom PIN saat modal login pengelola dibuka
  const modalPinEl = document.getElementById('modalPinAdmin');
  if (modalPinEl) {
    modalPinEl.addEventListener('shown.bs.modal', () => {
      const inp = document.getElementById('inputPinLogin');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
    });
  }

  window.addEventListener('afterprint', () => {
    document.body.classList.remove('mode-print-slip', 'mode-print-barcode');
  });

  if (!getApiUrl()) {
    tampilkanBannerApi(true);
  } else {
    tampilkanBannerApi(false);
    muatData();
  }
});

function initSearchableDropdowns() {
  if (typeof TomSelect === 'undefined') return;

  const renderPegawaiOption = (data, escape) => `
    <div class="ts-opt-row">
      <div>
        <div class="ts-opt-title">${escape(data.nama)}</div>
        <div class="ts-opt-sub">${escape(data.jabatan)} · ${escape(data.id)}${data.nip && data.nip !== '-' ? ' · NIP ' + escape(data.nip) : ''}</div>
      </div>
    </div>`;

  const renderPegawaiItem = (data, escape) => `
    <div><strong>${escape(data.nama)}</strong> <span class="text-muted small">(${escape(data.jabatan)})</span></div>`;

  const renderBarangOption = (data, escape) => {
    const stok = Number(data.stok) || 0;
    const stokBadge = stok <= 0
      ? '<span class="badge badge-soft-danger">Habis</span>'
      : (stok <= (Number(data.minStok) || 5)
          ? `<span class="badge badge-soft-warning">Stok ${stok}</span>`
          : `<span class="badge badge-soft-secondary">Stok ${stok}</span>`);
    return `
      <div class="ts-opt-row">
        <div>
          <div class="ts-opt-title">${escape(data.nama)}</div>
          <div class="ts-opt-sub"><code>${escape(data.barcode)}</code> · ${escape(data.kategori)}</div>
        </div>
        <div class="text-end">
          <div class="ts-opt-price num">${formatRp(data.hargaJual)}</div>
          <div>${stokBadge}</div>
        </div>
      </div>`;
  };

  const renderBarangItem = (data, escape) => `
    <div><strong>${escape(data.nama)}</strong> <span class="text-muted small">(${formatRp(data.hargaJual)})</span></div>`;

  TS.posAnggota = new TomSelect('#posAnggota', {
    valueField: 'id',
    labelField: 'nama',
    searchField: ['nama', 'jabatan', 'nip', 'id'],
    maxOptions: 500,
    placeholder: 'Ketik nama pegawai...',
    allowEmptyOption: true,
    render: {
      option: renderPegawaiOption,
      item: renderPegawaiItem,
      no_results: () => '<div class="no-results p-2 small text-muted">Pegawai tidak ditemukan</div>'
    },
    onChange: () => cekStatusWajibAnggota()
  });

  TS.posPilihBarang = new TomSelect('#posPilihBarang', {
    valueField: 'barcode',
    labelField: 'nama',
    searchField: ['nama', 'barcode', 'kategori'],
    maxOptions: 500,
    placeholder: 'Cari nama barang / ketik barcode...',
    render: {
      option: renderBarangOption,
      item: renderBarangItem,
      no_results: () => '<div class="no-results p-2 small text-muted">Barang tidak ditemukan</div>'
    },
    onChange: (barcode) => {
      if (!barcode) return;
      document.getElementById('posBarcodeInput').value = barcode;
      tambahKeKeranjangManual(false);
      TS.posPilihBarang.clear(true);
    }
  });

  TS.kulakCariBarang = new TomSelect('#kulakCariBarang', {
    valueField: 'barcode',
    labelField: 'nama',
    searchField: ['nama', 'barcode', 'kategori'],
    maxOptions: 500,
    placeholder: 'Ketik nama barang terdaftar untuk restok cepat...',
    render: {
      option: renderBarangOption,
      item: renderBarangItem,
      no_results: () => '<div class="no-results p-2 small text-muted">Barang tidak ditemukan</div>'
    },
    onChange: (barcode) => {
      if (!barcode) return;
      document.getElementById('kulakBarcode').value = barcode;
      cekBarangKulakan();
      TS.kulakCariBarang.clear(true);
      const volEl = document.getElementById('kulakVolume');
      if (volEl) { volEl.focus(); volEl.select(); }
    }
  });
  TS.kulakCariBarang.wrapper.classList.add('ts-sm');

  TS.selBarcodeBarang = new TomSelect('#selBarcodeBarang', {
    valueField: 'barcode',
    labelField: 'nama',
    searchField: ['nama', 'barcode', 'kategori'],
    maxOptions: 500,
    placeholder: 'Ketik nama atau kode barcode barang...',
    render: {
      option: renderBarangOption,
      item: renderBarangItem,
      no_results: () => '<div class="no-results p-2 small text-muted">Barang tidak ditemukan</div>'
    },
    onChange: (barcode) => {
      if (!barcode) return;
      previewBarcodeDariMaster(barcode);
    }
  });
  TS.selBarcodeBarang.wrapper.classList.add('ts-sm');

  TS.simpAnggota = new TomSelect('#simpAnggota', {
    valueField: 'id',
    labelField: 'nama',
    searchField: ['nama', 'jabatan', 'nip', 'id'],
    maxOptions: 500,
    placeholder: 'Ketik nama, jabatan, atau NIP pegawai...',
    allowEmptyOption: true,
    render: {
      option: renderPegawaiOption,
      item: renderPegawaiItem,
      no_results: () => '<div class="no-results p-2 small text-muted">Pegawai tidak ditemukan</div>'
    }
  });
  TS.simpAnggota.wrapper.classList.add('ts-sm');
}

function segarkanTomSelect(instance, options, pertahankanNilai = false) {
  if (!instance) return;
  const prevVal = pertahankanNilai ? instance.getValue() : '';
  instance.clear(true);
  instance.clearOptions();
  instance.addOptions(options);
  instance.refreshOptions(false);
  if (pertahankanNilai && prevVal && options.some(o => String(o[instance.settings.valueField]) === String(prevVal))) {
    instance.setValue(prevVal, true);
  }
}

/**
 * ============================================================================
 * ENGINE NOTIFIKASI IN-APP (TOAST + MODAL KONFIRMASI)
 * ============================================================================
 */
function setBusy(aktif, pesan = 'Menyinkronkan data koperasi...') {
  isBusy = Boolean(aktif);
  const overlay = document.getElementById('busyOverlay');
  const msgEl = document.getElementById('busyMessage');
  if (msgEl) msgEl.innerText = pesan;
  if (overlay) overlay.classList.toggle('show', isBusy);
}

function showToast(pesan, tipe = 'success', judul = '') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const mapTema = {
    success: { bg: 'bg-success text-white', icon: 'bi-check-circle-fill', label: 'Berhasil' },
    danger:  { bg: 'bg-danger text-white',  icon: 'bi-exclamation-octagon-fill', label: 'Perhatian' },
    warning: { bg: 'bg-warning text-dark',  icon: 'bi-exclamation-triangle-fill', label: 'Peringatan' },
    info:    { bg: 'bg-primary text-white', icon: 'bi-info-circle-fill', label: 'Informasi' }
  };
  const t = mapTema[tipe] || mapTema.info;
  const namaKop = (STATE && STATE.config && STATE.config.NAMA_KOPERASI) ? STATE.config.NAMA_KOPERASI : 'Koperasi Pegawai';
  const headerTitle = judul || `${namaKop} · ${t.label}`;
  const btnCloseClass = tipe === 'warning' ? 'btn-close' : 'btn-close btn-close-white';

  const toastEl = document.createElement('div');
  toastEl.className = 'toast koperasi-toast shadow mb-2';
  toastEl.setAttribute('role', 'alert');
  toastEl.setAttribute('aria-live', 'assertive');
  toastEl.setAttribute('aria-atomic', 'true');
  toastEl.innerHTML = `
    <div class="toast-header ${t.bg} py-2">
      <i class="bi ${t.icon} me-2"></i>
      <strong class="me-auto small">${escHtml(headerTitle)}</strong>
      <button type="button" class="${btnCloseClass}" data-bs-dismiss="toast" aria-label="Tutup"></button>
    </div>
    <div class="toast-body bg-white text-dark small">${escHtml(pesan)}</div>`;

  container.appendChild(toastEl);
  const bsToast = new bootstrap.Toast(toastEl, { delay: tipe === 'danger' ? 5500 : 3800 });
  toastEl.addEventListener('hidden.bs.toast', () => toastEl.remove());
  bsToast.show();
}

function tanyaKonfirmasi(pesan, opsi = {}) {
  return new Promise(resolve => {
    const modalEl = document.getElementById('modalKonfirmasi');
    const headerEl = document.getElementById('konfHeader');
    const judulEl = document.getElementById('konfJudul');
    const pesanEl = document.getElementById('konfPesan');
    const btnYa = document.getElementById('btnKonfYa');

    const bahaya = Boolean(opsi.bahaya);
    headerEl.className = bahaya ? 'modal-header bg-danger text-white py-2' : 'modal-header bg-success text-white py-2';
    judulEl.innerText = opsi.judul || (STATE.config.NAMA_KOPERASI || 'Konfirmasi');
    pesanEl.innerText = pesan;
    btnYa.className = bahaya ? 'btn btn-danger btn-sm fw-semibold' : 'btn btn-emerald btn-sm';
    btnYa.innerText = opsi.teksYa || 'Ya, Lanjutkan';

    let resolved = false;
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

    const onYa = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      modal.hide();
      resolve(true);
    };

    const onHide = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(false);
    };

    const cleanup = () => {
      btnYa.removeEventListener('click', onYa);
      modalEl.removeEventListener('hidden.bs.modal', onHide);
    };

    btnYa.addEventListener('click', onYa);
    modalEl.addEventListener('hidden.bs.modal', onHide);
    modal.show();
  });
}

/**
 * ============================================================================
 * UTILITAS UMUM
 * ============================================================================
 */
function formatRp(angka) {
  return 'Rp' + (Number(angka) || 0).toLocaleString('id-ID');
}

function escHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escJsAttr(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, ' ');
}

function bukaTab(btnId) {
  const btn = document.getElementById(btnId);
  if (btn) bootstrap.Tab.getOrCreateInstance(btn).show();
}

function playBeep(frekuensi = 1050, durasiMs = 110) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frekuensi, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + durasiMs / 1000);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + durasiMs / 1000);
  } catch (e) {}
}

function sinkronFilterBulan(val) {
  if (!val) return;
  ['filterBulanInput', 'filterBulanVerif', 'filterBulanRiwayat'].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value !== val) el.value = val;
  });
  muatData();
}

function sinkronFilterTahun(val) {
  if (!/^\d{4}$/.test(String(val || ''))) return;
  ['filterTahunInput', 'filterTahunKeuangan', 'arsipTahunInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el && String(el.value) !== String(val)) el.value = val;
  });
  muatData();
}

/**
 * ============================================================================
 * SINKRONISASI DATA SERVER & OTORISASI PENGELOLA (PIN)
 * ============================================================================
 */
async function muatData(pesanLoading) {
  if (!getApiUrl()) {
    tampilkanBannerApi(true);
    return;
  }
  setBusy(true, pesanLoading || 'Menyinkronkan data koperasi...');
  const bln = document.getElementById('filterBulanInput').value || getLocalYearMonth();
  const thn = document.getElementById('filterTahunInput').value || String(new Date().getFullYear());

  try {
    const data = await callServer('getAppData', bln, thn, PIN_PENGELOLA_AKTIF);
    tampilkanBannerApi(false);
    renderApp(data);
  } catch (err) {
    setBusy(false);
    showToast(err.message || 'Gagal memuat data koperasi.', 'danger');
  }
}

async function prosesLoginAdmin() {
  if (isBusy) return;
  const pin = document.getElementById('inputPinLogin').value.trim();
  if (!pin) {
    showToast('Masukkan PIN Pengelola terlebih dahulu.', 'warning');
    return;
  }

  setBusy(true, 'Memverifikasi PIN Pengelola...');
  try {
    const res = await callServer('verifikasiPinAdmin', pin);
    if (res.sukses) {
      PIN_PENGELOLA_AKTIF = pin;
      document.getElementById('inputPinLogin').value = '';
      bootstrap.Modal.getOrCreateInstance(document.getElementById('modalPinAdmin')).hide();
      showToast(res.pesan, 'success');
      await muatData('Membuka menu pengelola...');
    } else {
      setBusy(false);
      showToast(res.pesan, 'danger');
      const inp = document.getElementById('inputPinLogin');
      if (inp) { inp.select(); inp.focus(); }
    }
  } catch (err) {
    setBusy(false);
    showToast('Gagal verifikasi PIN: ' + (err.message || err), 'danger');
  }
}

function logoutAdmin() {
  PIN_PENGELOLA_AKTIF = '';
  if (liveStream) hentikanScannerKamera();
  // Reset saklar tanggal manual kasir saat pengelola keluar
  const chkTgl = document.getElementById('chkPosTanggalManual');
  if (chkTgl) {
    chkTgl.checked = false;
    toggleTanggalManualPos();
  }
  bukaTab('btn-tab-kasir');
  showToast('Mode Pengelola telah dikunci kembali ke Mode Kasir.', 'info');
  muatData('Mengunci sesi pengelola...');
}

function aturVisibilitasMenu(data) {
  const isAdmin = Boolean(data.isAdmin);
  const cfg = data.config;

  document.body.classList.toggle('is-admin', isAdmin);

  const tampilSHU = isAdmin || cfg.TAMPILKAN_SHU_PUBLIK === 'YA';
  const tampilWajib = isAdmin || cfg.TAMPILKAN_WAJIB_PUBLIK === 'YA';
  document.getElementById('nav-shu').classList.toggle('d-none', !tampilSHU);
  document.getElementById('nav-wajib').classList.toggle('d-none', !tampilWajib);

  document.getElementById('btnLoginAdmin').classList.toggle('d-none', isAdmin);
  document.getElementById('btnLogoutAdmin').classList.toggle('d-none', !isAdmin);

  const badge = document.getElementById('badgeMode');
  if (badge) {
    if (isAdmin) {
      badge.className = 'badge bg-warning text-dark fw-bold px-2 px-sm-3 py-1 py-sm-2 rounded-pill d-none d-sm-inline-flex align-items-center';
      badge.innerHTML = '<i class="bi bi-shield-check me-1"></i> Pengelola';
    } else {
      badge.className = 'badge bg-white text-success fw-semibold px-2 px-sm-3 py-1 py-sm-2 rounded-pill d-none d-sm-inline-flex align-items-center';
      badge.innerHTML = '<i class="bi bi-cart3 me-1"></i> Mode Kasir';
    }
  }

  // Banner saran migrasi V5 -> V6
  const bannerMig = document.getElementById('bannerMigrasiV6');
  if (bannerMig) {
    const showMig = isAdmin && Boolean(data.perluMigrasiV6);
    bannerMig.classList.toggle('d-none', !showMig);
    bannerMig.classList.toggle('d-flex', showMig);
  }

  // Banner stok menipis
  const banner = document.getElementById('bannerStokMenipis');
  if (isAdmin && data.stokMenipis && data.stokMenipis.length > 0) {
    const contoh = data.stokMenipis.slice(0, 3).map(b => `${b.nama} (${b.stok})`).join(', ');
    const sisa = data.stokMenipis.length > 3 ? ` +${data.stokMenipis.length - 3} lainnya` : '';
    document.getElementById('txtRingkasanMenipis').innerText = `${data.stokMenipis.length} barang: ${contoh}${sisa}.`;
    banner.classList.remove('d-none');
    banner.classList.add('d-flex');
  } else {
    banner.classList.add('d-none');
    banner.classList.remove('d-flex');
  }

  if (isAdmin) {
    document.getElementById('setTampilSHU').checked = (cfg.TAMPILKAN_SHU_PUBLIK === 'YA');
    document.getElementById('setTampilWajib').checked = (cfg.TAMPILKAN_WAJIB_PUBLIK === 'YA');
    document.getElementById('setTampilNotifKasir').checked = (cfg.TAMPILKAN_INFO_WAJIB_KASIR === 'YA');
    document.getElementById('setNamaKoperasi').value = cfg.NAMA_KOPERASI;
    document.getElementById('setWajibBulanan').value = cfg.WAJIB_BELANJA_BULANAN;
    document.getElementById('setPersenSHU').value = cfg.PERSEN_SHU_ANGGOTA;
    document.getElementById('setPersenJasaBelanja').value = cfg.PERSEN_JASA_BELANJA;
    document.getElementById('setPersenJasaSimpanan').value = cfg.PERSEN_JASA_SIMPANAN;
    document.getElementById('setPesanWaWajib').value = cfg.PESAN_WA_WAJIB || '';
    document.getElementById('setPesanWaBon').value = cfg.PESAN_WA_BON || '';
    document.getElementById('setPinBaru').value = '';

    // Status Gemini API Key (untuk Scan Nota AI)
    const hasKey = Boolean(cfg.HAS_GEMINI_API_KEY);
    const badgeGem = document.getElementById('badgeStatusGeminiAdmin');
    const badgeNota = document.getElementById('badgeStatusAiNota');
    if (badgeGem) {
      badgeGem.className = hasKey ? 'badge badge-soft-success' : 'badge badge-soft-warning';
      badgeGem.innerText = hasKey ? 'Key Tersimpan' : 'Belum Diatur';
    }
    if (badgeNota) {
      badgeNota.className = hasKey ? 'badge badge-soft-success' : 'badge badge-soft-warning';
      badgeNota.innerText = hasKey ? 'AI Siap' : 'Atur API Key di Panel Admin';
    }
    const inpGem = document.getElementById('setGeminiApiKey');
    const chkDelGem = document.getElementById('chkHapusGeminiKey');
    if (inpGem) inpGem.value = '';
    if (chkDelGem) chkDelGem.checked = false;

    // Link Deployment (di dalam Panel Admin)
    const inpApiAdmin = document.getElementById('adminApiUrlInput');
    const txtApiAdmin = document.getElementById('txtStatusApiAdmin');
    if (inpApiAdmin) inpApiAdmin.value = getApiUrl();
    if (txtApiAdmin) {
      const isCustom = Boolean((localStorage.getItem(API_URL_STORAGE_KEY) || '').trim());
      txtApiAdmin.innerText = isCustom
        ? 'Menggunakan URL kustom tersimpan di perangkat ini.'
        : 'Menggunakan URL default dari app.js.';
    }
  }

  // Perbarui indikator overflow tab kiri/kanan karena jumlah tab admin berubah
  setTimeout(updateIndikatorOverflowTab, 80);
}

function renderApp(data) {
  setBusy(false);
  STATE = data;

  const namaKop = data.config.NAMA_KOPERASI || 'Koperasi Pegawai Madrasah';
  document.getElementById('txtNamaKoperasi').innerText = namaKop;
  document.title = `${namaKop} — Sistem Terpadu V6`;
  document.getElementById('txtTargetWajibLabel').innerText = formatRp(data.config.WAJIB_BELANJA_BULANAN);
  aturVisibilitasMenu(data);

  // Segarkan Tom Select
  const pegawaiAktif = (data.anggotaList || []).filter(a => a.status === 'Aktif');
  const daftarPegawaiKasir = data.isAdmin ? (data.anggotaList || []) : pegawaiAktif;
  segarkanTomSelect(TS.posAnggota, daftarPegawaiKasir, true);
  segarkanTomSelect(TS.simpAnggota, pegawaiAktif, true);
  cekStatusWajibAnggota();

  const semuaBarang = data.barangList || [];
  segarkanTomSelect(TS.posPilihBarang, semuaBarang, false);
  segarkanTomSelect(TS.kulakCariBarang, semuaBarang, false);
  segarkanTomSelect(TS.selBarcodeBarang, semuaBarang, true);

  renderTabelWajibBelanja();
  renderTabSHU();

  if (data.isAdmin) {
    renderTabVerifikasi();
    renderTabelRiwayat();
    renderTabKeuangan();
    renderMasterBarang();
    renderRiwayatHarga();
    renderMasterAnggota();
    renderStokMenipis();
    renderLogOpname();
  }
}

/**
 * ============================================================================
 * MODUL 1: KASIR BELANJA (HP 1 LAYAR, TUNAI/BON, TANGGAL MANUAL ADMIN)
 * ============================================================================
 */
function pilihMetodeBayar(metode) {
  const clean = metode === 'Bon' ? 'Bon' : 'Tunai';
  const hidden = document.getElementById('posMetode');
  const btnTunai = document.getElementById('btnMetodeTunai');
  const btnBon = document.getElementById('btnMetodeBon');
  if (hidden) hidden.value = clean;
  if (btnTunai) btnTunai.className = clean === 'Tunai' ? 'pay-toggle-btn active-tunai' : 'pay-toggle-btn';
  if (btnBon) btnBon.className = clean === 'Bon' ? 'pay-toggle-btn active-bon' : 'pay-toggle-btn';
}

function toggleTanggalManualPos() {
  const chk = document.getElementById('chkPosTanggalManual');
  const wrap = document.getElementById('wrapPosTanggalManual');
  const inp = document.getElementById('posTanggalManual');
  const badge = document.getElementById('badgeInfoTglPos');
  if (!chk || !wrap || !inp) return;

  if (chk.checked) {
    // Otomatis ke tanggal terakhir input manual (atau hari ini jika belum pernah)
    const lastManual = localStorage.getItem(LAST_MANUAL_DATE_KEY) || getLocalDateStr();
    inp.value = lastManual;
    wrap.classList.remove('d-none');
    if (badge) {
      badge.className = 'badge badge-soft-primary';
      badge.innerText = 'Tgl Manual: ' + lastManual;
    }
  } else {
    inp.value = getLocalDateStr();
    wrap.classList.add('d-none');
    if (badge) {
      badge.className = 'badge badge-soft-secondary';
      badge.innerText = 'Hari Ini';
    }
  }
}

function simpanPreferensiTglManual() {
  const inp = document.getElementById('posTanggalManual');
  const badge = document.getElementById('badgeInfoTglPos');
  if (!inp || !inp.value) return;
  localStorage.setItem(LAST_MANUAL_DATE_KEY, inp.value);
  if (badge) {
    badge.className = 'badge badge-soft-primary';
    badge.innerText = 'Tgl Manual: ' + inp.value;
  }
}

function getSelectedPosAnggotaId() {
  return TS.posAnggota ? String(TS.posAnggota.getValue() || '') : (document.getElementById('posAnggota').value || '');
}

function cekStatusWajibAnggota() {
  const id = getSelectedPosAnggotaId();
  const box = document.getElementById('infoWajibPos');
  if (!id || (!STATE.isAdmin && STATE.config.TAMPILKAN_INFO_WAJIB_KASIR !== 'YA')) {
    box.classList.add('d-none');
    return;
  }

  const rekap = (STATE.rekapWajib || []).find(r => r.id === id);
  if (!rekap) {
    box.classList.add('d-none');
    return;
  }

  box.classList.remove('d-none');
  if (rekap.kurangWajib === 0) {
    box.className = 'alert alert-success py-1 px-2 small mb-0';
    box.innerHTML = `<i class="bi bi-check-circle-fill me-1"></i> Wajib bulan ini terpenuhi (<strong class="num">${formatRp(rekap.belanjaBulanIni)}</strong>).`;
  } else {
    box.className = 'alert alert-warning py-1 px-2 small mb-0';
    box.innerHTML = `<i class="bi bi-exclamation-triangle-fill me-1"></i> Bulan ini <strong class="num">${formatRp(rekap.belanjaBulanIni)}</strong> · Kurang <strong class="num">${formatRp(rekap.kurangWajib)}</strong>.`;
  }
}

function handleEnterPos(e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    tambahKeKeranjangManual(false);
  }
}

function tambahKeKeranjangManual(dariKamera = false) {
  const inputEl = document.getElementById('posBarcodeInput');
  const kode = inputEl.value.trim();
  const qty = parseInt(document.getElementById('posQtyInput').value, 10) || 1;
  if (!kode) return;

  if (qty <= 0) {
    showToast('Volume barang minimal 1 unit.', 'warning');
    return;
  }

  const brg = (STATE.barangList || []).find(b => b.barcode === kode);
  if (!brg) {
    playBeep(320, 220);
    if (dariKamera) setStatusLiveScan('POS', `Barcode "${kode}" belum terdaftar!`, true);
    showToast(`Barcode "${kode}" belum terdaftar di Master Barang.`, 'warning');
    inputEl.value = '';
    if (!dariKamera) inputEl.focus();
    return;
  }

  const chkManual = document.getElementById('chkPosTanggalManual');
  const chkPotong = document.getElementById('chkPosPotongStok');
  const wajibCekStok = !(STATE.isAdmin && chkManual && chkManual.checked && chkPotong && !chkPotong.checked);

  const existing = KERANJANG.find(k => k.barcode === kode);
  const totalQtyBaru = (existing ? existing.qty : 0) + qty;
  if (wajibCekStok && totalQtyBaru > brg.stok) {
    playBeep(320, 220);
    if (dariKamera) setStatusLiveScan('POS', `Stok "${brg.nama}" tersisa ${brg.stok} unit!`, true);
    showToast(`Stok "${brg.nama}" hanya tersisa ${brg.stok} unit.`, 'warning');
    inputEl.value = '';
    return;
  }

  if (existing) {
    existing.qty = totalQtyBaru;
  } else {
    KERANJANG.push({
      barcode: brg.barcode,
      nama: brg.nama,
      hargaJual: brg.hargaJual,
      qty: qty
    });
  }

  playBeep(1150, 95);
  if (dariKamera) {
    setStatusLiveScan('POS', `+${qty} ${brg.nama} (${formatRp(brg.hargaJual)})`, false);
  }

  inputEl.value = '';
  document.getElementById('posQtyInput').value = 1;
  renderKeranjang();
  if (!dariKamera) inputEl.focus();
}

function ubahQtyKeranjang(index, delta) {
  const item = KERANJANG[index];
  if (!item) return;
  const brg = (STATE.barangList || []).find(b => b.barcode === item.barcode);
  const nextQty = item.qty + delta;
  const chkManual = document.getElementById('chkPosTanggalManual');
  const chkPotong = document.getElementById('chkPosPotongStok');
  const wajibCekStok = !(STATE.isAdmin && chkManual && chkManual.checked && chkPotong && !chkPotong.checked);

  if (nextQty <= 0) {
    KERANJANG.splice(index, 1);
  } else if (wajibCekStok && brg && nextQty > brg.stok) {
    showToast(`Melebihi stok tersedia (${brg.stok} unit).`, 'warning');
  } else {
    item.qty = nextQty;
  }
  renderKeranjang();
}

function kosongkanKeranjang() {
  KERANJANG = [];
  renderKeranjang();
}

function renderKeranjang() {
  const tbody = document.getElementById('tabelKeranjang');
  const badgeItem = document.getElementById('badgeJumlahItem');
  const txtQty = document.getElementById('txtRingkasanQty');

  if (KERANJANG.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="text-center text-muted py-4 cart-empty-cell">
          <i class="bi bi-upc-scan fs-4 d-block mb-1 opacity-50"></i>
          Belum ada barang. Buka kamera atau cari barang di atas.
        </td>
      </tr>`;
    document.getElementById('txtTotalKeranjang').innerText = 'Rp0';
    if (badgeItem) badgeItem.innerText = '0 item';
    if (txtQty) txtQty.innerText = '0 unit barang';
    return;
  }

  let total = 0;
  let totalUnit = 0;
  tbody.innerHTML = '';

  KERANJANG.forEach((item, idx) => {
    const sub = item.hargaJual * item.qty;
    total += sub;
    totalUnit += item.qty;
    tbody.innerHTML += `
      <tr>
        <td>
          <div class="fw-semibold lh-sm">${escHtml(item.nama)}</div>
          <small class="text-muted d-sm-none num">${formatRp(item.hargaJual)}</small>
          <small class="text-muted d-none d-sm-inline"><code>${escHtml(item.barcode)}</code></small>
        </td>
        <td class="text-end num d-none d-sm-table-cell">${formatRp(item.hargaJual)}</td>
        <td class="text-center">
          <div class="qty-stepper">
            <button type="button" onclick="ubahQtyKeranjang(${idx}, -1)" aria-label="Kurangi">−</button>
            <span class="num">${item.qty}</span>
            <button type="button" onclick="ubahQtyKeranjang(${idx}, 1)" aria-label="Tambah">+</button>
          </div>
        </td>
        <td class="text-end fw-bold num">${formatRp(sub)}</td>
        <td class="text-end">
          <button type="button" class="btn btn-sm text-danger p-0" onclick="ubahQtyKeranjang(${idx}, -9999)" title="Hapus">
            <i class="bi bi-trash3"></i>
          </button>
        </td>
      </tr>`;
  });

  document.getElementById('txtTotalKeranjang').innerText = formatRp(total);
  if (badgeItem) badgeItem.innerText = `${KERANJANG.length} jenis`;
  if (txtQty) txtQty.innerText = `${totalUnit} unit barang`;
}

async function prosesCheckout() {
  if (isBusy) return;
  const idAnggota = getSelectedPosAnggotaId();
  if (!idAnggota) {
    showToast('Pilih nama pegawai terlebih dahulu sebelum menyimpan transaksi.', 'warning');
    if (TS.posAnggota) TS.posAnggota.focus();
    return;
  }
  if (KERANJANG.length === 0) {
    showToast('Keranjang belanja masih kosong.', 'warning');
    return;
  }

  const ang = (STATE.anggotaList || []).find(a => a.id === idAnggota);
  const chkManual = document.getElementById('chkPosTanggalManual');
  const inpManual = document.getElementById('posTanggalManual');
  const chkPotong = document.getElementById('chkPosPotongStok');
  const pakaiTanggalManual = Boolean(STATE.isAdmin && chkManual && chkManual.checked && inpManual && inpManual.value);

  const payload = {
    idAnggota: idAnggota,
    namaAnggota: ang ? ang.nama : idAnggota,
    metodeBayar: document.getElementById('posMetode').value || 'Tunai',
    tanggalManual: pakaiTanggalManual ? inpManual.value : '',
    potongStok: pakaiTanggalManual ? Boolean(chkPotong && chkPotong.checked) : true,
    items: KERANJANG.map(k => ({ barcode: k.barcode, qty: k.qty }))
  };

  setBusy(true, 'Menyimpan transaksi...');
  try {
    const res = await callServer('simpanTransaksiBelanja', payload, PIN_PENGELOLA_AKTIF);
    if (pakaiTanggalManual && inpManual.value) {
      localStorage.setItem(LAST_MANUAL_DATE_KEY, inpManual.value);
    }
    playBeep(1400, 140);
    kosongkanKeranjang();
    showToast(res.pesan, 'success', 'Transaksi Berhasil');
    await muatData('Memperbarui stok & rekap...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan transaksi: ' + (err.message || err), 'danger');
  }
}

function renderTabelWajibBelanja() {
  const tbody = document.getElementById('bodyWajibBelanja');
  if (!tbody) return;
  const kw = (document.getElementById('cariWajib')?.value || '').toLowerCase().trim();
  const list = (STATE.rekapWajib || []).filter(r => {
    if (!kw) return true;
    return r.nama.toLowerCase().includes(kw) || r.jabatan.toLowerCase().includes(kw) || r.id.toLowerCase().includes(kw);
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Tidak ada data pegawai yang cocok</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  list.forEach(r => {
    const lunas = r.statusWajib === 'Terpenuhi';
    const btnWa = !lunas
      ? `<button type="button" class="btn btn-success btn-sm" onclick="kirimWaWajib('${escJsAttr(r.id)}')" title="Kirim pengingat WhatsApp">
           <i class="bi bi-whatsapp me-1"></i> Ingatkan
         </button>`
      : '<span class="text-muted small">—</span>';

    tbody.innerHTML += `
      <tr>
        <td><code>${escHtml(r.id)}</code></td>
        <td class="fw-semibold">${escHtml(r.nama)}</td>
        <td class="text-muted">${escHtml(r.jabatan)}</td>
        <td class="text-end fw-bold num">${formatRp(r.belanjaBulanIni)}</td>
        <td class="text-end text-danger num">${formatRp(r.kurangWajib)}</td>
        <td class="text-center">
          <span class="badge ${lunas ? 'badge-soft-success' : 'badge-soft-warning'} px-2 py-1">
            ${lunas ? 'Terpenuhi' : 'Kurang ' + formatRp(r.kurangWajib)}
          </span>
        </td>
        <td class="text-center admin-only no-print">${btnWa}</td>
      </tr>`;
  });
}

/**
 * ============================================================================
 * MODUL 2: LIVE BARCODE SCANNER (ENHANCE DEFAULT MATI — MENDUKUNG POS/KULAK/NOTA)
 * ============================================================================
 */
function getFormatBarcodeDidukung_() {
  if (typeof Html5QrcodeSupportedFormats === 'undefined') return undefined;
  return [
    Html5QrcodeSupportedFormats.EAN_13,
    Html5QrcodeSupportedFormats.EAN_8,
    Html5QrcodeSupportedFormats.CODE_128,
    Html5QrcodeSupportedFormats.CODE_39,
    Html5QrcodeSupportedFormats.UPC_A,
    Html5QrcodeSupportedFormats.UPC_E,
    Html5QrcodeSupportedFormats.ITF,
    Html5QrcodeSupportedFormats.CODABAR,
    Html5QrcodeSupportedFormats.QR_CODE
  ];
}

async function initDecoders_() {
  if (!nativeDetectorChecked) {
    nativeDetectorChecked = true;
    if (typeof window.BarcodeDetector !== 'undefined') {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        if (supported.includes('ean_13') && supported.includes('code_128')) {
          const wanted = ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf', 'codabar', 'qr_code']
            .filter(f => supported.includes(f));
          nativeBarcodeDetector = new window.BarcodeDetector({ formats: wanted });
        }
      } catch (e) {
        nativeBarcodeDetector = null;
      }
    }
  }

  if (!zxingDecoder && typeof Html5Qrcode !== 'undefined') {
    const formats = getFormatBarcodeDidukung_();
    try {
      zxingDecoder = formats
        ? new Html5Qrcode('qrDecoderHidden', { formatsToSupport: formats, verbose: false })
        : new Html5Qrcode('qrDecoderHidden', { verbose: false });
    } catch (e) {
      zxingDecoder = new Html5Qrcode('qrDecoderHidden');
    }
  }
}

function setStatusLiveScan(mode, teks, isError = false) {
  const el = document.getElementById(`statusScan${mode}`);
  if (!el) return;
  el.className = isError ? 'text-warning fw-semibold' : 'text-white';
  el.innerText = teks;
}

function perbaruiTampilanVideo_(mode) {
  if (liveVideoEl) {
    liveVideoEl.style.transform = `scale(${digitalZoomLevel})`;
    liveVideoEl.classList.toggle('enhanced-preview', autoEnhanceAktif);
  }
  const btnEnh = document.getElementById(`btnEnhance${mode}`);
  const badgeEnh = document.getElementById(`badgeEnhance${mode}`);
  if (btnEnh) {
    btnEnh.className = autoEnhanceAktif ? 'btn btn-success btn-sm' : 'btn btn-outline-secondary btn-sm';
  }
  if (badgeEnh) {
    badgeEnh.className = autoEnhanceAktif ? 'badge bg-success flex-shrink-0' : 'badge bg-secondary flex-shrink-0';
    badgeEnh.innerText = autoEnhanceAktif ? `Enhance ON (${digitalZoomLevel}x)` : `Normal (${digitalZoomLevel}x)`;
  }
}

function toggleAutoEnhance(mode) {
  autoEnhanceAktif = !autoEnhanceAktif;
  perbaruiTampilanVideo_(mode);
  showToast(
    autoEnhanceAktif
      ? 'Auto-Enhance dinyalakan (Kontras & Ketajaman Tinggi).'
      : 'Auto-Enhance dimatikan (Mode kamera normal).',
    'info'
  );
}

function aturZoomScanner(mode, val) {
  const z = parseFloat(val) || 1;
  digitalZoomLevel = Math.min(2.5, Math.max(1, z));
  ['POS', 'KULAK', 'NOTA'].forEach(m => {
    const sel = document.getElementById(`zoomSelect${m}`);
    if (sel) sel.value = String(digitalZoomLevel);
  });
  perbaruiTampilanVideo_(mode);
}

function resetUiKamera_(mode) {
  const shell = document.getElementById(`scannerShell${mode}`);
  const reader = document.getElementById(`reader${mode}`);
  const btn = document.getElementById(`btnCam${mode}`);
  const torchBtn = document.getElementById(`btnTorch${mode}`);

  if (shell && mode !== 'NOTA') shell.classList.remove('active');
  if (reader) reader.innerHTML = '';
  if (btn) {
    btn.className = mode === 'POS' ? 'btn btn-emerald btn-sm py-1 px-2' : 'btn btn-emerald btn-sm';
    btn.innerHTML = mode === 'POS'
      ? '<i class="bi bi-camera-video-fill me-1"></i> Buka Kamera'
      : '<i class="bi bi-camera-video-fill me-1"></i> Live Scan Barcode';
  }
  if (torchBtn) {
    torchBtn.classList.add('d-none');
    torchBtn.classList.remove('btn-warning', 'text-dark');
    torchBtn.classList.add('btn-outline-warning');
  }
  isTorchOn = false;
}

function hentikanScannerKamera() {
  scanSessionId += 1;
  if (scanLoopTimer) {
    clearTimeout(scanLoopTimer);
    scanLoopTimer = null;
  }
  isDecodingFrame = false;

  const prevMode = activeScannerMode;
  if (liveStream) {
    try { liveStream.getTracks().forEach(t => t.stop()); } catch (e) {}
    liveStream = null;
  }
  if (liveVideoEl) {
    try { liveVideoEl.srcObject = null; } catch (e) {}
    liveVideoEl = null;
  }

  activeScannerMode = null;
  activeCameraId = null;

  if (prevMode) resetUiKamera_(prevMode);
  return Promise.resolve();
}

function toggleCameraScanner(mode) {
  if (isCameraTransitioning) return;

  if (liveStream && activeScannerMode === mode) {
    hentikanScannerKamera();
    return;
  }

  if (liveStream) hentikanScannerKamera();
  mulaiKameraLive_(mode, null);
}

function gantiKameraAktif(mode, deviceId) {
  if (!deviceId || isCameraTransitioning || deviceId === activeCameraId) return;
  hentikanScannerKamera();
  mulaiKameraLive_(mode, deviceId);
}

async function mulaiKameraLive_(mode, preferredDeviceId) {
  if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    showToast('Live Scanner membutuhkan halaman HTTPS (GitHub Pages).', 'danger');
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Browser tidak mendukung akses kamera live. Gunakan Chrome atau Safari terbaru.', 'danger');
    return;
  }

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const readerId = `reader${mode}`;
  const shell = document.getElementById(`scannerShell${mode}`);
  const btn = document.getElementById(`btnCam${mode}`);
  const mySession = ++scanSessionId;

  isCameraTransitioning = true;
  isTorchOn = false;
  activeScannerMode = mode;

  // ENHANCE DEFAULT MATI & ZOOM DEFAULT 1x setiap kali membuka kamera baru
  if (!preferredDeviceId) {
    autoEnhanceAktif = false;
    digitalZoomLevel = 1;
    const zEl = document.getElementById(`zoomSelect${mode}`);
    if (zEl) zEl.value = '1';
  }

  if (shell) shell.classList.add('active');
  if (btn) {
    btn.className = mode === 'POS' ? 'btn btn-danger btn-sm py-1 px-2' : 'btn btn-danger btn-sm';
    btn.innerHTML = '<i class="bi bi-camera-video-off-fill me-1"></i> Tutup';
  }
  setStatusLiveScan(mode, 'Membuka kamera...');

  try {
    await initDecoders_();

    const videoReq = { width: { ideal: 1280 }, height: { ideal: 720 } };
    if (preferredDeviceId) {
      videoReq.deviceId = { exact: preferredDeviceId };
    } else if (isMobile) {
      videoReq.facingMode = { ideal: 'environment' };
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: videoReq, audio: false });
    } catch (e1) {
      const fallbackVideo = preferredDeviceId ? { deviceId: { ideal: preferredDeviceId } } : true;
      stream = await navigator.mediaDevices.getUserMedia({ video: fallbackVideo, audio: false });
    }

    if (mySession !== scanSessionId) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }

    liveStream = stream;
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      const settings = videoTrack.getSettings ? videoTrack.getSettings() : {};
      if (settings.deviceId) activeCameraId = settings.deviceId;
      await terapkanOptimasiTrack_(videoTrack);
    }

    const readerEl = document.getElementById(readerId);
    readerEl.innerHTML = '';
    const video = document.createElement('video');
    video.className = 'scanner-video';
    video.setAttribute('playsinline', 'true');
    video.setAttribute('autoplay', 'true');
    video.muted = true;
    video.srcObject = stream;
    readerEl.appendChild(video);
    liveVideoEl = video;

    await video.play();
    if (mySession !== scanSessionId) return;

    perbaruiTampilanVideo_(mode);
    muatDaftarKameraDanSenter_(mode, videoTrack);

    isCameraTransitioning = false;
    setStatusLiveScan(mode, 'Arahkan barcode ke kotak hijau...');

    decodePassCounter = 0;
    jadwalkanSiklusScan_(mode, mySession);
  } catch (err) {
    tanganiGagalKameraLive_(mode, err);
  }
}

async function terapkanOptimasiTrack_(track) {
  if (!track || !track.getCapabilities || !track.applyConstraints) return;
  try {
    const caps = track.getCapabilities();
    const adv = {};
    if (caps.focusMode && caps.focusMode.includes('continuous')) adv.focusMode = 'continuous';
    if (caps.exposureMode && caps.exposureMode.includes('continuous')) adv.exposureMode = 'continuous';
    if (Object.keys(adv).length > 0) {
      await track.applyConstraints({ advanced: [adv] });
    }
  } catch (e) {}
}

function jadwalkanSiklusScan_(mode, sessionId) {
  if (sessionId !== scanSessionId || !liveStream) return;
  scanLoopTimer = setTimeout(async () => {
    if (sessionId !== scanSessionId || !liveStream) return;
    if (!isDecodingFrame && liveVideoEl && liveVideoEl.readyState >= 2 && liveVideoEl.videoWidth > 0) {
      isDecodingFrame = true;
      try {
        await prosesSatuFrameEnhanced_(mode, sessionId);
      } finally {
        isDecodingFrame = false;
      }
    }
    jadwalkanSiklusScan_(mode, sessionId);
  }, 190);
}

async function prosesSatuFrameEnhanced_(mode, sessionId) {
  if (!liveVideoEl || sessionId !== scanSessionId) return;

  const vw = liveVideoEl.videoWidth;
  const vh = liveVideoEl.videoHeight;
  if (!vw || !vh) return;

  const cropW = Math.max(160, Math.floor((vw * 0.88) / digitalZoomLevel));
  const cropH = Math.max(100, Math.floor((vh * 0.62) / digitalZoomLevel));
  const sx = Math.max(0, Math.floor((vw - cropW) / 2));
  const sy = Math.max(0, Math.floor((vh - cropH) / 2));

  const targetW = Math.min(680, Math.max(420, cropW));
  const targetH = Math.max(140, Math.round((cropH / cropW) * targetW));

  if (!enhanceCanvas) {
    enhanceCanvas = document.createElement('canvas');
    enhanceCtx = enhanceCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (enhanceCanvas.width !== targetW || enhanceCanvas.height !== targetH) {
    enhanceCanvas.width = targetW;
    enhanceCanvas.height = targetH;
  }

  enhanceCtx.imageSmoothingEnabled = true;
  enhanceCtx.imageSmoothingQuality = 'high';
  enhanceCtx.drawImage(liveVideoEl, sx, sy, cropW, cropH, 0, 0, targetW, targetH);

  decodePassCounter += 1;

  if (autoEnhanceAktif) {
    const imgData = enhanceCtx.getImageData(0, 0, targetW, targetH);
    const useBinarize = (decodePassCounter % 2 === 1);
    jalankanFilterAutoEnhance_(imgData.data, targetW, targetH, useBinarize);
    enhanceCtx.putImageData(imgData, 0, 0);
  }

  let decodedText = '';

  if (nativeBarcodeDetector) {
    try {
      const results = await nativeBarcodeDetector.detect(enhanceCanvas);
      if (results && results.length > 0 && results[0].rawValue) {
        decodedText = results[0].rawValue;
      }
    } catch (e) {}
  }

  if (!decodedText && zxingDecoder && sessionId === scanSessionId) {
    decodedText = await decodeCanvasViaZxing_(enhanceCanvas);
  }

  if (decodedText && sessionId === scanSessionId) {
    tanganiHasilScanSukses_(mode, decodedText);
  }
}

function jalankanFilterAutoEnhance_(rgba, w, h, binarize) {
  const len = w * h;
  const gray = new Uint8Array(len);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < len; i++, p += 4) {
    const lum = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    gray[i] = lum;
    hist[lum]++;
  }

  const clipLow = Math.floor(len * 0.02);
  const clipHigh = Math.floor(len * 0.98);
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= clipLow) { lo = v; break; }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= clipHigh) { hi = v; break; }
  }

  const range = Math.max(12, hi - lo);
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const s = ((v - lo) * 255) / range;
    lut[v] = s <= 0 ? 0 : (s >= 255 ? 255 : s | 0);
  }

  const stretched = new Uint8Array(len);
  let sumAll = 0;
  for (let i = 0; i < len; i++) {
    const val = lut[gray[i]];
    stretched[i] = val;
    sumAll += val;
  }

  const meanThreshold = (sumAll / len) * 0.96;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      let sharp = (stretched[idx] * 6)
        - (stretched[idx - 1] * 2)
        - (stretched[idx + 1] * 2)
        - stretched[idx - w]
        - stretched[idx + w];

      if (sharp < 0) sharp = 0;
      else if (sharp > 255) sharp = 255;

      const finalVal = binarize ? (sharp < meanThreshold ? 0 : 255) : sharp;
      const p = idx << 2;
      rgba[p] = finalVal;
      rgba[p + 1] = finalVal;
      rgba[p + 2] = finalVal;
    }
  }
}

function decodeCanvasViaZxing_(canvas) {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => {
        if (!blob || !zxingDecoder) {
          resolve('');
          return;
        }
        const frameFile = new File([blob], 'frame.png', { type: 'image/png' });
        zxingDecoder.scanFile(frameFile, false)
          .then(text => resolve(text || ''))
          .catch(() => resolve(''));
      }, 'image/png');
    } catch (e) {
      resolve('');
    }
  });
}

function tanganiHasilScanSukses_(mode, decodedText) {
  const now = Date.now();
  if (now - lastScanTimestamp < SCAN_COOLDOWN_MS) return;
  lastScanTimestamp = now;

  const cleanCode = String(decodedText || '').trim();
  if (!cleanCode) return;

  if (mode === 'POS') {
    document.getElementById('posBarcodeInput').value = cleanCode;
    tambahKeKeranjangManual(true);
  } else if (mode === 'KULAK') {
    playBeep(1150, 95);
    document.getElementById('kulakBarcode').value = cleanCode;
    cekBarangKulakan();
    setStatusLiveScan('KULAK', `Terpindai: ${cleanCode}`, false);
    showToast(`Barcode "${cleanCode}" berhasil dipindai.`, 'success');
  } else if (mode === 'NOTA') {
    playBeep(1200, 110);
    terapkanBarcodeHasilScanNota_(cleanCode);
  }
}

function muatDaftarKameraDanSenter_(mode, videoTrack) {
  const sel = document.getElementById(`camSelect${mode}`);
  const torchBtn = document.getElementById(`btnTorch${mode}`);

  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
    navigator.mediaDevices.enumerateDevices().then(allDevices => {
      const cams = allDevices.filter(d => d.kind === 'videoinput');
      if (!sel || cams.length === 0) return;
      sel.innerHTML = '';
      cams.forEach((dev, i) => {
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        opt.textContent = dev.label || `Kamera ${i + 1}`;
        sel.appendChild(opt);
      });
      if (activeCameraId) sel.value = activeCameraId;
    }).catch(() => {});
  }

  if (torchBtn && videoTrack && videoTrack.getCapabilities) {
    try {
      const caps = videoTrack.getCapabilities();
      torchBtn.classList.toggle('d-none', !caps.torch);
    } catch (e) {
      torchBtn.classList.add('d-none');
    }
  }
}

async function toggleSenterKamera(mode) {
  if (!liveStream) return;
  const track = liveStream.getVideoTracks()[0];
  const torchBtn = document.getElementById(`btnTorch${mode}`);
  try {
    const nextState = !isTorchOn;
    await track.applyConstraints({ advanced: [{ torch: nextState }] });
    isTorchOn = nextState;
    if (torchBtn) {
      torchBtn.classList.toggle('btn-warning', isTorchOn);
      torchBtn.classList.toggle('text-dark', isTorchOn);
      torchBtn.classList.toggle('btn-outline-warning', !isTorchOn);
    }
  } catch (e) {
    showToast('Senter kamera tidak didukung pada perangkat ini.', 'warning');
  }
}

function tanganiGagalKameraLive_(mode, err) {
  isCameraTransitioning = false;
  hentikanScannerKamera();
  resetUiKamera_(mode);

  const errStr = String(err || '');
  const ua = navigator.userAgent || '';
  const isInApp = /WhatsApp|Instagram|FBAN|FBAV|Line\/|Telegram|; wv\)/i.test(ua);

  if (isInApp) {
    showToast('Browser internal WhatsApp/Telegram memblokir kamera. Tekan titik tiga (⋮) lalu pilih "Buka di Chrome / Safari".', 'danger', 'Izin Kamera Diblokir');
  } else if (/NotAllowedError|Permission denied|PermissionDismissed/i.test(errStr)) {
    showToast('Izin kamera ditolak. Klik ikon gembok di bilah alamat → Izinkan Kamera → muat ulang halaman.', 'danger', 'Izin Kamera Ditolak');
  } else if (/NotFoundError|Requested device not found/i.test(errStr)) {
    showToast('Kamera tidak ditemukan pada perangkat ini.', 'warning', 'Kamera Tidak Ditemukan');
  } else {
    showToast('Gagal membuka kamera live: ' + errStr, 'danger');
  }
}

/**
 * ============================================================================
 * MODUL 3A: INPUT KULAKAN OTOMATIS DARI FOTO NOTA (AI GEMINI + SCAN BARCODE)
 * Foto hanya dikompres di memori browser & dikirim ke AI (TIDAK disimpan server)
 * ============================================================================
 */
function handlePilihFileNota(inputEl) {
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      // Kompres gambar di sisi klien (max 1400px, JPEG 82%) agar pembacaan AI cepat & hemat kuota
      const maxDim = 1400;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = c.toDataURL('image/jpeg', 0.82);

      NOTA_IMAGE_BASE64 = dataUrl.split(',')[1] || '';
      NOTA_IMAGE_MIME = 'image/jpeg';

      const prevImg = document.getElementById('imgPreviewNota');
      if (prevImg) prevImg.src = dataUrl;
      document.getElementById('notaDropPlaceholder').classList.add('d-none');
      document.getElementById('notaPreviewWrap').classList.remove('d-none');
      document.getElementById('btnProsesNotaAI').disabled = false;
      showToast('Foto nota siap dibaca. Klik "Baca Nota dengan AI".', 'info');
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

async function prosesBacaNotaAI() {
  if (isBusy) return;
  if (!NOTA_IMAGE_BASE64) {
    showToast('Upload atau foto nota kulakan terlebih dahulu.', 'warning');
    return;
  }

  setBusy(true, 'AI sedang membaca nota & mencocokkan database...');
  try {
    const res = await callServer('ekstrakNotaKulakanAI', NOTA_IMAGE_BASE64, NOTA_IMAGE_MIME, PIN_PENGELOLA_AKTIF);
    // Hapus data gambar dari memori setelah selesai dibaca (tidak perlu disimpan)
    NOTA_ITEMS = (res.items || []).map(it => ({
      checked: true,
      namaNota: it.namaNota || '',
      barcode: it.barcode || '',
      namaFinal: it.namaFinal || it.namaNota || '',
      kategori: it.kategori || 'Umum',
      qty: Number(it.qty) || 1,
      hargaKulak: Number(it.hargaKulak) || 0,
      hargaJual: Number(it.hargaJual) || 0,
      minStok: Number(it.minStok) || 5,
      cocok: Boolean(it.cocok),
      skorCocok: Number(it.skorCocok) || 0,
      kandidat: Array.isArray(it.kandidat) ? it.kandidat : []
    }));

    setBusy(false);
    document.getElementById('wrapReviewNota').classList.remove('d-none');
    renderTabelReviewNota();
    showToast(res.pesan || 'Nota berhasil diekstrak.', 'success', 'Scan Nota AI');
  } catch (err) {
    setBusy(false);
    showToast(err.message || 'Gagal membaca nota.', 'danger');
  }
}

function renderTabelReviewNota() {
  const tbody = document.getElementById('bodyReviewNota');
  const txtInfo = document.getElementById('txtRingkasanNota');
  if (!tbody) return;

  if (NOTA_ITEMS.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-3">Belum ada item nota.</td></tr>';
    if (txtInfo) txtInfo.innerText = '';
    return;
  }

  let totalCocok = 0;
  let totalBaru = 0;
  let totalModal = 0;

  const opsiMasterHtml = (selectedBarcode) => {
    let html = '<option value="">— Barang Baru (Scan Barcode) —</option>';
    (STATE.barangList || []).forEach(b => {
      const sel = b.barcode === selectedBarcode ? 'selected' : '';
      html += `<option value="${escHtml(b.barcode)}" ${sel}>${escHtml(b.nama)} [${escHtml(b.barcode)}]</option>`;
    });
    return html;
  };

  tbody.innerHTML = '';
  NOTA_ITEMS.forEach((it, idx) => {
    const isMatched = Boolean(it.barcode && (STATE.barangList || []).some(b => b.barcode === it.barcode));
    if (isMatched) totalCocok++; else totalBaru++;
    if (it.checked) totalModal += (Number(it.hargaKulak) || 0) * (Number(it.qty) || 0);

    const statusBadge = isMatched
      ? `<span class="badge badge-soft-success">Cocok DB${it.skorCocok ? ' ' + it.skorCocok + '%' : ''}</span>`
      : (it.barcode
          ? '<span class="badge badge-soft-primary">Barang Baru (Siap)</span>'
          : '<span class="badge badge-soft-warning">Belum Ada Barcode!</span>');

    tbody.innerHTML += `
      <tr class="${isMatched ? 'nota-row-matched' : 'nota-row-missing'}">
        <td>
          <input type="checkbox" class="form-check-input" ${it.checked ? 'checked' : ''} onchange="updateFieldNota(${idx}, 'checked', this.checked)">
        </td>
        <td>
          <div class="fw-semibold small">${escHtml(it.namaNota)} ${statusBadge}</div>
          <select class="form-select form-select-sm mt-1" style="font-size:0.75rem;" onchange="pilihMasterUntukBarisNota(${idx}, this.value)">
            ${opsiMasterHtml(isMatched ? it.barcode : '')}
          </select>
        </td>
        <td>
          <div class="input-group input-group-sm">
            <input type="text" class="form-control fw-semibold ${!it.barcode ? 'border-warning' : ''}" value="${escHtml(it.barcode)}" placeholder="Scan / isi..." onchange="updateFieldNota(${idx}, 'barcode', this.value.trim())">
            <button type="button" class="btn btn-outline-success" onclick="bukaScanBarcodeNota(${idx})" title="Scan barcode kemasan dengan kamera">
              <i class="bi bi-upc-scan"></i>
            </button>
            <button type="button" class="btn btn-outline-primary" onclick="autoKodeBarisNota(${idx})" title="Buat kode barcode mandiri (barang curah)">
              <i class="bi bi-magic"></i>
            </button>
          </div>
        </td>
        <td>
          <input type="text" class="form-control form-control-sm" value="${escHtml(it.namaFinal)}" onchange="updateFieldNota(${idx}, 'namaFinal', this.value.trim())">
        </td>
        <td>
          <input type="number" class="form-control form-control-sm text-center fw-bold num" min="1" value="${it.qty}" onchange="updateFieldNota(${idx}, 'qty', Number(this.value) || 1)">
        </td>
        <td>
          <input type="number" class="form-control form-control-sm text-end num" min="0" value="${it.hargaKulak}" onchange="updateFieldNota(${idx}, 'hargaKulak', Number(this.value) || 0)">
        </td>
        <td>
          <input type="number" class="form-control form-control-sm text-end fw-semibold text-success num" min="0" value="${it.hargaJual}" onchange="updateFieldNota(${idx}, 'hargaJual', Number(this.value) || 0)">
        </td>
        <td class="text-end">
          <button type="button" class="btn btn-sm text-danger p-0" onclick="hapusBarisNota(${idx})" title="Hapus baris">
            <i class="bi bi-trash3"></i>
          </button>
        </td>
      </tr>`;
  });

  if (txtInfo) {
    txtInfo.innerText = `${NOTA_ITEMS.length} item (${totalCocok} cocok DB, ${totalBaru} barang baru) · Estimasi total modal tercentang: ${formatRp(totalModal)}`;
  }
}

function pilihMasterUntukBarisNota(idx, barcode) {
  const it = NOTA_ITEMS[idx];
  if (!it) return;
  if (!barcode) {
    it.barcode = '';
    it.cocok = false;
    it.skorCocok = 0;
  } else {
    const brg = (STATE.barangList || []).find(b => b.barcode === barcode);
    if (brg) {
      it.barcode = brg.barcode;
      it.namaFinal = brg.nama;
      it.kategori = brg.kategori;
      it.hargaJual = Math.max(brg.hargaJual, it.hargaKulak);
      it.minStok = brg.minStok;
      it.cocok = true;
      it.skorCocok = 100;
    }
  }
  renderTabelReviewNota();
}

function bukaScanBarcodeNota(idx) {
  const it = NOTA_ITEMS[idx];
  if (!it) return;
  NOTA_SCAN_TARGET_INDEX = idx;
  document.getElementById('notaScanTargetLabel').innerText = `${it.namaNota} (${it.qty}x · ${formatRp(it.hargaKulak)})`;
  const inpManual = document.getElementById('notaScanManualInput');
  if (inpManual) inpManual.value = it.barcode || '';

  const modalEl = document.getElementById('modalScanNotaBarcode');
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
  setTimeout(() => {
    if (liveStream) hentikanScannerKamera();
    mulaiKameraLive_('NOTA', null);
  }, 260);
}

function terapkanBarcodeManualNota() {
  const kode = (document.getElementById('notaScanManualInput')?.value || '').trim();
  if (!kode) {
    showToast('Masukkan atau pindai kode barcode terlebih dahulu.', 'warning');
    return;
  }
  terapkanBarcodeHasilScanNota_(kode);
}

function terapkanBarcodeHasilScanNota_(kode) {
  const idx = NOTA_SCAN_TARGET_INDEX;
  if (idx < 0 || !NOTA_ITEMS[idx]) return;
  const it = NOTA_ITEMS[idx];
  it.barcode = kode;

  // Cek apakah barcode hasil scan ternyata sudah terdaftar di Master Barang
  const brg = (STATE.barangList || []).find(b => b.barcode === kode);
  if (brg) {
    it.namaFinal = brg.nama;
    it.kategori = brg.kategori;
    it.hargaJual = Math.max(brg.hargaJual, it.hargaKulak);
    it.minStok = brg.minStok;
    it.cocok = true;
    it.skorCocok = 100;
    showToast(`Barcode cocok dengan Master Barang: "${brg.nama}".`, 'success');
  } else {
    it.cocok = false;
    showToast(`Barcode baru "${kode}" diterapkan untuk "${it.namaFinal}".`, 'info');
  }

  hentikanScannerKamera();
  bootstrap.Modal.getOrCreateInstance(document.getElementById('modalScanNotaBarcode')).hide();
  renderTabelReviewNota();
}

function autoKodeBarisNota(idx) {
  const it = NOTA_ITEMS[idx];
  if (!it) return;
  let kodeBaru = '';
  for (let attempt = 0; attempt < 15; attempt++) {
    const kandidat = 'KOP' + String(Math.floor(100000 + Math.random() * 900000));
    const adaDiMaster = (STATE.barangList || []).some(b => b.barcode === kandidat);
    const adaDiNota = NOTA_ITEMS.some(n => n.barcode === kandidat);
    if (!adaDiMaster && !adaDiNota) {
      kodeBaru = kandidat;
      break;
    }
  }
  it.barcode = kodeBaru || ('KOP' + String(Date.now()).slice(-6));
  renderTabelReviewNota();
}

function updateFieldNota(idx, field, val) {
  if (!NOTA_ITEMS[idx]) return;
  NOTA_ITEMS[idx][field] = val;
  if (field === 'barcode') {
    const brg = (STATE.barangList || []).find(b => b.barcode === val);
    if (brg) {
      NOTA_ITEMS[idx].namaFinal = brg.nama;
      NOTA_ITEMS[idx].kategori = brg.kategori;
      NOTA_ITEMS[idx].cocok = true;
      NOTA_ITEMS[idx].skorCocok = 100;
    }
  }
  renderTabelReviewNota();
}

function hapusBarisNota(idx) {
  NOTA_ITEMS.splice(idx, 1);
  renderTabelReviewNota();
}

function tambahBarisNotaManual() {
  NOTA_ITEMS.push({
    checked: true,
    namaNota: 'Barang Baru',
    barcode: '',
    namaFinal: '',
    kategori: 'Umum',
    qty: 1,
    hargaKulak: 0,
    hargaJual: 0,
    minStok: 5,
    cocok: false,
    skorCocok: 0,
    kandidat: []
  });
  document.getElementById('wrapReviewNota').classList.remove('d-none');
  renderTabelReviewNota();
}

function toggleSemuaCentangNota(checked) {
  NOTA_ITEMS.forEach(it => { it.checked = Boolean(checked); });
  renderTabelReviewNota();
}

function resetReviewNota() {
  NOTA_IMAGE_BASE64 = '';
  NOTA_ITEMS = [];
  const inp = document.getElementById('inputFileNota');
  if (inp) inp.value = '';
  document.getElementById('notaDropPlaceholder').classList.remove('d-none');
  document.getElementById('notaPreviewWrap').classList.add('d-none');
  document.getElementById('btnProsesNotaAI').disabled = true;
  document.getElementById('wrapReviewNota').classList.add('d-none');
  document.getElementById('bodyReviewNota').innerHTML = '';
}

async function approveSimpanSemuaNota() {
  if (isBusy) return;
  const dipilih = NOTA_ITEMS.filter(it => it.checked);
  if (dipilih.length === 0) {
    showToast('Centang minimal 1 barang untuk di-approve ke database.', 'warning');
    return;
  }

  for (let i = 0; i < dipilih.length; i++) {
    const it = dipilih[i];
    if (!it.barcode) {
      showToast(`"${it.namaFinal || it.namaNota}" belum memiliki Barcode. Scan barcodenya dulu atau klik Auto Kode.`, 'warning');
      return;
    }
    if (!it.namaFinal) {
      showToast(`Barcode ${it.barcode} belum diisi Nama Barang Final.`, 'warning');
      return;
    }
    if ((Number(it.qty) || 0) <= 0) {
      showToast(`Qty untuk "${it.namaFinal}" harus minimal 1.`, 'warning');
      return;
    }
  }

  const totalModal = dipilih.reduce((acc, x) => acc + ((Number(x.hargaKulak) || 0) * (Number(x.qty) || 0)), 0);
  const setuju = await tanyaKonfirmasi(
    `Approve & simpan ${dipilih.length} item kulakan dari nota ke database (Total modal: ${formatRp(totalModal)})?\n\nStok barang lama akan bertambah, barang baru otomatis ditambahkan ke Master Barang.`,
    { judul: 'Approve Kulakan Nota', teksYa: 'Ya, Approve & Simpan' }
  );
  if (!setuju) return;

  const payloadItems = dipilih.map(it => ({
    barcode: it.barcode,
    nama: it.namaFinal,
    kategori: it.kategori || 'Umum',
    hargaKulak: Number(it.hargaKulak) || 0,
    hargaJual: Number(it.hargaJual) || 0,
    volume: Number(it.qty) || 1,
    minStok: Number(it.minStok) || 5
  }));

  setBusy(true, `Menyimpan ${payloadItems.length} item kulakan ke database...`);
  try {
    const res = await callServer('simpanKulakanBatch', payloadItems, PIN_PENGELOLA_AKTIF);
    resetReviewNota();
    showToast(res.pesan, 'success', 'Kulakan Nota Tersimpan');
    await muatData('Memperbarui stok & master barang...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan kulakan nota: ' + (err.message || err), 'danger');
  }
}

/**
 * ============================================================================
 * MODUL 3B: KULAKAN SATUAN & GENERATOR CETAK STIKER BARCODE
 * ============================================================================
 */
function buatKodeBarcodeMandiri() {
  let kodeBaru = '';
  for (let attempt = 0; attempt < 10; attempt++) {
    const rand = String(Math.floor(100000 + Math.random() * 900000));
    const kandidat = 'KOP' + rand;
    if (!(STATE.barangList || []).some(b => b.barcode === kandidat)) {
      kodeBaru = kandidat;
      break;
    }
  }
  if (!kodeBaru) kodeBaru = 'KOP' + String(Date.now()).slice(-6);

  document.getElementById('kulakBarcode').value = kodeBaru;
  cekBarangKulakan();

  document.getElementById('genBarcodeKode').value = kodeBaru;
  document.getElementById('genBarcodeNama').value = document.getElementById('kulakNama').value || 'Barang Curah';
  document.getElementById('genBarcodeHarga').value = document.getElementById('kulakHargaJual').value || 0;
  renderPreviewBarcode();
}

function cekBarangKulakan() {
  const kode = document.getElementById('kulakBarcode').value.trim();
  const info = document.getElementById('statusDeteksiKulak');
  if (!kode) {
    info.innerText = '';
    return;
  }

  const brg = (STATE.barangList || []).find(b => b.barcode === kode);
  if (brg) {
    document.getElementById('kulakNama').value = brg.nama;
    document.getElementById('kulakKategori').value = brg.kategori;
    document.getElementById('kulakHargaBeli').value = brg.hargaKulak;
    document.getElementById('kulakHargaJual').value = brg.hargaJual;
    document.getElementById('kulakMinStok').value = brg.minStok;
    info.className = 'd-block mt-1 text-success fw-semibold';
    info.innerText = `Barang terdaftar (Stok saat ini: ${brg.stok}). Cukup isi Volume Masuk.`;
  } else {
    info.className = 'd-block mt-1 text-primary fw-semibold';
    info.innerText = 'Barcode baru! Lengkapi nama, harga kulak, dan harga jual.';
  }
}

async function prosesSimpanKulakan() {
  if (isBusy) return;
  const payload = {
    barcode: document.getElementById('kulakBarcode').value.trim(),
    nama: document.getElementById('kulakNama').value.trim(),
    kategori: document.getElementById('kulakKategori').value.trim() || 'Umum',
    hargaKulak: document.getElementById('kulakHargaBeli').value,
    hargaJual: document.getElementById('kulakHargaJual').value,
    volume: document.getElementById('kulakVolume').value,
    minStok: document.getElementById('kulakMinStok').value
  };

  if (!payload.barcode || !payload.nama || Number(payload.volume) <= 0) {
    showToast('Barcode, Nama Barang, dan Volume Masuk (min. 1) wajib diisi.', 'warning');
    return;
  }

  setBusy(true, 'Menyimpan data kulakan & menambah stok...');
  try {
    const res = await callServer('simpanKulakan', payload, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Kulakan Tersimpan');
    if (String(payload.barcode).startsWith('KOP')) {
      document.getElementById('genBarcodeKode').value = payload.barcode;
      document.getElementById('genBarcodeNama').value = payload.nama;
      document.getElementById('genBarcodeHarga').value = payload.hargaJual;
      renderPreviewBarcode();
    }
    document.getElementById('kulakBarcode').value = '';
    document.getElementById('kulakNama').value = '';
    document.getElementById('statusDeteksiKulak').innerText = '';
    await muatData('Memperbarui daftar stok...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan kulakan: ' + (err.message || err), 'danger');
  }
}

function previewBarcodeDariMaster(kodeParam) {
  const kode = kodeParam || (TS.selBarcodeBarang ? TS.selBarcodeBarang.getValue() : '');
  if (!kode) return;
  const brg = (STATE.barangList || []).find(b => b.barcode === kode);
  if (!brg) return;
  document.getElementById('genBarcodeKode').value = brg.barcode;
  document.getElementById('genBarcodeNama').value = brg.nama;
  document.getElementById('genBarcodeHarga').value = brg.hargaJual;
  renderPreviewBarcode();
}

function renderPreviewBarcode() {
  const kode = document.getElementById('genBarcodeKode').value.trim();
  const nama = document.getElementById('genBarcodeNama').value.trim() || 'Nama Barang';
  const harga = document.getElementById('genBarcodeHarga').value || 0;

  document.getElementById('prevNamaBarcode').innerText = nama;
  document.getElementById('prevHargaBarcode').innerText = formatRp(harga);
  const svg = document.getElementById('prevSvgBarcode');
  svg.innerHTML = '';

  if (kode && typeof JsBarcode !== 'undefined') {
    try {
      JsBarcode('#prevSvgBarcode', kode, {
        format: 'CODE128',
        width: 1.6,
        height: 45,
        displayValue: true,
        fontSize: 12,
        margin: 4
      });
    } catch (e) {
      svg.innerHTML = '';
    }
  }
}

function cetakStikerBarcode() {
  const kode = document.getElementById('genBarcodeKode').value.trim();
  const nama = document.getElementById('genBarcodeNama').value.trim() || 'Barang Koperasi';
  const harga = document.getElementById('genBarcodeHarga').value || 0;
  const jumlah = Math.min(60, Math.max(1, parseInt(document.getElementById('genBarcodeJumlah').value, 10) || 12));

  if (!kode) {
    showToast('Masukkan atau pilih kode barcode terlebih dahulu.', 'warning');
    return;
  }

  const area = document.getElementById('areaCetakBarcode');
  let html = '<div class="barcode-print-grid">';
  for (let i = 0; i < jumlah; i++) {
    html += `
      <div class="barcode-sticker">
        <div style="font-weight:700; font-size:11px; margin-bottom:2px;">${escHtml(nama)}</div>
        <svg class="print-bc-item"></svg>
        <div style="font-weight:700; font-size:12px;">${formatRp(harga)}</div>
      </div>`;
  }
  html += '</div>';
  area.innerHTML = html;

  try {
    area.querySelectorAll('.print-bc-item').forEach(svgEl => {
      JsBarcode(svgEl, kode, {
        format: 'CODE128',
        width: 1.5,
        height: 42,
        displayValue: true,
        fontSize: 11,
        margin: 2
      });
    });
  } catch (e) {
    showToast('Kode barcode mengandung karakter tidak valid untuk format Code128.', 'danger');
    return;
  }

  document.body.classList.add('mode-print-barcode');
  setTimeout(() => window.print(), 250);
}

// [BATAS PART 7/8 - tempel Part 8/8 tepat di bawah baris ini]

/**
 * ============================================================================
 * MODUL 4: VERIFIKASI PEMBAYARAN TUNAI & BON (KHUSUS PENGELOLA)
 * ============================================================================
 */
function renderTabVerifikasi() {
  const tbodyTrx = document.getElementById('bodyVerifikasiTrx');
  const tbodyBon = document.getElementById('bodyRekapBon');
  const badgePending = document.getElementById('badgeVerifPending');
  if (!tbodyTrx || !tbodyBon) return;

  const semuaVerif = STATE.daftarVerifikasi || [];

  // Hitung KPI Verifikasi
  let cntTunaiPending = 0;
  let rpTunaiPending = 0;
  let cntBonBelum = 0;
  let rpBonBelum = 0;
  let rpBonLunasBulan = 0;

  semuaVerif.forEach(t => {
    const isTunai = t.metodeBayar === 'Tunai';
    const isTunaiPending = isTunai && String(t.statusVerifikasi || '').indexOf('Terverifikasi') === -1;
    const isBonBelum = !isTunai && t.statusBayar !== 'Lunas';

    if (isTunaiPending) {
      cntTunaiPending++;
      rpTunaiPending += t.totalBelanja;
    }
    if (isBonBelum) {
      cntBonBelum++;
      rpBonBelum += t.totalBelanja;
    }
    if (!isTunai && t.statusBayar === 'Lunas' && t.pBulan === STATE.periodeBulan) {
      rpBonLunasBulan += t.totalBelanja;
    }
  });

  const totalPerluAksi = cntTunaiPending + cntBonBelum;
  if (badgePending) {
    badgePending.innerText = String(totalPerluAksi);
    badgePending.classList.toggle('d-none', totalPerluAksi === 0);
  }

  document.getElementById('verifTunaiPending').innerText = `${cntTunaiPending} trx`;
  document.getElementById('verifTunaiPendingRp').innerText = formatRp(rpTunaiPending);
  document.getElementById('verifBonBelum').innerText = formatRp(rpBonBelum);
  document.getElementById('verifBonBelumCount').innerText = `${cntBonBelum} trx`;
  document.getElementById('verifBonLunas').innerText = formatRp(rpBonLunasBulan);

  // Filter Tabel Per Transaksi
  const jenis = document.getElementById('filterJenisVerif')?.value || 'PERLU_AKSI';
  const kw = (document.getElementById('cariVerif')?.value || '').toLowerCase().trim();

  const filtered = semuaVerif.filter(t => {
    const isTunai = t.metodeBayar === 'Tunai';
    const isTunaiValid = isTunai && String(t.statusVerifikasi || '').indexOf('Terverifikasi') > -1;
    const isTunaiPending = isTunai && !isTunaiValid;
    const isBonLunas = !isTunai && t.statusBayar === 'Lunas';
    const isBonBelum = !isTunai && !isBonLunas;

    if (jenis === 'PERLU_AKSI' && !(isTunaiPending || isBonBelum)) return false;
    if (jenis === 'TUNAI_PENDING' && !isTunaiPending) return false;
    if (jenis === 'BON_BELUM' && !isBonBelum) return false;
    if (jenis === 'TUNAI_VALID' && !isTunaiValid) return false;
    if (jenis === 'BON_LUNAS' && !isBonLunas) return false;

    if (kw) {
      return (
        t.namaAng.toLowerCase().includes(kw) ||
        t.idTrx.toLowerCase().includes(kw) ||
        t.rincian.toLowerCase().includes(kw)
      );
    }
    return true;
  });

  if (filtered.length === 0) {
    tbodyTrx.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Tidak ada transaksi yang perlu diverifikasi pada filter ini</td></tr>';
  } else {
    tbodyTrx.innerHTML = '';
    filtered.forEach(t => {
      const isTunai = t.metodeBayar === 'Tunai';
      const isTunaiValid = isTunai && String(t.statusVerifikasi || '').indexOf('Terverifikasi') > -1;
      const isBonLunas = !isTunai && t.statusBayar === 'Lunas';

      let badgeHtml = '';
      let aksiHtml = '';

      if (isTunai) {
        if (isTunaiValid) {
          badgeHtml = `
            <span class="badge badge-soft-success">Tunai · Valid</span>
            <div class="text-muted" style="font-size:0.7rem;">${escHtml(t.statusVerifikasi)}</div>`;
          aksiHtml = `
            <div class="btn-group btn-group-sm">
              <button type="button" class="btn btn-outline-warning text-dark" onclick="verifikasiTrx('${escJsAttr(t.idTrx)}', 'ALIHKAN_KE_BON')" title="Ternyata belum bayar -> Alihkan ke Bon">
                Ke Bon
              </button>
              <button type="button" class="btn btn-outline-secondary" onclick="verifikasiTrx('${escJsAttr(t.idTrx)}', 'KEMBALIKAN_MENUNGGU')" title="Kembalikan ke Menunggu Verifikasi">
                <i class="bi bi-arrow-counterclockwise"></i>
              </button>
            </div>`;
        } else {
          badgeHtml = `
            <span class="badge badge-soft-warning">Tunai · Belum Dicek</span>
            <div class="text-muted" style="font-size:0.7rem;">Cek uang masuk kas</div>`;
          aksiHtml = `
            <div class="btn-group btn-group-sm">
              <button type="button" class="btn btn-emerald" onclick="verifikasiTrx('${escJsAttr(t.idTrx)}', 'VALID_TUNAI')" title="Konfirmasi uang tunai benar diterima">
                <i class="bi bi-check2"></i> Betul Tunai
              </button>
              <button type="button" class="btn btn-outline-danger" onclick="verifikasiTrx('${escJsAttr(t.idTrx)}', 'ALIHKAN_KE_BON')" title="Belum bayar tunai -> Pindahkan jadi Bon">
                Jadi Bon
              </button>
            </div>`;
        }
      } else {
        if (isBonLunas) {
          badgeHtml = `
            <span class="badge badge-soft-success">Bon · Sudah Dibayar</span>
            <div class="text-muted" style="font-size:0.7rem;">${escHtml(t.statusVerifikasi)}</div>`;
          aksiHtml = `
            <button type="button" class="btn btn-outline-secondary btn-sm" onclick="verifikasiTrx('${escJsAttr(t.idTrx)}', 'BATAL_LUNAS_BON')" title="Kembalikan ke Belum Dibayar">
              <i class="bi bi-arrow-counterclockwise me-1"></i>Batal Lunas
            </button>`;
        } else {
          badgeHtml = `
            <span class="badge badge-soft-danger">Bon · Belum Dibayar</span>
            <div class="text-muted" style="font-size:0.7rem;">${escHtml(t.statusVerifikasi)}</div>`;
          aksiHtml = `
            <button type="button" class="btn btn-emerald btn-sm" onclick="verifikasiTrx('${escJsAttr(t.idTrx)}', 'LUNASI_BON')" title="Tandai Bon ini sudah dibayar">
              <i class="bi bi-check2-circle me-1"></i> Sudah Bayar
            </button>`;
        }
      }

      tbodyTrx.innerHTML += `
        <tr>
          <td>
            <div class="small fw-semibold">${escHtml(t.waktu)}</div>
            <code style="font-size:0.72rem;">${escHtml(t.idTrx)}</code>
          </td>
          <td class="fw-semibold">${escHtml(t.namaAng)}</td>
          <td class="small">${escHtml(t.rincian)}</td>
          <td class="text-end fw-bold num">${formatRp(t.totalBelanja)}</td>
          <td class="text-center">${badgeHtml}</td>
          <td class="text-center no-print">${aksiHtml}</td>
        </tr>`;
    });
  }

  // Tabel 2: Rekap Bon Per Pegawai
  const modeBon = document.getElementById('modeRekapBon')?.value || 'BULAN';
  const listBon = modeBon === 'SEMUA' ? (STATE.rekapBonSemua || []) : (STATE.rekapBonBulanan || []);

  if (listBon.length === 0) {
    tbodyBon.innerHTML = '<tr><td colspan="9" class="text-center text-muted py-4">Tidak ada catatan Bon pada periode ini</td></tr>';
    return;
  }

  tbodyBon.innerHTML = '';
  listBon.forEach(b => {
    const sudahLunasSemua = b.belumLunas <= 0;
    const badge = sudahLunasSemua
      ? '<span class="badge badge-soft-success">Lunas</span>'
      : '<span class="badge badge-soft-danger">Belum Bayar</span>';

    const aksiHtml = sudahLunasSemua
      ? '<span class="small text-success fw-semibold"><i class="bi bi-check-all"></i> Lunas</span>'
      : `<div class="btn-group btn-group-sm">
           <button type="button" class="btn btn-emerald" onclick="prosesLunasiBonAnggota('${escJsAttr(b.idAnggota)}')" title="Lunasi semua bon pegawai ini">
             <i class="bi bi-check2"></i> Lunas
           </button>
           <button type="button" class="btn btn-outline-success" onclick="kirimWaBon('${escJsAttr(b.idAnggota)}')" title="Kirim info tagihan Bon via WA">
             <i class="bi bi-whatsapp"></i>
           </button>
         </div>`;

    tbodyBon.innerHTML += `
      <tr>
        <td><code>${escHtml(b.idAnggota)}</code></td>
        <td class="fw-semibold">${escHtml(b.nama)}</td>
        <td class="text-muted">${escHtml(b.jabatan)}</td>
        <td class="text-center num">${b.jumlahTrx}x</td>
        <td class="text-end fw-semibold num">${formatRp(b.totalTagihan)}</td>
        <td class="text-end text-success num">${formatRp(b.sudahLunas)}</td>
        <td class="text-end fw-bold text-danger num">${formatRp(b.belumLunas)}</td>
        <td class="text-center">${badge}</td>
        <td class="text-center no-print">${aksiHtml}</td>
      </tr>`;
  });
}

async function verifikasiTrx(idTrx, aksi) {
  if (isBusy) return;
  if (aksi === 'ALIHKAN_KE_BON') {
    const ok = await tanyaKonfirmasi(
      `Alihkan transaksi ${idTrx} menjadi BON (Belum Dibayar) karena uang tunai belum diterima?`,
      { judul: 'Alihkan ke Bon', teksYa: 'Ya, Alihkan ke Bon', bahaya: true }
    );
    if (!ok) return;
  }

  setBusy(true, 'Memperbarui status verifikasi pembayaran...');
  try {
    const res = await callServer('verifikasiPembayaranTrx', { idTrx, aksi }, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Verifikasi Diperbarui');
    await muatData('Menyinkronkan status pembayaran...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal verifikasi: ' + (err.message || err), 'danger');
  }
}

async function prosesLunasiBonAnggota(idAnggota) {
  if (isBusy) return;
  const modeBon = document.getElementById('modeRekapBon')?.value || 'BULAN';
  const listBon = modeBon === 'SEMUA' ? (STATE.rekapBonSemua || []) : (STATE.rekapBonBulanan || []);
  const b = listBon.find(x => x.idAnggota === idAnggota);
  const nama = b ? b.nama : idAnggota;
  const periodeTarget = modeBon === 'SEMUA' ? 'SEMUA' : (document.getElementById('filterBulanVerif')?.value || STATE.periodeBulan);
  const ketPeriode = modeBon === 'SEMUA' ? 'SEMUA PERIODE' : `bulan ${periodeTarget}`;

  const setuju = await tanyaKonfirmasi(
    `Tandai seluruh tagihan Bon atas nama "${nama}" (${ketPeriode}) sebesar ${formatRp(b ? b.belumLunas : 0)} sebagai SUDAH DIBAYAR / LUNAS?`,
    { judul: 'Pelunasan Bon Belanja', teksYa: 'Ya, Tandai Lunas' }
  );
  if (!setuju) return;

  setBusy(true, 'Memperbarui status pelunasan Bon...');
  try {
    const res = await callServer('lunasiBonAnggota', idAnggota, periodeTarget, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Bon Lunas');
    await muatData('Menyinkronkan data Bon...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal melunasi Bon: ' + (err.message || err), 'danger');
  }
}

async function prosesLunasiBonMassal() {
  if (isBusy) return;
  const modeBon = document.getElementById('modeRekapBon')?.value || 'BULAN';
  const listBon = modeBon === 'SEMUA' ? (STATE.rekapBonSemua || []) : (STATE.rekapBonBulanan || []);
  const belum = listBon.filter(b => b.belumLunas > 0);
  const periodeTarget = modeBon === 'SEMUA' ? 'SEMUA' : (document.getElementById('filterBulanVerif')?.value || STATE.periodeBulan);

  if (belum.length === 0) {
    showToast('Seluruh tagihan Bon pada tampilan ini sudah lunas atau tidak ada tagihan.', 'info');
    return;
  }

  const ketPeriode = modeBon === 'SEMUA' ? 'seluruh periode' : `bulan ${periodeTarget}`;
  const setuju = await tanyaKonfirmasi(
    `Tandai LUNAS SERENTAK untuk ${belum.length} pegawai pada ${ketPeriode}?`,
    { judul: 'Pelunasan Bon Massal', teksYa: 'Ya, Lunasi Semua' }
  );
  if (!setuju) return;

  setBusy(true, 'Melunasi seluruh tagihan Bon...');
  try {
    const res = await callServer('lunasiBonMassal', periodeTarget, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Pelunasan Serentak Selesai');
    await muatData('Menyinkronkan data Bon...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal melunasi massal: ' + (err.message || err), 'danger');
  }
}

/**
 * ============================================================================
 * MODUL 5: RIWAYAT TRANSAKSI & PEMBATALAN (RETUR STOK OTOMATIS)
 * ============================================================================
 */
function renderTabelRiwayat() {
  const tbody = document.getElementById('bodyRiwayatTrx');
  if (!tbody) return;
  const keyword = (document.getElementById('cariRiwayat')?.value || '').toLowerCase().trim();
  const list = (STATE.riwayatTransaksi || []).filter(t => {
    if (!keyword) return true;
    return (
      t.idTrx.toLowerCase().includes(keyword) ||
      t.namaAng.toLowerCase().includes(keyword) ||
      t.rincian.toLowerCase().includes(keyword)
    );
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">Belum ada transaksi pada bulan ini</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  list.forEach(t => {
    const batal = t.statusTransaksi === 'Dibatalkan';
    const lunas = t.statusBayar === 'Lunas';
    const rowClass = batal ? 'table-secondary text-decoration-line-through text-muted' : '';

    const badgeStatus = batal
      ? '<span class="badge badge-soft-danger">Dibatalkan</span>'
      : '<span class="badge badge-soft-success">Aktif</span>';

    const tagTanpaHpp = t.flagHpp === 'Tanpa HPP'
      ? '<div class="text-muted" style="font-size:0.68rem;">Tanpa HPP</div>'
      : '';

    const badgeMetode = `
      <div class="small fw-semibold">${escHtml(t.metodeBayar)} · <span class="${lunas ? 'text-success' : 'text-danger'}">${escHtml(t.statusBayar)}</span></div>
      <div class="text-muted" style="font-size:0.7rem;">${escHtml(t.statusVerifikasi)}</div>`;

    const tombolAksi = batal
      ? '<span class="small text-muted">—</span>'
      : `<button type="button" class="btn btn-outline-danger btn-sm" onclick="konfirmasiBatalTransaksi('${escJsAttr(t.idTrx)}')" title="Batalkan & Kembalikan Stok">
           <i class="bi bi-x-circle me-1"></i>Batal
         </button>`;

    tbody.innerHTML += `
      <tr class="${rowClass}">
        <td>
          <code class="small">${escHtml(t.idTrx)}</code>
          <div class="small text-muted">${escHtml(t.waktu)}</div>
        </td>
        <td class="fw-semibold">${escHtml(t.namaAng)}</td>
        <td class="small">${escHtml(t.rincian)}</td>
        <td class="text-end fw-bold num">${formatRp(t.totalBelanja)}</td>
        <td class="text-end text-success num">${formatRp(t.labaKotor)}${tagTanpaHpp}</td>
        <td class="text-center">${badgeMetode}</td>
        <td class="text-center">${badgeStatus}</td>
        <td class="text-center no-print">${tombolAksi}</td>
      </tr>`;
  });
}

async function konfirmasiBatalTransaksi(idTrx) {
  if (isBusy) return;
  const setuju = await tanyaKonfirmasi(
    `Batalkan transaksi ${idTrx}?\n\nNominal belanja & laba akan dikeluarkan dari seluruh rekap, dan stok barang dikembalikan otomatis (jika transaksi memotong stok).`,
    { judul: 'Batalkan Transaksi', teksYa: 'Ya, Batalkan', bahaya: true }
  );
  if (!setuju) return;

  setBusy(true, 'Membatalkan transaksi & menyesuaikan stok...');
  try {
    const res = await callServer('batalkanTransaksi', idTrx, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Transaksi Dibatalkan');
    await muatData('Memperbarui stok & laporan...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal membatalkan transaksi: ' + (err.message || err), 'danger');
  }
}

/**
 * ============================================================================
 * MODUL 6: KEUANGAN (BIAYA OPERASIONAL & SIMPANAN ANGGOTA)
 * ============================================================================
 */
function toggleModeSimpanan(mode) {
  const isIndividu = mode === 'INDIVIDU';
  document.getElementById('formSimpIndividu').classList.toggle('d-none', !isIndividu);
  document.getElementById('formSimpMassal').classList.toggle('d-none', isIndividu);
  document.getElementById('btnModeSimpIndividu').className = isIndividu ? 'btn btn-primary active' : 'btn btn-outline-primary';
  document.getElementById('btnModeSimpMassal').className = !isIndividu ? 'btn btn-primary active' : 'btn btn-outline-primary';
}

function renderTabKeuangan() {
  const bOps = document.getElementById('bodyLogOperasional');
  const listOps = STATE.logOperasional || [];
  let totalOps = 0;

  if (listOps.length === 0) {
    bOps.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada catatan pengeluaran tahun ini</td></tr>';
  } else {
    bOps.innerHTML = '';
    listOps.forEach(o => {
      totalOps += o.nominal;
      bOps.innerHTML += `
        <tr>
          <td class="small text-muted">${escHtml(o.periodeBulan)}</td>
          <td class="small">
            <strong>${escHtml(o.kategori)}</strong>
            <div class="text-muted">${escHtml(o.keterangan)}</div>
          </td>
          <td class="text-end fw-semibold text-danger num">${formatRp(o.nominal)}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm text-danger p-0" onclick="konfirmasiHapusBiaya('${escJsAttr(o.id)}')" title="Hapus">
              <i class="bi bi-trash3"></i>
            </button>
          </td>
        </tr>`;
    });
  }
  document.getElementById('txtTotalOpsTahun').innerText = 'Total: ' + formatRp(totalOps);

  const bSimp = document.getElementById('bodyLogSimpanan');
  const listSimp = STATE.logSimpanan || [];
  let totalSimp = 0;

  if (listSimp.length === 0) {
    bSimp.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Belum ada catatan simpanan tahun ini</td></tr>';
  } else {
    bSimp.innerHTML = '';
    listSimp.forEach(s => {
      totalSimp += s.nominal;
      bSimp.innerHTML += `
        <tr>
          <td class="small text-muted">${escHtml(s.periodeBulan)}</td>
          <td class="small fw-semibold">${escHtml(s.namaPegawai)}</td>
          <td class="small text-muted">${escHtml(s.jenis)}</td>
          <td class="text-end fw-semibold text-primary num">${formatRp(s.nominal)}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm text-danger p-0" onclick="konfirmasiHapusSimpanan('${escJsAttr(s.id)}')" title="Hapus catatan simpanan">
              <i class="bi bi-trash3"></i>
            </button>
          </td>
        </tr>`;
    });
  }
  document.getElementById('txtTotalSimpTahun').innerText = 'Total: ' + formatRp(totalSimp);
}

async function simpanOperasional() {
  if (isBusy) return;
  const payload = {
    periodeBulan: document.getElementById('opsBulan').value,
    kategori: document.getElementById('opsKategori').value,
    keterangan: document.getElementById('opsKeterangan').value.trim(),
    nominal: document.getElementById('opsNominal').value
  };
  if (!payload.keterangan || Number(payload.nominal) <= 0) {
    showToast('Keterangan dan nominal pengeluaran wajib diisi lebih dari 0.', 'warning');
    return;
  }

  setBusy(true, 'Menyimpan pengeluaran operasional...');
  try {
    const res = await callServer('simpanBiayaOperasional', payload, PIN_PENGELOLA_AKTIF);
    document.getElementById('opsKeterangan').value = '';
    document.getElementById('opsNominal').value = '';
    showToast(res.pesan, 'success', 'Pengeluaran Tercatat');
    await muatData('Menghitung ulang laba bersih...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan biaya: ' + (err.message || err), 'danger');
  }
}

async function konfirmasiHapusBiaya(idBiaya) {
  if (isBusy) return;
  const setuju = await tanyaKonfirmasi(
    'Hapus catatan pengeluaran operasional ini? Laba bersih tahunan akan langsung disesuaikan kembali.',
    { judul: 'Hapus Biaya Operasional', teksYa: 'Ya, Hapus', bahaya: true }
  );
  if (!setuju) return;

  setBusy(true, 'Menghapus catatan pengeluaran...');
  try {
    const res = await callServer('hapusBiayaOperasional', idBiaya, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Catatan Dihapus');
    await muatData('Menghitung ulang laba bersih...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menghapus biaya: ' + (err.message || err), 'danger');
  }
}

async function simpanSimpananIndividu() {
  if (isBusy) return;
  const idAng = TS.simpAnggota
    ? String(TS.simpAnggota.getValue() || '')
    : (document.getElementById('simpAnggota').value || '');
  const ang = (STATE.anggotaList || []).find(a => a.id === idAng);

  const payload = {
    idAnggota: idAng,
    namaPegawai: ang ? ang.nama : idAng,
    periodeBulan: document.getElementById('simpBulan').value,
    jenis: document.getElementById('simpJenis').value,
    nominal: document.getElementById('simpNominal').value,
    keterangan: document.getElementById('simpKeterangan').value.trim()
  };

  if (!payload.idAnggota || Number(payload.nominal) <= 0) {
    showToast('Pilih pegawai dan masukkan nominal simpanan lebih dari 0.', 'warning');
    if (!payload.idAnggota && TS.simpAnggota) TS.simpAnggota.focus();
    return;
  }

  setBusy(true, 'Menyimpan iuran simpanan...');
  try {
    const res = await callServer('simpanSimpananAnggota', payload, PIN_PENGELOLA_AKTIF);
    document.getElementById('simpKeterangan').value = '';
    showToast(res.pesan, 'success', 'Simpanan Tercatat');
    await muatData('Memperbarui kalkulasi SHU...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan iuran: ' + (err.message || err), 'danger');
  }
}

async function konfirmasiHapusSimpanan(idSimp) {
  if (isBusy) return;
  const setuju = await tanyaKonfirmasi(
    'Hapus catatan simpanan ini? Proporsi SHU Jasa Simpanan akan langsung dihitung ulang.',
    { judul: 'Hapus Catatan Simpanan', teksYa: 'Ya, Hapus', bahaya: true }
  );
  if (!setuju) return;

  setBusy(true, 'Menghapus catatan simpanan...');
  try {
    const res = await callServer('hapusSimpananAnggota', idSimp, PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Simpanan Dihapus');
    await muatData('Memperbarui kalkulasi SHU...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menghapus simpanan: ' + (err.message || err), 'danger');
  }
}

async function prosesSimpananMassal() {
  if (isBusy) return;
  const bln = document.getElementById('simpMassalBulan').value;
  const jenis = document.getElementById('simpMassalJenis').value;
  const nom = Number(document.getElementById('simpMassalNominal').value) || 0;
  if (nom <= 0) {
    showToast('Nominal simpanan serentak harus lebih dari 0.', 'warning');
    return;
  }

  const jmlAktif = (STATE.anggotaList || []).filter(a => a.status === 'Aktif').length;
  const setuju = await tanyaKonfirmasi(
    `Catat ${jenis} sebesar ${formatRp(nom)} untuk seluruh pegawai aktif (${jmlAktif} orang) pada periode ${bln}?`,
    { judul: 'Catat Simpanan Serentak', teksYa: 'Ya, Catat Serentak' }
  );
  if (!setuju) return;

  setBusy(true, 'Mencatat simpanan serentak...');
  try {
    const res = await callServer('simpanSimpananMassal', {
      periodeBulan: bln,
      jenis: jenis,
      nominal: nom,
      keterangan: document.getElementById('simpMassalKet').value.trim()
    }, PIN_PENGELOLA_AKTIF);
    document.getElementById('simpMassalKet').value = '';
    showToast(res.pesan, 'success', 'Simpanan Serentak Tersimpan');
    await muatData('Memperbarui kalkulasi SHU...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal mencatat simpanan massal: ' + (err.message || err), 'danger');
  }
}

/**
 * ============================================================================
 * MODUL 7: PERHITUNGAN SHU 2 KOMPONEN & CETAK SLIP A6 AMPLOP LEBARAN
 * ============================================================================
 */
function renderTabSHU() {
  const r = STATE.ringkasanSHU || {};
  document.getElementById('shuTotalOmzet').innerText = formatRp(r.totalOmzetTahunan);
  document.getElementById('shuTotalLabaKotor').innerText = formatRp(r.totalLabaKotorTahunan);
  document.getElementById('shuTotalBiayaOps').innerText = formatRp(r.totalBiayaOperasional);
  document.getElementById('shuLabaBersih').innerText = formatRp(r.labaBersihTahunan);
  document.getElementById('shuPersenAlokasi').innerText = r.persenSHU || 0;
  document.getElementById('shuDanaDibagi').innerText = formatRp(r.alokasiDanaSHU);
  document.getElementById('shuPersenBelanjaLabel').innerText = r.persenJasaBelanja || 0;
  document.getElementById('shuDanaBelanja').innerText = formatRp(r.danaSHUBelanja);
  document.getElementById('shuPersenSimpananLabel').innerText = r.persenJasaSimpanan || 0;
  document.getElementById('shuDanaSimpanan').innerText = formatRp(r.danaSHUSimpanan);
  document.getElementById('shuTotalSimpanan').innerText = formatRp(r.totalSimpananTahunan);

  const alertKosong = document.getElementById('alertSimpananKosong');
  if (alertKosong) {
    alertKosong.classList.toggle('d-none', !(STATE.isAdmin && r.peringatanSimpananKosong));
  }

  const alertTanpaHpp = document.getElementById('alertTrxTanpaHpp');
  const txtTanpaHpp = document.getElementById('txtInfoTanpaHpp');
  if (alertTanpaHpp && txtTanpaHpp) {
    const jml = Number(r.jumlahTrxTanpaHPP) || 0;
    alertTanpaHpp.classList.toggle('d-none', !(STATE.isAdmin && jml > 0));
    if (jml > 0) {
      txtTanpaHpp.innerText = `Terdapat ${jml} transaksi lama tanpa harga kulak/HPP (Total Omzet ${formatRp(r.omzetTanpaHPP)}). Transaksi ini tetap dihitung dalam porsi Wajib Belanja & Rasio Jasa Belanja, sedangkan laba kotornya dihitung Rp0 agar angka SHU tidak menggelembung palsu.`;
    }
  }

  const tbody = document.getElementById('bodyRekapSHU');
  const tfoot = document.getElementById('footRekapSHU');
  const kw = (document.getElementById('cariSHU')?.value || '').toLowerCase().trim();
  const list = (STATE.rekapSHU || []).filter(m => {
    if (!kw) return true;
    return (
      m.nama.toLowerCase().includes(kw) ||
      m.nip.toLowerCase().includes(kw) ||
      m.id.toLowerCase().includes(kw) ||
      m.jabatan.toLowerCase().includes(kw)
    );
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-center text-muted py-4">Tidak ada data SHU yang sesuai</td></tr>';
    if (tfoot) tfoot.innerHTML = '';
    return;
  }

  let totFrek = 0, totBelanja = 0, totSimp = 0, totShuBel = 0, totShuSimp = 0, totShuAll = 0;
  tbody.innerHTML = '';
  list.forEach(m => {
    totFrek += m.frekuensiTahunan;
    totBelanja += m.totalBelanjaTahunan;
    totSimp += m.totalSimpananTahunan;
    totShuBel += m.shuBelanja;
    totShuSimp += m.shuSimpanan;
    totShuAll += m.totalSHU;

    const tagNonaktif = m.status === 'Nonaktif' ? ' <span class="badge badge-soft-secondary">Nonaktif</span>' : '';
    tbody.innerHTML += `
      <tr>
        <td><code>${escHtml(m.id)}</code></td>
        <td class="small text-muted">${escHtml(m.nip)}</td>
        <td class="fw-semibold">${escHtml(m.nama)}${tagNonaktif}</td>
        <td class="text-center num">${m.frekuensiTahunan}x</td>
        <td class="text-end num">${formatRp(m.totalBelanjaTahunan)}</td>
        <td class="text-end num">${formatRp(m.totalSimpananTahunan)}</td>
        <td class="text-end num">${formatRp(m.shuBelanja)}</td>
        <td class="text-end num">${formatRp(m.shuSimpanan)}</td>
        <td class="text-end fw-bold text-success num">${formatRp(m.totalSHU)}</td>
        <td class="text-center no-print">
          <button type="button" class="btn btn-outline-primary btn-sm py-0 px-2" onclick="cetakSlipSHUSatu('${escJsAttr(m.id)}')" title="Cetak Slip A6 Pegawai Ini">
            <i class="bi bi-printer"></i>
          </button>
        </td>
      </tr>`;
  });

  if (tfoot) {
    tfoot.innerHTML = `
      <tr>
        <td colspan="3" class="text-end small text-uppercase text-muted">Total ${kw ? '(Terfilter)' : 'Keseluruhan'}</td>
        <td class="text-center num">${totFrek}x</td>
        <td class="text-end num">${formatRp(totBelanja)}</td>
        <td class="text-end num">${formatRp(totSimp)}</td>
        <td class="text-end num">${formatRp(totShuBel)}</td>
        <td class="text-end num">${formatRp(totShuSimp)}</td>
        <td class="text-end text-success num">${formatRp(totShuAll)}</td>
        <td class="no-print"></td>
      </tr>`;
  }
}

function buatHtmlSlipA6(m) {
  const namaKop = STATE.config.NAMA_KOPERASI || 'Koperasi Pegawai Madrasah';
  const thn = STATE.tahunPilih || new Date().getFullYear();
  const tglCetak = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });

  return `
    <div class="slip-card">
      <div class="slip-header">
        <div style="font-weight:700; font-size:13px; text-transform:uppercase;">${escHtml(namaKop)}</div>
        <div style="font-weight:600; font-size:11px;">SLIP PEMBAGIAN SHU TAHUN BUKU ${escHtml(thn)}</div>
      </div>
      <table class="slip-table">
        <tr><td style="width:36%;">Nama Pegawai</td><td>: <strong>${escHtml(m.nama)}</strong></td></tr>
        <tr><td>NIP / NIY</td><td>: ${escHtml(m.nip)} (${escHtml(m.id)})</td></tr>
        <tr><td>Jabatan / Unit</td><td>: ${escHtml(m.jabatan)}</td></tr>
      </table>
      <div style="border-top:1px dotted #666; margin:4px 0;"></div>
      <table class="slip-table">
        <tr><td>Total Belanja (${m.frekuensiTahunan}x)</td><td style="text-align:right;">${formatRp(m.totalBelanjaTahunan)}</td></tr>
        <tr><td>Total Simpanan</td><td style="text-align:right;">${formatRp(m.totalSimpananTahunan)}</td></tr>
        <tr><td>SHU Jasa Belanja (${m.persenBelanja}%)</td><td style="text-align:right;">${formatRp(m.shuBelanja)}</td></tr>
        <tr><td>SHU Jasa Simpanan (${m.persenSimpanan}%)</td><td style="text-align:right;">${formatRp(m.shuSimpanan)}</td></tr>
      </table>
      <div class="slip-total-box">
        <span>TOTAL SHU DITERIMA</span>
        <span>${formatRp(m.totalSHU)}</span>
      </div>
      <div style="display:flex; justify-content:space-between; margin-top:12px; font-size:10px;">
        <div>Diterima oleh,<br><br><br>( ${escHtml(m.nama)} )</div>
        <div style="text-align:right;">${escHtml(tglCetak)}<br>Pengelola Koperasi,<br><br>( __________________ )</div>
      </div>
    </div>`;
}

function cetakDaftarSlipSHU(daftar) {
  if (!daftar || daftar.length === 0) {
    showToast('Tidak ada data SHU untuk dicetak.', 'warning');
    return;
  }
  const area = document.getElementById('areaCetakSlipSHU');
  area.innerHTML = `<div class="slip-grid">${daftar.map(buatHtmlSlipA6).join('')}</div>`;
  document.body.classList.add('mode-print-slip');
  setTimeout(() => window.print(), 250);
}

function cetakSemuaSlipSHU() {
  cetakDaftarSlipSHU(STATE.rekapSHU || []);
}

function cetakSlipSHUSatu(idAnggota) {
  const m = (STATE.rekapSHU || []).find(x => x.id === idAnggota);
  if (m) cetakDaftarSlipSHU([m]);
}

/**
 * ============================================================================
 * MODUL 8: STOK MENIPIS, EDIT BARANG, RIWAYAT HARGA, OPNAME & MASTER ANGGOTA
 * ============================================================================
 */
function renderStokMenipis() {
  const card = document.getElementById('cardStokMenipis');
  const tbody = document.getElementById('bodyStokMenipis');
  const list = STATE.stokMenipis || [];

  if (list.length === 0) {
    card.classList.add('d-none');
    return;
  }

  card.classList.remove('d-none');
  tbody.innerHTML = '';
  list.forEach(b => {
    tbody.innerHTML += `
      <tr>
        <td><code>${escHtml(b.barcode)}</code></td>
        <td class="fw-semibold">${escHtml(b.nama)}</td>
        <td class="text-muted">${escHtml(b.kategori)}</td>
        <td class="text-center fw-bold text-danger num">${b.stok}</td>
        <td class="text-center num">${b.minStok}</td>
        <td class="text-end num">${formatRp(b.hargaKulak)}</td>
      </tr>`;
  });
}

function renderMasterBarang() {
  const tbody = document.getElementById('bodyMasterBarang');
  if (!tbody) return;
  const kw = (document.getElementById('cariBarangMaster')?.value || '').toLowerCase().trim();
  const list = (STATE.barangList || []).filter(b => {
    if (!kw) return true;
    return b.nama.toLowerCase().includes(kw) || b.barcode.toLowerCase().includes(kw) || b.kategori.toLowerCase().includes(kw);
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-3">Barang tidak ditemukan</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  list.forEach(b => {
    const tipis = b.stok <= b.minStok;
    tbody.innerHTML += `
      <tr>
        <td>
          <div class="fw-semibold">${escHtml(b.nama)}</div>
          <small class="text-muted"><code>${escHtml(b.barcode)}</code> · ${escHtml(b.kategori)}</small>
        </td>
        <td class="text-end small num">${formatRp(b.hargaKulak)}</td>
        <td class="text-end fw-semibold small num">${formatRp(b.hargaJual)}</td>
        <td class="text-end text-success small num">${formatRp(b.margin)}</td>
        <td class="text-center">
          <span class="badge ${tipis ? 'badge-soft-danger' : 'badge-soft-secondary'} num">${b.stok}</span>
        </td>
        <td class="text-center">
          <div class="btn-group btn-group-sm">
            <button type="button" class="btn btn-outline-primary py-0 px-1" onclick="bukaModalEditBarang('${escJsAttr(b.barcode)}')" title="Edit Harga/Nama">
              <i class="bi bi-pencil"></i>
            </button>
            <button type="button" class="btn btn-outline-warning py-0 px-1 text-dark" onclick="bukaModalOpname('${escJsAttr(b.barcode)}')" title="Stok Opname">
              <i class="bi bi-clipboard-check"></i>
            </button>
          </div>
        </td>
      </tr>`;
  });
}

function renderRiwayatHarga() {
  const tbody = document.getElementById('bodyRiwayatHarga');
  if (!tbody) return;
  const list = STATE.riwayatHarga || [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Belum ada catatan perubahan harga</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  list.forEach(h => {
    tbody.innerHTML += `
      <tr class="small">
        <td class="text-muted">${escHtml(h.waktu)}</td>
        <td class="fw-semibold">${escHtml(h.nama)}</td>
        <td class="text-end num">${formatRp(h.kulakLama)} → <strong>${formatRp(h.kulakBaru)}</strong></td>
        <td class="text-end num">${formatRp(h.jualLama)} → <strong class="text-success">${formatRp(h.jualBaru)}</strong></td>
        <td class="text-muted">${escHtml(h.keterangan)}</td>
      </tr>`;
  });
}

function bukaModalEditBarang(barcode) {
  const b = (STATE.barangList || []).find(x => x.barcode === barcode);
  if (!b) return;
  document.getElementById('editBrgBarcode').value = b.barcode;
  document.getElementById('editBrgNama').value = b.nama;
  document.getElementById('editBrgKategori').value = b.kategori;
  document.getElementById('editBrgKulak').value = b.hargaKulak;
  document.getElementById('editBrgJual').value = b.hargaJual;
  document.getElementById('editBrgMinStok').value = b.minStok;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('modalEditBarang')).show();
}

async function simpanEditBarang() {
  if (isBusy) return;
  const payload = {
    barcode: document.getElementById('editBrgBarcode').value,
    nama: document.getElementById('editBrgNama').value.trim(),
    kategori: document.getElementById('editBrgKategori').value.trim(),
    hargaKulak: document.getElementById('editBrgKulak').value,
    hargaJual: document.getElementById('editBrgJual').value,
    minStok: document.getElementById('editBrgMinStok').value
  };
  if (!payload.nama) {
    showToast('Nama barang wajib diisi.', 'warning');
    return;
  }

  setBusy(true, 'Menyimpan perubahan barang...');
  try {
    const res = await callServer('editBarangMaster', payload, PIN_PENGELOLA_AKTIF);
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalEditBarang')).hide();
    showToast(res.pesan, 'success', 'Barang Diperbarui');
    await muatData('Memperbarui daftar barang...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal edit barang: ' + (err.message || err), 'danger');
  }
}

function bukaModalOpname(barcode) {
  const b = (STATE.barangList || []).find(x => x.barcode === barcode);
  if (!b) return;
  document.getElementById('opnBarcode').value = b.barcode;
  document.getElementById('opnNamaBarang').innerText = `${b.nama} (${b.barcode})`;
  document.getElementById('opnStokSistem').innerText = b.stok;
  document.getElementById('opnStokFisik').value = b.stok;
  document.getElementById('opnAlasanSelect').selectedIndex = 0;
  document.getElementById('opnAlasanText').value = document.getElementById('opnAlasanSelect').value;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('modalOpname')).show();
}

async function prosesSimpanOpname() {
  if (isBusy) return;
  const payload = {
    barcode: document.getElementById('opnBarcode').value,
    stokFisik: document.getElementById('opnStokFisik').value,
    alasan: document.getElementById('opnAlasanText').value.trim()
  };

  setBusy(true, 'Menyimpan penyesuaian stok opname...');
  try {
    const res = await callServer('simpanStokOpname', payload, PIN_PENGELOLA_AKTIF);
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalOpname')).hide();
    showToast(res.pesan, 'success', 'Opname Tersimpan');
    await muatData('Memperbarui stok & log opname...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan opname: ' + (err.message || err), 'danger');
  }
}

function renderLogOpname() {
  const tbody = document.getElementById('bodyLogOpname');
  if (!tbody) return;
  const list = STATE.logOpname || [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Belum ada riwayat penyesuaian opname</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  list.forEach(o => {
    const selClass = o.selisih < 0 ? 'text-danger fw-bold' : (o.selisih > 0 ? 'text-success fw-bold' : 'text-muted');
    const selText = o.selisih > 0 ? `+${o.selisih}` : String(o.selisih);
    tbody.innerHTML += `
      <tr class="small">
        <td class="text-muted">${escHtml(o.waktu)}</td>
        <td class="fw-semibold">${escHtml(o.nama)}</td>
        <td class="text-center num">${o.stokSistem} → <strong>${o.stokFisik}</strong></td>
        <td class="text-center num ${selClass}">${selText}</td>
        <td>${escHtml(o.alasan)}</td>
      </tr>`;
  });
}

function renderMasterAnggota() {
  const tbody = document.getElementById('bodyMasterAnggota');
  if (!tbody) return;
  const kw = (document.getElementById('cariAnggotaMaster')?.value || '').toLowerCase().trim();
  const list = (STATE.anggotaList || []).filter(a => {
    if (!kw) return true;
    return (
      a.nama.toLowerCase().includes(kw) ||
      a.id.toLowerCase().includes(kw) ||
      a.jabatan.toLowerCase().includes(kw) ||
      a.nip.toLowerCase().includes(kw) ||
      a.hp.toLowerCase().includes(kw)
    );
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted py-3">Pegawai tidak ditemukan</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  list.forEach(a => {
    const aktif = a.status === 'Aktif';
    tbody.innerHTML += `
      <tr>
        <td>
          <div class="fw-semibold">${escHtml(a.nama)}</div>
          <small class="text-muted">${escHtml(a.id)} · ${escHtml(a.jabatan)}${a.hp ? ' · ' + escHtml(a.hp) : ''}</small>
        </td>
        <td><span class="badge ${aktif ? 'badge-soft-success' : 'badge-soft-secondary'}">${escHtml(a.status)}</span></td>
        <td class="text-center">
          <button type="button" class="btn btn-outline-success btn-sm py-0 px-2" onclick="bukaModalEditAnggota('${escJsAttr(a.id)}')" title="Edit Pegawai / Status">
            <i class="bi bi-pencil-square"></i>
          </button>
        </td>
      </tr>`;
  });
}

async function simpanAnggota() {
  if (isBusy) return;
  const nama = document.getElementById('angNama').value.trim();
  if (!nama) {
    showToast('Nama lengkap pegawai wajib diisi.', 'warning');
    return;
  }

  setBusy(true, 'Menambahkan data pegawai...');
  try {
    const res = await callServer('tambahAnggotaBaru', {
      nama: nama,
      nip: document.getElementById('angNip').value.trim(),
      jabatan: document.getElementById('angJabatan').value.trim(),
      hp: document.getElementById('angHp').value.trim()
    }, PIN_PENGELOLA_AKTIF);

    document.getElementById('angNama').value = '';
    document.getElementById('angNip').value = '';
    document.getElementById('angJabatan').value = '';
    document.getElementById('angHp').value = '';
    showToast(res.pesan, 'success', 'Anggota Ditambahkan');
    await muatData('Memperbarui daftar pegawai...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menambah anggota: ' + (err.message || err), 'danger');
  }
}

function bukaModalEditAnggota(idAnggota) {
  const a = (STATE.anggotaList || []).find(x => x.id === idAnggota);
  if (!a) return;
  document.getElementById('editAngId').value = a.id;
  document.getElementById('editAngStatus').value = a.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif';
  document.getElementById('editAngNama').value = a.nama;
  document.getElementById('editAngNip').value = a.nip;
  document.getElementById('editAngJabatan').value = a.jabatan;
  document.getElementById('editAngHp').value = a.hp;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('modalEditAnggota')).show();
}

async function simpanEditAnggota() {
  if (isBusy) return;
  const payload = {
    id: document.getElementById('editAngId').value,
    status: document.getElementById('editAngStatus').value,
    nama: document.getElementById('editAngNama').value.trim(),
    nip: document.getElementById('editAngNip').value.trim(),
    jabatan: document.getElementById('editAngJabatan').value.trim(),
    hp: document.getElementById('editAngHp').value.trim()
  };
  if (!payload.nama) {
    showToast('Nama pegawai tidak boleh kosong.', 'warning');
    return;
  }

  setBusy(true, 'Menyimpan perubahan data pegawai...');
  try {
    const res = await callServer('editAnggotaMaster', payload, PIN_PENGELOLA_AKTIF);
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modalEditAnggota')).hide();
    showToast(res.pesan, 'success', 'Pegawai Diperbarui');
    await muatData('Memperbarui daftar pegawai...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal memperbarui pegawai: ' + (err.message || err), 'danger');
  }
}

/**
 * ============================================================================
 * MODUL 9: PANEL PENGATURAN, MIGRASI V6, EXPORT/IMPORT EXCEL MULTI-SHEET, WA
 * ============================================================================
 */
function sinkronPorsiSHU(sumber) {
  const elBelanja = document.getElementById('setPersenJasaBelanja');
  const elSimpanan = document.getElementById('setPersenJasaSimpanan');
  if (sumber === 'BELANJA') {
    const v = Math.min(100, Math.max(0, Number(elBelanja.value) || 0));
    elSimpanan.value = 100 - v;
  } else {
    const v = Math.min(100, Math.max(0, Number(elSimpanan.value) || 0));
    elBelanja.value = 100 - v;
  }
}

async function simpanPengaturan() {
  if (isBusy) return;
  const payload = {
    TAMPILKAN_SHU_PUBLIK: document.getElementById('setTampilSHU').checked ? 'YA' : 'TIDAK',
    TAMPILKAN_WAJIB_PUBLIK: document.getElementById('setTampilWajib').checked ? 'YA' : 'TIDAK',
    TAMPILKAN_INFO_WAJIB_KASIR: document.getElementById('setTampilNotifKasir').checked ? 'YA' : 'TIDAK',
    NAMA_KOPERASI: document.getElementById('setNamaKoperasi').value.trim(),
    WAJIB_BELANJA_BULANAN: document.getElementById('setWajibBulanan').value,
    PERSEN_SHU_ANGGOTA: document.getElementById('setPersenSHU').value,
    PERSEN_JASA_BELANJA: document.getElementById('setPersenJasaBelanja').value,
    PERSEN_JASA_SIMPANAN: document.getElementById('setPersenJasaSimpanan').value,
    PESAN_WA_WAJIB: document.getElementById('setPesanWaWajib').value.trim(),
    PESAN_WA_BON: document.getElementById('setPesanWaBon').value.trim(),
    PIN_BARU: document.getElementById('setPinBaru').value.trim(),
    GEMINI_API_KEY: (document.getElementById('setGeminiApiKey')?.value || '').trim(),
    HAPUS_GEMINI_KEY: Boolean(document.getElementById('chkHapusGeminiKey')?.checked)
  };

  setBusy(true, 'Menyimpan pengaturan koperasi...');
  try {
    const res = await callServer('simpanPengaturanAdmin', PIN_PENGELOLA_AKTIF, payload);
    PIN_PENGELOLA_AKTIF = res.pinAktif;
    showToast(res.pesan, 'success', 'Pengaturan Disimpan');
    await muatData('Menerapkan pengaturan baru...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal menyimpan pengaturan: ' + (err.message || err), 'danger');
  }
}

async function jalankanMigrasiV6() {
  if (isBusy) return;
  const ok = await tanyaKonfirmasi(
    'Jalankan inisiasi & migrasi database V5 → V6 sekarang?\n\n• Menambahkan kolom Verifikasi Pembayaran, Sumber, Flag HPP, & sheet Riwayat_Harga.\n• Mengonversi label lama ("Potong Gaji" → "Bon", "Tunai / QRIS" → "Tunai").\n• Tidak ada data lama yang dihapus.',
    { judul: 'Migrasi Database V5 → V6', teksYa: 'Ya, Jalankan Migrasi Aman' }
  );
  if (!ok) return;

  setBusy(true, 'Mengonversi struktur & data lama ke format V6...');
  try {
    const res = await callServer('migrasiDatabaseV6', PIN_PENGELOLA_AKTIF);
    showToast(res.pesan, 'success', 'Migrasi V6 Selesai');
    await muatData('Memuat ulang database V6...');
  } catch (err) {
    setBusy(false);
    showToast('Gagal migrasi V6: ' + (err.message || err), 'danger');
  }
}

async function prosesArsipTutupBuku() {
  if (isBusy) return;
  const thn = document.getElementById('arsipTahunInput').value.trim();
  if (!/^\d{4}$/.test(thn)) {
    showToast('Masukkan 4 digit tahun buku yang valid (misal: 2026).', 'warning');
    return;
  }

  const setuju = await tanyaKonfirmasi(
    `Buat atau perbarui sheet arsip permanen "Arsip_SHU_${thn}" di file Google Sheet sebagai dokumentasi resmi RAT?`,
    { judul: 'Arsip Tutup Buku Tahunan', teksYa: 'Ya, Buat Sheet Arsip' }
  );
  if (!setuju) return;

  setBusy(true, `Membuat sheet arsip Arsip_SHU_${thn}...`);
  try {
    const res = await callServer('arsipTutupBukuSHU', thn, PIN_PENGELOLA_AKTIF);
    setBusy(false);
    showToast(res.pesan, 'success', 'Arsip RAT Selesai');
  } catch (err) {
    setBusy(false);
    showToast('Gagal membuat arsip: ' + (err.message || err), 'danger');
  }
}

function formatNomorWa(hp) {
  let clean = String(hp || '').replace(/[^0-9]/g, '');
  if (!clean) return '';
  if (clean.startsWith('0')) clean = '62' + clean.slice(1);
  return clean;
}

function kirimWaWajib(idAnggota) {
  const r = (STATE.rekapWajib || []).find(x => x.id === idAnggota);
  if (!r) return;
  const noWa = formatNomorWa(r.hp);
  if (!noWa) {
    showToast(`Nomor WA untuk ${r.nama} belum diisi. Lengkapi di tab Stok, Opname & Anggota.`, 'warning');
    return;
  }

  const template = STATE.config.PESAN_WA_WAJIB ||
    'Assalamualaikum Bapak/Ibu {NAMA}, mengingatkan kuota wajib belanja koperasi bulan {BULAN} masih kurang {KURANG}. Terima kasih.';
  const pesan = template
    .replace(/\{NAMA\}/g, r.nama)
    .replace(/\{BULAN\}/g, STATE.periodeBulan)
    .replace(/\{KURANG\}/g, formatRp(r.kurangWajib));

  window.open(`https://wa.me/${noWa}?text=${encodeURIComponent(pesan)}`, '_blank');
}

function kirimWaBon(idAnggota) {
  const modeBon = document.getElementById('modeRekapBon')?.value || 'BULAN';
  const listBon = modeBon === 'SEMUA' ? (STATE.rekapBonSemua || []) : (STATE.rekapBonBulanan || []);
  const b = listBon.find(x => x.idAnggota === idAnggota);
  if (!b) return;
  const noWa = formatNomorWa(b.hp);
  if (!noWa) {
    showToast(`Nomor WA untuk ${b.nama} belum diisi. Lengkapi di tab Stok, Opname & Anggota.`, 'warning');
    return;
  }

  const template = STATE.config.PESAN_WA_BON ||
    'Assalamualaikum Bapak/Ibu {NAMA}, menginformasikan total tagihan Bon Belanja Koperasi bulan {BULAN} sebesar {TAGIHAN}. Terima kasih.';
  const labelBln = modeBon === 'SEMUA' ? 'berjalan (akumulasi)' : STATE.periodeBulan;
  const pesan = template
    .replace(/\{NAMA\}/g, b.nama)
    .replace(/\{BULAN\}/g, labelBln)
    .replace(/\{TAGIHAN\}/g, formatRp(b.belumLunas));

  window.open(`https://wa.me/${noWa}?text=${encodeURIComponent(pesan)}`, '_blank');
}

/**
 * ============================================================================
 * EXPORT EXCEL (.xlsx) LAPORAN & BACKUP MULTI-SHEET + IMPORT EXCEL LENGKAP
 * ============================================================================
 */
function autoLebarKolomSheet_(ws, rows) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  ws['!cols'] = headers.map(h => {
    let maxLen = h.length;
    rows.forEach(r => {
      const len = String(r[h] === null || r[h] === undefined ? '' : r[h]).length;
      if (len > maxLen) maxLen = len;
    });
    return { wch: Math.min(44, maxLen + 3) };
  });
}

function exportLaporanExcel(jenis) {
  if (typeof XLSX === 'undefined') {
    showToast('Pustaka Excel belum siap. Periksa koneksi internet lalu Refresh.', 'danger');
    return;
  }

  let rows = [];
  let sheetTitle = 'Laporan';
  let filePrefix = 'Laporan_Koperasi';
  let stempel = STATE.periodeBulan || getLocalYearMonth();

  if (jenis === 'wajib') {
    sheetTitle = 'Wajib Belanja';
    filePrefix = 'Rekap_Wajib_Belanja';
    rows = (STATE.rekapWajib || []).map(r => ({
      'ID Anggota': r.id,
      'Nama Pegawai': r.nama,
      'Jabatan / Unit': r.jabatan,
      'Belanja Bulan Ini (Rp)': Number(r.belanjaBulanIni) || 0,
      'Kekurangan Wajib (Rp)': Number(r.kurangWajib) || 0,
      'Status Wajib': r.statusWajib
    }));
  } else if (jenis === 'riwayat') {
    sheetTitle = 'Riwayat Transaksi';
    filePrefix = 'Riwayat_Transaksi';
    rows = (STATE.riwayatTransaksi || []).map(t => ({
      'ID Transaksi': t.idTrx,
      'Waktu': t.waktu,
      'ID Anggota': t.idAng,
      'Nama Pegawai': t.namaAng,
      'Rincian Barang': t.rincian,
      'Total Belanja (Rp)': Number(t.totalBelanja) || 0,
      'Total HPP (Rp)': Number(t.totalHPP) || 0,
      'Laba Kotor (Rp)': Number(t.labaKotor) || 0,
      'Metode Bayar': t.metodeBayar,
      'Status Bayar': t.statusBayar,
      'Status Verifikasi': t.statusVerifikasi,
      'Status Transaksi': t.statusTransaksi,
      'Flag HPP': t.flagHpp
    }));
  } else if (jenis === 'bon') {
    const modeBon = document.getElementById('modeRekapBon')?.value || 'BULAN';
    const listBon = modeBon === 'SEMUA' ? (STATE.rekapBonSemua || []) : (STATE.rekapBonBulanan || []);
    sheetTitle = 'Tagihan Bon';
    filePrefix = modeBon === 'SEMUA' ? 'Rekap_Bon_Semua_Periode' : 'Rekap_Bon_Bulanan';
    rows = listBon.map(b => ({
      'ID Anggota': b.idAnggota,
      'NIP / NIY': b.nip,
      'Nama Pegawai': b.nama,
      'Jabatan': b.jabatan,
      'Jumlah Transaksi': Number(b.jumlahTrx) || 0,
      'Total Bon (Rp)': Number(b.totalTagihan) || 0,
      'Sudah Dibayar (Rp)': Number(b.sudahLunas) || 0,
      'Belum Dibayar (Rp)': Number(b.belumLunas) || 0,
      'Status': b.belumLunas <= 0 ? 'Lunas' : 'Belum Bayar'
    }));
  } else if (jenis === 'shu') {
    sheetTitle = 'Pembagian SHU';
    filePrefix = 'Pembagian_SHU_Koperasi';
    stempel = STATE.tahunPilih || String(new Date().getFullYear());
    rows = (STATE.rekapSHU || []).map(m => ({
      'ID Anggota': m.id,
      'NIP / NIY': m.nip,
      'Nama Pegawai': m.nama,
      'Jabatan': m.jabatan,
      'Status': m.status,
      'Frekuensi Belanja': Number(m.frekuensiTahunan) || 0,
      'Total Belanja (Rp)': Number(m.totalBelanjaTahunan) || 0,
      'Total Simpanan (Rp)': Number(m.totalSimpananTahunan) || 0,
      'SHU Jasa Belanja (Rp)': Number(m.shuBelanja) || 0,
      'SHU Jasa Simpanan (Rp)': Number(m.shuSimpanan) || 0,
      'Total SHU Diterima (Rp)': Number(m.totalSHU) || 0
    }));
  } else if (jenis === 'stok_menipis') {
    sheetTitle = 'Daftar Kulakan';
    filePrefix = 'Daftar_Belanja_Kulakan';
    stempel = getLocalDateStr();
    rows = (STATE.stokMenipis || []).map(b => ({
      'Barcode': b.barcode,
      'Nama Barang': b.nama,
      'Kategori': b.kategori,
      'Sisa Stok': Number(b.stok) || 0,
      'Min. Stok': Number(b.minStok) || 0,
      'Harga Kulak Terakhir (Rp)': Number(b.hargaKulak) || 0
    }));
  }

  if (rows.length === 0) {
    showToast('Tidak ada data untuk diekspor ke Excel.', 'warning');
    return;
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  autoLebarKolomSheet_(ws, rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  XLSX.writeFile(wb, `${filePrefix}_${stempel}.xlsx`);
  showToast(`File ${filePrefix}_${stempel}.xlsx berhasil diunduh.`, 'success', 'Export Excel');
}

/**
 * Export Backup Lengkap SELURUH Database ke 1 File Excel (.xlsx) Multi-Sheet
 */
async function exportBackupExcelLengkap() {
  if (isBusy) return;
  if (typeof XLSX === 'undefined') {
    showToast('Pustaka Excel belum termuat.', 'danger');
    return;
  }

  setBusy(true, 'Mengambil seluruh data database untuk Export Excel...');
  try {
    const res = await callServer('exportSemuaDataBackup', PIN_PENGELOLA_AKTIF);
    const sheets = res.sheets || {};
    const wb = XLSX.utils.book_new();

    const urutan = [
      'Master_Anggota', 'Master_Barang', 'Riwayat_Harga',
      'Log_Kulakan', 'Log_Transaksi', 'Log_Operasional',
      'Log_Simpanan', 'Log_Opname'
    ];

    urutan.forEach(name => {
      const data = sheets[name] || [];
      const ws = data.length > 0
        ? XLSX.utils.json_to_sheet(data)
        : XLSX.utils.aoa_to_sheet([['(Belum ada data)']]);
      autoLebarKolomSheet_(ws, data);
      XLSX.utils.book_append_sheet(wb, ws, name);
    });

    const tgl = getLocalDateStr();
    const namaFile = `Backup_Lengkap_Koperasi_${tgl}.xlsx`;
    XLSX.writeFile(wb, namaFile);
    setBusy(false);
    showToast(`Backup Excel multi-sheet "${namaFile}" berhasil diunduh.`, 'success', 'Export Backup Lengkap');
  } catch (err) {
    setBusy(false);
    showToast('Gagal export backup lengkap: ' + (err.message || err), 'danger');
  }
}

/**
 * Mengunduh Template Excel (.xlsx) Multi-Sheet siap pakai untuk import data lama
 */
function downloadTemplateImportExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Pustaka Excel belum termuat.', 'danger');
    return;
  }

  const wb = XLSX.utils.book_new();

  const panduan = [
    ['PANDUAN IMPORT EXCEL DATA LAMA / PERTENGAHAN PERIODE (KOPERASI V6)'],
    ['1. Anda tidak wajib mengisi semua sheet. Isi saja sheet yang datanya Anda miliki.'],
    ['2. Untuk data belanja lama yang TIDAK memiliki harga kulak/HPP atau laba, cukup kosongkan kolom Total HPP & Laba Kotor (cukup isi Tanggal, Nama Pegawai, Rincian, Total Belanja, Metode Bayar).'],
    ['3. Jika terjadi perubahan harga kulak/jual di masa lalu, catat pada sheet Riwayat_Harga atau gunakan mode "Update Harga & Data" pada Master_Barang (otomatis tercatat di Riwayat_Harga).'],
    ['4. Format tanggal fleksibel: YYYY-MM-DD (contoh: 2026-03-15) atau DD/MM/YYYY (contoh: 15/03/2026).'],
    ['5. Metode Bayar hanya "Tunai" atau "Bon". Status Bayar "Lunas" atau "Belum Lunas".']
  ];
  const wsPanduan = XLSX.utils.aoa_to_sheet(panduan);
  wsPanduan['!cols'] = [{ wch: 115 }];
  XLSX.utils.book_append_sheet(wb, wsPanduan, 'Panduan');

  const templates = {
    Master_Anggota: [{
      'ID Anggota': 'ANG-010', 'NIP / NIY': '198801012015011001',
      'Nama Pegawai': 'Contoh Nama Pegawai', 'Jabatan / Unit': 'Guru',
      'No HP': '081234567890', 'Status': 'Aktif'
    }],
    Master_Barang: [{
      'Barcode': '8991002101128', 'Nama Barang': 'Minyak Goreng 1 Liter',
      'Kategori': 'Sembako', 'Harga Kulak': 15500, 'Harga Jual': 17500,
      'Stok': 20, 'Min Stok': 5
    }],
    Riwayat_Harga: [{
      'Timestamp': '2026-02-01 08:00:00', 'Barcode': '8991002101128',
      'Nama Barang': 'Minyak Goreng 1 Liter', 'Harga Kulak Lama': 15000,
      'Harga Kulak Baru': 15500, 'Harga Jual Lama': 17000,
      'Harga Jual Baru': 17500, 'Keterangan': 'Kenaikan harga distributor Feb 2026'
    }],
    Log_Kulakan: [{
      'Timestamp': '2026-02-05 09:00:00', 'Barcode': '8991002101128',
      'Nama Barang': 'Minyak Goreng 1 Liter', 'Harga Kulak': 15500,
      'Harga Jual': 17500, 'Volume Masuk': 24, 'Total Modal': 372000,
      'Catatan / Sumber': 'Kulakan lama sebelum aplikasi'
    }],
    Log_Transaksi: [
      {
        'Timestamp': '2026-01-14 10:15:00', 'ID Anggota': '', 'Nama Pegawai': 'Contoh Nama Pegawai',
        'Rincian Barang': 'Rekap belanja lama (tanpa HPP/kulak)', 'Total Belanja': 45000,
        'Total HPP': '', 'Laba Kotor': '', 'Metode Bayar': 'Tunai', 'Status Bayar': 'Lunas'
      },
      {
        'Timestamp': '2026-02-18 11:00:00', 'ID Anggota': '', 'Nama Pegawai': 'Contoh Nama Pegawai',
        'Rincian Barang': 'Minyak Goreng (2x)', 'Total Belanja': 35000,
        'Total HPP': 31000, 'Laba Kotor': 4000, 'Metode Bayar': 'Bon', 'Status Bayar': 'Belum Lunas'
      }
    ],
    Log_Operasional: [{
      'Timestamp': '2026-02-20', 'Kategori': 'Plastik / Kemasan',
      'Keterangan': 'Beli kantong plastik', 'Nominal': 15000
    }],
    Log_Simpanan: [{
      'Timestamp': '2026-02-01', 'ID Anggota': 'ANG-010', 'Nama Pegawai': 'Contoh Nama Pegawai',
      'Jenis Simpanan': 'Simpanan Wajib', 'Nominal': 25000, 'Keterangan': 'Simpanan Feb 2026'
    }],
    Log_Opname: [{
      'Timestamp': '2026-02-28', 'Barcode': '8991002101128', 'Nama Barang': 'Minyak Goreng 1 Liter',
      'Stok Sistem': 22, 'Stok Fisik': 20, 'Selisih': -2, 'Alasan / Catatan': 'Opname awal migrasi'
    }]
  };

  Object.keys(templates).forEach(sheetName => {
    const ws = XLSX.utils.json_to_sheet(templates[sheetName]);
    autoLebarKolomSheet_(ws, templates[sheetName]);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  XLSX.writeFile(wb, 'Template_Import_Koperasi_V6.xlsx');
  showToast('Template Excel multi-sheet berhasil diunduh.', 'success', 'Template Import');
}

function tebakTargetSheetImport_(sheetName, firstRow) {
  const sn = String(sheetName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (sn.includes('panduan') || sn.includes('petunjuk') || sn.includes('readme')) return '';
  if (sn.includes('anggota') || sn.includes('pegawai') || sn.includes('user')) return 'Master_Anggota';
  if (sn.includes('riwayatharga') || sn.includes('perubahanharga') || sn.includes('harga')) return 'Riwayat_Harga';
  if (sn.includes('kulak') || sn.includes('pembelian') || sn.includes('restok')) return 'Log_Kulakan';
  if (sn.includes('transaksi') || sn.includes('belanja') || sn.includes('penjualan') || sn.includes('kasir')) return 'Log_Transaksi';
  if (sn.includes('operasional') || sn.includes('biaya') || sn.includes('pengeluaran')) return 'Log_Operasional';
  if (sn.includes('simpanan') || sn.includes('iuran')) return 'Log_Simpanan';
  if (sn.includes('opname')) return 'Log_Opname';
  if (sn.includes('barang') || sn.includes('produk') || sn.includes('stok')) return 'Master_Barang';

  // Fallback tebak dari kolom header
  const keys = Object.keys(firstRow || {}).join('|').toLowerCase();
  if (keys.includes('total belanja') || keys.includes('rincian')) return 'Log_Transaksi';
  if (keys.includes('volume masuk') || keys.includes('total modal')) return 'Log_Kulakan';
  if (keys.includes('harga kulak lama') || keys.includes('harga jual baru')) return 'Riwayat_Harga';
  if (keys.includes('barcode') && keys.includes('harga jual')) return 'Master_Barang';
  if (keys.includes('nip') || keys.includes('jabatan')) return 'Master_Anggota';
  return 'Log_Transaksi';
}

function handlePilihFileImportExcel(inputEl) {
  const file = inputEl && inputEl.files && inputEl.files[0];
  const wrap = document.getElementById('wrapPreviewImportExcel');
  const listEl = document.getElementById('listSheetImportPreview');
  if (!file || typeof XLSX === 'undefined') return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: false });
      IMPORT_WORKBOOK_SHEETS = [];

      wb.SheetNames.forEach(sn => {
        const ws = wb.Sheets[sn];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
        if (!rows || rows.length === 0) return;
        const target = tebakTargetSheetImport_(sn, rows[0]);
        if (!target) return;
        IMPORT_WORKBOOK_SHEETS.push({
          sourceName: sn,
          targetKey: target,
          rows: rows,
          selected: true
        });
      });

      if (IMPORT_WORKBOOK_SHEETS.length === 0) {
        wrap.classList.add('d-none');
        showToast('Tidak ditemukan sheet data yang valid pada file Excel tersebut.', 'warning');
        return;
      }

      const targetOptions = [
        'Master_Anggota', 'Master_Barang', 'Riwayat_Harga',
        'Log_Kulakan', 'Log_Transaksi', 'Log_Operasional',
        'Log_Simpanan', 'Log_Opname'
      ];

      listEl.innerHTML = '';
      IMPORT_WORKBOOK_SHEETS.forEach((s, idx) => {
        const optsHtml = targetOptions.map(t => `<option value="${t}" ${t === s.targetKey ? 'selected' : ''}>${t}</option>`).join('');
        listEl.innerHTML += `
          <div class="d-flex align-items-center justify-content-between gap-2 py-1 border-bottom">
            <div class="form-check mb-0">
              <input class="form-check-input" type="checkbox" id="chkImpSh_${idx}" checked onchange="IMPORT_WORKBOOK_SHEETS[${idx}].selected = this.checked">
              <label class="form-check-label fw-semibold" for="chkImpSh_${idx}">
                ${escHtml(s.sourceName)} <span class="badge badge-soft-secondary">${s.rows.length} baris</span>
              </label>
            </div>
            <select class="form-select form-select-sm" style="width:155px; font-size:0.75rem;" onchange="IMPORT_WORKBOOK_SHEETS[${idx}].targetKey = this.value">
              ${optsHtml}
            </select>
          </div>`;
      });

      wrap.classList.remove('d-none');
      showToast(`File Excel dibaca: ${IMPORT_WORKBOOK_SHEETS.length} sheet siap diimport.`, 'info');
    } catch (err) {
      showToast('Gagal membaca file Excel: ' + (err.message || err), 'danger');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function prosesImportExcelKeServer() {
  if (isBusy) return;
  const dipilih = IMPORT_WORKBOOK_SHEETS.filter(s => s.selected && s.rows.length > 0);
  if (dipilih.length === 0) {
    showToast('Pilih minimal 1 sheet Excel untuk diimport.', 'warning');
    return;
  }

  // Urutkan otomatis agar Master Anggota & Master Barang masuk terlebih dahulu sebelum Log Transaksi/Kulakan
  const prioritas = {
    Master_Anggota: 1, Master_Barang: 2, Riwayat_Harga: 3,
    Log_Kulakan: 4, Log_Transaksi: 5, Log_Operasional: 6,
    Log_Simpanan: 7, Log_Opname: 8
  };
  dipilih.sort((a, b) => (prioritas[a.targetKey] || 9) - (prioritas[b.targetKey] || 9));

  const totalBaris = dipilih.reduce((acc, s) => acc + s.rows.length, 0);
  const ok = await tanyaKonfirmasi(
    `Import ${dipilih.length} sheet (${totalBaris} baris data) dari file Excel ke Google Sheet?\n\nID yang sudah ada otomatis dilewati agar tidak terjadi duplikasi.`,
    { judul: 'Import Data Excel (.xlsx)', teksYa: 'Ya, Mulai Import' }
  );
  if (!ok) return;

  const options = {
    modeMaster: document.getElementById('importModeMaster')?.value || 'SKIP',
    modeHpp: document.getElementById('importModeHpp')?.value || 'TANPA_HPP',
    persenMargin: Number(document.getElementById('importPersenMargin')?.value) || 10,
    autoBuatAnggota: Boolean(document.getElementById('chkImportAutoAnggota')?.checked),
    timpaStokBarang: Boolean(document.getElementById('chkImportTimpaStok')?.checked),
    updateStokKulakan: Boolean(document.getElementById('chkImportUpdateStokKulak')?.checked)
  };

  let sumMasuk = 0;
  let sumUpdate = 0;
  let sumLewat = 0;

  try {
    for (let i = 0; i < dipilih.length; i++) {
      const sh = dipilih[i];
      // Kirim per potongan 250 baris agar aman dari batas payload & waktu eksekusi Apps Script
      const chunkSize = 250;
      for (let start = 0; start < sh.rows.length; start += chunkSize) {
        const chunk = sh.rows.slice(start, start + chunkSize);
        setBusy(true, `Mengimport ${sh.targetKey} (${Math.min(start + chunkSize, sh.rows.length)}/${sh.rows.length})...`);
        const res = await callServer('importDataBatch', sh.targetKey, chunk, options, PIN_PENGELOLA_AKTIF);
        sumMasuk += Number(res.masuk) || 0;
        sumUpdate += Number(res.diperbarui) || 0;
        sumLewat += Number(res.dilewati) || 0;
      }
    }

    document.getElementById('inputFileImportExcel').value = '';
    document.getElementById('wrapPreviewImportExcel').classList.add('d-none');
    IMPORT_WORKBOOK_SHEETS = [];

    showToast(
      `Import Excel selesai! ${sumMasuk} data baru masuk, ${sumUpdate} diperbarui, ${sumLewat} dilewati.`,
      'success',
      'Import Excel Berhasil'
    );
    await muatData('Menyinkronkan data hasil import...');
  } catch (err) {
    setBusy(false);
    showToast('Import terhenti: ' + (err.message || err), 'danger');
  }
}
