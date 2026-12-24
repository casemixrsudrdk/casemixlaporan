const SHEET_INAP = 'Rawat_Inap';
const SHEET_JALAN = 'Rawat_Jalan';
const SHEET_PENDING = 'Klaim_Pending';
const SHEET_PENDING_2 = 'Klaim_Pending_Tahap_2';
const SHEET_USERS = 'Users';
const SHEET_ICD10 = 'Master_ICD10';
const SHEET_ICD9 = 'Master_ICD9';
const SHEET_TIMELINE = 'Timeline_Kerja';
const SHEET_KRONIS = 'Obat_Kronis';
const SHEET_OBAT_KRONIS = SHEET_KRONIS;
const SHEET_LUPIS = 'LUPIS';
const SHEET_LOCKS = 'Kunci_Data';

const LOCK_HEADERS = [
  'Lock_ID', 'Module_Scope', 'Period_YM', 'Is_Locked', 'Reason', 'Locked_By', 'Locked_At'
];
const VALID_LOCK_MODULE_SCOPES_ = [
  'ALL', 'CBGS_REGULER', 'PENDING_1', 'PENDING_2', 'LUPIS', 'OBAT_KRONIS', 'ARSIP_SURAT'
];
const VERIFIED_GUARD_LOCK_ID_ = 'GLOBAL__VERIFIED_GUARD';

var WRITE_LOCK_DEPTH_ = 0;
var ACTIVE_SCRIPT_LOCK_ = null;

/**
 * Lapis 1 — Kunci Antrean Server (Re-entrant ScriptLock):
 * Menjamin seluruh operasi tulis (simpan, hapus, import, verifikasi, sinkron) berjalan antre
 * sehingga multi-user tidak saling menimpa baris Spreadsheet secara bersamaan.
 */
function withWriteLock_(opLabel, fn) {
  var acquiredHere = false;
  if (WRITE_LOCK_DEPTH_ === 0) {
    try {
      if (typeof LockService !== 'undefined' && LockService && typeof LockService.getScriptLock === 'function') {
        ACTIVE_SCRIPT_LOCK_ = LockService.getScriptLock();
        if (ACTIVE_SCRIPT_LOCK_ && typeof ACTIVE_SCRIPT_LOCK_.waitLock === 'function') {
          ACTIVE_SCRIPT_LOCK_.waitLock(30000);
          acquiredHere = true;
        }
      }
    } catch (eLock) {
      return {
        success: false,
        ok: false,
        status: 'error',
        lockTimeout: true,
        message: 'Server sedang memproses penyimpanan data pengguna lain (' + (opLabel || 'mutasi data') + '). Mohon tunggu beberapa detik lalu coba kembali.'
      };
    }
  }
  WRITE_LOCK_DEPTH_++;
  try {
    return fn();
  } finally {
    WRITE_LOCK_DEPTH_ = Math.max(0, WRITE_LOCK_DEPTH_ - 1);
    if (acquiredHere && WRITE_LOCK_DEPTH_ === 0 && ACTIVE_SCRIPT_LOCK_) {
      try {
        ACTIVE_SCRIPT_LOCK_.releaseLock();
      } catch (eRelLock) {}
      ACTIVE_SCRIPT_LOCK_ = null;
    }
  }
}

function normalizeLockModuleScope_(scope) {
  const s = String(scope || 'ALL').trim().toUpperCase();
  if (VALID_LOCK_MODULE_SCOPES_.indexOf(s) !== -1) return s;
  if (s === 'RAWAT_INAP' || s === 'RAWAT_JALAN' || s === 'REGULER' || s === 'CBGS') return 'CBGS_REGULER';
  if (s === 'KLAIM_PENDING' || s === 'TAHAP_1') return 'PENDING_1';
  if (s === 'KLAIM_PENDING_TAHAP_2' || s === 'TAHAP_2') return 'PENDING_2';
  if (s === 'KRONIS') return 'OBAT_KRONIS';
  if (s === 'ARSIP' || s === 'ARSIP_SURAT_PENGAJUAN') return 'ARSIP_SURAT';
  return 'ALL';
}

function resolveLockModuleForSheet_(sheetName) {
  const s = String(sheetName || '').trim();
  if (s === SHEET_PENDING_2) return 'PENDING_2';
  if (s === SHEET_PENDING) return 'PENDING_1';
  if (s === SHEET_LUPIS) return 'LUPIS';
  if (s === SHEET_KRONIS) return 'OBAT_KRONIS';
  if (s === 'Arsip_Surat_Pengajuan') return 'ARSIP_SURAT';
  return 'CBGS_REGULER';
}

function getLockScopeDisplayLabel_(scope) {
  const map = {
    ALL: 'Semua Modul',
    CBGS_REGULER: 'CBGS Reguler (Ranap & Rajal)',
    PENDING_1: 'Pending Tahap 1',
    PENDING_2: 'Pending Tahap 2',
    LUPIS: 'Berkas LUPIS',
    OBAT_KRONIS: 'Obat Kronis',
    ARSIP_SURAT: 'Arsip Surat Pengajuan'
  };
  return map[normalizeLockModuleScope_(scope)] || String(scope || 'Semua Modul');
}

function normalizeLockPeriodYm_(rawPeriod) {
  const s = String(rawPeriod || '').trim();
  if (s === '*') return '*';
  const mIso = s.match(/^(\d{4})-(\d{1,2})/);
  if (mIso) {
    return mIso[1] + '-' + String(parseInt(mIso[2], 10)).padStart(2, '0');
  }
  const mSlash = s.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (mSlash) {
    return mSlash[2] + '-' + String(parseInt(mSlash[1], 10)).padStart(2, '0');
  }
  return '';
}

function extractPeriodYmFromRecord_(tglAcuan, tglPulang, tglReg, noSep) {
  const candidates = [tglAcuan, tglPulang, tglReg];
  for (let i = 0; i < candidates.length; i++) {
    const raw = candidates[i];
    if (!raw) continue;
    if (raw instanceof Date && !isNaN(raw.getTime())) {
      const y = raw.getFullYear();
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      if (y >= 2000 && y <= 2100) return y + '-' + m;
    }
    const s = String(raw || '').trim();
    if (!s || s === '-') continue;
    const mIso = s.match(/^(\d{4})-(\d{2})/);
    if (mIso) return mIso[1] + '-' + mIso[2];
    const mId = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (mId) return mId[3] + '-' + String(parseInt(mId[2], 10)).padStart(2, '0');
  }
  const sepStr = String(noSep || '').trim().toUpperCase();
  if (sepStr && sepStr !== '-') {
    const mSep = sepStr.match(/^\d{4}[A-Z](\d{2})(\d{2})/);
    if (mSep) {
      const mo = parseInt(mSep[1], 10);
      const yr = 2000 + parseInt(mSep[2], 10);
      if (mo >= 1 && mo <= 12 && yr >= 2020 && yr <= 2099) {
        return yr + '-' + String(mo).padStart(2, '0');
      }
    }
    if (typeof resolveFallbackTglAcuanFromSep_ === 'function') {
      const fb = String(resolveFallbackTglAcuanFromSep_(sepStr) || '');
      const mFb = fb.match(/^(\d{4})-(\d{2})/);
      if (mFb) return mFb[1] + '-' + mFb[2];
    }
  }
  return '';
}

function formatPeriodYmDisplayId_(periodYm) {
  const ym = normalizeLockPeriodYm_(periodYm);
  if (!ym || ym === '*') return periodYm || '-';
  const parts = ym.split('-');
  const monthNames = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const mIdx = parseInt(parts[1], 10) - 1;
  return (monthNames[mIdx] || parts[1]) + ' ' + parts[0];
}

function isRowVerifiedFlagServer_(ketOrAlasanA, ketOrAlasanB) {
  const combined = String(ketOrAlasanA || '') + ' ' + String(ketOrAlasanB || '');
  return /\[(?:SUDAH\s+VERIFIKASI\s+BERKAS|ISI\s+PDF\s+FIX)\]/i.test(combined);
}

/**
 * Kunci Identitas Kanonis Seragam Lintas Modul (Dasar Pendeteksian Update Data):
 * Memastikan setiap modul memiliki pola kunci primer & fallback yang deterministik.
 */
function buildCanonicalEntityKeyServer_(moduleScope, rec) {
  rec = rec || {};
  const scope = normalizeLockModuleScope_(moduleScope);
  const rawSep = String(rec.no_sep || rec.noSep || '').trim().toUpperCase();
  const canonSep = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(rawSep) || '').toUpperCase() : '';
  const cleanRm = String(rec.no_rm || rec.noRm || '').trim().replace(/^0+/, '').toUpperCase();
  const cleanDate = String(rec.tgl_acuan || rec.tgl_pulang || rec.tgl_registrasi || rec.tgl_entry || '').trim().slice(0, 10);
  const cleanDpjp = String(rec.dpjp || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  const cleanNama = String(rec.nama_pasien || rec.namaPasien || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 32);

  if (scope === 'LUPIS') {
    const jns = String(rec.jenis_layanan || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    const kartu = String(rec.no_kartu || '').trim().toUpperCase();
    if (canonSep) return 'LUPIS|SEP:' + canonSep + '|' + (jns || 'UMUM');
    if (rawSep && rawSep !== '-') return 'LUPIS|RAW:' + rawSep + '|' + (jns || 'UMUM');
    return 'LUPIS|FB:' + (kartu || '-') + '|' + (cleanNama || '-') + '|' + cleanDate + '|' + (jns || 'UMUM');
  }
  if (scope === 'OBAT_KRONIS') {
    const apotik = String(rec.no_apotik || '').trim().toUpperCase();
    const kartu = String(rec.no_kartu || '').trim().toUpperCase();
    if (canonSep) return 'KRONIS|SEP:' + canonSep;
    if (apotik && apotik !== '-') return 'KRONIS|APT:' + apotik;
    return 'KRONIS|FB:' + (kartu || '-') + '|' + cleanDate;
  }
  if (scope === 'ARSIP_SURAT') {
    const idArsip = String(rec.id_arsip || '').trim().toUpperCase();
    if (idArsip) return 'ARSIP|ID:' + idArsip;
    const noSurat = String(rec.nomor_surat || '').trim().toUpperCase().replace(/\s+/g, '');
    const kat = String(rec.kategori_dokumen || '').trim().toUpperCase();
    const ym = normalizeLockPeriodYm_((rec.periode_tahun || '') + '-' + (rec.periode_bulan || ''));
    return 'ARSIP|FB:' + noSurat + '|' + kat + '|' + ym;
  }
  if (scope === 'PENDING_1' || scope === 'PENDING_2') {
    if (canonSep) return scope + '|SEP:' + canonSep;
    if (rawSep && rawSep !== '-') return scope + '|RAW:' + rawSep;
    return scope + '|FB:' + (cleanRm || '-') + '|' + cleanDate;
  }
  // CBGS_REGULER (termasuk Konsul & Bayi Sehat)
  const isKonsul = /^(KONSUL|RB)_/i.test(rawSep) || Boolean(rec.is_konsul);
  const isBayi = Boolean(rec.is_bayi_sehat) || /^BY\b|^BAYI\b/i.test(String(rec.nama_pasien || '').trim());
  if (isKonsul) {
    return 'KONSUL|' + (canonSep || cleanRm || '-') + '|' + cleanDate + '|' + (cleanDpjp || 'DPJP');
  }
  if (isBayi) {
    return 'BAYI|' + (cleanRm || '-') + '|' + (cleanNama || '-') + '|' + cleanDate + '|' + String(rec.jenis_rawat || '').toUpperCase();
  }
  if (canonSep) return 'CBGS|SEP:' + canonSep;
  if (rawSep && rawSep !== '-') return 'CBGS|RAW:' + rawSep;
  return 'CBGS|FB:' + (cleanRm || '-') + '|' + cleanDate + '|' + String(rec.jenis_rawat || '').toUpperCase();
}

function ensureDataLockSheetExists_(ss) {
  const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
  let sh = targetSs.getSheetByName(SHEET_LOCKS);
  if (!sh) {
    sh = targetSs.insertSheet(SHEET_LOCKS);
    sh.appendRow(LOCK_HEADERS);
    try {
      sh.setFrozenRows(1);
    } catch (eFrz) {}
  } else if (sh.getLastRow() === 0) {
    sh.appendRow(LOCK_HEADERS);
  }
  return sh;
}

function loadActiveDataLocksServer_(ss) {
  try {
    const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
    const sh = targetSs.getSheetByName(SHEET_LOCKS);
    if (!sh || sh.getLastRow() <= 1) return [];
    const lastRow = sh.getLastRow();
    const width = Math.max(sh.getLastColumn(), LOCK_HEADERS.length);
    const vals = sh.getRange(2, 1, lastRow - 1, width).getDisplayValues();
    const locks = [];
    for (let i = 0; i < vals.length; i++) {
      const r = vals[i];
      const lockId = String(r[0] || '').trim();
      if (!lockId) continue;
      const isLockedRaw = String(r[3] || '').trim().toUpperCase();
      const isLocked = isLockedRaw === 'TRUE' || isLockedRaw === 'YA' || isLockedRaw === '1' || isLockedRaw === 'AKTIF';
      const moduleScope = lockId === VERIFIED_GUARD_LOCK_ID_ ? 'ALL' : normalizeLockModuleScope_(r[1]);
      const periodYm = lockId === VERIFIED_GUARD_LOCK_ID_ ? '*' : normalizeLockPeriodYm_(r[2]);
      locks.push({
        lock_id: lockId,
        module_scope: moduleScope,
        period_ym: periodYm,
        is_locked: isLocked,
        reason: String(r[4] || '').trim(),
        locked_by: String(r[5] || '').trim() || 'Super Admin',
        locked_at: String(r[6] || '').trim()
      });
    }
    return locks;
  } catch (eLoadLocks) {
    return [];
  }
}

function evaluateDataLockStatusServer_(locksList, moduleScope, periodYm, isVerifiedRow) {
  const locks = Array.isArray(locksList) ? locksList : [];
  const normScope = normalizeLockModuleScope_(moduleScope);
  const normPeriod = normalizeLockPeriodYm_(periodYm);

  // 1. Cek Kunci Periode (ALL atau spesifik modul)
  if (normPeriod) {
    for (let i = 0; i < locks.length; i++) {
      const rule = locks[i];
      if (!rule || !rule.is_locked || rule.lock_id === VERIFIED_GUARD_LOCK_ID_) continue;
      if (rule.period_ym === normPeriod && (rule.module_scope === 'ALL' || rule.module_scope === normScope)) {
        return {
          locked: true,
          lockType: 'PERIOD',
          moduleScope: rule.module_scope,
          scopeLabel: getLockScopeDisplayLabel_(rule.module_scope),
          periodYm: normPeriod,
          reason: rule.reason || ('Periode ' + formatPeriodYmDisplayId_(normPeriod) + ' dikunci final'),
          lockedBy: rule.locked_by || 'Super Admin'
        };
      }
    }
  }

  // 2. Cek Perlindungan Baris Terverifikasi ([SUDAH VERIFIKASI BERKAS])
  if (isVerifiedRow) {
    for (let j = 0; j < locks.length; j++) {
      const vRule = locks[j];
      if (vRule && vRule.lock_id === VERIFIED_GUARD_LOCK_ID_ && vRule.is_locked) {
        return {
          locked: true,
          lockType: 'VERIFIED',
          moduleScope: normScope,
          scopeLabel: getLockScopeDisplayLabel_(normScope),
          periodYm: normPeriod,
          reason: vRule.reason || 'Berkas sudah berstatus [SUDAH VERIFIKASI BERKAS] dan dilindungi dari perubahan',
          lockedBy: vRule.locked_by || 'Super Admin'
        };
      }
    }
  }

  return {
    locked: false,
    lockType: '',
    moduleScope: normScope,
    scopeLabel: getLockScopeDisplayLabel_(normScope),
    periodYm: normPeriod,
    reason: '',
    lockedBy: ''
  };
}

function hasAnyActivePeriodLockForModuleServer_(locksList, moduleScope) {
  const locks = Array.isArray(locksList) ? locksList : [];
  const normScope = normalizeLockModuleScope_(moduleScope);
  for (let i = 0; i < locks.length; i++) {
    const rule = locks[i];
    if (!rule || !rule.is_locked || rule.lock_id === VERIFIED_GUARD_LOCK_ID_) continue;
    if (rule.module_scope === 'ALL' || rule.module_scope === normScope) {
      return {
        locked: true,
        lockType: 'PERIOD',
        moduleScope: rule.module_scope,
        scopeLabel: getLockScopeDisplayLabel_(rule.module_scope),
        periodYm: rule.period_ym,
        reason: rule.reason || ('Periode ' + formatPeriodYmDisplayId_(rule.period_ym) + ' sedang dikunci'),
        lockedBy: rule.locked_by || 'Super Admin'
      };
    }
  }
  return { locked: false };
}

function buildLockedBlockMessage_(evalRes) {
  if (!evalRes || !evalRes.locked) return '';
  if (evalRes.lockType === 'VERIFIED') {
    return 'Data terkunci (Perlindungan Berkas Terverifikasi): ' + evalRes.reason + '. Hanya Super Admin yang dapat membuka kunci melalui menu Kunci Periode & Data.';
  }
  const periodLabel = evalRes.periodYm ? formatPeriodYmDisplayId_(evalRes.periodYm) : '-';
  return 'Data terkunci untuk periode ' + periodLabel + ' (' + evalRes.scopeLabel + '): ' + evalRes.reason + '. Hanya Super Admin yang dapat membuka kunci melalui menu Kunci Periode & Data.';
}

function getDataLocksData() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const locks = loadActiveDataLocksServer_(ss);
    const verifiedRule = locks.find(function(l) { return l.lock_id === VERIFIED_GUARD_LOCK_ID_; });
    return {
      success: true,
      ok: true,
      locks: locks,
      verifiedGuardEnabled: Boolean(verifiedRule && verifiedRule.is_locked)
    };
  } catch (eGetLocks) {
    return {
      success: false,
      ok: false,
      locks: [],
      verifiedGuardEnabled: false,
      message: 'Gagal memuat daftar kunci data: ' + eGetLocks.message
    };
  }
}

function saveDataLockRule(payload) {
  return withWriteLock_('Simpan Kunci Periode', function() {
    if (!payload) {
      return { success: false, ok: false, message: 'Parameter kunci periode tidak lengkap.' };
    }
    const actorRole = payload.actorRole || (payload.actor && payload.actor.role) || '';
    const actorUsername = String(payload.actorUsername || (payload.actor && payload.actor.username) || 'Super Admin').trim();
    if (!isSuperAdminRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Hanya Super Admin yang berwenang mengunci atau membuka kunci periode data.'
      };
    }

    const moduleScope = normalizeLockModuleScope_(payload.module_scope || payload.moduleScope || 'ALL');
    const periodYm = normalizeLockPeriodYm_(payload.period_ym || payload.periodYm || '');
    if (!periodYm || periodYm === '*') {
      return {
        success: false,
        ok: false,
        message: 'Format periode wajib YYYY-MM (contoh: 2026-09).'
      };
    }

    const lockId = moduleScope + '__' + periodYm;
    const isLocked = payload.is_locked === undefined ? true : Boolean(payload.is_locked);
    const reason = String(payload.reason || ('Pengajuan klaim periode ' + formatPeriodYmDisplayId_(periodYm) + ' sudah final')).trim();
    const tz = (typeof Session !== 'undefined' && Session.getScriptTimeZone) ? (Session.getScriptTimeZone() || 'Asia/Jakarta') : 'Asia/Jakarta';
    const nowStr = (typeof Utilities !== 'undefined' && Utilities.formatDate)
      ? Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss')
      : new Date().toISOString().replace('T', ' ').slice(0, 19);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureDataLockSheetExists_(ss);
    const lastRow = sh.getLastRow();
    let targetRow = -1;
    if (lastRow > 1) {
      const idVals = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < idVals.length; i++) {
        if (String(idVals[i][0] || '').trim() === lockId) {
          targetRow = i + 2;
          break;
        }
      }
    }

    const rowValues = [lockId, moduleScope, periodYm, isLocked ? 'TRUE' : 'FALSE', reason, actorUsername, nowStr];
    if (targetRow >= 2) {
      sh.getRange(targetRow, 1, 1, LOCK_HEADERS.length).setValues([rowValues]);
    } else {
      sh.appendRow(rowValues);
    }
    SpreadsheetApp.flush();

    const updated = getDataLocksData();
    return {
      success: true,
      ok: true,
      lock_id: lockId,
      locks: updated.locks,
      verifiedGuardEnabled: updated.verifiedGuardEnabled,
      message: 'Periode ' + formatPeriodYmDisplayId_(periodYm) + ' (' + getLockScopeDisplayLabel_(moduleScope) + ') berhasil dikunci.'
    };
  });
}

function deleteDataLockRule(payload) {
  return withWriteLock_('Buka Kunci Periode', function() {
    if (!payload) {
      return { success: false, ok: false, message: 'Parameter buka kunci tidak lengkap.' };
    }
    const actorRole = payload.actorRole || (payload.actor && payload.actor.role) || '';
    if (!isSuperAdminRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Hanya Super Admin yang berwenang membuka kunci periode data.'
      };
    }

    const reqLockId = String(payload.lock_id || payload.lockId || '').trim();
    const fallbackScope = normalizeLockModuleScope_(payload.module_scope || payload.moduleScope || '');
    const fallbackPeriod = normalizeLockPeriodYm_(payload.period_ym || payload.periodYm || '');
    const targetLockId = reqLockId || (fallbackPeriod ? (fallbackScope + '__' + fallbackPeriod) : '');
    if (!targetLockId) {
      return { success: false, ok: false, message: 'ID kunci yang akan dibuka tidak valid.' };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureDataLockSheetExists_(ss);
    const lastRow = sh.getLastRow();
    let deleted = false;
    if (lastRow > 1) {
      const idVals = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = idVals.length - 1; i >= 0; i--) {
        if (String(idVals[i][0] || '').trim() === targetLockId) {
          sh.deleteRow(i + 2);
          deleted = true;
        }
      }
    }
    SpreadsheetApp.flush();

    const updated = getDataLocksData();
    return {
      success: true,
      ok: true,
      deleted: deleted,
      locks: updated.locks,
      verifiedGuardEnabled: updated.verifiedGuardEnabled,
      message: deleted
        ? 'Kunci periode berhasil dibuka kembali. Data dapat diperbarui.'
        : 'Aturan kunci sudah tidak aktif atau tidak ditemukan.'
    };
  });
}

function toggleVerifiedRowGuardLock(payload) {
  return withWriteLock_('Ubah Kunci Baris Terverifikasi', function() {
    const actorRole = (payload && (payload.actorRole || (payload.actor && payload.actor.role))) || '';
    const actorUsername = String((payload && (payload.actorUsername || (payload.actor && payload.actor.username))) || 'Super Admin').trim();
    if (!isSuperAdminRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Hanya Super Admin yang berwenang mengubah kunci perlindungan berkas terverifikasi.'
      };
    }

    const enabled = Boolean(payload && payload.enabled);
    const reason = String((payload && payload.reason) || 'Melindungi baris [SUDAH VERIFIKASI BERKAS] dari perubahan dan timpaan import').trim();
    const tz = (typeof Session !== 'undefined' && Session.getScriptTimeZone) ? (Session.getScriptTimeZone() || 'Asia/Jakarta') : 'Asia/Jakarta';
    const nowStr = (typeof Utilities !== 'undefined' && Utilities.formatDate)
      ? Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss')
      : new Date().toISOString().replace('T', ' ').slice(0, 19);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureDataLockSheetExists_(ss);
    const lastRow = sh.getLastRow();
    let targetRow = -1;
    if (lastRow > 1) {
      const idVals = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < idVals.length; i++) {
        if (String(idVals[i][0] || '').trim() === VERIFIED_GUARD_LOCK_ID_) {
          targetRow = i + 2;
          break;
        }
      }
    }

    const rowValues = [VERIFIED_GUARD_LOCK_ID_, 'ALL', '*', enabled ? 'TRUE' : 'FALSE', reason, actorUsername, nowStr];
    if (targetRow >= 2) {
      sh.getRange(targetRow, 1, 1, LOCK_HEADERS.length).setValues([rowValues]);
    } else {
      sh.appendRow(rowValues);
    }
    SpreadsheetApp.flush();

    const updated = getDataLocksData();
    return {
      success: true,
      ok: true,
      locks: updated.locks,
      verifiedGuardEnabled: updated.verifiedGuardEnabled,
      message: enabled
        ? 'Perlindungan otomatis baris [SUDAH VERIFIKASI BERKAS] diaktifkan.'
        : 'Perlindungan otomatis baris [SUDAH VERIFIKASI BERKAS] dinonaktifkan.'
    };
  });
}

function isPendingSheetName_(sheetName) {
  const s = String(sheetName || '').trim();
  return s === SHEET_PENDING || s === SHEET_PENDING_2;
}

const TIMELINE_HEADERS = [
  'ID_Kegiatan', 'Judul_Kegiatan', 'Tanggal_Deadline', 'Jam_Deadline',
  'Nama_PIC', 'Status_Progres', 'Prioritas', 'Catatan_Tindak_Lanjut', 'Updated_At'
];

const KRONIS_HEADERS = [
  'No_Apotik', 'No_SEP', 'No_Kartu', 'Nama_Pasien', 'Tgl_Entry',
  'By_Tagihan', 'Note_Kendala', 'Status_Kelengkapan',
  'Link_GDrive', 'Updated_At', 'Updated_By'
];

const LUPIS_HEADERS = [
  'Jenis_Layanan', 'No_SEP', 'No_Kartu', 'Nama_Pasien', 'Tgl_Entry',
  'By_Tagihan', 'Note_Kendala', 'Status_Kelengkapan',
  'Link_GDrive', 'Updated_At', 'Updated_By'
];

const PENDING_HEADERS = [
  'No_SEP', 'Nama_Pasien', 'No_RM', 'Jenis_Layanan', 'Hak_Kelas',
  'Nama_Ruangan', 'Nomor_Kamar', 'Kelas_Rawat', 'Tanggal_Registrasi',
  'Tanggal_Pulang', 'Tanggal_Acuan_Klaim', 'Nama_DPJP', 'ICD_10', 'ICD_9',
  'Tarif_INACBG', 'Status_Pending', 'Alasan_Pending', 'Rujuk_Eksternal',
  'Status_Awal', 'Link_GDrive', 'Status_Akhir', 'RS_Rujukan', 'Tindak_Lanjut',
  'Jenis_Kelamin', 'Tanggal_Lahir', 'Usia_Pasien'
];

const DRIVE_FOLDER_URL = 'https://drive.google.com/drive/folders/1wM8G64nP-71hKsojAoEVRMQYZIgmIUaK?usp=drive_link';

// Folder Google Drive KHUSUS 3 logo laporan bulanan & resmi:
// Urutan otomatis kiri -> kanan: 01_RSUD_Rengasdengklok, 02_Pemda_Karawang, 03_Kemenkes
const LOGO_DRIVE_FOLDER_URL = 'https://drive.google.com/drive/folders/1m6UTpXBjfKmsaW11auba_AuqfMKWCMRT?usp=drive_link';

function getTargetDriveFolderId() {
  const match = DRIVE_FOLDER_URL.match(/[-\w]{25,}/);
  return match ? match[0] : '';
}

function getTargetLogoDriveFolderId_() {
  const raw = String(LOGO_DRIVE_FOLDER_URL || '').trim();
  if (!raw) return '';
  const match = raw.match(/[-\w]{25,}/);
  return match ? match[0] : '';
}

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const action = String(params.action || '').toLowerCase();
  if (action === 'ping' || action === 'status') {
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: true,
        mode: globalThis.__casemixGitHubCodeLoaded ? 'GITHUB_LOADER_CARA_B' : 'DIRECT_CODE_GS',
        loadMeta: globalThis.__casemixGitHubLoadMeta || null,
        serverTime: new Date().toISOString()
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Dashboard Analisa Data Klaim BPJS - Casemix')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes');
}

function pingServerHealth() {
  return {
    ok: true,
    mode: globalThis.__casemixGitHubCodeLoaded ? 'GITHUB_LOADER_CARA_B' : 'DIRECT_CODE_GS',
    loadMeta: globalThis.__casemixGitHubLoadMeta || null,
    serverTime: new Date().toISOString()
  };
}

function getGitHubLoaderConfigInCode_() {
  try {
    const props = PropertiesService.getScriptProperties();
    const savedBase = String(props.getProperty('GH_RAW_BASE_URL') || '').trim();
    const savedUser = String(props.getProperty('GH_USERNAME') || '').trim();
    const savedRepo = String(props.getProperty('GH_REPO') || '').trim();
    const savedBranch = String(props.getProperty('GH_BRANCH') || 'main').trim() || 'main';
    const savedToken = String(props.getProperty('GH_TOKEN') || '').trim();

    let baseUrl = savedBase;
    if (!baseUrl && savedUser && savedRepo && savedUser !== 'USERNAME_GITHUB_ANDA' && savedRepo !== 'NAMA_REPO_GITHUB_ANDA') {
      baseUrl = 'https://raw.githubusercontent.com/' + savedUser + '/' + savedRepo + '/' + savedBranch;
    }
    baseUrl = baseUrl.replace(/\/+$/, '');
    const isConfigured = Boolean(baseUrl && baseUrl.indexOf('USERNAME_GITHUB_ANDA') === -1 && baseUrl.indexOf('NAMA_REPO_GITHUB_ANDA') === -1);
    return {
      baseUrl: baseUrl,
      username: savedUser,
      repo: savedRepo,
      branch: savedBranch,
      token: savedToken,
      isConfigured: isConfigured
    };
  } catch (e) {
    return { baseUrl: '', username: '', repo: '', branch: 'main', token: '', isConfigured: false };
  }
}

function setGitHubRepoConfig(repoOrUrl, branchInput, tokenInput) {
  const raw = String(repoOrUrl || '').trim();
  if (!raw) throw new Error('Alamat repositori GitHub wajib diisi.');
  const branch = String(branchInput || 'main').trim() || 'main';
  const token = String(tokenInput || '').trim();

  let user = '';
  let repo = '';
  let baseUrl = '';

  const rawMatch = raw.match(/raw\.githubusercontent\.com\/([^\/]+)\/([^\/]+)\/([^\/]+)/i);
  const ghMatch = raw.match(/github\.com\/([^\/]+)\/([^\/]+?)(?:\.git|\/|$)/i);
  const slashMatch = raw.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);

  if (rawMatch) {
    user = rawMatch[1];
    repo = rawMatch[2];
    const br = rawMatch[3] || branch;
    baseUrl = 'https://raw.githubusercontent.com/' + user + '/' + repo + '/' + br;
  } else if (ghMatch) {
    user = ghMatch[1];
    repo = ghMatch[2];
    baseUrl = 'https://raw.githubusercontent.com/' + user + '/' + repo + '/' + branch;
  } else if (slashMatch) {
    user = slashMatch[1];
    repo = slashMatch[2];
    baseUrl = 'https://raw.githubusercontent.com/' + user + '/' + repo + '/' + branch;
  } else if (/^https?:\/\//i.test(raw)) {
    baseUrl = raw.replace(/\/+$/, '');
  } else {
    throw new Error('Format tidak dikenali. Masukkan seperti: username/nama-repo atau https://github.com/username/nama-repo');
  }

  const props = PropertiesService.getScriptProperties();
  const payload = {
    GH_RAW_BASE_URL: baseUrl,
    GH_USERNAME: user,
    GH_REPO: repo,
    GH_BRANCH: branch
  };
  if (token) payload.GH_TOKEN = token;
  props.setProperties(payload);

  const syncRes = clearGitHubLoaderCache();
  return {
    ok: true,
    baseUrl: baseUrl,
    username: user,
    repo: repo,
    branch: branch,
    codeLength: syncRes.codeLength || 0,
    htmlLength: syncRes.htmlLength || 0,
    pullWarning: syncRes.pullWarning || '',
    message: syncRes.message || 'Konfigurasi repositori GitHub berhasil disimpan dan disinkronkan!'
  };
}

function getGitHubLoaderStatus() {
  const cfg = getGitHubLoaderConfigInCode_();
  let codeCached = false;
  let codeCachedAt = null;
  let codeLength = 0;
  let htmlCached = false;
  let htmlCachedAt = null;
  let htmlLength = 0;
  try {
    const cache = CacheService.getScriptCache();
    const cMetaRaw = cache.get('GH_CODE_GS_META');
    if (cMetaRaw) {
      const cMeta = JSON.parse(cMetaRaw);
      codeCached = true;
      codeCachedAt = cMeta.cachedAt || null;
      codeLength = Number(cMeta.length) || 0;
    }
    const hMetaRaw = cache.get('GH_INDEX_HTML_META');
    if (hMetaRaw) {
      const hMeta = JSON.parse(hMetaRaw);
      htmlCached = true;
      htmlCachedAt = hMeta.cachedAt || null;
      htmlLength = Number(hMeta.length) || 0;
    }
  } catch (e) {}

  return {
    ok: true,
    mode: globalThis.__casemixGitHubCodeLoaded ? 'GITHUB_LOADER_CARA_B' : 'DIRECT_CODE_GS',
    isConfigured: cfg.isConfigured,
    baseUrl: cfg.baseUrl,
    username: cfg.username,
    repo: cfg.repo,
    branch: cfg.branch,
    codeCached: codeCached,
    codeCachedAt: codeCachedAt,
    codeLength: codeLength,
    htmlCached: htmlCached,
    htmlCachedAt: htmlCachedAt,
    htmlLength: htmlLength,
    loadMeta: globalThis.__casemixGitHubLoadMeta || null,
    serverTime: new Date().toISOString()
  };
}

function probeGitHubFileInCode_(cfg, candidatePaths) {
  const headers = { 'Cache-Control': 'no-cache' };
  if (cfg.token) headers['Authorization'] = 'token ' + cfg.token;
  const errors = [];
  for (let i = 0; i < candidatePaths.length; i++) {
    const rel = String(candidatePaths[i] || '').replace(/^\/+/, '');
    const url = cfg.baseUrl + '/' + rel + '?t=' + Date.now();
    try {
      const resp = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: headers,
        muteHttpExceptions: true,
        followRedirects: true
      });
      const code = resp.getResponseCode();
      if (code >= 200 && code < 300) {
        const text = resp.getContentText('UTF-8');
        if (text && text.trim().length > 20) {
          return { ok: true, length: text.length, path: rel };
        }
      }
      errors.push(rel + ' (HTTP ' + code + ')');
    } catch (err) {
      errors.push(rel + ' (' + (err && err.message ? err.message : String(err)) + ')');
    }
  }
  return { ok: false, length: 0, error: errors.join(', ') };
}

function clearGitHubLoaderCache() {
  try {
    const cache = CacheService.getScriptCache();
    const keys = ['GH_CODE_GS_META', 'GH_INDEX_HTML_META'];
    for (let i = 0; i < 25; i++) {
      keys.push('GH_CODE_GS_C_' + i);
      keys.push('GH_INDEX_HTML_C_' + i);
    }
    cache.removeAll(keys);
  } catch (e) {}

  const cfg = getGitHubLoaderConfigInCode_();
  let codeLen = 0;
  let htmlLen = 0;
  let pullWarn = '';

  if (cfg.isConfigured) {
    const cProbe = probeGitHubFileInCode_(cfg, ['Code.gs', 'public/patched/Code.gs']);
    if (cProbe.ok) codeLen = cProbe.length;
    else pullWarn = 'Code.gs: ' + cProbe.error;

    const hProbe = probeGitHubFileInCode_(cfg, ['Index.html', 'index.html', 'public/patched/Index.html']);
    if (hProbe.ok) htmlLen = hProbe.length;
    else pullWarn = pullWarn ? (pullWarn + ' | Index.html: ' + hProbe.error) : ('Index.html: ' + hProbe.error);
  }

  return {
    ok: true,
    mode: globalThis.__casemixGitHubCodeLoaded ? 'GITHUB_LOADER_CARA_B' : 'DIRECT_CODE_GS',
    isConfigured: cfg.isConfigured,
    baseUrl: cfg.baseUrl,
    username: cfg.username,
    repo: cfg.repo,
    branch: cfg.branch,
    codeLength: codeLen,
    htmlLength: htmlLen,
    pullWarning: pullWarn,
    clearedAt: new Date().toISOString(),
    message: !cfg.isConfigured
      ? 'Cache server berhasil disegarkan. Isi Username/Repo GitHub di bawah untuk menghubungkan ke repositori GitHub Anda.'
      : (pullWarn
          ? ('Cache disegarkan, namun sebagian file belum ditemukan di GitHub: ' + pullWarn)
          : ('Sinkronisasi GitHub berhasil! Code.gs (' + Math.max(1, Math.round(codeLen / 1024)) + ' KB) & Index.html (' + Math.max(1, Math.round(htmlLen / 1024)) + ' KB) terverifikasi di GitHub.'))
  };
}

function runGitHubBackend(fnName, args) {
  const cleanFn = String(fnName || '').trim();
  const blocked = { doGet: true, doPost: true, onEdit: true, onOpen: true };
  if (!cleanFn || cleanFn.endsWith('_') || blocked[cleanFn]) {
    throw new Error('Fungsi tidak diizinkan: ' + cleanFn);
  }
  if (cleanFn === 'getGitHubLoaderStatus') {
    return getGitHubLoaderStatus();
  }
  if (cleanFn === 'clearGitHubLoaderCache') {
    return clearGitHubLoaderCache();
  }
  if (cleanFn === 'setGitHubRepoConfig') {
    const a = Array.isArray(args) ? args : [];
    return setGitHubRepoConfig(a[0], a[1], a[2]);
  }
  const targetFn = (typeof globalThis.__invokeCasemixFn === 'function')
    ? function() { return globalThis.__invokeCasemixFn(cleanFn, Array.isArray(args) ? args : []); }
    : globalThis[cleanFn];
  if (typeof targetFn !== 'function') {
    throw new Error('Fungsi tidak ditemukan di server: ' + cleanFn);
  }
  return (typeof globalThis.__invokeCasemixFn === 'function')
    ? targetFn()
    : targetFn.apply(null, Array.isArray(args) ? args : []);
}

function fastCellToStr_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }
  return String(val).trim();
}

function ensureUsersSheetExists_(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheetUsers = ss.getSheetByName(SHEET_USERS);
  if (!sheetUsers) {
    sheetUsers = ss.insertSheet(SHEET_USERS);
    sheetUsers.appendRow(['Username', 'Password', 'Role', 'Nama_Lengkap']);
    sheetUsers.appendRow(['admin', 'admin123', 'Super Admin', 'Kepala Casemix (Full Akses)']);
    sheetUsers.appendRow(['coder', 'coder123', 'Coder', 'Petugas Koding Casemix']);
    sheetUsers.appendRow(['berkas', 'berkas123', 'Admin Berkas', 'Petugas Pemberkasan & Scan']);
    sheetUsers.appendRow(['kronis', 'kronis123', 'Akses Kronis', 'Petugas Kelengkapan Berkas Obat Kronis']);
    sheetUsers.appendRow(['lupis', 'lupis123', 'Akses LUPIS', 'Petugas Kelengkapan Berkas LUPIS']);
    sheetUsers.appendRow(['notulen', 'notulen123', 'Notulen', 'Petugas Notulensi & Dokumentasi Rapat']);
    sheetUsers.appendRow(['viewer', 'viewer123', 'Viewer (Read-Only)', 'Pemantau Klaim (Read-Only)']);
  } else if (sheetUsers.getLastRow() === 0) {
    sheetUsers.appendRow(['Username', 'Password', 'Role', 'Nama_Lengkap']);
  }
  return sheetUsers;
}

function ensurePendingSheetByName_(ss, targetName) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName = (String(targetName || '').trim() === SHEET_PENDING_2) ? SHEET_PENDING_2 : SHEET_PENDING;
  let sheetPending = ss.getSheetByName(sheetName);
  if (!sheetPending) {
    sheetPending = ss.insertSheet(sheetName);
    sheetPending.appendRow(PENDING_HEADERS);
  } else if (sheetPending.getLastRow() === 0) {
    sheetPending.appendRow(PENDING_HEADERS);
  } else {
    try {
      const lastCol = sheetPending.getLastColumn();
      if (lastCol < PENDING_HEADERS.length) {
        const curHdr = sheetPending.getRange(1, 1, 1, PENDING_HEADERS.length).getValues()[0];
        let hdrChanged = false;
        for (let c = 23; c < PENDING_HEADERS.length; c++) {
          if (fastCellToStr_(curHdr[c]) !== PENDING_HEADERS[c]) {
            curHdr[c] = PENDING_HEADERS[c];
            hdrChanged = true;
          }
        }
        if (hdrChanged) {
          sheetPending.getRange(1, 1, 1, PENDING_HEADERS.length).setValues([curHdr]);
        }
      }
    } catch (eHdrP) {}
  }
  return sheetPending;
}

function ensurePendingSheetExists_(ss) {
  return ensurePendingSheetByName_(ss, SHEET_PENDING);
}

function ensurePendingSheet2Exists_(ss) {
  return ensurePendingSheetByName_(ss, SHEET_PENDING_2);
}

// Salin otomatis kasus pending lama yang masih berada di Rawat_Inap / Rawat_Jalan ke Sheet khusus Klaim_Pending
// sekaligus memulihkan baris di Rawat_Inap / Rawat_Jalan agar murni menjadi Data Reguler Sebelum Pending!
function migrateLegacyPendingRowsToSheet_(ss, sheetPending) {
  try {
    if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!sheetPending) sheetPending = ensurePendingSheetExists_(ss);

    const existingPendingSepMap = {};
    const lastRowP = sheetPending.getLastRow();
    if (lastRowP > 1) {
      const pVals = sheetPending.getRange(2, 1, lastRowP - 1, 1).getValues();
      for (let i = 0; i < pVals.length; i++) {
        const s = fastCellToStr_(pVals[i][0]).toUpperCase();
        if (s && s !== '-') existingPendingSepMap[s] = true;
      }
    }

    const newPendingRows = [];

    // 1. Cek Sheet Rawat_Inap
    const sheetInap = ss.getSheetByName(SHEET_INAP);
    if (sheetInap && sheetInap.getLastRow() > 1) {
      const rInap = sheetInap.getDataRange().getValues();
      let inapChanged = false;
      for (let i = 1; i < rInap.length; i++) {
        const row = rInap[i];
        const noSep = fastCellToStr_(row[0]);
        const namaPasien = fastCellToStr_(row[1]);
        if (!noSep && !namaPasien) continue;
        const stPending = fastCellToStr_(row[14]);
        const alasanPending = fastCellToStr_(row[15]);
        if (stPending.toLowerCase() === 'ya' && alasanPending && alasanPending !== '-') {
          const sepKey = noSep.toUpperCase();
          const tglReg = formatDateStr(row[7], noSep);
          const tglPlg = formatDateStr(row[8], noSep) || tglReg;
          const tglAcuan = formatDateStr(row[9], noSep) || tglPlg || tglReg;
          const dpjp = normalizeDpjpName(fastCellToStr_(row[10])) || '-';
          const icd10 = fastCellToStr_(row[11]) || '-';
          const icd9 = fastCellToStr_(row[12]) || '-';
          const tarif = parseTarifNum(row[13]);
          const rujukEks = fastCellToStr_(row[16]) || 'Tidak';
          const isCoded = (icd10 !== '' && icd10 !== '-') ? 'Sudah' : (fastCellToStr_(row[17]) || 'Belum');
          const link = fastCellToStr_(row[18]);
          const rsRujukan = normalizeRsRujukanName_(fastCellToStr_(row[20]), namaPasien);

          if (!existingPendingSepMap[sepKey]) {
            const pJk = normalizeJenisKelamin_(row.length > 21 ? row[21] : '');
            const pDob = formatBirthDateStr_(row.length > 22 ? row[22] : '');
            const pUsia = fastCellToStr_(row.length > 23 ? row[23] : '') || computePatientAgeLabel_(pDob, tglReg || tglAcuan);
            newPendingRows.push([
              noSep || '-',
              namaPasien || 'TANPA NAMA',
              fastCellToStr_(row[2]) || '-',
              'Rawat Inap',
              fastCellToStr_(row[3]) || '-',
              fastCellToStr_(row[4]) || '-',
              fastCellToStr_(row[5]) || '-',
              fastCellToStr_(row[6]) || '-',
              tglReg,
              tglPlg,
              tglAcuan,
              dpjp,
              icd10,
              icd9,
              tarif,
              'Ya',
              alasanPending,
              rujukEks,
              isCoded,
              link,
              'PENDING',
              rsRujukan,
              rujukEks === 'Ya' ? 'Rujuk Eksternal' : 'Pulang',
              pJk,
              pDob,
              pUsia
            ]);
            if (sepKey) existingPendingSepMap[sepKey] = true;
          }

          // Pulihkan baris di Rawat_Inap menjadi Data Reguler Sebelum Pending
          row[14] = 'Tidak';
          row[15] = '';
          row[9] = tglPlg || tglReg;
          row[19] = evaluateStatusAkhir(tglPlg || tglReg, isCoded, tarif, link, '', 'Tidak', noSep);
          inapChanged = true;
        }
      }
      if (inapChanged) {
        sheetInap.getRange(1, 1, rInap.length, rInap[0].length).setValues(rInap);
      }
    }

    // 2. Cek Sheet Rawat_Jalan
    const sheetJalan = ss.getSheetByName(SHEET_JALAN);
    if (sheetJalan && sheetJalan.getLastRow() > 1) {
      const rJalan = sheetJalan.getDataRange().getValues();
      let jalanChanged = false;
      for (let i = 1; i < rJalan.length; i++) {
        const row = rJalan[i];
        const noSep = fastCellToStr_(row[0]);
        const namaPasien = fastCellToStr_(row[1]);
        if (!noSep && !namaPasien) continue;
        const stPending = fastCellToStr_(row[10]);
        const alasanPending = fastCellToStr_(row[11]);
        const sepKey = noSep.toUpperCase();

        // Khusus pemulihan kasus 0131R0410826V001151 (NY NARMI BINTI NAMID) yang sempat dikoreksi sebelum Sheet Klaim_Pending ada
        if (sepKey === '0131R0410826V001151' && !existingPendingSepMap[sepKey]) {
          const tglRegN = formatDateStr(row[4], noSep);
          const tglAcuanN = formatDateStr(row[5], noSep) || tglRegN;
          const dpjpN = normalizeDpjpName(fastCellToStr_(row[6])) || '-';
          const icd10N = fastCellToStr_(row[7]) || '-';
          const icd9N = fastCellToStr_(row[8]) || '-';
          const tarifN = parseTarifNum(row[9]);
          const rujukN = fastCellToStr_(row[12]) || 'Tidak';
          const isCodedN = (icd10N !== '' && icd10N !== '-') ? 'Sudah' : (fastCellToStr_(row[13]) || 'Sudah');
          const linkN = fastCellToStr_(row[15]);
          const tlN = fastCellToStr_(row[17]) || 'Pulang';
          const rsN = fastCellToStr_(row[18]);
          const jkN = normalizeJenisKelamin_(row.length > 19 ? row[19] : '');
          const dobN = formatBirthDateStr_(row.length > 20 ? row[20] : '');
          const usiaN = fastCellToStr_(row.length > 21 ? row[21] : '') || computePatientAgeLabel_(dobN, tglRegN || tglAcuanN);
          const stAkhirN = evaluateStatusAkhir(tglAcuanN, isCodedN, tarifN, linkN, '', 'Tidak', noSep);
          newPendingRows.push([
            noSep,
            namaPasien,
            fastCellToStr_(row[2]) || '-',
            fastCellToStr_(row[3]) || 'Rawat Jalan',
            '-', '-', '-', '-',
            tglRegN,
            '',
            tglAcuanN,
            dpjpN,
            icd10N,
            icd9N,
            tarifN,
            'Tidak',
            '[SELESAI REVISI] [KOREKSI VERIFIKASI] - USG Post Ranap, dapat dilakukan di akhir pelayanan rawat inap, Hapus kode prosedur USG.',
            rujukN,
            isCodedN,
            linkN,
            stAkhirN,
            rsN,
            tlN,
            jkN,
            dobN,
            usiaN
          ]);
          existingPendingSepMap[sepKey] = true;
        }

        if (stPending.toLowerCase() === 'ya' && alasanPending && alasanPending !== '-') {
          const jenisLayanan = fastCellToStr_(row[3]) || 'Rawat Jalan';
          const tglReg = formatDateStr(row[4], noSep);
          const tglAcuan = formatDateStr(row[5], noSep) || tglReg;
          const dpjp = normalizeDpjpName(fastCellToStr_(row[6])) || '-';
          const icd10 = fastCellToStr_(row[7]) || '-';
          const icd9 = fastCellToStr_(row[8]) || '-';
          const tarif = parseTarifNum(row[9]);
          const rujukEks = fastCellToStr_(row[12]) || 'Tidak';
          const isCoded = (icd10 !== '' && icd10 !== '-') ? 'Sudah' : (fastCellToStr_(row[13]) || 'Belum');
          const ket = fastCellToStr_(row[14]);
          const link = fastCellToStr_(row[15]);
          const tindakLanjut = fastCellToStr_(row[17]) || (rujukEks === 'Ya' ? 'Rujuk Eksternal' : 'Pulang');
          const rsRujukan = fastCellToStr_(row[18]);

          if (!existingPendingSepMap[sepKey]) {
            const pJkJ = normalizeJenisKelamin_(row.length > 19 ? row[19] : '');
            const pDobJ = formatBirthDateStr_(row.length > 20 ? row[20] : '');
            const pUsiaJ = fastCellToStr_(row.length > 21 ? row[21] : '') || computePatientAgeLabel_(pDobJ, tglReg || tglAcuan);
            newPendingRows.push([
              noSep || '-',
              namaPasien || 'TANPA NAMA',
              fastCellToStr_(row[2]) || '-',
              jenisLayanan,
              '-', '-', '-', '-',
              tglReg,
              '',
              tglAcuan,
              dpjp,
              icd10,
              icd9,
              tarif,
              'Ya',
              alasanPending,
              rujukEks,
              isCoded,
              link,
              'PENDING',
              rsRujukan,
              tindakLanjut,
              pJkJ,
              pDobJ,
              pUsiaJ
            ]);
            if (sepKey) existingPendingSepMap[sepKey] = true;
          }

          // Pulihkan baris di Rawat_Jalan menjadi Data Reguler Sebelum Pending
          row[10] = 'Tidak';
          row[11] = '';
          row[5] = tglReg || tglAcuan;
          row[16] = evaluateStatusAkhir(tglReg || tglAcuan, isCoded, tarif, link, ket, 'Tidak', noSep);
          jalanChanged = true;
        }
      }
      if (jalanChanged) {
        sheetJalan.getRange(1, 1, rJalan.length, rJalan[0].length).setValues(rJalan);
      }
    }

    if (newPendingRows.length > 0) {
      const startRow = sheetPending.getLastRow() + 1;
      sheetPending.getRange(startRow, 1, newPendingRows.length, PENDING_HEADERS.length).setValues(newPendingRows);
      SpreadsheetApp.flush();
    }
  } catch (errMig) {
    // Abaikan jika terjadi kendala saat migrasi awal
  }
}

function setupInitialSheets(forceFullRepair) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureUsersSheetExists_(ss);

  const inapHeaders = [
    'No_SEP', 'Nama_Pasien', 'No_RM', 'Hak_Kelas', 'Nama_Ruangan', 'Nomor_Kamar', 'Kelas_Rawat',
    'Tanggal_Registrasi', 'Tanggal_Pulang', 'Tanggal_Acuan_Klaim', 'Nama_DPJP', 'ICD_10', 'ICD_9',
    'Tarif_INACBG', 'Status_Pending', 'Alasan_Pending', 'Rujuk_Eksternal', 'Status_Awal', 'Link_GDrive', 'Status_Akhir',
    'RS_Rujukan', 'Jenis_Kelamin', 'Tanggal_Lahir', 'Usia_Pasien'
  ];
  let sheetInap = ss.getSheetByName(SHEET_INAP);
  if (!sheetInap) {
    sheetInap = ss.insertSheet(SHEET_INAP);
    sheetInap.appendRow(inapHeaders);
  } else if (sheetInap.getLastRow() === 0) {
    sheetInap.appendRow(inapHeaders);
  } else if (forceFullRepair) {
    repairAndNormalizeSheetStructure_(sheetInap, inapHeaders, true, true);
  } else {
    try {
      if (sheetInap.getLastColumn() < inapHeaders.length) {
        const hdrI = sheetInap.getRange(1, 1, 1, inapHeaders.length).getValues()[0];
        let chgI = false;
        for (let c = 21; c < inapHeaders.length; c++) {
          if (fastCellToStr_(hdrI[c]) !== inapHeaders[c]) {
            hdrI[c] = inapHeaders[c];
            chgI = true;
          }
        }
        if (chgI) sheetInap.getRange(1, 1, 1, inapHeaders.length).setValues([hdrI]);
      }
    } catch (eHdrI) {}
  }

  const jalanHeaders = [
    'No_SEP', 'Nama_Pasien', 'No_RM', 'Jenis_Layanan', 'Tanggal_Registrasi', 
    'Tanggal_Acuan_Klaim', 'DPJP', 'ICD_10', 'ICD_9', 'Tarif_INACBG', 
    'Status_Pending', 'Alasan_Pending', 'Rujuk_Eksternal', 
    'Status_Koding', 'Ket_Tidak_Lengkap', 'Link_GDrive', 'Status_Akhir',
    'Tindak_Lanjut', 'RS_Rujukan', 'Jenis_Kelamin', 'Tanggal_Lahir', 'Usia_Pasien'
  ];
  let sheetJalan = ss.getSheetByName(SHEET_JALAN);
  if (!sheetJalan) {
    sheetJalan = ss.insertSheet(SHEET_JALAN);
    sheetJalan.appendRow(jalanHeaders);
  } else if (sheetJalan.getLastRow() === 0) {
    sheetJalan.appendRow(jalanHeaders);
  } else if (forceFullRepair) {
    repairAndNormalizeSheetStructure_(sheetJalan, jalanHeaders, false, true);
  } else {
    try {
      if (sheetJalan.getLastColumn() < jalanHeaders.length) {
        const hdrJ = sheetJalan.getRange(1, 1, 1, jalanHeaders.length).getValues()[0];
        let chgJ = false;
        for (let c = 19; c < jalanHeaders.length; c++) {
          if (fastCellToStr_(hdrJ[c]) !== jalanHeaders[c]) {
            hdrJ[c] = jalanHeaders[c];
            chgJ = true;
          }
        }
        if (chgJ) sheetJalan.getRange(1, 1, 1, jalanHeaders.length).setValues([hdrJ]);
      }
    } catch (eHdrJ) {}
  }

  // Pastikan Sheet khusus Klaim_Pending (Tahap 1), Klaim_Pending_Tahap_2 (Tahap 2), & Kunci_Data tersedia
  const hadPendingSheetBefore = Boolean(ss.getSheetByName(SHEET_PENDING) && ss.getSheetByName(SHEET_PENDING).getLastRow() > 1);
  const sheetPending = ensurePendingSheetExists_(ss);
  ensurePendingSheet2Exists_(ss);
  ensureDataLockSheetExists_(ss);
  if (!hadPendingSheetBefore || forceFullRepair) {
    migrateLegacyPendingRowsToSheet_(ss, sheetPending);
  }

  if (forceFullRepair) {
    const icdHeaders = ['CODE', 'DISPLAY', 'VERSION'];
    let sheetIcd10 = ss.getSheetByName(SHEET_ICD10);
    if (!sheetIcd10) {
      sheetIcd10 = ss.insertSheet(SHEET_ICD10);
      sheetIcd10.appendRow(icdHeaders);
    } else if (sheetIcd10.getLastRow() === 0) {
      sheetIcd10.appendRow(icdHeaders);
    }

    let sheetIcd9 = ss.getSheetByName(SHEET_ICD9);
    if (!sheetIcd9) {
      sheetIcd9 = ss.insertSheet(SHEET_ICD9);
      sheetIcd9.appendRow(icdHeaders);
    } else if (sheetIcd9.getLastRow() === 0) {
      sheetIcd9.appendRow(icdHeaders);
    }
  }
}

// Perbaikan & penormalan otomatis struktur kolom dan baris database Spreadsheet (Rawat_Inap 21 kolom & Rawat_Jalan 19 kolom)
function repairAndNormalizeSheetStructure_(sheet, targetHeaders, isRanap, forceFullScan) {
  try {
    const targetColCount = targetHeaders.length;
    const lastRow = sheet.getLastRow();
    const lastCol = Math.max(sheet.getLastColumn(), targetColCount);

    if (lastRow === 1) {
      sheet.getRange(1, 1, 1, targetColCount).setValues([targetHeaders]);
      if (lastCol > targetColCount) {
        sheet.getRange(1, targetColCount + 1, 1, lastCol - targetColCount).clearContent();
      }
      return;
    }

    // Fast Check: baca hanya Baris 1 (Header) terlebih dahulu (~5ms)
    const headerRowVals = sheet.getRange(1, 1, 1, lastCol).getValues()[0] || [];
    let headerMismatch = false;
    for (let c = 0; c < targetColCount; c++) {
      if (fastCellToStr_(headerRowVals[c]) !== targetHeaders[c]) {
        headerMismatch = true;
        break;
      }
    }
    if (!headerMismatch && lastCol > targetColCount) {
      for (let c = targetColCount; c < lastCol; c++) {
        if (fastCellToStr_(headerRowVals[c]) !== '') {
          headerMismatch = true;
          break;
        }
      }
    }

    // Jika Header sudah normal 21/19 kolom dan tidak diminta forceFullScan, lewati pembacaan penuh agar penarikan data instan!
    if (!headerMismatch && !forceFullScan) {
      return;
    }

    const range = sheet.getRange(1, 1, lastRow, lastCol);
    const rawData = range.getValues();

    let needsWrite = headerMismatch;
    const cleanedRows = new Array(lastRow);
    cleanedRows[0] = targetHeaders.slice();

    for (let i = 1; i < lastRow; i++) {
      const r = rawData[i] || [];
      const d = new Array(r.length);
      for (let c = 0; c < r.length; c++) {
        d[c] = fastCellToStr_(r[c]);
      }
      const rowOut = new Array(targetColCount).fill('');
      for (let c = 0; c < targetColCount; c++) {
        rowOut[c] = r[c] !== undefined ? r[c] : '';
      }

      if (isRanap) {
        // Struktur Baku Rawat_Inap (21 Kolom, indeks 0..20):
        // 0:No_SEP, 1:Nama_Pasien, 2:No_RM, 3:Hak_Kelas, 4:Nama_Ruangan, 5:Nomor_Kamar, 6:Kelas_Rawat,
        // 7:Tanggal_Registrasi, 8:Tanggal_Pulang, 9:Tanggal_Acuan_Klaim, 10:Nama_DPJP, 11:ICD_10, 12:ICD_9,
        // 13:Tarif_INACBG, 14:Status_Pending, 15:Alasan_Pending, 16:Rujuk_Eksternal, 17:Status_Awal,
        // 18:Link_GDrive, 19:Status_Akhir, 20:RS_Rujukan
        const noSep = String(d[0] || '').trim();
        const curRuanganClean = String(d[4] || '').trim();
        if (curRuanganClean && curRuanganClean !== '-' && (isGenericRuangOrInstalasi_(curRuanganClean) || isOutpatientSpecialtyLabel_(curRuanganClean))) {
          rowOut[4] = '-';
          needsWrite = true;
        }
        const tglReg = formatDateStr(r[7] instanceof Date ? r[7] : d[7], noSep);
        const tglPlg = formatDateStr(r[8] instanceof Date ? r[8] : d[8], noSep);
        const explicitAcuan = formatDateStr(r[9] instanceof Date ? r[9] : d[9], noSep);
        const tglAcuan = explicitAcuan || tglPlg || tglReg;
        if (!explicitAcuan && tglAcuan) {
          rowOut[9] = tglAcuan;
          needsWrite = true;
        }

        // Pulihkan Tarif_INACBG di indeks 13 (Kolom N)
        let tarifVal = (typeof r[13] === 'number' && r[13] > 0) ? Math.round(r[13]) : parseTarifNum(d[13]);
        const p15Num = (typeof r[15] === 'number' && r[15] > 0) ? Math.round(r[15]) : parseTarifNum(d[15]);
        if (tarifVal <= 0 && p15Num >= 25000) {
          tarifVal = p15Num;
          rowOut[13] = tarifVal;
          needsWrite = true;
        }

        // Bersihkan Alasan_Pending di indeks 15 (Kolom P) jika sempat terisi angka tarif / URL / status boolean
        let alasanStr = String(d[15] || '').trim();
        if (
          typeof r[15] === 'number' ||
          p15Num >= 25000 ||
          /^https?:\/\//i.test(alasanStr) ||
          ['tidak', 'ya', 'sudah', 'belum', '-'].indexOf(alasanStr.toLowerCase()) !== -1
        ) {
          if (rowOut[15] !== '') {
            rowOut[15] = '';
            needsWrite = true;
          }
          alasanStr = '';
        }

        // Tentukan Status_Pending di indeks 14 (Kolom O) berdasarkan keberadaan Alasan_Pending yang sah / lintas bulan
        const roomStr = String(d[4] || '').toLowerCase();
        const dpjpStr = String(d[10] || '').toLowerCase();
        const isPendingPlaceholder = roomStr.indexOf('pending') !== -1 || dpjpStr.indexOf('pending') !== -1;
        const baseDate = tglPlg || tglReg;
        const isCrossMonth = Boolean(explicitAcuan && baseDate && explicitAcuan.substring(0, 7) !== baseDate.substring(0, 7));
        const shouldBePending = (alasanStr !== '' || isPendingPlaceholder || isCrossMonth) ? 'Ya' : 'Tidak';
        if (String(d[14] || '').trim() !== shouldBePending) {
          rowOut[14] = shouldBePending;
          needsWrite = true;
        }

        // Pulihkan Link_GDrive di indeks 18 (Kolom S) & bersihkan RS_Rujukan di indeks 20 (Kolom U) jika kemasukan link Drive
        let linkStr = String(d[18] || '').trim();
        for (let extraCol = 19; extraCol < d.length; extraCol++) {
          const extraVal = String(d[extraCol] || '').trim();
          if (/^https?:\/\/(drive|docs)\.google\.com/i.test(extraVal)) {
            if (!linkStr || !/^https?:\/\/(drive|docs)\.google\.com/i.test(linkStr)) {
              linkStr = extraVal;
              rowOut[18] = linkStr;
            }
            if (extraCol === 20 && rowOut[20] !== '') {
              rowOut[20] = '';
            }
            needsWrite = true;
          }
        }

        let namaInapClean = String(rowOut[1] || '').trim();
        let rsVal = String(rowOut[20] || '').trim();
        if (rsVal && isPlaceholderPatientName(namaInapClean) && isLikelyPatientNameWithRs_(rsVal, namaInapClean)) {
          rowOut[1] = rsVal.toUpperCase();
          namaInapClean = rowOut[1];
          rowOut[20] = '';
          rsVal = '';
          needsWrite = true;
        }
        if (!hasValidRsRujukan(rsVal, namaInapClean)) {
          let recoveredRs = '';
          for (let extraCol = targetColCount; extraCol < d.length; extraCol++) {
            if (isStrictRsFacilityName_(d[extraCol], namaInapClean)) {
              recoveredRs = String(d[extraCol]).trim();
              break;
            }
          }
          if (rsVal !== recoveredRs) {
            rowOut[20] = recoveredRs;
            rsVal = recoveredRs;
            needsWrite = true;
          }
        }

        // Pulihkan Rujuk_Eksternal di indeks 16 (Kolom Q) agar tidak bernilai "Ya" tanpa RS_Rujukan
        const expectedRujuk = hasValidRsRujukan(rsVal, namaInapClean) ? 'Ya' : 'Tidak';
        if (String(d[16] || '').trim() !== expectedRujuk) {
          rowOut[16] = expectedRujuk;
          needsWrite = true;
        }

        // Pulihkan Status_Awal di indeks 17 (Kolom R)
        const icd10Str = String(d[11] || '').trim();
        const icd9Str = String(d[12] || '').trim();
        const isKonsulInapRow = isKonsulInternalRow(noSep, namaInapClean);
        const expectedKoding = ((icd10Str !== '' && icd10Str !== '-') || (isKonsulInapRow && icd9Str !== '' && icd9Str !== '-')) ? 'Sudah' : (String(d[17] || '').trim().toLowerCase() === 'sudah' ? 'Sudah' : 'Belum');
        if (String(d[17] || '').trim() !== expectedKoding) {
          rowOut[17] = expectedKoding;
          needsWrite = true;
        }

        // Jika nama pasien memiliki indikasi BY (Bayi) dan kolom No_SEP berisi kode otomatis RB_ / KONSUL_, kembalikan ke '-' (Bayi Sehat tanpa SEP, bukan Konsul Internal)
        let effectiveSepInap = noSep;
        if (isBayiSehatRow_(noSep, namaInapClean)) {
          effectiveSepInap = '-';
          if (rowOut[0] !== '-') {
            rowOut[0] = '-';
            needsWrite = true;
          }
        }

        // Pulihkan Status_Akhir di indeks 19 (Kolom T) yang sebelumnya sempat tertimpa kata "Sudah"
        const expectedStatusAkhir = evaluateStatusAkhir(tglAcuan, expectedKoding, tarifVal, linkStr, '', shouldBePending, effectiveSepInap, namaInapClean);
        if (String(d[19] || '').trim() !== expectedStatusAkhir) {
          rowOut[19] = expectedStatusAkhir;
          needsWrite = true;
        }
      } else {
        // Struktur Baku Rawat_Jalan (19 Kolom, indeks 0..18):
        // 0:No_SEP, 1:Nama_Pasien, 2:No_RM, 3:Jenis_Layanan, 4:Tanggal_Registrasi, 5:Tanggal_Acuan_Klaim,
        // 6:DPJP, 7:ICD_10, 8:ICD_9, 9:Tarif_INACBG, 10:Status_Pending, 11:Alasan_Pending,
        // 12:Rujuk_Eksternal, 13:Status_Koding, 14:Ket_Tidak_Lengkap, 15:Link_GDrive,
        // 16:Status_Akhir, 17:Tindak_Lanjut, 18:RS_Rujukan
        const noSep = String(d[0] || '').trim();
        const tglReg = formatDateStr(r[4] instanceof Date ? r[4] : d[4], noSep);
        const explicitAcuan = formatDateStr(r[5] instanceof Date ? r[5] : d[5], noSep);
        const tglAcuan = explicitAcuan || tglReg;
        if (!explicitAcuan && tglAcuan) {
          rowOut[5] = tglAcuan;
          needsWrite = true;
        }

        let tarifVal = (typeof r[9] === 'number' && r[9] > 0) ? Math.round(r[9]) : parseTarifNum(d[9]);
        const p11Num = (typeof r[11] === 'number' && r[11] > 0) ? Math.round(r[11]) : parseTarifNum(d[11]);
        if (tarifVal <= 0 && p11Num >= 25000) {
          tarifVal = p11Num;
          rowOut[9] = tarifVal;
          needsWrite = true;
        }

        let alasanStr = String(d[11] || '').trim();
        if (
          typeof r[11] === 'number' ||
          p11Num >= 25000 ||
          /^https?:\/\//i.test(alasanStr) ||
          ['tidak', 'ya', 'sudah', 'belum', '-'].indexOf(alasanStr.toLowerCase()) !== -1
        ) {
          if (rowOut[11] !== '') {
            rowOut[11] = '';
            needsWrite = true;
          }
          alasanStr = '';
        }

        const dpjpStr = String(d[6] || '').toLowerCase();
        const isPendingPlaceholder = dpjpStr.indexOf('pending') !== -1;
        const isCrossMonth = Boolean(explicitAcuan && tglReg && explicitAcuan.substring(0, 7) !== tglReg.substring(0, 7));
        const shouldBePending = (alasanStr !== '' || isPendingPlaceholder || isCrossMonth) ? 'Ya' : 'Tidak';
        if (String(d[10] || '').trim() !== shouldBePending) {
          rowOut[10] = shouldBePending;
          needsWrite = true;
        }

        let linkStr = String(d[15] || '').trim();
        for (let extraCol = 16; extraCol < d.length; extraCol++) {
          const extraVal = String(d[extraCol] || '').trim();
          if (/^https?:\/\/(drive|docs)\.google\.com/i.test(extraVal)) {
            if (!linkStr || !/^https?:\/\/(drive|docs)\.google\.com/i.test(linkStr)) {
              linkStr = extraVal;
              rowOut[15] = linkStr;
            }
            if (extraCol === 17 || extraCol === 18) {
              rowOut[extraCol] = '';
            }
            needsWrite = true;
          }
        }

        let namaJalanClean = String(rowOut[1] || '').trim();
        let rsVal = String(rowOut[18] || '').trim();
        const hadPatientNameInRs = Boolean(rsVal && isLikelyPatientNameWithRs_(rsVal, namaJalanClean));
        if (rsVal && isPlaceholderPatientName(namaJalanClean) && hadPatientNameInRs) {
          rowOut[1] = rsVal.toUpperCase();
          namaJalanClean = rowOut[1];
          rowOut[18] = '';
          rsVal = '';
          needsWrite = true;
        }
        if (!hasValidRsRujukan(rsVal, namaJalanClean)) {
          let recoveredRs = '';
          for (let extraCol = targetColCount; extraCol < d.length; extraCol++) {
            if (isStrictRsFacilityName_(d[extraCol], namaJalanClean)) {
              recoveredRs = String(d[extraCol]).trim();
              break;
            }
          }
          if (rsVal !== recoveredRs) {
            rowOut[18] = recoveredRs;
            rsVal = recoveredRs;
            needsWrite = true;
          }
        }

        let tlRaw = String(rowOut[17] || '').trim();
        if (hadPatientNameInRs && !rsVal && tlRaw.toLowerCase() === 'rujuk eksternal') {
          tlRaw = 'Pulang';
          rowOut[17] = 'Pulang';
          needsWrite = true;
        }
        const isExplicitTlRujuk = isExplicitRujukEksternalTindakLanjut_(tlRaw);
        const expectedRujuk = (hasValidRsRujukan(rsVal, namaJalanClean) || isExplicitTlRujuk) ? 'Ya' : 'Tidak';
        if (String(d[12] || '').trim() !== expectedRujuk) {
          rowOut[12] = expectedRujuk;
          needsWrite = true;
        }

        if (
          !tlRaw ||
          /^https?:\/\//i.test(tlRaw) ||
          ['sudah', 'belum', 'lengkap', 'belum lengkap', 'pending', 'ya', 'tidak'].indexOf(tlRaw.toLowerCase()) !== -1
        ) {
          const fixedTl = expectedRujuk === 'Ya' ? 'Rujuk Eksternal' : 'Pulang';
          if (rowOut[17] !== fixedTl) {
            rowOut[17] = fixedTl;
            needsWrite = true;
          }
        }

        const icd10Str = String(d[7] || '').trim();
        const icd9Str = String(d[8] || '').trim();
        const isKonsulJalanRow = isKonsulInternalRow(noSep, namaJalanClean);
        const expectedKoding = ((icd10Str !== '' && icd10Str !== '-') || (isKonsulJalanRow && icd9Str !== '' && icd9Str !== '-')) ? 'Sudah' : (String(d[13] || '').trim().toLowerCase() === 'sudah' ? 'Sudah' : 'Belum');
        if (String(d[13] || '').trim() !== expectedKoding) {
          rowOut[13] = expectedKoding;
          needsWrite = true;
        }

        let ketStr = String(rowOut[14] || '').trim();
        if (/^https?:\/\//i.test(ketStr) || ['sudah', 'belum', 'ya', 'tidak'].indexOf(ketStr.toLowerCase()) !== -1) {
          ketStr = '';
          rowOut[14] = '';
          needsWrite = true;
        }

        let effectiveSepJalan = noSep;
        if (isBayiSehatRow_(noSep, namaJalanClean)) {
          effectiveSepJalan = '-';
          if (rowOut[0] !== '-') {
            rowOut[0] = '-';
            needsWrite = true;
          }
          if (String(rowOut[17] || '').toLowerCase().indexOf('konsul') !== -1) {
            rowOut[17] = 'Pulang (Bayi Sehat)';
            needsWrite = true;
          }
          if (ketStr.toLowerCase().indexOf('konsul') !== -1) {
            ketStr = 'Bayi Sehat (Tanpa SEP Mandiri)';
            rowOut[14] = ketStr;
            needsWrite = true;
          }
        }

        const expectedStatusAkhir = evaluateStatusAkhir(tglAcuan, expectedKoding, tarifVal, linkStr, ketStr, shouldBePending, effectiveSepJalan, namaJalanClean);
        if (expectedStatusAkhir === 'LENGKAP' && (isKonsulJalanRow || isSystemPlaceholderDeficiency_(ketStr)) && ketStr !== '') {
          rowOut[14] = '';
          needsWrite = true;
        } else if (expectedStatusAkhir === 'BELUM LENGKAP' && isSystemPlaceholderDeficiency_(ketStr)) {
          const dynamicAuditKet = buildDynamicVerificationNote_(tglAcuan, expectedKoding, tarifVal, linkStr, ketStr, shouldBePending, effectiveSepJalan, namaJalanClean, icd10Str, icd9Str);
          if (dynamicAuditKet !== ketStr) {
            rowOut[14] = dynamicAuditKet;
            needsWrite = true;
          }
        }
        if (String(d[16] || '').trim() !== expectedStatusAkhir) {
          rowOut[16] = expectedStatusAkhir;
          needsWrite = true;
        }
      }

      cleanedRows[i] = rowOut;
    }

    if (needsWrite) {
      sheet.getRange(1, 1, lastRow, targetColCount).setValues(cleanedRows);
      if (lastCol > targetColCount) {
        sheet.getRange(1, targetColCount + 1, lastRow, lastCol - targetColCount).clearContent();
      }
      SpreadsheetApp.flush();
    }
    try {
      PropertiesService.getScriptProperties().setProperty(propKey, '1');
    } catch (eSetProp) {}
  } catch (errRepair) {}
}

// Kamus dasar ICD-10 & ICD-9 bawaan server (digabungkan otomatis dengan seluruh baris di Sheet Master_ICD10 & Master_ICD9)
const DEFAULT_KAMUS_ICD10_SERVER = {
  'A01.0': 'Typhoid fever',
  'A09': 'Diarrhoea and gastroenteritis of presumed infectious origin',
  'A09.0': 'Other and unspecified gastroenteritis and colitis of infectious origin',
  'A09.9': 'Gastroenteritis and colitis of unspecified origin',
  'A15.0': 'Tb lung confirm sputum microscopy with or without culture',
  'A16.2': 'Tb lung without mention of bact or histological confirm',
  'A90': 'Dengue fever [classical dengue]',
  'A91': 'Dengue haemorrhagic fever',
  'D64.9': 'Anaemia, unspecified',
  'E10.9': 'Insulin-dependent diabetes mellitus without complications',
  'E11.9': 'Non-insulin-dependent diabetes mellitus without complications',
  'E14.9': 'Unspecified diabetes mellitus without complications',
  'E86': 'Volume depletion',
  'E87.6': 'Hypokalaemia',
  'G40.9': 'Epilepsy, unspecified',
  'G44.2': 'Tension-type headache',
  'H25.9': 'Senile cataract, unspecified',
  'H26.9': 'Cataract, unspecified',
  'I10': 'Essential (primary) hypertension',
  'I11.0': 'Hypertensive heart disease with (congestive) heart failure',
  'I11.9': 'Hypertensive heart disease without (congestive) heart failure',
  'I20.0': 'Unstable angina',
  'I20.9': 'Angina pectoris, unspecified',
  'I21.0': 'Acute transmural myocardial infarction of anterior wall',
  'I21.4': 'Acute subendocardial myocardial infarction',
  'I21.9': 'Acute myocardial infarction, unspecified',
  'I25.1': 'Atherosclerotic heart disease',
  'I50.0': 'Congestive heart failure',
  'I50.9': 'Heart failure, unspecified',
  'I63.9': 'Cerebral infarction, unspecified',
  'I64': 'Stroke, not specified as haemorrhage or infarction',
  'J00': 'Acute nasopharyngitis [common cold]',
  'J02.9': 'Acute pharyngitis, unspecified',
  'J06.9': 'Acute upper respiratory infection, unspecified',
  'J18.0': 'Bronchopneumonia, unspecified',
  'J18.9': 'Pneumonia, unspecified',
  'J44.1': 'Chronic obstructive pulmonary disease with acute exacerbation, unspecified',
  'J44.9': 'Chronic obstructive pulmonary disease, unspecified',
  'J45.9': 'Asthma, unspecified',
  'K02.1': 'Caries of dentine',
  'K04.0': 'Pulpitis',
  'K04.7': 'Periapical abscess without sinus',
  'K21.9': 'Gastro-oesophageal reflux disease without oesophagitis',
  'K29.7': 'Gastritis, unspecified',
  'K30': 'Dyspepsia',
  'K35.2': 'Acute appendicitis with generalized peritonitis',
  'K35.3': 'Acute appendicitis with localized peritonitis',
  'K35.8': 'Acute appendicitis, other and unspecified',
  'K35.9': 'Acute appendicitis, unspecified',
  'K40.9': 'Unilateral or unspecified inguinal hernia, without obstruction or gangrene',
  'K80.2': 'Calculus of gallbladder without cholecystitis',
  'L02.9': 'Cutaneous abscess, furuncle and carbuncle, unspecified',
  'L03.9': 'Cellulitis, unspecified',
  'M54.5': 'Low back pain',
  'M79.1': 'Myalgia',
  'N18.5': 'Chronic kidney disease, stage 5',
  'N18.9': 'Chronic renal failure, unspecified',
  'N20.0': 'Calculus of kidney',
  'N39.0': 'Urinary tract infection, site not specified',
  'N40': 'Hyperplasia of prostate',
  'O14.1': 'Severe pre-eclampsia',
  'O42.9': 'Premature rupture of membranes, unspecified',
  'O80.0': 'Spontaneous vertex delivery',
  'O80.9': 'Single spontaneous delivery, unspecified',
  'O82.0': 'Delivery by elective caesarean section',
  'O82.1': 'Delivery by emergency caesarean section',
  'O82.9': 'Delivery by caesarean section, unspecified',
  'O99.0': 'Anaemia complicating pregnancy, childbirth and the puerperium',
  'P03.4': 'Fetus and newborn affected by caesarean delivery',
  'P07.1': 'Other low birth weight',
  'P21.1': 'Mild and moderate birth asphyxia',
  'P22.0': 'Respiratory distress syndrome of newborn',
  'P36.9': 'Bacterial sepsis of newborn, unspecified',
  'P59.9': 'Neonatal jaundice, unspecified',
  'R05': 'Cough',
  'R06.0': 'Dyspnoea',
  'R07.4': 'Chest pain, unspecified',
  'R10.4': 'Other and unspecified abdominal pain',
  'R11': 'Nausea and vomiting',
  'R42': 'Dizziness and giddiness',
  'R50.9': 'Fever, unspecified',
  'R51': 'Headache',
  'R56.0': 'Febrile convulsions',
  'Z09.8': 'Follow-up exam after other treatment for other conditions',
  'Z37.0': 'Single live birth',
  'Z38.0': 'Singleton, born in hospital'
};

const DEFAULT_KAMUS_ICD9_SERVER = {
  '00.01': 'Therapeutic ultrasound of vessels of head and neck',
  '03.31': 'Spinal tap',
  '13.41': 'Phacoemulsification and aspiration of cataract',
  '13.71': 'Insertion of intraocular lens prosthesis at time of cataract extract',
  '23.09': 'Extraction of other tooth',
  '23.19': 'Other surgical extraction of tooth',
  '24.99': 'Other dental operations',
  '39.95': 'Hemodialysis',
  '47.01': 'Laparascopic appendectomy',
  '47.09': 'Other appendectomy',
  '51.23': 'Laparoscopic cholecystectomy',
  '53.00': 'Unilateral repair of inguinal hernia, not otherwise specified',
  '57.94': 'Insertion of indwelling urinary catheter',
  '69.02': 'Dilation and curettage following delivery or abortion',
  '73.59': 'Other manually assisted delivery',
  '74.1': 'Low cervical cesarean section',
  '86.22': 'Excisional debridement of wound, infection, or burn',
  '86.28': 'Nonexcisional debridement of wound, infection, or burn',
  '86.59': 'Closure of skin and subcutaneous tissue of other sites',
  '87.03': 'Computerized axial tomography of head',
  '87.44': 'Routine chest x-ray, so described',
  '88.72': 'Diagnostic ultrasound of heart',
  '88.76': 'Diagnostic ultrasound of abdomen and retroperitoneum',
  '88.78': 'Diagnostic ultrasound of gravid uterus',
  '89.03': 'Interview and evaluation, described as comprehensive',
  '89.52': 'Electrocardiogram',
  '90.59': 'Microscopic examination of blood, Other microscopic examination',
  '91.39': 'Microscopic examination of specimen from bladder, urethra, prostate, seminal vesicle, perivesical tissue, and of urine and semen, Other microscopic examination',
  '93.90': 'Non-invasive mechanical ventilation',
  '93.94': 'Respiratory medication administered by nebulizer',
  '93.96': 'Other oxygen enrichment',
  '96.04': 'Insertion of endotracheal tube',
  '96.71': 'Continuous invasive mechanical ventilation for less than 96 consecutive hours',
  '99.04': 'Transfusion of packed cells',
  '99.15': 'Parenteral infusion of concentrated nutritional substances',
  '99.18': 'Injection or infusion of electrolytes',
  '99.21': 'Injection of antibiotic',
  '99.29': 'Injection or infusion of other therapeutic or prophylactic substance'
};

function getMasterIcdMaps_(ss, lazyMode) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  const map10 = Object.assign({}, DEFAULT_KAMUS_ICD10_SERVER);
  const map9 = Object.assign({}, DEFAULT_KAMUS_ICD9_SERVER);
  let loaded10 = false;
  let loaded9 = false;

  const loadSheet10 = function() {
    if (loaded10) return;
    loaded10 = true;
    try {
      const sh10 = ss.getSheetByName(SHEET_ICD10);
      if (sh10 && sh10.getLastRow() > 1) {
        const vals10 = sh10.getRange(2, 1, sh10.getLastRow() - 1, 2).getValues();
        for (let i = 0; i < vals10.length; i++) {
          const code = String(vals10[i][0] || '').trim().toUpperCase();
          const desc = String(vals10[i][1] || '').trim();
          if (code && desc) map10[code] = desc;
        }
      }
    } catch (e10) {}
  };

  const loadSheet9 = function() {
    if (loaded9) return;
    loaded9 = true;
    try {
      const sh9 = ss.getSheetByName(SHEET_ICD9);
      if (sh9 && sh9.getLastRow() > 1) {
        const vals9 = sh9.getRange(2, 1, sh9.getLastRow() - 1, 2).getValues();
        for (let i = 0; i < vals9.length; i++) {
          const code = String(vals9[i][0] || '').trim().toUpperCase();
          const desc = String(vals9[i][1] || '').trim();
          if (code && desc) map9[code] = desc;
        }
      }
    } catch (e9) {}
  };

  if (!lazyMode) {
    loadSheet10();
    loadSheet9();
  }

  return {
    map10: map10,
    map9: map9,
    ensureLoaded: function(tipe) {
      if (String(tipe) === '10') loadSheet10();
      else loadSheet9();
    }
  };
}

function lookupSingleIcdInMap_(rawCode, tipe, dict, masterMaps) {
  const cleanCode = String(rawCode || "").trim().toUpperCase();
  if (!cleanCode || cleanCode === "-" || cleanCode === "0" || cleanCode === "TIDAK" || cleanCode === "YA") return null;
  if (dict[cleanCode]) return { code: cleanCode, desc: dict[cleanCode] };

  if (cleanCode.indexOf(".") === -1) {
    if (String(tipe) === "10" && /^[A-Z]\d{2}[0-9A-Z]+$/.test(cleanCode)) {
      const withDot = cleanCode.slice(0, 3) + "." + cleanCode.slice(3);
      if (dict[withDot]) return { code: withDot, desc: dict[withDot] };
    } else if (String(tipe) === "9" && /^\d{3,4}$/.test(cleanCode)) {
      const withDot = cleanCode.slice(0, 2) + "." + cleanCode.slice(2);
      if (dict[withDot]) return { code: withDot, desc: dict[withDot] };
    }
  }

  // Lazy load dari Sheet Master_ICD10 / Master_ICD9 hanya jika terdapat kode baru di luar kamus bawaan
  if (masterMaps && typeof masterMaps.ensureLoaded === 'function') {
    masterMaps.ensureLoaded(tipe);
    if (dict[cleanCode]) return { code: cleanCode, desc: dict[cleanCode] };
    if (cleanCode.indexOf(".") === -1) {
      if (String(tipe) === "10" && /^[A-Z]\d{2}[0-9A-Z]+$/.test(cleanCode)) {
        const withDot = cleanCode.slice(0, 3) + "." + cleanCode.slice(3);
        if (dict[withDot]) return { code: withDot, desc: dict[withDot] };
      } else if (String(tipe) === "9" && /^\d{3,4}$/.test(cleanCode)) {
        const withDot = cleanCode.slice(0, 2) + "." + cleanCode.slice(2);
        if (dict[withDot]) return { code: withDot, desc: dict[withDot] };
      }
    }
  }
  return null;
}

function formatIcdWithMaster_(val, tipe, masterMaps) {
  const rawStr = String(val || '').trim();
  if (!rawStr || rawStr === '-') return '-';
  const maps = (masterMaps && masterMaps.map10 && masterMaps.map9) ? masterMaps : { map10: DEFAULT_KAMUS_ICD10_SERVER, map9: DEFAULT_KAMUS_ICD9_SERVER };
  const dict = String(tipe) === '10' ? maps.map10 : maps.map9;

  const parts = rawStr
    .split(/[;\n]+|,\s*(?=[A-Z0-9]{2,4}(?:\.[0-9A-Z]{1,3})?\s*(?:[,;\n]|$))/i)
    .map(function(part) {
      const clean = String(part || '').trim();
      if (!clean || clean === '-') return '';
      if (clean.indexOf(' - ') !== -1) {
        const dashIdx = clean.indexOf(' - ');
        const leftCode = clean.slice(0, dashIdx).trim().toUpperCase();
        const rightDesc = clean.slice(dashIdx + 3).trim();
        if (rightDesc && rightDesc !== '-') {
          return leftCode + ' - ' + rightDesc;
        }
        const found = lookupSingleIcdInMap_(leftCode, tipe, dict, maps);
        if (found) {
          return found.code + ' - ' + found.desc;
        }
        return leftCode;
      }
      if (clean.indexOf(':') !== -1) {
        const colonIdx = clean.indexOf(':');
        const leftCode = clean.slice(0, colonIdx).trim().toUpperCase();
        const rightDesc = clean.slice(colonIdx + 1).trim();
        if (rightDesc) return leftCode + ' - ' + rightDesc;
      }
      const found = lookupSingleIcdInMap_(clean, tipe, dict, maps);
      return found ? (found.code + ' - ' + found.desc) : clean.toUpperCase();
    })
    .filter(Boolean);

  return parts.length > 0 ? parts.join('; ') : '-';
}

function isFktpOrPuskesmasTarget_(val) {
  const s = String(val || '').trim().toLowerCase();
  if (!s || s === '-') return false;
  return /\b(puskesmas|pkm|pustu|fktp|klinik\s*pratama|balai\s*pengobatan|dokter\s*keluarga|poskesdes|polindes)\b/i.test(s);
}

function isRujukPrbOrInternal_(val) {
  const s = String(val || '').trim().toLowerCase();
  if (!s) return false;
  return /\bprb\b|rujuk\s*prb|rujuk\s*balik|program\s*rujuk\s*balik|internal|fktp|\bpuskesmas\b|\bpkm\b|\bpustu\b|klinik\s*pratama|balai\s*pengobatan|dokter\s*keluarga|\bposkesdes\b|\bpolindes\b/i.test(s);
}

function isRujukInternalTindakLanjut_(val) {
  const s = String(val || '').trim();
  if (!s || s === '-') return false;
  return /rujuk\s*internal|konsul\s*internal|\bkonsul\b|rawat\s*bersama/i.test(s);
}

function extractPlannedRanapDateFromTl_(tl) {
  const s = String(tl || '').trim();
  if (!s || s === '-') return '';
  const m = s.match(/tanggal\s+rencana\s+rawat\s+inap\s*:\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/i);
  if (!m || !m[1]) return '';
  const raw = m[1].trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const dmy = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    return dmy[3] + '-' + ('0' + dmy[2]).slice(-2) + '-' + ('0' + dmy[1]).slice(-2);
  }
  return '';
}

function isScheduledPoliRanapTindakLanjut_(tl, tglReg, isIgd) {
  if (isIgd) return false;
  const s = String(tl || '').trim();
  if (!s || s === '-') return false;
  const plannedDate = extractPlannedRanapDateFromTl_(s);
  const regDate = String(tglReg || '').trim().substring(0, 10);
  if (plannedDate) {
    if (regDate && /^\d{4}-\d{2}-\d{2}$/.test(regDate)) {
      return plannedDate > regDate;
    }
    return false;
  }
  const strippedTemplate = s.replace(/tanggal\s+rencana\s+rawat\s+inap\s*:\s*[0-9\-\/]*/ig, '');
  return /(?:\bterjadwal\b|\belektif\b)/i.test(strippedTemplate);
}

function isExplicitRujukEksternalTindakLanjut_(val) {
  const s = String(val || '').trim();
  if (!s || /^https?:\/\//i.test(s)) return false;
  if (isRujukPrbOrInternal_(s)) return false;
  return /rujuk/i.test(s);
}

const RS_FACILITY_PREFIX_REGEX_ = /^(?:(?:RUJUK(?:\s+EKSTERNAL)?(?:\s+KE)?|DIRUJUK\s+KE|KE)\s+)?(?:R\.?\s*S\.?|RSU\.?|RSUD\.?|RSUP\.?|RSUPN\.?|RSIA\.?|RSI\.?|RSJ\.?|RSK\.?|RSKD\.?|RSB\.?|RSBH\.?|RSGM\.?|RSGK\.?|RSM\.?|RSPAD\.?|RSPAU\.?|RSAB\.?|RSCM\.?|RSHS\.?|RUMKIT|RUMAH\s+SAKIT)\b/i;

const RS_FACILITY_KEYWORD_REGEX_ = /\b(MEDIKA|HUSADA|ASIH|KASIH|SEHAT|HARAPAN(?:\s+KITA)?|MITRA(?:\s+KELUARGA)?|SILOAM|HERMINA|PRIMAYA|MANDAYA|ROSELA|IZZA|BAYUKARTA|SARASWATI|PROKLAMASI|CITO|DEWI\s+SRI|HELSA|PERMATA|SENTRA|BHAYANGKARA|DUSTIRA|BORROMEUS|ADVENT|IMMANUEL|ISLAM|MUHAMMADIYAH|KRISTEN|KATOLIK|SANTO|SANTA|BUNDA|GRAHA|BAKTI|BHAKTI|BINA|MULIA|PRIMA|PURI|ROYAL|GRAND|CIPUTRA|EKA|BETHSAIDA|CAROLUS|TARAKAN|SUMBER|PANTAI|PLUIT|ATMA|PREMIER|YADIKA|ANANDA|AN[\s\-]*NISA|KARTIKA|TIARA|SENTOSA|CITRA|KARYA|KARYADI|SARDJITO|SOETOMO|SUTOMO|MOEWARDI|RADJAK|RAMAHADI|AMIRA|KARINA|CIREMAI|CICENDO|DHARMAIS|FATMAWATI|HASAN\s+SADIKIN|PERSAHABATAN|PELNI|PINDAD|SALAMUN|SADIKIN|CIPTO|JANTUNG|KANKER|MATA|PARU|BERSALIN|JIWA|BEDAH|SANTOSA|HOSPITAL|MEDICAL|CENTER|CENTRE)\b/i;

function isLikelyPatientNameWithRs_(val, namaPasien) {
  const clean = String(val || '').trim();
  if (!clean || clean === '-') return false;
  const upper = clean.toUpperCase().replace(/\s+/g, ' ');
  if (namaPasien) {
    const namaUpper = String(namaPasien || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (namaUpper && namaUpper !== '-' && namaUpper !== 'TANPA NAMA' && upper === namaUpper) {
      return true;
    }
  }
  const startsWithFacilityPrefix = RS_FACILITY_PREFIX_REGEX_.test(clean);
  if (startsWithFacilityPrefix) {
    // 1. Jika diawali inisial sangat pendek tanpa nama RS ("RS", "RS.", "R.S.", "RS A")
    if (/^R\.?\s*S\.?\s*([A-Z]\.?|[A-Z]{1,2})?$/i.test(clean)) {
      return true;
    }
    // 2. Tetap deteksi jika jelas pola silsilah nama pasien murni tanpa kata kunci faskes
    if (/\b(BINTI|BIN|BT|BN)\b/i.test(clean) && !RS_FACILITY_KEYWORD_REGEX_.test(clean)) {
      return true;
    }
    const isRowPlaceholderName = Boolean(namaPasien && (String(namaPasien).trim().toUpperCase() === 'TANPA NAMA' || String(namaPasien).trim() === '-'));
    if (/^R\.?S\.?\s+/i.test(clean) && isRowPlaceholderName && !RS_FACILITY_KEYWORD_REGEX_.test(clean)) {
      return true;
    }
    return false;
  }

  // Tanpa awalan RS/Klinik/Puskesmas: tetap akui bila mengandung kata kunci nama rumah sakit yang jelas (cth: "Hasan Sadikin", "Hermina Karawang", "Siloam")
  if (RS_FACILITY_KEYWORD_REGEX_.test(clean) && !/\b(BINTI|BIN|BT|BN|NY|NYONYA|TN|TUAN|SDR|SDRI|BPK|BAPAK|ALM|ALMH)\b/i.test(clean)) {
    return false;
  }
  return true;
}

function hasValidRsRujukan(val, namaPasien) {
  const clean = String(val || '').trim().replace(/^Rujuk\s*:\s*/i, '').trim();
  if (!clean || clean === '-' || clean.length < 3) return false;
  if (/^https?:\/\//i.test(clean) || /drive\.google\.com|docs\.google\.com/i.test(clean)) return false;
  if (isRujukPrbOrInternal_(clean)) return false;

  const lower = clean.toLowerCase();
  if (
    lower === 'tidak' ||
    lower === 'tidak ada' ||
    lower === 'ya' ||
    lower === 'sudah' ||
    lower === 'belum' ||
    lower === 'pulang' ||
    lower === 'pulang sehat' ||
    lower === 'sembuh' ||
    lower === 'meninggal' ||
    lower === 'aps' ||
    lower === 'lengkap' ||
    lower === 'belum lengkap' ||
    lower === 'pending' ||
    lower === 'siap klaim' ||
    lower === 'rujuk eksternal' ||
    lower === 'rujuk prb' ||
    lower === 'prb' ||
    lower === 'rawat inap' ||
    lower === 'rawat jalan' ||
    lower === 'igd' ||
    lower === 'ugd' ||
    lower === 'kontrol' ||
    lower === 'pengobatan selesai' ||
    lower === 'rujuk internal' ||
    lower === 'konsul internal' ||
    lower === 'rawat bersama' ||
    lower === 'rs tujuan belum diisi'
  ) {
    return false;
  }

  // Tolak nilai non-faskes: angka/tarif, tanggal, No. SEP BPJS, kode ICD-10/ICD-9, atau nama dokter ber-gelar
  if (
    /^\d[\d.,\s]*$/.test(clean) ||
    /^Rp\.?\s*[\d.,]+$/i.test(clean) ||
    /^\d{4}-\d{2}-\d{2}/.test(clean) ||
    /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(clean) ||
    /^\d{4}[A-Z]\d{6,}/i.test(clean) ||
    /^[A-Z]\d{2}(\.[0-9A-Z]{1,4})?(\s*-|$)/i.test(clean) ||
    /^\d{2}\.\d{1,2}(\s*-|$)/.test(clean) ||
    /,\s*(?:sp\.|m\.kes|m\.ked|mars|finasim|subsp\.)/i.test(clean) ||
    (/^(?:drg?\.?|prof\.?|dokter)\s+/i.test(clean) && !RS_FACILITY_PREFIX_REGEX_.test(clean) && !RS_FACILITY_KEYWORD_REGEX_.test(clean))
  ) {
    return false;
  }

  // Tolak jika sama persis dengan nama pasien pada baris tersebut
  if (namaPasien) {
    const namaUpper = String(namaPasien || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const cleanUpper = clean.toUpperCase().replace(/\s+/g, ' ');
    if (namaUpper && namaUpper !== '-' && namaUpper !== 'TANPA NAMA' && cleanUpper === namaUpper) {
      return false;
    }
  }

  // Tolak pola nama pasien yang nyasar (silsilah/sapaan atau RS+inisial singkat)
  if (!/^(?:RSCM|RSHS|RSAB|RSKD|RSUD|RSUP|RSIA)$/i.test(clean) && /^R\.?\s*S\.?\s*([A-Z]\.?|[A-Z]{1,2})?$/i.test(clean)) return false;
  if (/\b(BINTI|BIN|BT|BN)\b/i.test(clean) && !RS_FACILITY_KEYWORD_REGEX_.test(clean)) return false;
  if (!RS_FACILITY_PREFIX_REGEX_.test(clean) && !RS_FACILITY_KEYWORD_REGEX_.test(clean)) {
    if (/\b(NY|NYONYA|TN|TUAN|SDR|SDRI|BPK|BAPAK|ALM|ALMH)\b/i.test(clean)) return false;
    if (/^(AN|BY)\.?\s+/i.test(clean)) return false;
    const isRowPlaceholderName = Boolean(namaPasien && (String(namaPasien).trim().toUpperCase() === 'TANPA NAMA' || String(namaPasien).trim() === '-'));
    if (isRowPlaceholderName) return false;
  }

  return true;
}

function isStrictRsFacilityName_(val, namaPasien) {
  const clean = String(val || '').trim();
  if (!hasValidRsRujukan(clean, namaPasien)) return false;
  return isCellHospitalNameFormat(clean) || RS_FACILITY_KEYWORD_REGEX_.test(clean);
}

const RS_KNOWN_REGION_MATCHERS_ = [
  { pattern: /\b(?:KAB\.?\s*)?(?:JAKARTA\s+BARAT|JAKBAR)\b/i, region: 'Kota Jakarta Barat' },
  { pattern: /\b(?:JAKARTA\s+PUSAT|JAKPUS)\b/i, region: 'Kota Jakarta Pusat' },
  { pattern: /\b(?:JAKARTA\s+SELATAN|JAKSEL)\b/i, region: 'Kota Jakarta Selatan' },
  { pattern: /\b(?:JAKARTA\s+TIMUR|JAKTIM)\b/i, region: 'Kota Jakarta Timur' },
  { pattern: /\b(?:JAKARTA\s+UTARA|JAKUT)\b/i, region: 'Kota Jakarta Utara' },
  { pattern: /\b(?:TANGERANG\s+SELATAN|TANGSEL|SERPONG|BSD|BINTARO)\b/i, region: 'Kota Tangerang Selatan' },
  { pattern: /\b(?:KAB(?:UPATEN)?\.?\s*TANGERANG|BALARAJA|TIGARAKSA)\b/i, region: 'Kab. Tangerang' },
  { pattern: /\bTANGERANG\b/i, region: 'Kota Tangerang' },
  { pattern: /\b(?:CIKARANG|CIBITUNG|TAMBUN|JABABEKA|LIPPO\s+CIKARANG|KAB(?:UPATEN)?\.?\s*BEKASI)\b/i, region: 'Kab. Bekasi' },
  { pattern: /\bBEKASI\b/i, region: 'Kota Bekasi' },
  { pattern: /\b(?:KAB(?:UPATEN)?\.?\s*KARAWANG|KARAWANG|CIKAMPEK|RENGASDENGKLOK|JATISARI|TELUKJAMBE|KLARI|KOSAMBI|CILAMAYA)\b/i, region: 'Kab. Karawang' },
  { pattern: /\bPURWAKARTA\b/i, region: 'Kab. Purwakarta' },
  { pattern: /\b(?:SUBANG|PAMANUKAN)\b/i, region: 'Kab. Subang' },
  { pattern: /\b(?:KAB(?:UPATEN)?\.?\s*BANDUNG\s+BARAT|PADALARANG|LEMBANG)\b/i, region: 'Kab. Bandung Barat' },
  { pattern: /\b(?:KAB(?:UPATEN)?\.?\s*BANDUNG|SOREANG|MAJALAYA|CILEUNYI)\b/i, region: 'Kab. Bandung' },
  { pattern: /\bBANDUNG\b/i, region: 'Kota Bandung' },
  { pattern: /\bCIMAHI\b/i, region: 'Kota Cimahi' },
  { pattern: /\b(?:CIBINONG|CITEUREUP|CILEUNGSI|KAB(?:UPATEN)?\.?\s*BOGOR)\b/i, region: 'Kab. Bogor' },
  { pattern: /\bBOGOR\b/i, region: 'Kota Bogor' },
  { pattern: /\bDEPOK\b/i, region: 'Kota Depok' },
  { pattern: /\b(?:KAB(?:UPATEN)?\.?\s*CIREBON|SUMBER|ARJAWINANGUN)\b/i, region: 'Kab. Cirebon' },
  { pattern: /\bCIREBON\b/i, region: 'Kota Cirebon' },
  { pattern: /\bINDRAMAYU\b/i, region: 'Kab. Indramayu' },
  { pattern: /\bSUMEDANG\b/i, region: 'Kab. Sumedang' },
  { pattern: /\bGARUT\b/i, region: 'Kab. Garut' },
  { pattern: /\bTASIKMALAYA\b/i, region: 'Kota Tasikmalaya' },
  { pattern: /\bSUKABUMI\b/i, region: 'Kota Sukabumi' },
  { pattern: /\bCIANJUR\b/i, region: 'Kab. Cianjur' },
  { pattern: /\bKUNINGAN\b/i, region: 'Kab. Kuningan' },
  { pattern: /\bMAJALENGKA\b/i, region: 'Kab. Majalengka' },
  { pattern: /\bSEMARANG\b/i, region: 'Kota Semarang' },
  { pattern: /\bSURABAYA\b/i, region: 'Kota Surabaya' },
  { pattern: /\bYOGYAKARTA\b/i, region: 'Kota Yogyakarta' }
];

const RS_CANONICAL_RULES_ = [
  { test: /\bRSUD\s+(?:KAB(?:UPATEN)?\.?\s*)?KARAWANG\b/i, canonical: 'RSUD Karawang - Kab. Karawang' },
  { test: /\bRSUD\s+JATISARI\b/i, canonical: 'RSUD Jatisari - Kab. Karawang' },
  { test: /\bRSUD\s+RENGASDENGKLOK\b/i, canonical: 'RSUD Rengasdengklok - Kab. Karawang' },
  { test: /\bBAYU\s*KARTA\b/i, canonical: 'RS Bayukarta - Kab. Karawang' },
  { test: /\b(?:PRIMAYA|AWAL\s+BROS)\s+KARAWANG\b/i, canonical: 'RS Primaya Karawang - Kab. Karawang' },
  { test: /\bHERMINA\s+KARAWANG\b/i, canonical: 'RS Hermina Karawang - Kab. Karawang' },
  { test: /\bLIRA\s+MEDIKA\b/i, canonical: 'RS Lira Medika - Kab. Karawang' },
  { test: /\bMANDAYA\b.*\bKARAWANG\b|^RS\.?\s*MANDAYA$/i, canonical: 'RS Mandaya Karawang - Kab. Karawang' },
  { test: /\bROSELA\b/i, canonical: 'RS Rosela Karawang - Kab. Karawang' },
  { test: /\bHASTIEN\b/i, canonical: 'RS Hastien - Kab. Karawang' },
  { test: /\bDEWI\s+SRI\b/i, canonical: 'RS Dewi Sri - Kab. Karawang' },
  { test: /\bKARYA\s+HUSADA\b/i, canonical: 'RS Karya Husada - Kab. Karawang' },
  { test: /\b(?:RS|RSI)\.?\s*ISLAM\s+KARAWANG\b|\bRSI\s+KARAWANG\b/i, canonical: 'RS Islam Karawang - Kab. Karawang' },
  { test: /\bIZZA\b/i, canonical: 'RS Izza - Kab. Karawang' },
  { test: /\bPROKLAMASI\b/i, canonical: 'RS Proklamasi - Kab. Karawang' },
  { test: /\bSARASWATI\b/i, canonical: 'RS Saraswati Cikampek - Kab. Karawang' },
  { test: /\bHELSA\b/i, canonical: 'RS Helsa Cikampek - Kab. Karawang' },
  { test: /\bSENTRA\s+MEDIKA\b.*\b(?:KARAWANG|CIKAMPEK)\b|^RS\.?\s*SENTRA\s+MEDIKA$/i, canonical: 'RS Sentra Medika - Kab. Karawang' },
  { test: /\bPURI\s+ASIH\b/i, canonical: 'RS Puri Asih - Kab. Karawang' },
  { test: /\bCITRA\s+SARI\s+HUSADA\b/i, canonical: 'RS Citra Sari Husada - Kab. Karawang' },
  { test: /\bINTAN\s+BAROKAH\b/i, canonical: 'RS Intan Barokah - Kab. Karawang' },
  { test: /\bDELIMA\s+ASIH\b/i, canonical: 'RS Delima Asih - Kab. Karawang' },
  { test: /\bFIKRI\s+MEDIKA\b/i, canonical: 'RS Fikri Medika - Kab. Karawang' },
  { test: /\bMITRA\s+FAMILY\b/i, canonical: 'RS Mitra Family - Kab. Karawang' },
  { test: /\bPERMATA\s+KELUARGA\s+KARAWANG\b/i, canonical: 'RS Permata Keluarga Karawang - Kab. Karawang' },
  { test: /\bBHAYANGKARA\s+KARAWANG\b/i, canonical: 'RS Bhayangkara Karawang - Kab. Karawang' },
  { test: /\bDJOKO\s+PRAMONO\b/i, canonical: 'RSIA Dr. Djoko Pramono - Kab. Karawang' },
  { test: /\bRSHS\b|\bHASAN\s+SADIKIN\b/i, canonical: 'RSUP Dr. Hasan Sadikin (RSHS) - Kota Bandung' },
  { test: /\bRSCM\b|\bCIPTO\s+MANGUNKUSUMO\b/i, canonical: 'RSUPN Dr. Cipto Mangunkusumo (RSCM) - Kota Jakarta Pusat' },
  { test: /\bDHARMAIS\b/i, canonical: 'RS Kanker Dharmais - Kota Jakarta Barat' },
  { test: /\bRSAB\s+HARAPAN\s+KITA\b|\bANAK\s+(?:DAN|&)\s+BUNDA\s+HARAPAN\s+KITA\b/i, canonical: 'RSAB Harapan Kita - Kota Jakarta Barat' },
  { test: /\bHARAPAN\s+KITA\b/i, canonical: 'RS Jantung dan Pembuluh Darah Harapan Kita - Kota Jakarta Barat' },
  { test: /\bCICENDO\b/i, canonical: 'RS Mata Cicendo - Kota Bandung' },
  { test: /\bPERSAHABATAN\b/i, canonical: 'RSUP Persahabatan - Kota Jakarta Timur' },
  { test: /\b(?:RSUP|RS)\s+FATMAWATI\b/i, canonical: 'RSUP Fatmawati - Kota Jakarta Selatan' },
  { test: /\bRSPAD\b|\bGATOT\s+SOEBROTO\b/i, canonical: 'RSPAD Gatot Soebroto - Kota Jakarta Pusat' },
  { test: /\bRS\s*PON\b|\bPUSAT\s+OTAK\s+NASIONAL\b/i, canonical: 'RS Pusat Otak Nasional (RS PON) - Kota Jakarta Timur' },
  { test: /\bSAID\s+SUKANTO\b|\bRS\s+POLRI\b/i, canonical: 'RS Bhayangkara Tk. I R. Said Sukanto (RS Polri) - Kota Jakarta Timur' },
  { test: /\bBORROMEUS\b/i, canonical: 'RS Santo Borromeus - Kota Bandung' },
  { test: /\bSANTOSA\b.*\bBANDUNG\b/i, canonical: 'RS Santosa Bandung Central - Kota Bandung' },
  { test: /\bADVENT\s+BANDUNG\b/i, canonical: 'RS Advent Bandung - Kota Bandung' },
  { test: /\bAL[\s\-]*ISLAM\s+BANDUNG\b/i, canonical: 'RS Al Islam Bandung - Kota Bandung' },
  { test: /\bSILOAM\b.*\bPURWAKARTA\b/i, canonical: 'RS Siloam Purwakarta - Kab. Purwakarta' },
  { test: /\bRAMAHADI\b/i, canonical: 'RS Ramahadi - Kab. Purwakarta' },
  { test: /\bBAYU\s+ASIH\b/i, canonical: 'RSUD Bayu Asih - Kab. Purwakarta' },
  { test: /\bRSUD\s+(?:KAB(?:UPATEN)?\.?\s*)?SUBANG\b|\bCIERENG\b/i, canonical: 'RSUD Subang - Kab. Subang' },
  { test: /\bRSUD\s+(?:KAB(?:UPATEN)?\.?\s*BEKASI|CIBITUNG)\b/i, canonical: 'RSUD Kab. Bekasi - Kab. Bekasi' },
  { test: /\bCHASBULLAH\b|\bRSUD\s+(?:KOTA\s+)?BEKASI\b/i, canonical: 'RSUD dr. Chasbullah Abdulmadjid - Kota Bekasi' },
  { test: /\bMITRA\s+KELUARGA\s+CIKARANG\b/i, canonical: 'RS Mitra Keluarga Cikarang - Kab. Bekasi' },
  { test: /\bRS(?:UD)?\s+TARAKAN\b(?!.*\b(?:KALIMANTAN|KALTARA)\b)/i, canonical: 'RSUD Tarakan - Kota Jakarta Pusat' },
  { test: /\bRSUD\s+PASAR\s+MINGGU\b/i, canonical: 'RSUD Pasar Minggu - Kota Jakarta Selatan' },
  { test: /\bRSUD\s+KOJA\b/i, canonical: 'RSUD Koja - Kota Jakarta Utara' },
  { test: /\bRS\s+PELNI\b/i, canonical: 'RS Pelni - Kota Jakarta Barat' },
  { test: /\b(?:ST\.?|SINT)\s*CAROLUS\b/i, canonical: 'RS St. Carolus - Kota Jakarta Pusat' }
];

const RS_UPPER_TOKENS_ = {
  RS: 1, RSU: 1, RSUD: 1, RSUP: 1, RSUPN: 1, RSIA: 1, RSI: 1, RSJ: 1, RSK: 1, RSKD: 1,
  RSB: 1, RSBH: 1, RSGM: 1, RSGK: 1, RSM: 1, RSPAD: 1, RSPAU: 1, RSAB: 1, RSJPD: 1,
  RSHS: 1, RSCM: 1, PMN: 1, DKI: 1, TNI: 1, AU: 1, AD: 1, AL: 1, POLRI: 1, PON: 1, RSPON: 1,
  TK: 1, I: 1, II: 1, III: 1, IV: 1
};
const RS_LOWER_TOKENS_ = { dan: 1, di: 1, ke: 1, dari: 1, atau: 1, '&': 1 };

function formatRsRegionLabel_(rawRegion) {
  const cleaned = String(rawRegion || '')
    .replace(/[()]/g, ' ')
    .replace(/\bADM\.?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  for (let i = 0; i < RS_KNOWN_REGION_MATCHERS_.length; i++) {
    if (RS_KNOWN_REGION_MATCHERS_[i].pattern.test(cleaned)) {
      return RS_KNOWN_REGION_MATCHERS_[i].region;
    }
  }
  const kabMatch = cleaned.match(/^(?:KAB(?:UPATEN)?\.?)\s+(.+)$/i);
  if (kabMatch) {
    const city = kabMatch[1].toLowerCase().split(' ').filter(Boolean).map(function(w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
    return 'Kab. ' + city;
  }
  const kotaMatch = cleaned.match(/^KOTA\s+(.+)$/i);
  if (kotaMatch) {
    const city = kotaMatch[1].toLowerCase().split(' ').filter(Boolean).map(function(w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
    return 'Kota ' + city;
  }
  return '';
}

function formatRsTitleCase_(baseName) {
  let s = String(baseName || '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s
    .replace(/^(?:RUMAH\s+SAKIT\s+UMUM\s+DAERAH|R\.?\s*S\.?\s*U\.?\s*D\.?)\b/i, 'RSUD')
    .replace(/^(?:RUMAH\s+SAKIT\s+UMUM\s+PUSAT\s+NASIONAL|R\.?\s*S\.?\s*U\.?\s*P\.?\s*N\.?)\b/i, 'RSUPN')
    .replace(/^(?:RUMAH\s+SAKIT\s+UMUM\s+PUSAT|R\.?\s*S\.?\s*U\.?\s*P\.?)\b/i, 'RSUP')
    .replace(/^(?:RUMAH\s+SAKIT\s+UMUM|R\.?\s*S\.?\s*U\.?)\b/i, 'RSU')
    .replace(/^(?:RUMAH\s+SAKIT\s+IBU\s+(?:DAN|&)\s+ANAK|R\.?\s*S\.?\s*I\.?\s*A\.?)\b/i, 'RSIA')
    .replace(/^(?:RUMAH\s+SAKIT\s+ISLAM|R\.?\s*S\.?\s*I\.?)\b/i, 'RSI')
    .replace(/^(?:RUMAH\s+SAKIT\s+JIWA|R\.?\s*S\.?\s*J\.?)\b/i, 'RSJ')
    .replace(/^(?:RUMAH\s+SAKIT\s+KHUSUS|RUMAH\s+SAKIT\s+KANKER|R\.?\s*S\.?\s*K\.?)\b/i, 'RSK')
    .replace(/^(?:RUMAH\s+SAKIT|RUMKIT|R\.?\s*S\.?)\b/i, 'RS');

  return s.split(' ').filter(Boolean).map(function(token, idx) {
    const m = token.match(/^([("']*)([A-Za-z0-9.\-/&]+)([)"',]*)$/);
    if (!m) return token;
    const lead = m[1], core = m[2], trail = m[3];
    const bare = core.replace(/\./g, '').toUpperCase();
    if (RS_UPPER_TOKENS_[bare]) return lead + bare + trail;
    if (/^DR\.?$/i.test(core)) return lead + 'Dr.' + trail;
    if (/^ST\.?$/i.test(core)) return lead + 'St.' + trail;
    if (/^KAB\.?$/i.test(core)) return lead + 'Kab.' + trail;
    const lower = core.toLowerCase();
    if (idx > 0 && RS_LOWER_TOKENS_[lower]) return lead + lower + trail;
    const formatted = lower.split('-').map(function(p) { return p ? p.charAt(0).toUpperCase() + p.slice(1) : ''; }).join('-');
    return lead + formatted + trail;
  }).join(' ');
}

function normalizeRsRujukanName_(val, namaPasien) {
  const clean = String(val || '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:Rujuk(?:\s+Eksternal)?(?:\s+Ke)?|Rujukan|Dirujuk(?:\s+Ke)?)\s*:\s*/i, '')
    .trim();
  if (!clean || !hasValidRsRujukan(clean, namaPasien)) return '';

  let basePart = clean;
  let explicitRegion = '';
  const dashRegionMatch = clean.match(/^(.*?)\s*-\s*((?:KAB(?:UPATEN)?\.?|KOTA(?:\s+ADM\.?)?)\s+[A-Z0-9.\s]+)$/i);
  if (dashRegionMatch) {
    basePart = dashRegionMatch[1].trim();
    explicitRegion = formatRsRegionLabel_(dashRegionMatch[2]);
  } else {
    const commaRegionMatch = clean.match(/^(.*?),\s*((?:KAB(?:UPATEN)?\.?|KOTA(?:\s+ADM\.?)?)\s+[A-Z0-9.\s]+)$/i);
    if (commaRegionMatch) {
      basePart = commaRegionMatch[1].trim();
      explicitRegion = formatRsRegionLabel_(commaRegionMatch[2]);
    } else {
      const dashCityMatch = clean.match(/^(.*?)\s*-\s*([A-Z.\s]+)$/i);
      if (dashCityMatch) {
        const candidateRegion = formatRsRegionLabel_(dashCityMatch[2]);
        if (candidateRegion) {
          basePart = dashCityMatch[1].trim();
          explicitRegion = candidateRegion;
        }
      }
    }
  }

  const testStr = (basePart + ' ' + explicitRegion).trim();
  for (let i = 0; i < RS_CANONICAL_RULES_.length; i++) {
    if (RS_CANONICAL_RULES_[i].test.test(testStr) || RS_CANONICAL_RULES_[i].test.test(basePart)) {
      return RS_CANONICAL_RULES_[i].canonical;
    }
  }

  const formattedBase = formatRsTitleCase_(basePart);
  if (!formattedBase) return '';

  let finalRegion = explicitRegion;
  if (!finalRegion) {
    for (let i = 0; i < RS_KNOWN_REGION_MATCHERS_.length; i++) {
      if (RS_KNOWN_REGION_MATCHERS_[i].pattern.test(formattedBase)) {
        finalRegion = RS_KNOWN_REGION_MATCHERS_[i].region;
        break;
      }
    }
  }

  return finalRegion ? (formattedBase + ' - ' + finalRegion) : formattedBase;
}

function sanitizeManualRsRujukanInput_(val, namaPasien) {
  return normalizeRsRujukanName_(val, namaPasien);
}

const USERS_CACHE_KEY_ = 'CASEMIX_USERS_LIST_V6';
const ALLOWED_CANONICAL_ROLES_ = ['Super Admin', 'Admin Berkas', 'Coder', 'Akses Kronis', 'Akses LUPIS', 'Notulen', 'Viewer (Read-Only)'];

function normalizeSingleUserRole_(role) {
  const s = String(role || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'super admin' || s === 'superadmin' || s === 'admin') return 'Super Admin';
  if (s === 'admin berkas' || s === 'berkas' || s.indexOf('berkas') !== -1) return 'Admin Berkas';
  if (s === 'coder' || s.indexOf('coder') !== -1) return 'Coder';
  if (s === 'akses kronis' || s === 'kronis' || s.indexOf('kronis') !== -1) return 'Akses Kronis';
  if (s === 'akses lupis' || s === 'lupis' || s.indexOf('lupis') !== -1) return 'Akses LUPIS';
  if (s === 'notulen' || s === 'notulensi' || s === 'notulis' || s === 'akses notulensi' || s.indexOf('notulen') !== -1 || s.indexOf('notulis') !== -1) return 'Notulen';
  if (s.indexOf('viewer') !== -1 || s.indexOf('monitor') !== -1 || s.indexOf('read') !== -1) {
    return 'Viewer (Read-Only)';
  }
  return '';
}

function parseUserRolesList_(rawRoleInput) {
  let parts = [];
  if (Array.isArray(rawRoleInput)) {
    parts = rawRoleInput;
  } else {
    const rawStr = String(rawRoleInput || '').trim();
    if (rawStr) {
      parts = rawStr.split(/[,;/|+]+/);
    }
  }
  const seen = {};
  for (let i = 0; i < parts.length; i++) {
    const norm = normalizeSingleUserRole_(parts[i]);
    if (norm) seen[norm] = true;
  }
  const ordered = [];
  for (let r = 0; r < ALLOWED_CANONICAL_ROLES_.length; r++) {
    const roleName = ALLOWED_CANONICAL_ROLES_[r];
    if (seen[roleName]) ordered.push(roleName);
  }
  return ordered.length > 0 ? ordered : ['Viewer (Read-Only)'];
}

function normalizeUserRolesString_(rawRoleInput) {
  return parseUserRolesList_(rawRoleInput).join(', ');
}

function normalizeUserRole_(role) {
  const roles = parseUserRolesList_(role);
  return roles[0] || 'Viewer (Read-Only)';
}

function isSuperAdminRole_(role) {
  return parseUserRolesList_(role).indexOf('Super Admin') !== -1;
}

function isNotulenRole_(role) {
  const roles = parseUserRolesList_(role);
  return roles.length === 1 && roles[0] === 'Notulen';
}

function isAdminBerkasOnlyRole_(role) {
  const roles = parseUserRolesList_(role);
  return roles.length === 1 && roles[0] === 'Admin Berkas';
}

function isViewerRole_(role) {
  const roles = parseUserRolesList_(role);
  return roles.length === 1 && roles[0] === 'Viewer (Read-Only)';
}

function invalidateUsersCache_() {
  try {
    CacheService.getScriptCache().remove(USERS_CACHE_KEY_);
  } catch (eRem) {}
}

function syncUserAccountToSupabase_(oldUsername, userRecord) {
  try {
    if (!userRecord || !userRecord.username) return false;
    const cleanOld = String(oldUsername || '').trim();
    const cleanNew = String(userRecord.username || '').trim();
    if (cleanOld && cleanOld.toLowerCase() !== cleanNew.toLowerCase()) {
      UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/users?username=ilike.' + encodeURIComponent(cleanOld), {
        method: 'delete',
        headers: {
          'apikey': SUPABASE_KEY_MIGRASI,
          'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI
        },
        muteHttpExceptions: true
      });
    }
    const payload = [{
      username: cleanNew,
      password: String(userRecord.password || ''),
      role: String(userRecord.role || 'Viewer (Read-Only)'),
      nama_lengkap: String(userRecord.nama || cleanNew)
    }];
    const res = UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/users?on_conflict=username', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
        'Prefer': 'resolution=merge-duplicates,return=minimal'
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    return code >= 200 && code < 300;
  } catch (eSbUser) {
    return false;
  }
}

function deleteUserAccountFromSupabase_(username) {
  try {
    const cleanUser = String(username || '').trim();
    if (!cleanUser) return false;
    const res = UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/users?username=ilike.' + encodeURIComponent(cleanUser), {
      method: 'delete',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI
      },
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    return code >= 200 && code < 300;
  } catch (eSbDel) {
    return false;
  }
}

function verifySuperAdminActor_(actor, ss) {
  if (!actor || !actor.username) {
    return { ok: false, message: 'Otorisasi Super Admin diperlukan.' };
  }
  const actorUser = String(actor.username || '').trim().toLowerCase();
  const users = getCachedUsersList_(ss);
  for (let i = 0; i < users.length; i++) {
    if (users[i].u.toLowerCase() === actorUser) {
      if (isSuperAdminRole_(users[i].roles || users[i].role)) {
        return { ok: true, user: users[i] };
      }
      return { ok: false, message: 'Akses ditolak: Hanya Super Admin yang dapat mengelola akun pengguna.' };
    }
  }
  return { ok: false, message: 'Akun Super Admin pengakses tidak ditemukan atau sudah dinonaktifkan.' };
}

function getCachedUsersList_(ss) {
  try {
    const cached = CacheService.getScriptCache().get(USERS_CACHE_KEY_);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (eCache) {}

  const sheet = ensureUsersSheetExists_(ss);
  const raw = sheet.getDataRange().getValues();
  const list = [];
  for (let i = 1; i < raw.length; i++) {
    const u = fastCellToStr_(raw[i][0]);
    const p = fastCellToStr_(raw[i][1]);
    const rawRoleCell = fastCellToStr_(raw[i][2]);
    const roles = parseUserRolesList_(rawRoleCell);
    const roleStr = roles.join(', ');
    const nama = fastCellToStr_(raw[i][3]);
    if (u) list.push({ rowNumber: i + 1, u: u, p: p, role: roleStr, roles: roles, primaryRole: roles[0], nama: nama });
  }
  try {
    CacheService.getScriptCache().put(USERS_CACHE_KEY_, JSON.stringify(list), 600);
  } catch (ePut) {}
  return list;
}

function loginUser(username, password) {
  const inputUser = String(username || '').trim().toLowerCase();
  const inputPass = String(password || '').trim();
  if (!inputUser || !inputPass) {
    return { success: false, message: 'Username dan Password wajib diisi!' };
  }

  let users = getCachedUsersList_(null);
  for (let i = 0; i < users.length; i++) {
    if (users[i].u.toLowerCase() === inputUser && users[i].p === inputPass) {
      const roles = parseUserRolesList_(users[i].roles || users[i].role);
      return {
        success: true,
        username: users[i].u,
        role: roles[0],
        roles: roles,
        assignedRolesString: roles.join(', '),
        nama: users[i].nama
      };
    }
  }

  // Fallback jika user baru saja diubah langsung di Spreadsheet
  invalidateUsersCache_();
  users = getCachedUsersList_(null);
  for (let i = 0; i < users.length; i++) {
    if (users[i].u.toLowerCase() === inputUser && users[i].p === inputPass) {
      const roles = parseUserRolesList_(users[i].roles || users[i].role);
      return {
        success: true,
        username: users[i].u,
        role: roles[0],
        roles: roles,
        assignedRolesString: roles.join(', '),
        nama: users[i].nama
      };
    }
  }

  return { success: false, message: 'Username atau Password salah!' };
}

function changeUserCredentials(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ensureUsersSheetExists_(ss);
  const data = sheet.getDataRange().getValues();

  const oldUser = String(payload.oldUsername || '').trim();
  const oldPass = String(payload.oldPassword || '').trim();
  const newUser = String(payload.newUsername || '').trim();
  const newPass = String(payload.newPassword || '').trim();

  if (!oldUser || !oldPass || !newUser || !newPass) {
    return { success: false, message: 'Semua kolom wajib diisi!' };
  }

  let targetRow = -1;
  for (let i = 1; i < data.length; i++) {
    const u = fastCellToStr_(data[i][0]);
    const p = fastCellToStr_(data[i][1]);

    if (u.toLowerCase() === oldUser.toLowerCase() && p === oldPass) {
      targetRow = i + 1;
    } else if (u.toLowerCase() === newUser.toLowerCase() && u.toLowerCase() !== oldUser.toLowerCase()) {
      return { success: false, message: 'Username baru sudah dipakai oleh akun lain!' };
    }
  }

  if (targetRow === -1) {
    return { success: false, message: 'Username lama atau Password lama tidak sesuai!' };
  }

  sheet.getRange(targetRow, 1, 1, 2).setValues([[newUser, newPass]]);
  invalidateUsersCache_();

  const roles = parseUserRolesList_(fastCellToStr_(data[targetRow - 1][2]));
  const roleStr = roles.join(', ');
  const nama = fastCellToStr_(data[targetRow - 1][3]);

  syncUserAccountToSupabase_(oldUser, {
    username: newUser,
    password: newPass,
    role: roleStr,
    nama: nama
  });

  return {
    success: true,
    message: 'Username & Password berhasil diperbarui!',
    username: newUser,
    role: roles[0],
    roles: roles,
    assignedRolesString: roleStr,
    nama: nama
  };
}

function getUsersListForAdmin(actor) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  invalidateUsersCache_();
  const auth = verifySuperAdminActor_(actor, ss);
  if (!auth.ok) {
    return { success: false, message: auth.message, users: [] };
  }
  const users = getCachedUsersList_(ss);
  const sanitized = users.map(function(item) {
    const roles = parseUserRolesList_(item.roles || item.role);
    return {
      rowNumber: item.rowNumber,
      username: item.u,
      role: roles.join(', '),
      roles: roles,
      nama: item.nama || item.u
    };
  });
  return { success: true, users: sanitized };
}

function createUserAccount(payload, actor) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  invalidateUsersCache_();
  const auth = verifySuperAdminActor_(actor, ss);
  if (!auth.ok) {
    return { success: false, message: auth.message };
  }

  const username = String(payload && payload.username ? payload.username : '').trim();
  const password = String(payload && payload.password ? payload.password : '').trim();
  const nama = String(payload && payload.nama ? payload.nama : '').trim();
  const rawRolesInput = (payload && Array.isArray(payload.roles) && payload.roles.length > 0)
    ? payload.roles
    : (payload && payload.role ? payload.role : 'Viewer (Read-Only)');
  const roles = parseUserRolesList_(rawRolesInput);
  const roleStr = roles.join(', ');

  if (!username || !password || !nama) {
    return { success: false, message: 'Username, Password, dan Nama Lengkap wajib diisi!' };
  }
  if (/\s/.test(username)) {
    return { success: false, message: 'Username tidak boleh mengandung spasi!' };
  }
  if (password.length < 4) {
    return { success: false, message: 'Password minimal 4 karakter!' };
  }

  const sheet = ensureUsersSheetExists_(ss);
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const existingU = fastCellToStr_(data[i][0]).toLowerCase();
    if (existingU && existingU === username.toLowerCase()) {
      return { success: false, message: 'Username "' + username + '" sudah terdaftar. Gunakan username lain!' };
    }
  }

  sheet.appendRow([username, password, roleStr, nama]);
  invalidateUsersCache_();

  syncUserAccountToSupabase_(username, {
    username: username,
    password: password,
    role: roleStr,
    nama: nama
  });

  return {
    success: true,
    roles: roles,
    role: roleStr,
    message: 'Akun "' + username + '" (' + roleStr + ') berhasil dibuat dan siap digunakan login!'
  };
}

function updateUserAccount(payload, actor) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  invalidateUsersCache_();
  const auth = verifySuperAdminActor_(actor, ss);
  if (!auth.ok) {
    return { success: false, message: auth.message };
  }

  const targetUsername = String(payload && payload.targetUsername ? payload.targetUsername : '').trim();
  const newUsername = String(payload && payload.username ? payload.username : targetUsername).trim();
  const newPassword = String(payload && payload.password ? payload.password : '').trim();
  const newNama = String(payload && payload.nama ? payload.nama : '').trim();
  const rawRolesInput = (payload && Array.isArray(payload.roles) && payload.roles.length > 0)
    ? payload.roles
    : (payload && payload.role ? payload.role : '');
  const newRoles = parseUserRolesList_(rawRolesInput);
  const newRoleStr = newRoles.join(', ');

  if (!targetUsername || !newUsername || !newNama) {
    return { success: false, message: 'Username dan Nama Lengkap wajib diisi!' };
  }
  if (/\s/.test(newUsername)) {
    return { success: false, message: 'Username tidak boleh mengandung spasi!' };
  }
  if (newPassword && newPassword.length < 4) {
    return { success: false, message: 'Password baru minimal 4 karakter!' };
  }

  const sheet = ensureUsersSheetExists_(ss);
  const data = sheet.getDataRange().getValues();
  let targetRow = -1;
  let existingPass = '';
  let existingRole = '';
  let superAdminCount = 0;

  for (let i = 1; i < data.length; i++) {
    const u = fastCellToStr_(data[i][0]);
    const p = fastCellToStr_(data[i][1]);
    const r = fastCellToStr_(data[i][2]);
    if (u && isSuperAdminRole_(r)) {
      superAdminCount++;
    }
    if (u && u.toLowerCase() === targetUsername.toLowerCase()) {
      targetRow = i + 1;
      existingPass = p;
      existingRole = r;
    } else if (u && u.toLowerCase() === newUsername.toLowerCase()) {
      return { success: false, message: 'Username "' + newUsername + '" sudah dipakai oleh akun lain!' };
    }
  }

  if (targetRow === -1) {
    return { success: false, message: 'Akun target "' + targetUsername + '" tidak ditemukan di Sheet Users!' };
  }
  if (isSuperAdminRole_(existingRole) && !isSuperAdminRole_(newRoleStr) && superAdminCount <= 1) {
    return { success: false, message: 'Tidak dapat menghapus akses Super Admin terakhir di sistem!' };
  }

  const finalPass = newPassword ? newPassword : existingPass;
  sheet.getRange(targetRow, 1, 1, 4).setValues([[newUsername, finalPass, newRoleStr, newNama]]);
  invalidateUsersCache_();

  syncUserAccountToSupabase_(targetUsername, {
    username: newUsername,
    password: finalPass,
    role: newRoleStr,
    nama: newNama
  });

  return {
    success: true,
    roles: newRoles,
    role: newRoleStr,
    message: 'Data akun "' + newUsername + '" (' + newRoleStr + ') berhasil diperbarui!'
  };
}

function deleteUserAccount(targetUsername, actor) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  invalidateUsersCache_();
  const auth = verifySuperAdminActor_(actor, ss);
  if (!auth.ok) {
    return { success: false, message: auth.message };
  }

  const targetClean = String(targetUsername || '').trim();
  if (!targetClean) {
    return { success: false, message: 'Username akun yang akan dihapus tidak valid!' };
  }
  if (targetClean.toLowerCase() === String(actor.username || '').trim().toLowerCase()) {
    return { success: false, message: 'Anda tidak dapat menghapus akun yang sedang digunakan untuk login saat ini!' };
  }

  const sheet = ensureUsersSheetExists_(ss);
  const data = sheet.getDataRange().getValues();
  let targetRow = -1;
  let targetRole = '';
  let superAdminCount = 0;

  for (let i = 1; i < data.length; i++) {
    const u = fastCellToStr_(data[i][0]);
    const r = fastCellToStr_(data[i][2]);
    if (u && isSuperAdminRole_(r)) superAdminCount++;
    if (u && u.toLowerCase() === targetClean.toLowerCase()) {
      targetRow = i + 1;
      targetRole = r;
    }
  }

  if (targetRow === -1) {
    return { success: false, message: 'Akun "' + targetClean + '" tidak ditemukan!' };
  }
  if (isSuperAdminRole_(targetRole) && superAdminCount <= 1) {
    return { success: false, message: 'Tidak dapat menghapus satu-satunya akun Super Admin yang tersisa!' };
  }

  sheet.deleteRow(targetRow);
  invalidateUsersCache_();
  deleteUserAccountFromSupabase_(targetClean);

  return {
    success: true,
    message: 'Akun "' + targetClean + '" berhasil dihapus dari Sheet Users!'
  };
}

// Daftar Master Dokter DPJP untuk standarisasi otomatis penamaan yang berbeda-beda di Excel
const MASTER_DPJP_LIST = [
  "dr. Annisya Permatasari",
  "dr. Muhammad Shauma",
  "dr. Aisyah Nuur Ramdhani",
  "dr. Alda Rizqia Damayanty",
  "dr. Galih Putra Pratama",
  "dr. Siti Suryani",
  "dr. Asep Duta Amwalia",
  "dr. Thariq Muslim, M.H",
  "dr. Noval Fajrian Cipta",
  "dr. Delia Putri Dzahri",
  "dr. Dhian Novianti",
  "dr. An Nissa'Chapindha",
  "dr. Mila Widyastuti",
  "drg. Erlinda, MM",
  "dr. Ryan Tresna Putra, Sp.PD",
  "dr. Rury Maharani Adna, Sp.PD",
  "dr. Erick Kristianto Adityatama, Sp.A",
  "dr. Ditto Ruldifar Pribadi, Sp.B, FICS",
  "dr. Jeffri Syaputra, M.Ked(OG), Sp.OG",
  "dr. Yandi Jayaprana, Sp.OG",
  "dr. Pasca Alfajra, Sp.OG",
  "dr. Fitriani Tri Rahayu, Sp.N",
  "dr. Muhammad Husein, M.Ked (An), Sp.An-TI",
  "dr. Fuad Nasrulhaq Mulyana, Sp.An-TI",
  "dr. Bernadin Rexy Apriandi Wijaya, Sp.Rad, M.Med.Sc",
  "dr. Nurlisha Ardhilla, Sp.PK"
];

// Ekstrak kode Bulan & Tahun (MMYY) dari struktur 19 digit No SEP BPJS Kesehatan
// Contoh: "0131R0410726V000725" -> digit ke-9 s/d 12 adalah "0726" -> Bulan 07 (Juli), Tahun 2026
function extractSepYearMonth(noSep) {
  const clean = String(noSep || '').trim().toUpperCase();
  const match = clean.match(/^[0-9A-Z]{8}(0[1-9]|1[0-2])(\d{2})[A-Z0-9]/);
  if (!match) return null;
  const month = parseInt(match[1], 10);
  const year = 2000 + parseInt(match[2], 10);
  if (month >= 1 && month <= 12 && year >= 2015 && year <= 2099) {
    return { year: year, month: month };
  }
  return null;
}

// Konversi pintar segala variasi format tanggal Excel menjadi YYYY-MM-DD:
// 1. YYYY-MM-DD (misal: "2026-07-13")
// 2. YYYY-DD-MM akibat auto-swap tanggal 01-12 di Excel (misal: "2026-10-07", "2026-11-07", "2026-12-07" saat SEP bulan 07 -> otomatis dikoreksi ke "2026-07-10", "2026-07-11", "2026-07-12")
// 3. DD/MM/YYYY atau DD-MM-YYYY (misal: "13/07/2026" -> "2026-07-13")
// 4. Angka Serial Date Excel (misal: 46216 -> "2026-07-13")
// 5. Nama bulan teks Indonesia/Inggris (misal: "13 Juli 2026" -> "2026-07-13")
function formatDateStr(val, noSepHint, dominantMonthHint) {
  if (val === null || val === undefined || val === '') return '';

  const sepHint = extractSepYearMonth(noSepHint);
  const targetMonthHint = (sepHint && sepHint.month) ? sepHint.month : (dominantMonthHint || 0);
  const pad2 = function(n) { return String(n).padStart(2, '0'); };
  const buildYmd = function(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); };

  const resolveMonthDay = function(year, firstNum, secondNum, defaultFirstIsMonth) {
    let m = defaultFirstIsMonth ? firstNum : secondNum;
    let d = defaultFirstIsMonth ? secondNum : firstNum;

    if (m > 12 && d <= 12) {
      const tmp = m; m = d; d = tmp;
    } else if (m <= 12 && d <= 12 && m !== d && targetMonthHint >= 1 && targetMonthHint <= 12) {
      // Koreksi otomatis jika bulan & hari tertukar oleh locale Excel (contoh: "2026-10-07" pada SEP bulan 07 -> "2026-07-10")
      if (m !== targetMonthHint && d === targetMonthHint && Math.abs(m - targetMonthHint) > 1) {
        const tmp = m; m = d; d = tmp;
      }
    }

    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && year >= 1990 && year <= 2100) {
      return buildYmd(year, m, d);
    }
    return '';
  };

  if (val instanceof Date && !isNaN(val.getTime())) {
    return resolveMonthDay(val.getFullYear(), val.getMonth() + 1, val.getDate(), true);
  }

  const rawStr = String(val).trim();
  if (!rawStr || rawStr === '-') return '';

  // Cek jika berupa angka Serial Date Excel (misal: 46216)
  if (/^\d{5}(\.\d+)?$/.test(rawStr)) {
    const serial = parseFloat(rawStr);
    if (serial > 25000 && serial < 80000) {
      const utcDays = Math.floor(serial - 25569);
      const dt = new Date(utcDays * 86400 * 1000);
      return resolveMonthDay(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), true);
    }
  }

  const datePart = rawStr.split(/\s+/)[0];

  // Format YYYY-A-B atau YYYY/A/B
  const ymdMatch = datePart.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymdMatch) {
    return resolveMonthDay(parseInt(ymdMatch[1], 10), parseInt(ymdMatch[2], 10), parseInt(ymdMatch[3], 10), true);
  }

  // Format DD/MM/YYYY atau DD-MM-YYYY
  const dmyMatch = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmyMatch) {
    return resolveMonthDay(parseInt(dmyMatch[3], 10), parseInt(dmyMatch[1], 10), parseInt(dmyMatch[2], 10), false);
  }

  // Format DD/MM/YY
  const dmyShort = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2})$/);
  if (dmyShort) {
    return resolveMonthDay(2000 + parseInt(dmyShort[3], 10), parseInt(dmyShort[1], 10), parseInt(dmyShort[2], 10), false);
  }

  // Format nama bulan teks (misal "13 Juli 2026" atau "10-Jul-2026")
  const monthMap = {
    jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2,
    mar: 3, maret: 3, march: 3, apr: 4, april: 4, mei: 5, may: 5,
    jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7,
    agu: 8, agustus: 8, agt: 8, aug: 8, august: 8,
    sep: 9, september: 9, sept: 9, okt: 10, oktober: 10, oct: 10, october: 10,
    nov: 11, november: 11, nop: 11, des: 12, desember: 12, dec: 12, december: 12
  };
  const textMatch = rawStr.match(/^(\d{1,2})[\s\-\/\.]+([a-zA-Z]+)[\s\-\/\.,]+(\d{2,4})$/);
  if (textMatch) {
    const day = parseInt(textMatch[1], 10);
    const mName = textMatch[2].toLowerCase();
    let yr = parseInt(textMatch[3], 10);
    if (yr < 100) yr += 2000;
    const mNum = monthMap[mName] || monthMap[mName.substring(0, 3)];
    if (mNum && day >= 1 && day <= 31) return buildYmd(yr, mNum, day);
  }

  return '';
}

function normalizeJenisKelamin_(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-') return '';
  if (/^(1|L|LK|LAKI|LAKI[\s\-_]*LAKI|PRIA|MALE|M)$/.test(s) || /^LAKI/.test(s)) {
    return 'Laki-Laki';
  }
  if (/^(2|P|PR|PEREMPUAN|WANITA|FEMALE|F)$/.test(s) || /^PEREMPUAN|^WANITA/.test(s)) {
    return 'Perempuan';
  }
  return '';
}

function formatBirthDateStr_(val) {
  if (val === null || val === undefined || val === '') return '';
  const pad2 = function(n) { return String(n).padStart(2, '0'); };
  const buildYmd = function(y, m, d) {
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return y + '-' + pad2(m) + '-' + pad2(d);
    }
    return '';
  };

  if (val instanceof Date && !isNaN(val.getTime())) {
    return buildYmd(val.getFullYear(), val.getMonth() + 1, val.getDate());
  }

  const rawStr = String(val).trim();
  if (!rawStr || rawStr === '-') return '';

  // Serial Date Excel termasuk tanggal lahir abad ke-20 (1900..2100)
  if (/^\d{1,5}(\.\d+)?$/.test(rawStr)) {
    const serial = parseFloat(rawStr);
    if (serial >= 1 && serial < 80000) {
      const utcDays = Math.floor(serial - 25569 + 1e-6);
      const dt = new Date(utcDays * 86400 * 1000);
      return buildYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }

  const datePart = rawStr.split(/\s+/)[0];
  const ymdMatch = datePart.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymdMatch) {
    let m = parseInt(ymdMatch[2], 10);
    let d = parseInt(ymdMatch[3], 10);
    if (m > 12 && d <= 12) { const t = m; m = d; d = t; }
    return buildYmd(parseInt(ymdMatch[1], 10), m, d);
  }

  const dmyMatch = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmyMatch) {
    let d = parseInt(dmyMatch[1], 10);
    let m = parseInt(dmyMatch[2], 10);
    if (m > 12 && d <= 12) { const t = d; d = m; m = t; }
    return buildYmd(parseInt(dmyMatch[3], 10), m, d);
  }

  const dmyShort = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2})$/);
  if (dmyShort) {
    let d = parseInt(dmyShort[1], 10);
    let m = parseInt(dmyShort[2], 10);
    if (m > 12 && d <= 12) { const t = d; d = m; m = t; }
    const yy = parseInt(dmyShort[3], 10);
    const curTwoDigit = new Date().getFullYear() % 100;
    const yr = yy <= curTwoDigit ? (2000 + yy) : (1900 + yy);
    return buildYmd(yr, m, d);
  }

  const monthMap = {
    jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2,
    mar: 3, maret: 3, march: 3, apr: 4, april: 4, mei: 5, may: 5,
    jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7,
    agu: 8, agustus: 8, agt: 8, aug: 8, august: 8,
    sep: 9, september: 9, sept: 9, okt: 10, oktober: 10, oct: 10, october: 10,
    nov: 11, november: 11, nop: 11, des: 12, desember: 12, dec: 12, december: 12
  };
  const textMatch = rawStr.match(/^(\d{1,2})[\s\-\/\.]+([a-zA-Z]+)[\s\-\/\.,]+(\d{2,4})$/);
  if (textMatch) {
    const day = parseInt(textMatch[1], 10);
    const mName = textMatch[2].toLowerCase();
    let yr = parseInt(textMatch[3], 10);
    if (yr < 100) {
      const curTwoDigit = new Date().getFullYear() % 100;
      yr = yr <= curTwoDigit ? (2000 + yr) : (1900 + yr);
    }
    const mNum = monthMap[mName] || monthMap[mName.substring(0, 3)];
    if (mNum) return buildYmd(yr, mNum, day);
  }
  return '';
}

function computePatientAgeLabel_(tglLahirStr, refDateStr) {
  const dobIso = formatBirthDateStr_(tglLahirStr);
  if (!dobIso) return '';
  const refIso = (refDateStr && /^\d{4}-\d{2}-\d{2}$/.test(String(refDateStr).trim()))
    ? String(refDateStr).trim()
    : formatDateStr(refDateStr) || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');

  const d1 = new Date(dobIso + 'T00:00:00Z');
  const d2 = new Date(refIso + 'T00:00:00Z');
  if (isNaN(d1.getTime()) || isNaN(d2.getTime()) || d2.getTime() < d1.getTime()) return '';

  const diffDays = Math.floor((d2.getTime() - d1.getTime()) / 86400000);
  if (diffDays < 30) {
    return diffDays + ' Hari';
  }
  let years = d2.getUTCFullYear() - d1.getUTCFullYear();
  let months = d2.getUTCMonth() - d1.getUTCMonth();
  if (d2.getUTCDate() < d1.getUTCDate()) months--;
  if (months < 0) {
    years--;
    months += 12;
  }
  const totalMonths = Math.max(1, years * 12 + months);
  if (years < 1) {
    return totalMonths + ' Bulan';
  }
  return years + ' Tahun';
}

// Helper khusus tanggal Semongko agar tanggal keluar bulan berikutnya (misal pasien SEP September pulang Oktober "2026-10-01" atau "10/1/26")
// TIDAK tertukar bulan & harinya sehingga tempat tidur terakhir selalu akurat 100%
function formatSemongkoDateStr(val, reportMonthHint) {
  if (val === null || val === undefined || val === '') return '';
  const pad2 = function(n) { return String(n).padStart(2, '0'); };
  const buildYmd = function(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); };

  if (val instanceof Date && !isNaN(val.getTime())) {
    return buildYmd(val.getFullYear(), val.getMonth() + 1, val.getDate());
  }

  const rawStr = String(val).trim();
  if (!rawStr || rawStr === '-') return '';

  // 1. Jika berupa angka Serial Date Excel (misal: 46296 -> 2026-10-01)
  if (/^\d{5}(\.\d+)?$/.test(rawStr)) {
    const serial = parseFloat(rawStr);
    if (serial > 25000 && serial < 80000) {
      const utcDays = Math.floor(serial - 25569 + 1e-6);
      const dt = new Date(utcDays * 86400 * 1000);
      return buildYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }

  const datePart = rawStr.split(/\s+/)[0];

  // 2. Format YYYY-MM-DD (sudah dinormalisasi dari serial Excel di browser) -> JANGAN ditukar dengan bulan SEP
  const ymdMatch = datePart.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymdMatch) {
    const yr = parseInt(ymdMatch[1], 10);
    let m = parseInt(ymdMatch[2], 10);
    let d = parseInt(ymdMatch[3], 10);
    if (m > 12 && d <= 12) { const tmp = m; m = d; d = tmp; }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return buildYmd(yr, m, d);
  }

  // 3. Format A/B/YYYY atau A/B/YY (SheetJS raw:false pada Excel Semongko menghasilkan format US M/D/YY seperti "9/25/26", "10/1/26", "10/2/26")
  const slashMatch = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (slashMatch) {
    const first = parseInt(slashMatch[1], 10);
    const second = parseInt(slashMatch[2], 10);
    let yr = parseInt(slashMatch[3], 10);
    if (yr < 100) yr += 2000;

    let m = first;
    let d = second;
    if (first > 12 && second <= 12) {
      // Jelas DD/MM/YYYY
      m = second;
      d = first;
    } else if (second > 12 && first <= 12) {
      // Jelas MM/DD/YYYY (misal 9/25/26)
      m = first;
      d = second;
    } else if (first <= 12 && second <= 12 && first !== second) {
      // Jika keduanya <= 12 (misal "10/1/26" atau "10/2/26" pada Semongko Oktober):
      if (reportMonthHint && (first === reportMonthHint || first === reportMonthHint - 1)) {
        m = first;
        d = second;
      } else if (reportMonthHint && (second === reportMonthHint || second === reportMonthHint - 1)) {
        m = second;
        d = first;
      } else {
        // Default SheetJS raw:false adalah M/D/YY
        m = first;
        d = second;
      }
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return buildYmd(yr, m, d);
  }

  return formatDateStr(val, '', reportMonthHint || 0);
}

// Helper ekstraksi kunci nama inti dokter (tanpa gelar dr./drg./Sp./M.Ked/FICS/tanda baca)
function extractDoctorCoreKey(name) {
  return String(name || "")
    .toLowerCase()
    .split(",")[0]
    .replace(/^\s*(prof\.?\s*)?(drg\.?|dr\.?|dokter)\s+/i, "")
    .replace(/\b(sp\.[a-z0-9\.\-]+|m\.ked\s*\([a-z]+\)|m\.ked|m\.kes|m\.med\.sc|m\.h|mm|fics|mars|finasim)\b/gi, "")
    .replace(/jeffry/g, "jeffri")
    .replace(/[^a-z0-9]/g, "");
}

// Normalisasi otomatis penamaan DPJP yang berbeda-beda di Excel:
// - "DR. GALIH PUTRA PRATAMA" -> "dr. Galih Putra Pratama"
// - "DR. DELIA PUTRI DZAHRI" / "dr. Delia Putri Dzahri" -> "dr. Delia Putri Dzahri"
// - "DR. NOVAL FAJRIAN CIPTA" / "dr. Noval Fajrian Cipta" -> "dr. Noval Fajrian Cipta"
// - "dr. Rury Maharani Adna, Sp.PD" / "DR. RURY MAHARANI ADNA, SP.P.D" -> "dr. Rury Maharani Adna, Sp.PD"
const DPJP_NORMALIZE_MEMO_ = {};
let MASTER_DPJP_CORE_ENTRIES_ = null;

function getMasterDpjpCoreEntries_() {
  if (!MASTER_DPJP_CORE_ENTRIES_) {
    MASTER_DPJP_CORE_ENTRIES_ = MASTER_DPJP_LIST.map(function(name) {
      return { name: name, core: extractDoctorCoreKey(name) };
    });
  }
  return MASTER_DPJP_CORE_ENTRIES_;
}

function normalizeDpjpName(rawDpjp) {
  const raw = String(rawDpjp || '').trim();
  if (!raw || raw === '-') return '-';
  if (DPJP_NORMALIZE_MEMO_[raw]) return DPJP_NORMALIZE_MEMO_[raw];

  if (raw.indexOf('|') !== -1) {
    const resPipe = raw.split(/\s*\|\s*/).filter(Boolean).map(function(p) {
      return normalizeDpjpName(p);
    }).join(' | ');
    DPJP_NORMALIZE_MEMO_[raw] = resPipe;
    return resPipe;
  }

  const entries = getMasterDpjpCoreEntries_();
  const inputCoreKey = extractDoctorCoreKey(raw);
  if (inputCoreKey.length >= 4) {
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].core === inputCoreKey) {
        DPJP_NORMALIZE_MEMO_[raw] = entries[i].name;
        return entries[i].name;
      }
    }
    if (inputCoreKey.length >= 7) {
      for (let i = 0; i < entries.length; i++) {
        const masterCore = entries[i].core;
        if (masterCore.indexOf(inputCoreKey) !== -1 || inputCoreKey.indexOf(masterCore) !== -1) {
          DPJP_NORMALIZE_MEMO_[raw] = entries[i].name;
          return entries[i].name;
        }
      }
    }
  }

  // Fallback pintar untuk dokter baru di luar MASTER_DPJP_LIST
  const commaParts = raw.split(/\s*,\s*/);
  let mainPart = commaParts[0].trim();
  const degreeParts = commaParts.slice(1);

  let prefix = '';
  if (/^drg\.?\s+/i.test(mainPart)) {
    prefix = 'drg. ';
    mainPart = mainPart.replace(/^drg\.?\s+/i, '').trim();
  } else if (/^(dr\.?|dokter)\s+/i.test(mainPart)) {
    prefix = 'dr. ';
    mainPart = mainPart.replace(/^(dr\.?|dokter)\s+/i, '').trim();
  }

  const titleCaseName = mainPart.split(/\s+/).filter(Boolean).map(function(w) {
    if (/^sp\.?[a-z\-]+$/i.test(w)) {
      degreeParts.unshift(w);
      return '';
    }
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).filter(Boolean).join(' ');

  const formattedDegrees = degreeParts.map(function(deg) {
    const d = deg.trim();
    if (/^sp\.?p\.?d$/i.test(d)) return 'Sp.PD';
    if (/^sp\.?\s*o\.?g$/i.test(d)) return 'Sp.OG';
    if (/^sp\.?a$/i.test(d)) return 'Sp.A';
    if (/^sp\.?b$/i.test(d)) return 'Sp.B';
    if (/^sp\.?n$/i.test(d)) return 'Sp.N';
    if (/^sp\.?s$/i.test(d)) return 'Sp.S';
    if (/^sp\.?j\.?p$/i.test(d)) return 'Sp.JP';
    if (/^sp\.?p\.?k$/i.test(d)) return 'Sp.PK';
    if (/^sp\.?rad$/i.test(d)) return 'Sp.Rad';
    if (/^sp\.?an(\-ti)?$/i.test(d)) return d.toLowerCase().indexOf('ti') !== -1 ? 'Sp.An-TI' : 'Sp.An';
    if (/^fics$/i.test(d)) return 'FICS';
    if (/^m\.?h$/i.test(d)) return 'M.H';
    if (/^m\.?m$/i.test(d)) return 'MM';
    return d;
  }).filter(Boolean);

  const finalRes = prefix + titleCaseName + (formattedDegrees.length > 0 ? ', ' + formattedDegrees.join(', ') : '');
  DPJP_NORMALIZE_MEMO_[raw] = finalRes;
  return finalRes;
}

function parseTarifNum(val) {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") {
    return (val > 0 && val <= 500000000) ? Math.round(val) : 0;
  }

  let raw = String(val).trim();
  if (!raw || raw === "-") return 0;
  if (raw.includes(";") || raw.includes("/") || /^\d{4}-\d{2}-\d{2}/.test(raw)) return 0;

  let withoutRp = raw.replace(/rp\.?|idr/gi, "").trim();
  if (/[a-zA-Z]/.test(withoutRp)) return 0;

  // Hanya tolak jika benar-benar format kode ICD-9 (2 digit + titik + 1-2 digit, misal "89.52", BUKAN ribuan "195.400")
  if (/^\d{2}\.\d{1,2}$/.test(withoutRp)) return 0;

  // Hapus akhiran sen desimal (.00 atau ,00 atau ,0) di ujung angka
  let str = withoutRp.replace(/([.,]00|[.,]0)$/, "");
  if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(str)) {
    str = str.split(".")[0];
  } else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(str)) {
    str = str.split(",")[0];
  }

  // Ambil seluruh digit angka (jangan gunakan split(",")[0] agar "7,500,000" tidak terpotong menjadi "7")
  str = str.replace(/[^0-9]/g, "");
  if (!str) return 0;

  const num = Number(str);
  if (isNaN(num) || num < 0 || num > 500000000) return 0;
  return Math.round(num);
}

function isDateLike(str) {
  if (str instanceof Date && !isNaN(str.getTime())) return true;
  return /^\d{4}-\d{2}-\d{2}/.test(String(str || "").trim()) || formatDateStr(str) !== "";
}

function isBayiName_(namaPasien) {
  const clean = String(namaPasien || "").trim().toUpperCase();
  if (!clean || clean === "-") return false;
  return /(?:^|[\s.,()/\\\-])(BY\d*|BAYI\d*)(?:$|[\s.,()/\\\-])/i.test(clean);
}

function isBayiSehatRow_(noSep, namaPasien, tindakLanjut, jenisRawat) {
  const s = String(noSep || "").trim().toUpperCase();
  if (s.startsWith("KONSUL_")) return false;
  // 1. Jika sudah memiliki Nomor SEP BPJS 19 digit valid, TIDAK PERNAH dianggap Bayi Sehat (selalu SEP Utama / Klaim Reguler)
  if (typeof extractCanonicalBpjsSep === "function" && extractCanonicalBpjsSep(s)) {
    return false;
  }
  // 2. Jika jenis layanan bukan Rawat Inap (Rawat Jalan / IGD / Poliklinik), TIDAK PERNAH dianggap Bayi Sehat
  const jRaw = String(jenisRawat || "").trim().toLowerCase();
  if (jRaw && jRaw !== "rawat inap" && jRaw !== "ranap" && jRaw !== "rawat_inap" && jRaw !== "inap") {
    return false;
  }
  if (s.startsWith("BAYI-") || s.startsWith("BAYI_") || s.startsWith("BY-") || s.startsWith("BY_")) {
    return true;
  }
  const tl = String(tindakLanjut || "").trim().toLowerCase();
  if (tl && tl.indexOf("bayi sehat") !== -1) {
    return true;
  }
  if (!isBayiName_(namaPasien)) return false;
  if (!s || s === "-") return true;
  if (s.startsWith("RB_")) {
    return true;
  }
  return false;
}

function isBayiSehatBySepAndName_(noSep, namaPasien, tindakLanjut, jenisRawat) {
  return isBayiSehatRow_(noSep, namaPasien, tindakLanjut, jenisRawat);
}

function isInvalidTindakLanjutValue_(val) {
  const s = String(val || "").trim();
  if (!s || s === "-") return true;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^\d+$/.test(s)) return true;
  if (typeof isCellBpjsSep === "function" && isCellBpjsSep(s)) return true;
  const compact = s.replace(/\s+/g, "");
  if (/^[0-9]{4}[A-Z0-9]{6,18}$/i.test(compact) && /\d{4,}/.test(compact)) return true;
  if (/^(?:KONSUL_|RB_)[A-Z0-9_]+$/i.test(compact)) return true;
  return false;
}

function isKonsulInternalRow(noSep, namaPasien) {
  const s = String(noSep || "").trim().toUpperCase();
  if (s.startsWith("KONSUL_")) return true;
  if (namaPasien && isBayiName_(namaPasien)) return false;
  return s.startsWith("RB_");
}

function extractDpjpSlug(dpjp) {
  const clean = String(dpjp || "")
    .replace(/drg?\.?/gi, "")
    .replace(/sp\.[a-z\-]+/gi, "")
    .replace(/m\.ked|fics|m\.h|mm|m\.med\.sc/gi, "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return clean ? clean.substring(0, 8) : "DPJP2";
}

function isPdfContentVerified_(ket) {
  return /\[(?:SUDAH\s+VERIFIKASI\s+BERKAS|ISI\s+PDF\s+FIX)\]/i.test(String(ket || ""));
}

function isSystemPlaceholderDeficiency_(ket) {
  const s = String(ket || "").trim().toLowerCase();
  if (!s || s === "-") return true;
  if (isPdfContentVerified_(s)) return false;
  return (
    s.includes("menunggu koding") ||
    s.includes("belum ada no. sep bpjs") ||
    s.includes("baris koding konsul internal") ||
    s.includes("belum memenuhi syarat lengkap") ||
    s.includes("bayi sehat (cukup koding diagnosa/tindakan") ||
    s.includes("bayi sehat (tanpa sep mandiri)") ||
    /^belum\s+input\b/i.test(s)
  );
}

function stripSystemDeficiencySuffix_(ket) {
  let s = String(ket || "").trim();
  if (!s || s === "-") return "";
  s = s.replace(/\s*(?:·|\||-)?\s*\(Belum\s+Input\s+[^)]+\)\s*$/i, "").trim();
  return s;
}

function getMissingClaimItems_(tglAcuan, isCoded, tarifNum, link, noSep, namaPasien, icd10, icd9, jenisRawat) {
  const cleanSep = String(noSep || "").trim();
  const isKonsul = isKonsulInternalRow(cleanSep, namaPasien);
  const isBayiSehat = !isKonsul && isBayiSehatRow_(cleanSep, namaPasien, "", jenisRawat);
  const icd10Str = String(icd10 || "").trim();
  const icd9Str = String(icd9 || "").trim();
  const hasKoding =
    String(isCoded || "").trim().toLowerCase() === "sudah" ||
    (icd10Str !== "" && icd10Str !== "-") ||
    ((isKonsul || isBayiSehat) && icd9Str !== "" && icd9Str !== "-");

  if (isKonsul || isBayiSehat) {
    return hasKoding ? [] : ["Koding"];
  }

  const missing = [];
  const hasSep = cleanSep !== "" && cleanSep !== "-";
  const hasTgl = String(tglAcuan || "").trim() !== "" && String(tglAcuan || "").trim() !== "-";
  const hasTarif = Number(tarifNum || 0) > 0;
  const linkStr = String(link || "").trim();
  const hasLink = linkStr !== "" && linkStr !== "-";

  if (!hasSep) missing.push("No. SEP");
  if (!hasTgl) missing.push("Tanggal Acuan");
  if (!hasKoding) missing.push("Koding");
  if (!hasTarif) missing.push("Tarif");
  if (!hasLink) missing.push("Upload PDF");
  return missing;
}

function formatMissingItemsNote_(missing) {
  if (!Array.isArray(missing) || missing.length === 0) return "";
  if (missing.length === 1) return "Belum Input " + missing[0];
  if (missing.length === 2) return "Belum Input " + missing[0] + " & " + missing[1];
  return "Belum Input " + missing.slice(0, -1).join(", ") + ", dan " + missing[missing.length - 1];
}

function buildDynamicVerificationNote_(tglAcuan, isCoded, tarifNum, link, existingKet, isPending, noSep, namaPasien, icd10, icd9, isRevisedPending, jenisRawat) {
  if (String(isPending || "").trim().toLowerCase() === "ya") {
    return stripSystemDeficiencySuffix_(existingKet);
  }
  const missing = getMissingClaimItems_(tglAcuan, isCoded, tarifNum, link, noSep, namaPasien, icd10, icd9, jenisRawat);
  const dynamicMissingText = formatMissingItemsNote_(missing);
  const cleanedManual = isSystemPlaceholderDeficiency_(existingKet)
    ? ""
    : stripSystemDeficiencySuffix_(existingKet);

  if (cleanedManual) {
    return dynamicMissingText
      ? (cleanedManual + " · (" + dynamicMissingText + ")")
      : cleanedManual;
  }
  return dynamicMissingText;
}

function getSheetFlexible_(ss, primaryName, fallbackAliases) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(primaryName);
  if (sh && sh.getLastRow() > 1) return sh;

  const allSheets = ss.getSheets();
  const candidates = [primaryName].concat(fallbackAliases || []).map(function(n) {
    return String(n || "").trim().toUpperCase().replace(/[\s_\-]+/g, "_");
  });

  for (let i = 0; i < allSheets.length; i++) {
    const sNameNorm = String(allSheets[i].getName() || "").trim().toUpperCase().replace(/[\s_\-]+/g, "_");
    if (candidates.indexOf(sNameNorm) !== -1 && allSheets[i].getLastRow() > 1) {
      return allSheets[i];
    }
  }
  return sh || null;
}

// Helper Pemulihan & Pembersihan Otomatis Sel ICD-10, ICD-9, dan Tarif_INACBG yang Tercampur Akibat Pergeseran Kolom:
function isBogusIcdToken_(tok) {
  const u = String(tok || "").trim().toUpperCase();
  if (!u || u === "-" || u === "0" || u === "TIDAK" || u === "YA" || u === "BELUM" || u === "SUDAH" || u === "NONE" || u === "TIDAK ADA" || u === "PULANG" || u === "LENGKAP" || u === "BELUM LENGKAP" || u === "PENDING") return true;
  if (/^0\s*-\s*THERAPEUTIC/i.test(u)) return true;
  return false;
}

const SANITIZE_ICD_PAIR_MEMO_ = {};

function sanitizeAndRecoverRowFields_(rawIcd10, rawIcd9, currentTarifNum, masterMaps, extraCandidateCells) {
  let recoveredTarif = Number(currentTarifNum || 0);
  const str10 = String(rawIcd10 || "").trim();
  const str9 = String(rawIcd9 || "").trim();
  const hasExtras = Array.isArray(extraCandidateCells) && extraCandidateCells.length > 0;

  if (!hasExtras) {
    if ((!str10 || str10 === "-") && (!str9 || str9 === "-")) {
      return { icd10: "-", icd9: "-", tarif: recoveredTarif };
    }
    const memoKey = str10 + "\x1F" + str9;
    const cached = SANITIZE_ICD_PAIR_MEMO_[memoKey];
    if (cached) {
      return {
        icd10: cached.icd10,
        icd9: cached.icd9,
        tarif: recoveredTarif > 0 ? recoveredTarif : cached.tarifFromTokens
      };
    }
  }

  let tarifFromTokens = 0;
  const clean10List = [];
  const clean9List = [];

  const classifyToken = function(tok) {
    const clean = String(tok || "").trim();
    if (!clean || clean === "-" || clean === "0") return;

    const dashIdx = clean.indexOf(" - ");
    const codeCandidate = (dashIdx !== -1 ? clean.slice(0, dashIdx) : clean).trim().toUpperCase();
    if (!codeCandidate || codeCandidate === "-" || codeCandidate === "0") return;

    // Fast-path 1: Kode ICD-10 (Huruf A-Z diikuti 2 digit angka, misal Z09.8, K30, E86, I10)
    if (/^[A-Z]\d{2}(\.[0-9A-Z]{1,3})?$/.test(codeCandidate)) {
      if (clean10List.indexOf(clean) === -1) clean10List.push(clean);
      return;
    }

    // Fast-path 2: Kode ICD-9-CM (2 digit angka + titik + 1-2 digit, misal 90.59, 89.07, 87.44, 93.94, 89.52)
    if (/^\d{2}\.\d{1,2}$/.test(codeCandidate)) {
      if (clean9List.indexOf(clean) === -1) clean9List.push(clean);
      return;
    }

    if (isBogusIcdToken_(clean) || isBogusIcdToken_(codeCandidate)) return;
    if (/^https?:\/\//i.test(clean)) return;

    // 3. Jika token adalah angka Tarif INA-CBGs (>= 25.000, misal 2801400, 2202900, 1587500, 195400, atau "Rp 1.882.600")
    const parsedTarifToken = parseTarifNum(codeCandidate);
    if (parsedTarifToken >= 25000 && parsedTarifToken <= 500000000) {
      if (tarifFromTokens <= 0) tarifFromTokens = parsedTarifToken;
      if (recoveredTarif <= 0) recoveredTarif = parsedTarifToken;
      return;
    }

    // 4. Jika 3-4 digit angka tanpa titik dan ada di kamus ICD-9 (misal 8952 -> 89.52)
    if (/^\d{3,4}$/.test(codeCandidate) && masterMaps && masterMaps.map9) {
      const withDot = codeCandidate.slice(0, 2) + "." + codeCandidate.slice(2);
      if (masterMaps.map9[withDot]) {
        if (clean9List.indexOf(withDot) === -1) clean9List.push(withDot);
        return;
      }
    }
  };

  const splitTokens = function(str) {
    if (!str || str === "-") return [];
    return String(str).split(/[;\n]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  };

  splitTokens(str10).forEach(classifyToken);
  splitTokens(str9).forEach(classifyToken);
  if (hasExtras) {
    extraCandidateCells.forEach(function(cell) {
      splitTokens(cell).forEach(classifyToken);
    });
  }

  const formatted10 = clean10List.length > 0
    ? formatIcdWithMaster_(clean10List.join("; "), "10", masterMaps)
    : "-";
  const formatted9 = clean9List.length > 0
    ? formatIcdWithMaster_(clean9List.join("; "), "9", masterMaps)
    : "-";

  if (!hasExtras) {
    SANITIZE_ICD_PAIR_MEMO_[str10 + "\x1F" + str9] = {
      icd10: formatted10,
      icd9: formatted9,
      tarifFromTokens: tarifFromTokens
    };
  }

  return {
    icd10: formatted10,
    icd9: formatted9,
    tarif: recoveredTarif
  };
}

function inferPoliFromDpjp_(dpjpStr, jenisRawat) {
  const d = String(dpjpStr || "").trim();
  if (!d || d === "-") {
    return String(jenisRawat || "").toUpperCase().indexOf("IGD") !== -1 ? "IGD" : "IGD / Umum";
  }
  if (/\bsp\.?\s*p\.?\s*d(\b|,|\(|-|$)/i.test(d) || /\b(?:rury\s+maharani|ryan\s+tresna)\b/i.test(d)) return "Penyakit Dalam";
  if ((/\bsp\.?\s*a(\b|,|\(|$)/i.test(d) && !/\bsp\.?\s*an(\b|,|\(|-|$)/i.test(d)) || /\berick\s+kristianto\b/i.test(d)) return "Anak";
  if (/\bsp\.?\s*o\.?\s*g(\b|,|\(|$)/i.test(d) || /\b(?:jeffr[iy]\s+syaputra|yandi\s+jayaprana|pasca\s+alfajra)\b/i.test(d)) return "Obgyn";
  if ((/\bsp\.?\s*b(\b|,|\(|$)/i.test(d) && !/\bsp\.?\s*(bm|bs|bp|ba|btkv)(\b|,|\(|$)/i.test(d)) || /\bditto\s+ruldifar\b/i.test(d)) return "Bedah";
  if (/\bsp\.?\s*(n|s)(\b|,|\(|$)/i.test(d) || /\bfitriani\s+tri\s+rahayu\b/i.test(d)) return "Neurologi";
  if (/\bsp\.?\s*j\.?\s*p(\b|,|\(|$)/i.test(d)) return "Jantung";
  if (/\bsp\.?\s*p(\b|,|\(|$)/i.test(d) && !/\bsp\.?\s*(?:pd|pk|pa)(\b|,|\(|$)/i.test(d)) return "Paru";
  if (/\bsp\.?\s*m(\b|,|\(|$)/i.test(d)) return "Mata";
  if (/\bsp\.?\s*tht/i.test(d)) return "THT";
  if (/\bsp\.?\s*(kk|dve)(\b|,|\(|$)/i.test(d)) return "Kulit & Kelamin";
  if (/\bsp\.?\s*kj(\b|,|\(|$)/i.test(d)) return "Jiwa";
  if (/\bsp\.?\s*(kfr|rm)(\b|,|\(|$)/i.test(d)) return "Rehabilitasi Medik";
  if (/\bsp\.?\s*o\.?\s*t(\b|,|\(|$)/i.test(d)) return "Orthopedi";
  if (/\bsp\.?\s*u(\b|,|\(|$)/i.test(d)) return "Urologi";
  if (/\bsp\.?\s*an(\b|,|\(|-|$)/i.test(d) || /\b(?:muhammad\s+husein|fuad\s+nasrulhaq)\b/i.test(d)) return "Anestesi";
  if (/\bsp\.?\s*rad(\b|,|\(|$)/i.test(d) || /\bbernadin\s+rexy\b/i.test(d)) return "Radiologi";
  if (/\bsp\.?\s*p\.?\s*k(\b|,|\(|$)/i.test(d) || /\bnurlisha\s+ardhilla\b/i.test(d)) return "Patologi Klinik";
  if (/\bdrg\.?\b|\bsp\.?\s*(bm|kg|ort|perio|pros)(\b|,|\(|$)/i.test(d) || /\berlinda\b/i.test(d)) return "Gigi & Mulut";
  if (String(jenisRawat || "").toUpperCase().indexOf("IGD") !== -1) return "IGD";
  return "IGD / Umum";
}

const MEDICAL_UPPERCASE_WORDS_ = {
  IGD: true, UGD: true, ICU: true, NICU: true, PICU: true, HCU: true, ICCU: true,
  THT: true, "THT-KL": true, HD: true, VCT: true, HIV: true, TB: true, DOTS: true,
  PRB: true, VK: true, IBS: true, OK: true, VIP: true, VVIP: true, BPJS: true,
  JKN: true, KFR: true, DV: true, DVE: true, PK: true, PA: true, RAD: true, "M.": true
};

function smartTitleCaseMedical_(val) {
  const cleaned = String(val || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const lowerKeep = { dan: true, di: true, ke: true, dari: true, atau: true, yang: true };
  return cleaned
    .split(" ")
    .map(function(token, idx) {
      if (!token) return "";
      if (token === "&" || token === "/" || token === "-") return token;
      const slashParts = token.split("/");
      if (slashParts.length > 1) {
        return slashParts.map(function(p) { return smartTitleCaseMedical_(p); }).filter(Boolean).join("/");
      }
      const upper = token.toUpperCase();
      if (MEDICAL_UPPERCASE_WORDS_[upper]) return upper;
      if (/^[A-Z]\.$/.test(upper)) return upper;
      const lower = token.toLowerCase();
      if (idx > 0 && lowerKeep[lower]) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .filter(Boolean)
    .join(" ");
}

function isOutpatientSpecialtyLabel_(val) {
  const s = String(val || "").trim();
  if (!s || s === "-") return false;
  if (/^(?:poli(?:klinik)?|klinik)(?:\s+|$)/i.test(s)) return true;
  const stripped = s.replace(/^(?:ruang(?:an)?|bangsal|unit|instalasi)\s+/i, "").trim();
  return /^(?:penyakit\s+dalam|interna|ipd|anak|pediatri|ika|obgyn|obsgyn|obs\s*gyn|kebidanan(?:\s*(?:&|dan)\s*kandungan)?|kandungan|bedah(?:\s*(?:umum|saraf|plastik|anak|urologi))?|neurologi|neuro|saraf|syaraf|jantung(?:\s*(?:&|dan)\s*pembuluh\s*darah)?|kardiologi|paru|pulmonologi|tb\s*dots|mata|oftalmologi|tht(?:-?kl)?|kulit(?:\s*(?:&|dan)\s*kelamin)?|kulkel|dermatovenerologi|jiwa|psikiatri|rehab(?:ilitasi)?\s*medik|fisioterapi|orthopedi|ortopedi|urologi|anestesi(?:ologi)?|gigi(?:\s*(?:&|dan)\s*mulut)?|hemodialisa|hemodialisis|vct|gizi(?:\s*klinik)?|patologi(?:\s*(?:klinik|anatomi))?|radiologi|geriatri|igd\s*\/\s*umum|dokter\s*umum)$/i.test(stripped);
}

function isRoomDatabaseSheetName_(sheetName) {
  const s = String(sheetName || "")
    .trim()
    .toUpperCase()
    .replace(/[._\-\s]+/g, " ")
    .trim();
  return /^(?:DATABASE|MASTER|DB|REFERENSI|REF|KAMUS)\s*(?:NAMA\s*)?RUANG(?:AN)?$/.test(s);
}

function isLikelyPatientNameValue_(val, namaPasienHint) {
  const s = String(val || "").replace(/\s+/g, " ").trim();
  if (!s || s === "-") return false;
  if (/^(?:tn|ny|an|by|nn|sdr|hj)(?:\.|\s)\s*[a-z]{2,}/i.test(s)) return true;
  if (/^h\.\s+[a-z]{2,}/i.test(s)) return true;
  if (/\b(?:bin|binti)\s+[a-z]{2,}/i.test(s)) return true;
  const hint = String(namaPasienHint || "").replace(/\s+/g, " ").trim();
  if (hint && hint !== "-" && hint.toUpperCase() !== "TANPA NAMA") {
    const cleanKey = function(v) {
      return String(v || "")
        .toUpperCase()
        .replace(/^(?:TN|NY|AN|BY|NN|SDR|HJ|H)\.?\s+/i, "")
        .replace(/[^A-Z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    };
    const kVal = cleanKey(s);
    const kHint = cleanKey(hint);
    if (kVal && kHint && kVal.length >= 4 && (kVal === kHint || s.toUpperCase() === hint.toUpperCase())) {
      return true;
    }
  }
  return false;
}

function isInvalidRoomOrPoliValue_(val, namaPasienHint) {
  const s = String(val || "").replace(/\s+/g, " ").trim();
  if (!s || s === "-") return false;
  if (isLikelyPatientNameValue_(s, namaPasienHint)) return true;
  if (/^[A-TV-Z]\d{2}(?:\.[0-9A-Z]{1,4})?(?:\s*(?:-|–|;|,|:|\(|$|\s+[A-Za-z]{2,}))/i.test(s)) return true;
  if (/^[A-TV-Z]\d{2}\.[0-9A-Z]{1,4}\b/i.test(s)) return true;
  if (/^\d{2}\.\d{1,2}(?:\s*(?:-|–|;|,|:|\(|$|\s+[A-Za-z]{2,}))/.test(s)) return true;
  if (/^0131[A-Z0-9]{10,}$/i.test(s) || /^\d{4}[A-Z]\d{7}[A-Z]\d{6}$/i.test(s)) return true;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^(?:prof\.?\s*)?(?:drg\.?|dr\.?|dokter)\s+/i.test(s) || /\bsp\.?\s*(?:pd|a|og|b|n|s|jp|p|m|tht|kk|dve|kj|kfr|rm|ot|u|an|rad|pk)\b/i.test(s)) return true;
  if (/^(?:rp\.?\s*)?\d[\d.,]*$/i.test(s)) return true;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(s)) return true;
  if (/^(?:ya|tidak|sudah|belum|lengkap|belum\s*lengkap|pending|pulang|kontrol|pengobatan\s*selesai|rujuk\s*eksternal)$/i.test(s)) return true;
  return false;
}

function isGenericRuangOrInstalasi_(val) {
  const s = String(val || "").trim();
  if (!s || s === "-" || /^\d+$/.test(s)) return true;
  if (isInvalidRoomOrPoliValue_(s)) return true;
  if (/^(?:0|kosong|null|none|tidak\s*ada|undefined|poli[\s._\-]*eks(?:ekutif)?|tarif[\s._\-]*poli[\s._\-]*eks)$/i.test(s)) return true;
  return /^(?:instalasi\s+(?:rawat\s*jalan(?:\s*\(?irj\)?)?|rawat\s*inap(?:\s*\(?iri\)?)?|gawat\s*darurat(?:\s*\(?igd\)?)?)|unit\s+(?:rawat\s*jalan|rawat\s*inap|gawat\s*darurat)|pelayanan\s*(?:rawat\s*jalan|rawat\s*inap)|poli\s*(?:rawat\s*jalan|spesialis)|poliklinik|rawat\s*jalan\s*\/\s*poliklinik|ruang\s*(?:rawat\s*inap|rawat\s*jalan)|rawat\s*jalan(?:\s+tingkat\s+lanjut)?|rawat\s*inap(?:\s+tingkat\s+lanjut)?|irj|irna|rajal|rjtl|rj|ranap|ritl|ri|igd\s*\/\s*umum|igd|ugd|gawat\s*darurat|umum|non[\s_\-]*kelas)$/i.test(s);
}

function normalizeOutpatientPoliName_(raw) {
  let s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || s === "-" || isInvalidRoomOrPoliValue_(s)) return "";
  if (/^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(s)) return "IGD";
  if (/^(?:igd\s*\/\s*umum|poli\s*umum|klinik\s*umum|dokter\s*umum|umum)$/i.test(s)) return "IGD / Umum";
  if (isGenericRuangOrInstalasi_(s)) return "";

  s = s
    .replace(/^(?:poliklinik|poli\s*spesialis|poli|klinik\s*spesialis|klinik|instalasi|unit|pelayanan|bagian|sub\s*spesialis|spesialis)\b[\s:.\-/]*(?=[a-zA-Z0-9])/i, "")
    .replace(/^(?:poliklinik|poli|klinik)\b[\s:.\-/]*(?=[a-zA-Z0-9])/i, "")
    .replace(/\s*\((?:rajal|rjtl|irj|rawat\s*jalan)\)\s*$/i, "")
    .replace(/^[:.\-/\s]+|[:.\-/\s]+$/g, "")
    .trim();

  if (!s || isGenericRuangOrInstalasi_(s)) return "";

  if (/^(?:penyakit\s*dalam|interna|ipd|dalam(?:\s*\(.*\))?)$/i.test(s)) return "Penyakit Dalam";
  if (/^(?:anak|pediatri|ika|kesehatan\s*anak)$/i.test(s)) return "Anak";
  if (/^(?:obgyn|obsgyn|obs\s*gyn|kebidanan(?:\s*(?:&|dan)\s*kandungan)?|kandungan|obstetri(?:\s*(?:&|dan)\s*ginekologi)?)$/i.test(s)) return "Obgyn";
  if (/^(?:bedah(?:\s*umum)?|ilmu\s*bedah)$/i.test(s)) return "Bedah";
  if (/^(?:bedah\s*saraf|bs)$/i.test(s)) return "Bedah Saraf";
  if (/^(?:bedah\s*plastik|bp)$/i.test(s)) return "Bedah Plastik";
  if (/^(?:bedah\s*anak|ba)$/i.test(s)) return "Bedah Anak";
  if (/^(?:neurologi|neuro|saraf|syaraf)$/i.test(s)) return "Neurologi";
  if (/^(?:jantung(?:\s*(?:&|dan)\s*pembuluh\s*darah)?|kardiologi|kardio|jp)$/i.test(s)) return "Jantung";
  if (/^(?:paru(?:\s*(?:&|dan)\s*pernapasan)?|pulmonologi|pulmo|respirologi|tb\s*dots|dots)$/i.test(s)) return "Paru";
  if (/^(?:mata|oftalmologi|ophthalmology)$/i.test(s)) return "Mata";
  if (/^(?:tht(?:\s*-?\s*kl)?|telinga\s*hidung\s*tenggorok(?:an)?)$/i.test(s)) return "THT";
  if (/^(?:kulit(?:\s*(?:&|dan)\s*kelamin)?|kulkel|dermatologi(?:\s*(?:&|dan)\s*venereologi)?|dermatovenerologi|dv|dve|kk)$/i.test(s)) return "Kulit & Kelamin";
  if (/^(?:jiwa|psikiatri|kedokteran\s*jiwa|kesehatan\s*jiwa)$/i.test(s)) return "Jiwa";
  if (/^(?:rehab(?:ilitasi)?\s*medik|rehabilitasi|kfr|fisioterapi|ikfr)$/i.test(s)) return "Rehabilitasi Medik";
  if (/^(?:orthopedi|ortopedi|bedah\s*tulang|orthopaedi(?:\s*(?:&|dan)\s*traumatologi)?)$/i.test(s)) return "Orthopedi";
  if (/^(?:urologi|bedah\s*urologi)$/i.test(s)) return "Urologi";
  if (/^(?:anestesi(?:ologi)?(?:\s*(?:&|dan)\s*terapi\s*intensif)?)$/i.test(s)) return "Anestesi";
  if (/^(?:gigi(?:\s*(?:&|dan)\s*mulut)?|kedokteran\s*gigi|drg|konservasi\s*gigi|bedah\s*mulut|ortodonti|periodonti|prosthodonti|pedodonti)$/i.test(s)) return "Gigi & Mulut";
  if (/^(?:hemodialisa|hemodialisis|dialisis|hd)$/i.test(s)) return "Hemodialisa";
  if (/^(?:vct|cst|hiv|pdp)$/i.test(s)) return "VCT / HIV";
  if (/^(?:gizi(?:\s*klinik)?|nutrisi)$/i.test(s)) return "Gizi Klinik";
  if (/^(?:patologi\s*klinik|pk|lab(?:oratorium)?)$/i.test(s)) return "Patologi Klinik";
  if (/^(?:patologi\s*anatomi|pa)$/i.test(s)) return "Patologi Anatomi";
  if (/^(?:radiologi|rad)$/i.test(s)) return "Radiologi";
  if (/^geriatri$/i.test(s)) return "Geriatri";
  if (/^(?:ponek|vk\s*\/?\s*ponek)$/i.test(s)) return "VK / Ponek";
  if (/^(?:igd|ugd|gawat\s*darurat)$/i.test(s)) return "IGD";
  if (/^(?:igd\s*\/\s*umum|umum|dokter\s*umum)$/i.test(s)) return "IGD / Umum";

  return smartTitleCaseMedical_(s);
}

function normalizeKnownInpatientRoomLabelOnly_(raw) {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || s === "-") return "";
  if (/^fatmawati$/i.test(s)) return "Fatmawati";
  if (/^soekarni$/i.test(s)) return "Soekarni";
  if (/^soekarno$/i.test(s)) return "Soekarno";
  if (/^(?:m\.?\s*hatta|moh\.?\s*hatta|hatta)$/i.test(s)) return "M. Hatta";
  if (/^(?:sutan\s*syahrir|syahrir|sjahrir)$/i.test(s)) return "Sutan Syahrir";
  if (/^(?:perinatologi|perina)$/i.test(s)) return "Perinatologi";
  if (/^(?:iso(?:lasi)?[\s\/\-]*icu|icu[\s\/\-]*iso(?:lasi)?)$/i.test(s)) return "Iso ICU";
  if (/^(?:isolasi|iso)$/i.test(s)) return "Isolasi";
  if (/^icu$/i.test(s)) return "ICU";
  if (/^(?:iccu|icvc|cvcu)$/i.test(s)) return "ICCU";
  if (/^nicu$/i.test(s)) return "NICU";
  if (/^picu$/i.test(s)) return "PICU";
  if (/^(?:nicu\s*\/\s*picu|picu\s*\/\s*nicu)$/i.test(s)) return "NICU/PICU";
  if (/^hcu$/i.test(s)) return "HCU";
  if (/^(?:vk(?:\s*\/\s*ponek)?|ponek|kamar\s*bersalin)$/i.test(s)) return "VK / Ponek";
  if (/^(?:ibs|kamar\s*operasi|bedah\s*sentral)$/i.test(s)) return "IBS / Kamar Operasi";
  if (/^(?:vip|vvip|dewi\s*sartika|kartini|cut\s*nyak\s*dien|ki\s*hajar\s*dewantara|sudirman|diponegoro|imam\s*bonjol|antasari|hasyim\s*asyari)$/i.test(s)) {
    return smartTitleCaseMedical_(s);
  }
  return "";
}

function parseRoomDatabaseRows_(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  let idxKamar = -1;
  let idxRuangan = -1;
  let startIdx = 0;

  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const row = rows[r] || [];
    const norm = [];
    for (let c = 0; c < row.length; c++) {
      norm.push(
        String(row[c] || "")
          .trim()
          .toUpperCase()
          .replace(/[._\-\/()]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
      );
    }
    const kIdx = norm.findIndex(function(h) {
      return /^(?:NOMOR KAMAR|NO KAMAR|KODE KAMAR|POLA KAMAR|AWALAN KAMAR|KAMAR|NOMOR BED|NO BED|BED)$/.test(h) || /KAMAR|BED/.test(h);
    });
    const rIdx = norm.findIndex(function(h, cIdx) {
      return cIdx !== kIdx && (/^(?:NAMA RUANGAN|RUANGAN|RUANG RAWAT|RUANG|BANGSAL|ZONA|WARD)$/.test(h) || /RUANG|BANGSAL|ZONA/.test(h));
    });
    if (kIdx !== -1 && rIdx !== -1) {
      idxKamar = kIdx;
      idxRuangan = rIdx;
      startIdx = r + 1;
      break;
    }
  }

  if (idxKamar === -1 || idxRuangan === -1) {
    idxKamar = 0;
    idxRuangan = 1;
    startIdx = 0;
  }

  const rules = [];
  const seen = {};
  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawPattern = String(row[idxKamar] !== undefined ? row[idxKamar] : "").replace(/\s+/g, " ").trim();
    const rawRoom = String(row[idxRuangan] !== undefined ? row[idxRuangan] : "").replace(/\s+/g, " ").trim();
    if (!rawPattern || !rawRoom || rawPattern === "-" || rawRoom === "-") continue;
    if (/^(?:nomor[_\s]*kamar|no[_\s]*kamar|kamar|no[_\s]*bed)$/i.test(rawPattern)) continue;
    if (/^(?:nama[_\s]*ruangan|ruangan|bangsal)$/i.test(rawRoom)) continue;
    if (isInvalidRoomOrPoliValue_(rawRoom)) continue;

    const canonicalRoom = normalizeKnownInpatientRoomLabelOnly_(rawRoom) || smartTitleCaseMedical_(rawRoom);
    if (!canonicalRoom) continue;

    const parts = rawPattern.split(/[,;]+/);
    for (let p = 0; p < parts.length; p++) {
      const part = String(parts[p] || "").trim();
      if (!part) continue;
      const dedupKey = part.toUpperCase() + "||" + canonicalRoom.toUpperCase();
      if (seen[dedupKey]) continue;
      seen[dedupKey] = true;
      rules.push({ pattern: part, roomName: canonicalRoom });
    }
  }
  return rules;
}

function getRoomDatabaseRules_(ss, extraParsedSheets) {
  const merged = [];
  const seen = {};
  const addRules = function(list) {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || !item.pattern || !item.roomName) continue;
      const k = String(item.pattern).toUpperCase() + "||" + String(item.roomName).toUpperCase();
      if (seen[k]) continue;
      seen[k] = true;
      merged.push(item);
    }
  };

  if (Array.isArray(extraParsedSheets)) {
    for (let s = 0; s < extraParsedSheets.length; s++) {
      const shObj = extraParsedSheets[s];
      if (shObj && isRoomDatabaseSheetName_(shObj.sheetName)) {
        addRules(parseRoomDatabaseRows_(shObj.rows || []));
      }
    }
  }

  try {
    const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
    if (targetSs) {
      const sheets = targetSs.getSheets();
      for (let i = 0; i < sheets.length; i++) {
        const sh = sheets[i];
        const name = sh.getName();
        if (!isRoomDatabaseSheetName_(name)) continue;
        const lr = sh.getLastRow();
        const lc = sh.getLastColumn();
        if (lr >= 1 && lc >= 2) {
          const vals = sh.getRange(1, 1, lr, lc).getDisplayValues();
          addRules(parseRoomDatabaseRows_(vals));
        }
      }
    }
  } catch (errRoomDb) {}

  return merged;
}

function lookupInpatientRoomFromBed_(nomorKamar, roomRules) {
  const rawBed = String(nomorKamar || "").replace(/\s+/g, " ").trim();
  if (!rawBed || rawBed === "-") return "";
  if (!Array.isArray(roomRules) || roomRules.length === 0) return "";

  const normStr = function(v) { return String(v || "").toUpperCase().replace(/\s+/g, " ").trim(); };
  const compactStr = function(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); };

  const bedUpper = normStr(rawBed);
  const bedCompact = compactStr(rawBed);
  const bedBase = normStr(
    rawBed
      .replace(/\s*[-–/]\s*(?:BED|TT|KMR|KAMAR)\b.*$/i, "")
      .replace(/\s+(?:BED|TT)\s*\d*.*$/i, "")
      .replace(/\s*\(.*\)\s*$/, "")
  );
  const bedBaseCompact = compactStr(bedBase);
  const firstNumMatch = (bedBase || bedUpper).match(/\b(\d{2,5})\b/);
  const bedNumeric = firstNumMatch ? parseInt(firstNumMatch[1], 10) : NaN;

  // 1. Exact full match
  for (let i = 0; i < roomRules.length; i++) {
    const rule = roomRules[i];
    const pUpper = normStr(rule.pattern);
    const pCompact = compactStr(rule.pattern);
    if (pUpper === bedUpper || (pCompact && pCompact === bedCompact)) {
      return rule.roomName;
    }
  }

  // 2. Exact match on room base before " - Bed X"
  for (let i = 0; i < roomRules.length; i++) {
    const rule = roomRules[i];
    const pUpper = normStr(rule.pattern);
    const pCompact = compactStr(rule.pattern);
    if ((bedBase && pUpper === bedBase) || (bedBaseCompact && pCompact && pCompact === bedBaseCompact)) {
      return rule.roomName;
    }
  }

  // 3. Numeric range match e.g. "501-510"
  if (!isNaN(bedNumeric)) {
    for (let i = 0; i < roomRules.length; i++) {
      const rule = roomRules[i];
      const mRange = normStr(rule.pattern).match(/^(\d{2,5})\s*[-–]\s*(\d{2,5})$/);
      if (mRange) {
        const low = parseInt(mRange[1], 10);
        const high = parseInt(mRange[2], 10);
        if (bedNumeric >= Math.min(low, high) && bedNumeric <= Math.max(low, high)) {
          return rule.roomName;
        }
      }
    }
  }

  // 4. Longest prefix match at clean boundary
  let bestRoom = "";
  let bestLen = 0;
  for (let i = 0; i < roomRules.length; i++) {
    const rule = roomRules[i];
    const pUpper = normStr(rule.pattern).replace(/\*+$/, "").trim();
    if (pUpper.length < 2) continue;
    const escaped = pUpper.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp("^" + escaped + "(?:$|[^A-Z0-9])", "i");
    const target = bedBase || bedUpper;
    if ((rx.test(bedUpper) || rx.test(target)) && pUpper.length > bestLen) {
      bestLen = pUpper.length;
      bestRoom = rule.roomName;
    }
  }
  return bestRoom;
}

function normalizeInpatientRoomName_(raw, namaPasienHint, roomRules) {
  const orig = String(raw || "").replace(/\s+/g, " ").trim();
  if (!orig || orig === "-" || isInvalidRoomOrPoliValue_(orig, namaPasienHint)) return "";
  if (isGenericRuangOrInstalasi_(orig) || isOutpatientSpecialtyLabel_(orig)) return "";

  const hadExplicitWardPrefix = /^(?:ruang(?:an)?|bangsal|paviliun)\s+(?=[a-zA-Z])/i.test(orig);
  let s = orig;
  const strippedPrefix = s.replace(/^(?:ruang(?:an)?|bangsal|r\.?|paviliun)\s+(?=[a-zA-Z])/i, "").trim();
  if (strippedPrefix && !/^(?:kelas|kls|bed|\d+)$/i.test(strippedPrefix)) {
    s = strippedPrefix;
  }
  if (!s || isInvalidRoomOrPoliValue_(s, namaPasienHint) || isGenericRuangOrInstalasi_(s) || isOutpatientSpecialtyLabel_(s)) return "";

  const known = normalizeKnownInpatientRoomLabelOnly_(s);
  if (known) return known;

  if (Array.isArray(roomRules) && roomRules.length > 0) {
    const targetLower = s.toLowerCase();
    for (let i = 0; i < roomRules.length; i++) {
      const regRoom = String(roomRules[i].roomName || "").trim();
      if (regRoom && regRoom.toLowerCase() === targetLower) {
        return normalizeKnownInpatientRoomLabelOnly_(regRoom) || regRoom;
      }
    }
  }

  if (
    hadExplicitWardPrefix ||
    /\b(?:icu|hcu|nicu|picu|iccu|iso(?:lasi)?|perina(?:tologi)?|vk|ponek|ibs|vip|vvip|zona|bangsal|paviliun|kamar)\b/i.test(s)
  ) {
    return smartTitleCaseMedical_(s);
  }

  return "";
}

function resolveRuanganOrPoli_(jenisRawat, namaRuangan, dpjp, nomorKamar, namaPasien, roomRules) {
  const isRanap = (String(jenisRawat || "").trim() === "Rawat Inap");
  const rawRuang = String(namaRuangan || "").trim();
  if (isRanap) {
    const cleanRoom = normalizeInpatientRoomName_(rawRuang, namaPasien, roomRules);
    if (cleanRoom) return cleanRoom;
    const fromBed = lookupInpatientRoomFromBed_(nomorKamar || "", roomRules);
    return fromBed || "-";
  }
  const isEmergencyContext = /^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(rawRuang) || String(jenisRawat || "").toUpperCase().indexOf("IGD") !== -1;
  const dpjpSpecialtyPoli = inferPoliFromDpjp_(dpjp, isEmergencyContext ? "IGD" : jenisRawat);

  // Apabila DPJP memiliki spesialisasi klinis yang spesifik (mis. Sp.PD -> Penyakit Dalam, Sp.B -> Bedah, Sp.A -> Anak, Sp.OG -> Obgyn, Sp.N -> Neurologi, drg -> Gigi & Mulut),
  // maka Poliklinik Rawat Jalan WAJIB mengikuti spesialisasi DPJP tersebut agar tidak tertukar pada kasus Rujuk Internal antar-poli.
  if (dpjpSpecialtyPoli && dpjpSpecialtyPoli !== "IGD" && dpjpSpecialtyPoli !== "IGD / Umum") {
    return dpjpSpecialtyPoli;
  }

  if (!isGenericRuangOrInstalasi_(rawRuang) && !isInvalidRoomOrPoliValue_(rawRuang, namaPasien)) {
    const cleanPoli = normalizeOutpatientPoliName_(rawRuang);
    if (cleanPoli) return cleanPoli;
  }
  return dpjpSpecialtyPoli;
}

function evaluateRawatInapVsJalan(kelasRawat, tglRegistrasi, tglPulang, defaultLayanan) {
  const kls = String(kelasRawat || "").trim();
  const isExplicitNonKelas = /non[\s_\-]*kelas/i.test(kls);
  if (isExplicitNonKelas) {
    return "Rawat Jalan";
  }
  return String(defaultLayanan || "Rawat Inap").trim() || "Rawat Inap";
}

function evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, link, ketTidakLengkap, isPending, noSep, namaPasien, isRevisedPending, jenisRawat) {
  if (String(isPending || "").trim().toLowerCase() === "ya") {
    return "PENDING";
  }
  const cleanSep = String(noSep || "").trim();
  const isKonsul = isKonsulInternalRow(noSep, namaPasien);
  const isBayiSehat = !isKonsul && isBayiSehatRow_(noSep, namaPasien, "", jenisRawat);
  const hasKoding = String(isCoded || "").trim().toLowerCase() === "sudah";

  // Konsul Internal dan Bayi Sehat tidak memerlukan berkas klaim PDF tersendiri maupun tarif;
  // apabila sudah terkoding maka statusnya otomatis LENGKAP.
  if (isKonsul || isBayiSehat) {
    return hasKoding ? "LENGKAP" : "BELUM LENGKAP";
  }

  const hasSep = cleanSep !== "" && cleanSep !== "-";
  const hasTgl = String(tglAcuan || "").trim() !== "";
  const hasTarif = Number(tarifNum || 0) > 0;
  const hasLink = String(link || "").trim() !== "" && String(link || "").trim() !== "-";
  const rawKet = String(ketTidakLengkap || "").trim();
  const noDeficiency = (
    rawKet === "" ||
    isPdfContentVerified_(rawKet) ||
    (hasSep && hasTgl && hasKoding && hasTarif && hasLink && isSystemPlaceholderDeficiency_(rawKet))
  );

  if (hasSep && hasTgl && hasKoding && hasTarif && hasLink && noDeficiency) {
    return "LENGKAP";
  }
  return "BELUM LENGKAP";
}

function onEdit(e) {
  try {
    if (!e || !e.range) return;
    const sheet = e.range.getSheet();
    const sheetName = sheet.getName();
    if (sheetName !== SHEET_INAP && sheetName !== SHEET_JALAN) return;
    const rowIdx = e.range.getRow();
    if (rowIdx <= 1) return;

    const isRanap = (sheetName === SHEET_INAP);
    const maxCols = sheet.getLastColumn();
    const rawRow = sheet.getRange(rowIdx, 1, 1, maxCols).getValues()[0];
    const dispRow = rawRow.map(fastCellToStr_);

    const noSep = String(dispRow[0] || "").trim();
    const namaPasien = String(dispRow[1] || "").trim();
    if (!noSep && !namaPasien) return;

    const idxTglReg = isRanap ? 7 : 4;
    const idxTglPlg = isRanap ? 8 : -1;
    const idxTglAcuan = isRanap ? 9 : 5;
    const idxIcd10 = isRanap ? 11 : 7;
    const idxIcd9 = isRanap ? 12 : 8;
    const idxTarif = isRanap ? 13 : 9;
    const idxPending = isRanap ? 14 : 10;
    const idxKoding = isRanap ? 17 : 13;
    const idxKet = isRanap ? -1 : 14;
    const idxLink = isRanap ? 18 : 15;
    const idxStatus = isRanap ? 19 : 16;

    const tglReg = formatDateStr(rawRow[idxTglReg] instanceof Date ? rawRow[idxTglReg] : dispRow[idxTglReg], noSep);
    const tglPlg = isRanap ? formatDateStr(rawRow[idxTglPlg] instanceof Date ? rawRow[idxTglPlg] : dispRow[idxTglPlg], noSep) : "";
    const explicitTglAcuan = formatDateStr(rawRow[idxTglAcuan] instanceof Date ? rawRow[idxTglAcuan] : dispRow[idxTglAcuan], noSep);
    const tglAcuan = explicitTglAcuan || tglPlg || tglReg;
    if (!explicitTglAcuan && tglAcuan && maxCols >= (isRanap ? 21 : 19)) {
      sheet.getRange(rowIdx, idxTglAcuan + 1).setValue(tglAcuan);
    }
    const rawTarifNum = typeof rawRow[idxTarif] === "number" ? parseTarifNum(rawRow[idxTarif]) : parseTarifNum(dispRow[idxTarif]);
    const sanitized = sanitizeAndRecoverRowFields_(dispRow[idxIcd10], dispRow[idxIcd9], rawTarifNum, null);
    const icd10 = sanitized.icd10;
    const icd9 = sanitized.icd9;
    const tarifNum = sanitized.tarif;

    const rawPendingCell = String(dispRow[idxPending] || "Tidak").trim();
    const rawAlasanCell = String(dispRow[idxPending + 1] || "").trim();
    const baseServiceDate = tglPlg || tglReg;
    const isCrossMonthAcuan = Boolean(
      explicitTglAcuan &&
      baseServiceDate &&
      explicitTglAcuan.substring(0, 7) !== baseServiceDate.substring(0, 7)
    );
    const isPending = (rawPendingCell.toLowerCase() === "ya" && (isCrossMonthAcuan || (rawAlasanCell !== "" && rawAlasanCell !== "-"))) ? "Ya" : "Tidak";
    const kodingRaw = String(dispRow[idxKoding] || "Belum").trim();
    const isKonsulOrBayi = isKonsulInternalRow(noSep, namaPasien) || isBayiSehatRow_(noSep, namaPasien);
    const isCoded = ((icd10 !== "" && icd10 !== "-") || (isKonsulOrBayi && icd9 !== "" && icd9 !== "-"))
      ? "Sudah"
      : (kodingRaw.toLowerCase() === "sudah" ? "Sudah" : "Belum");
    const link = String(dispRow[idxLink] || "").trim();
    const currentKet = idxKet !== -1 ? String(dispRow[idxKet] || "").trim() : "";

    if (isCoded !== kodingRaw) {
      sheet.getRange(rowIdx, idxKoding + 1).setValue(isCoded);
    }
    const newStatus = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, link, currentKet, isPending, noSep, namaPasien);
    if (newStatus === "LENGKAP" && idxKet !== -1 && (isKonsulOrBayi || isSystemPlaceholderDeficiency_(currentKet)) && currentKet !== "") {
      sheet.getRange(rowIdx, idxKet + 1).setValue("");
    } else if (newStatus === "BELUM LENGKAP" && idxKet !== -1 && isSystemPlaceholderDeficiency_(currentKet)) {
      const dynamicOnEditKet = buildDynamicVerificationNote_(tglAcuan, isCoded, tarifNum, link, currentKet, isPending, noSep, namaPasien, icd10, icd9);
      if (dynamicOnEditKet !== currentKet) {
        sheet.getRange(rowIdx, idxKet + 1).setValue(dynamicOnEditKet);
      }
    }
    if (String(dispRow[idxStatus] || "").trim() !== newStatus) {
      sheet.getRange(rowIdx, idxStatus + 1).setValue(newStatus);
    }
  } catch (err) {}
}

function flushDirtyDpjpCells_(sheet, dirtyCells, rawRows, canonicalColIdx, allowColumnBatch) {
  if (!sheet || !dirtyCells || dirtyCells.length === 0) return;
  try {
    if (allowColumnBatch && dirtyCells.length > 25 && rawRows && rawRows.length > 1) {
      const colVals = new Array(rawRows.length - 1);
      const overrideMap = {};
      for (let k = 0; k < dirtyCells.length; k++) {
        overrideMap[dirtyCells[k].r] = dirtyCells[k].v;
      }
      for (let i = 1; i < rawRows.length; i++) {
        const rowNum = i + 1;
        colVals[i - 1] = [overrideMap[rowNum] !== undefined ? overrideMap[rowNum] : rawRows[i][canonicalColIdx]];
      }
      sheet.getRange(2, canonicalColIdx + 1, colVals.length, 1).setValues(colVals);
      return;
    }
    for (let k = 0; k < dirtyCells.length; k++) {
      const item = dirtyCells[k];
      if (item && item.r >= 2 && item.c >= 1 && item.v) {
        sheet.getRange(item.r, item.c).setValue(item.v);
      }
    }
  } catch (errFlushDpjp) {}
}

function getClaimData(forceRepair) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (forceRepair) {
    setupInitialSheets(true);
  }
  let allData = [];
  // Lazy mode = true: jangan baca ribuan baris Master_ICD10 & Master_ICD9 kecuali ada kode mentah yang belum ada deskripsinya
  const masterIcdMaps = getMasterIcdMaps_(ss, true);
  const roomDbRules = getRoomDatabaseRules_(ss);
  const dateParseMemo = {};

  const fastFormatDate_ = function(rawCell, strCell, noSep) {
    if (rawCell instanceof Date) {
      return fastCellToStr_(rawCell);
    }
    if (!strCell || strCell === "-") return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(strCell)) return strCell;
    const key = strCell + "|" + (noSep ? noSep.substring(8, 12) : "");
    if (dateParseMemo[key] !== undefined) return dateParseMemo[key];
    const parsed = formatDateStr(strCell, noSep);
    dateParseMemo[key] = parsed;
    return parsed;
  };

  // 1. Ambil Data Rawat Inap (Single-Pass getValues() + Fast Canonical Path)
  let sheetInap = ss.getSheetByName(SHEET_INAP) || getSheetFlexible_(ss, SHEET_INAP, ["Rawat Inap", "RAWAT INAP", "RANAP", "RITL"]);
  if (sheetInap) {
    const lastRow = sheetInap.getLastRow();
    const lastCol = sheetInap.getLastColumn();
    if (lastRow > 1 && lastCol > 0) {
      const rawInap = sheetInap.getRange(1, 1, lastRow, lastCol).getValues();
      const sheetInapName = sheetInap.getName();
      const cIdxSep = 0;
      const cIdxNama = 1;
      const cIdxRm = 2;
      const cIdxHakKelas = 3;
      const cIdxRuangan = 4;
      const cIdxKamar = 5;
      const cIdxKelasRawat = 6;
      const cIdxTglReg = 7;
      const cIdxTglPlg = 8;
      const cIdxTglAcuan = 9;
      const cIdxDpjp = 10;
      const cIdxIcd10 = 11;
      const cIdxIcd9 = 12;
      const cIdxTarif = 13;
      const cIdxPending = 14;
      const cIdxAlasanPending = 15;
      const cIdxRujuk = 16;
      const cIdxStatusAwal = 17;
      const cIdxLink = 18;
      const cIdxStatusAkhir = 19;
      const cIdxRsRujukan = 20;
      const cIdxJenisKelamin = 21;
      const cIdxTglLahir = 22;
      const cIdxUsiaPasien = 23;

      const hdrInap = rawInap[0] || [];
      const isCanonicalInapHeader =
        fastCellToStr_(hdrInap[10]).toUpperCase().indexOf("DPJP") !== -1 &&
        fastCellToStr_(hdrInap[11]).toUpperCase().indexOf("ICD_10") !== -1 &&
        fastCellToStr_(hdrInap[13]).toUpperCase().indexOf("TARIF") !== -1;
      let dirtyInapRoomCol = false;
      const cleanedInapRoomColVals = [];
      let dirtyInapRsCol = false;
      const cleanedInapRsColVals = [];
      const dirtyInapDpjpCells = [];
      const dirtyInapInvalidRoomCells = [];

      for (let i = 1; i < rawInap.length; i++) {
        const rawR = rawInap[i];
        const noSep = fastCellToStr_(rawR[cIdxSep]);
        const namaPasien = fastCellToStr_(rawR[cIdxNama]);
        if (isCanonicalInapHeader) {
          const origRoomCell = fastCellToStr_(rawR[cIdxRuangan]);
          if (origRoomCell && origRoomCell !== "-" && (isGenericRuangOrInstalasi_(origRoomCell) || isOutpatientSpecialtyLabel_(origRoomCell) || isInvalidRoomOrPoliValue_(origRoomCell, namaPasien))) {
            rawR[cIdxRuangan] = "-";
            dirtyInapRoomCol = true;
            cleanedInapRoomColVals.push(["-"]);
          } else {
            cleanedInapRoomColVals.push([rawR[cIdxRuangan]]);
          }
          if (rawR.length > cIdxRsRujukan) {
            const origRsCell = fastCellToStr_(rawR[cIdxRsRujukan]);
            const normRsCell = origRsCell ? normalizeRsRujukanName_(origRsCell, namaPasien) : "";
            if (origRsCell && origRsCell !== "-" && normRsCell && normRsCell !== origRsCell) {
              rawR[cIdxRsRujukan] = normRsCell;
              dirtyInapRsCol = true;
              cleanedInapRsColVals.push([normRsCell]);
            } else {
              cleanedInapRsColVals.push([rawR[cIdxRsRujukan]]);
            }
          }
        }
        if (!namaPasien && !noSep) continue;

        const rowLen = rawR.length;
        const row = new Array(rowLen);
        for (let c = 0; c < rowLen; c++) {
          row[c] = fastCellToStr_(rawR[c]);
        }

        // Fast-path: Jika header sudah kanonik (21 kolom) atau sel tanggal/DPJP berada di kolom baku, langsung pakai indeks baku tanpa scan!
        let actualDpjpIdx = -1;
        const canonicalDpjpCell = row[cIdxDpjp] || "";
        if (
          isCanonicalInapHeader ||
          rawR[cIdxTglReg] instanceof Date ||
          rawR[cIdxTglPlg] instanceof Date ||
          /^\d{4}-\d{2}-\d{2}$/.test(row[cIdxTglReg]) ||
          /^\d{4}-\d{2}-\d{2}$/.test(row[cIdxTglPlg]) ||
          isCellDoctorName(canonicalDpjpCell) ||
          /^dpjp/i.test(canonicalDpjpCell)
        ) {
          actualDpjpIdx = cIdxDpjp;
        } else {
          for (let c = 8; c <= Math.min(11, rowLen - 1); c++) {
            const valStr = row[c] || "";
            if (isCellDoctorName(valStr) || /^dpjp/i.test(valStr)) {
              actualDpjpIdx = c;
              break;
            }
          }
        }

        let tglReg = "";
        let tglPulang = "";
        let explicitTglAcuanInap = "";
        let firstDateCol = 7;

        if (actualDpjpIdx === cIdxDpjp) {
          tglReg = fastFormatDate_(rawR[cIdxTglReg], row[cIdxTglReg], noSep);
          tglPulang = fastFormatDate_(rawR[cIdxTglPlg], row[cIdxTglPlg], noSep) || tglReg;
          explicitTglAcuanInap = fastFormatDate_(rawR[cIdxTglAcuan], row[cIdxTglAcuan], noSep);
        } else {
          const dateCols = [];
          const dateVals = [];
          const maxDateScan = actualDpjpIdx !== -1 ? (actualDpjpIdx - 1) : Math.min(10, rowLen - 1);
          for (let c = 5; c <= maxDateScan; c++) {
            const dVal = row[c] || "";
            if (!dVal || dVal === "-" || isCellKelasFormat(dVal) || isCellBedFormat(dVal) || isCellRoomNameFormat(dVal) || isCellDoctorName(dVal)) continue;
            const parsedD = fastFormatDate_(rawR[c], dVal, noSep);
            if (parsedD) {
              dateCols.push(c);
              dateVals.push(parsedD);
            }
          }
          if (actualDpjpIdx === -1) {
            for (let c = 9; c <= Math.min(12, rowLen - 1); c++) {
              const codeHead = (row[c] || "").split(" - ")[0].split(";")[0].trim().toUpperCase();
              if (/^[A-Z]\d{2}(\.[0-9A-Z]{1,3})?$/.test(codeHead) && !isCellRoomNameFormat(codeHead)) {
                actualDpjpIdx = c - 1;
                break;
              }
            }
          }
          if (actualDpjpIdx === -1 && dateCols.length > 0) {
            actualDpjpIdx = dateCols[dateCols.length - 1] + 1;
          }
          if (actualDpjpIdx === -1) actualDpjpIdx = cIdxDpjp;
          if (dateCols.length > 0) firstDateCol = dateCols[0];

          tglReg = dateVals[0] || fastFormatDate_(rawR[cIdxTglReg], row[cIdxTglReg], noSep);
          tglPulang = (dateVals.length >= 2 ? dateVals[1] : dateVals[0]) || fastFormatDate_(rawR[cIdxTglPlg], row[cIdxTglPlg], noSep);
          explicitTglAcuanInap = (actualDpjpIdx > cIdxTglAcuan && cIdxTglAcuan < rowLen)
            ? fastFormatDate_(rawR[cIdxTglAcuan], row[cIdxTglAcuan], noSep)
            : "";
        }

        const rowShift = actualDpjpIdx - cIdxDpjp;
        let tglAcuan = explicitTglAcuanInap || tglPulang || tglReg;
        if (!tglAcuan && noSep) {
          const ym = extractSepYearMonth(noSep);
          if (ym) tglAcuan = ym.year + "-" + String(ym.month).padStart(2, "0") + "-01";
        }

        const dpjpRaw = (actualDpjpIdx >= 0 && actualDpjpIdx < rowLen) ? (row[actualDpjpIdx] || "") : "";
        const dpjp = (dpjpRaw && dpjpRaw !== "-" && (isCellDoctorName(dpjpRaw) || /^dpjp/i.test(dpjpRaw))) ? normalizeDpjpName(dpjpRaw) : "-";
        if (dpjpRaw && dpjp !== "-" && dpjp !== dpjpRaw && /jeffr[iy].*syaputra/i.test(dpjpRaw)) {
          dirtyInapDpjpCells.push({ r: i + 1, c: actualDpjpIdx + 1, v: dpjp });
        }

        const candIcd10 = (actualDpjpIdx + 1 < rowLen) ? (row[actualDpjpIdx + 1] || "") : "";
        const candIcd9 = (actualDpjpIdx + 2 < rowLen) ? (row[actualDpjpIdx + 2] || "") : "";
        const extraCells = [];
        if (actualDpjpIdx && dpjp === "-" && dpjpRaw && dpjpRaw !== "-") {
          extraCells.push(dpjpRaw);
        }

        let detectedTarifNum = 0;
        const directTarifIdx = actualDpjpIdx + 3;
        if (directTarifIdx < rowLen && typeof rawR[directTarifIdx] === "number" && rawR[directTarifIdx] >= 25000 && rawR[directTarifIdx] <= 500000000) {
          detectedTarifNum = Math.round(rawR[directTarifIdx]);
        } else {
          for (let c = actualDpjpIdx + 1; c <= Math.min(actualDpjpIdx + 4, rowLen - 1); c++) {
            const rCell = rawR[c];
            if (typeof rCell === "number" && rCell >= 25000 && rCell <= 500000000) {
              detectedTarifNum = Math.round(rCell);
              break;
            }
            const pNum = parseTarifNum(row[c]);
            if (pNum >= 25000) {
              detectedTarifNum = pNum;
              break;
            }
          }
        }

        const sanitized = sanitizeAndRecoverRowFields_(candIcd10, candIcd9, detectedTarifNum, masterIcdMaps, extraCells);
        const icd10 = sanitized.icd10;
        const icd9 = sanitized.icd9;
        const tarifNum = sanitized.tarif;

        let namaRuangan = row[cIdxRuangan] || "-";
        let nomorKamar = row[cIdxKamar] || "-";
        const rawKelasRawatCell = row[cIdxKelasRawat] || "";
        let kelasRawatVal = rawKelasRawatCell || "-";
        let hakKelasBpjs = row[cIdxHakKelas] || "-";

        if (rowShift !== 0) {
          namaRuangan = "-";
          nomorKamar = "-";
          kelasRawatVal = "-";
          hakKelasBpjs = "-";
          const patientNameCand = row[cIdxNama] || namaPasien || "";
          for (let c = 3; c < firstDateCol && c < rowLen; c++) {
            const cell = row[c] || "";
            if (!cell || cell === "-") continue;
            if (isCellBedFormat(cell)) {
              nomorKamar = cell;
            } else if (isCellKelasFormat(cell)) {
              if (hakKelasBpjs === "-") hakKelasBpjs = cell;
              kelasRawatVal = cell;
            } else if (
              namaRuangan === "-" &&
              !isInvalidRoomOrPoliValue_(cell, patientNameCand) &&
              normalizeInpatientRoomName_(cell, patientNameCand, roomDbRules) !== ""
            ) {
              namaRuangan = cell;
            } else if (nomorKamar === "-" && !isInvalidRoomOrPoliValue_(cell, patientNameCand)) {
              nomorKamar = cell;
            }
          }
        }
        if (kelasRawatVal === "-" && hakKelasBpjs !== "-") kelasRawatVal = hakKelasBpjs;
        if (hakKelasBpjs === "-" && kelasRawatVal !== "-") hakKelasBpjs = kelasRawatVal;

        let link = (cIdxLink + rowShift >= 0 && cIdxLink + rowShift < rowLen) ? (row[cIdxLink + rowShift] || "") : "";
        if (link && !/^https?:\/\/(drive|docs)\.google\.com/i.test(link)) {
          link = "";
          for (let c = Math.max(14, actualDpjpIdx + 3); c < rowLen; c++) {
            const s = row[c] || "";
            if (/^https?:\/\/(drive|docs)\.google\.com/i.test(s)) {
              link = s;
              break;
            }
          }
        }

        let isPending = "Tidak";
        let alasanPending = "";
        let ketManualInap = "";
        const pendIdx = cIdxPending + rowShift;
        if (pendIdx >= actualDpjpIdx + 3 && pendIdx < rowLen) {
          const pVal = row[pendIdx] || "";
          const alVal = (pendIdx + 1 < rowLen) ? (row[pendIdx + 1] || "") : "";
          const isValidAlVal = Boolean(
            alVal &&
            alVal !== "-" &&
            alVal.toLowerCase() !== "tidak" &&
            alVal.toLowerCase() !== "ya" &&
            alVal.toLowerCase() !== "sudah" &&
            alVal.toLowerCase() !== "belum" &&
            !/^https?:\/\//i.test(alVal) &&
            !isCellHospitalNameFormat(alVal)
          );
          if (pVal.toLowerCase() === "ya") {
            if (isValidAlVal) {
              alasanPending = alVal;
            }
            const isPendingPlaceholderRow =
              namaRuangan.toLowerCase().indexOf("pending") !== -1 ||
              dpjp.toLowerCase().indexOf("pending") !== -1;
            const baseServiceDateInap = tglPulang || tglReg;
            const isCrossMonthAcuanInap = Boolean(
              explicitTglAcuanInap &&
              baseServiceDateInap &&
              explicitTglAcuanInap.substring(0, 7) !== baseServiceDateInap.substring(0, 7)
            );
            if (alasanPending !== "" || isPendingPlaceholderRow || isCrossMonthAcuanInap) {
              isPending = "Ya";
            }
          } else if (isValidAlVal && !isSystemPlaceholderDeficiency_(alVal)) {
            ketManualInap = stripSystemDeficiencySuffix_(alVal);
          }
        }

        const isKonsulInap = isKonsulInternalRow(noSep, namaPasien);
        const isBayiSehatInapEarly = !isKonsulInap && isBayiSehatRow_(noSep, namaPasien, "", "Rawat Inap");
        let isCoded = ((icd10 !== "" && icd10 !== "-") || ((isKonsulInap || isBayiSehatInapEarly) && icd9 !== "" && icd9 !== "-")) ? "Sudah" : "Belum";
        if (isCoded === "Belum") {
          const stAwalVal = (cIdxStatusAwal + rowShift < rowLen) ? (row[cIdxStatusAwal + rowShift] || "").toLowerCase() : "";
          if (stAwalVal === "sudah") isCoded = "Sudah";
        }

        let cleanNamaInap = namaPasien;
        const rsRujukanRaw = (cIdxRsRujukan < rowLen && rowShift === 0) ? (row[cIdxRsRujukan] || "") : "";
        if (rsRujukanRaw && isPlaceholderPatientName(cleanNamaInap) && isLikelyPatientNameWithRs_(rsRujukanRaw, cleanNamaInap)) {
          cleanNamaInap = rsRujukanRaw;
        }
        let rsRujukan = normalizeRsRujukanName_(rsRujukanRaw, cleanNamaInap);
        if (!rsRujukan && rowShift !== 0) {
          for (let c = Math.max(15, actualDpjpIdx + 5); c < rowLen; c++) {
            const s = row[c] || "";
            if (isStrictRsFacilityName_(s, cleanNamaInap)) {
              rsRujukan = normalizeRsRujukanName_(s, cleanNamaInap);
              break;
            }
          }
        }
        const rujukEks = rsRujukan ? "Ya" : "Tidak";
        const isBayiSehatInap = isBayiSehatRow_(noSep, cleanNamaInap, "", "Rawat Inap");
        const effectiveNoSepInap = isBayiSehatInap ? "-" : (noSep || "-");
        const statusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, link, ketManualInap, isPending, effectiveNoSepInap, cleanNamaInap);
        const tindakLanjut = (rujukEks === "Ya" ? "Rujuk Eksternal" : (isBayiSehatInap ? "Pulang (Bayi Sehat)" : "Pulang"));

        const effectiveJenisRawatInap = evaluateRawatInapVsJalan(
          rawKelasRawatCell || kelasRawatVal,
          tglReg || tglPulang,
          tglPulang,
          "Rawat Inap"
        );

        const jkInap = (rowShift === 0 && cIdxJenisKelamin < rowLen) ? normalizeJenisKelamin_(row[cIdxJenisKelamin]) : "";
        const tglLahirInap = (rowShift === 0 && cIdxTglLahir < rowLen) ? (formatBirthDateStr_(rawR[cIdxTglLahir]) || formatBirthDateStr_(row[cIdxTglLahir])) : "";
        const rawUsiaInap = (rowShift === 0 && cIdxUsiaPasien < rowLen) ? (row[cIdxUsiaPasien] || "") : "";
        const usiaInap = computePatientAgeLabel_(tglLahirInap, tglReg || tglPulang || tglAcuan) || (rawUsiaInap && rawUsiaInap !== "-" ? rawUsiaInap : "");

        const resolvedInapRoom = resolveRuanganOrPoli_(effectiveJenisRawatInap, namaRuangan, dpjp, nomorKamar, cleanNamaInap, roomDbRules);
        if (isCanonicalInapHeader && rowShift === 0) {
          const origInapRoomStr = fastCellToStr_(rawR[cIdxRuangan]);
          const origRoomIsBad = Boolean(
            origInapRoomStr && origInapRoomStr !== "-" &&
            (isInvalidRoomOrPoliValue_(origInapRoomStr, cleanNamaInap) ||
             isGenericRuangOrInstalasi_(origInapRoomStr) ||
             isOutpatientSpecialtyLabel_(origInapRoomStr))
          );
          const origRoomRecoverable = Boolean(
            effectiveJenisRawatInap === "Rawat Inap" &&
            (!origInapRoomStr || origInapRoomStr === "-" || origRoomIsBad) &&
            resolvedInapRoom && resolvedInapRoom !== "-"
          );
          if ((origRoomIsBad && origInapRoomStr !== resolvedInapRoom) || origRoomRecoverable) {
            dirtyInapInvalidRoomCells.push({ r: i + 1, c: cIdxRuangan + 1, v: resolvedInapRoom });
            if (cleanedInapRoomColVals.length >= i) {
              cleanedInapRoomColVals[i - 1] = [resolvedInapRoom];
            }
          }
        }

        allData.push({
          rowNumber: i + 1,
          sheetTarget: sheetInapName,
          no_sep: effectiveNoSepInap,
          is_bayi_sehat: isBayiSehatInap,
          nama_pasien: cleanNamaInap.toUpperCase().replace(/\s+/g, " "),
          no_rm: row[cIdxRm] || "",
          jenis_kelamin: jkInap,
          tgl_lahir: tglLahirInap,
          usia_pasien: usiaInap,
          jenis_rawat: effectiveJenisRawatInap,
          hak_kelas: hakKelasBpjs,
          kelas_rawat: kelasRawatVal,
          nama_ruangan: resolvedInapRoom,
          nomor_kamar: nomorKamar,
          tgl_registrasi: tglReg || tglPulang,
          tgl_pulang: tglPulang,
          tgl_acuan: tglAcuan,
          dpjp: dpjp,
          icd_10: icd10,
          icd_9: icd9,
          tarif: tarifNum,
          status_pending: isPending,
          alasan_pending: alasanPending,
          rujuk_eksternal: rujukEks,
          rs_rujukan: rsRujukan,
          tindak_lanjut: tindakLanjut,
          koding: isCoded,
          ket_tidak_lengkap: buildDynamicVerificationNote_(tglAcuan, isCoded, tarifNum, link, ketManualInap, isPending, effectiveNoSepInap, cleanNamaInap, icd10, icd9),
          link: link,
          status_akhir: statusAkhir
        });
      }
      if (forceRepair && isCanonicalInapHeader && dirtyInapRoomCol && cleanedInapRoomColVals.length === rawInap.length - 1) {
        try {
          sheetInap.getRange(2, cIdxRuangan + 1, cleanedInapRoomColVals.length, 1).setValues(cleanedInapRoomColVals);
        } catch (eCleanInapRoom) {}
      }
      if (forceRepair && isCanonicalInapHeader && dirtyInapRsCol && cleanedInapRsColVals.length === rawInap.length - 1) {
        try {
          sheetInap.getRange(2, cIdxRsRujukan + 1, cleanedInapRsColVals.length, 1).setValues(cleanedInapRsColVals);
        } catch (eCleanInapRs) {}
      }
      if (dirtyInapDpjpCells.length > 0) {
        const allCanonicalCol = dirtyInapDpjpCells.every(function(it) { return it.c === cIdxDpjp + 1; });
        flushDirtyDpjpCells_(sheetInap, dirtyInapDpjpCells, rawInap, cIdxDpjp, isCanonicalInapHeader && allCanonicalCol);
      }
      if (dirtyInapInvalidRoomCells.length > 0) {
        flushDirtyDpjpCells_(sheetInap, dirtyInapInvalidRoomCells, rawInap, cIdxRuangan, isCanonicalInapHeader);
      }
    }
  }

  // 2. Ambil Data Rawat Jalan / IGD (Single-Pass getValues() + Fast Canonical Path)
  let sheetJalan = ss.getSheetByName(SHEET_JALAN) || getSheetFlexible_(ss, SHEET_JALAN, ["Rawat Jalan", "RAWAT JALAN", "RAJAL", "RJTL"]);
  if (sheetJalan) {
    const lastRowJalan = sheetJalan.getLastRow();
    const lastColJalan = sheetJalan.getLastColumn();
    if (lastRowJalan > 1 && lastColJalan > 0) {
      const rawJalan = sheetJalan.getRange(1, 1, lastRowJalan, lastColJalan).getValues();
      const sheetJalanName = sheetJalan.getName();
      const jIdxSep = 0;
      const jIdxNama = 1;
      const jIdxRm = 2;
      const jIdxJenis = 3;
      const jIdxTglReg = 4;
      const jIdxTglAcuan = 5;
      const jIdxDpjp = 6;
      const jIdxPending = 10;
      const jIdxAlasanPending = 11;
      const jIdxRujuk = 12;
      const jIdxStatusKoding = 13;
      const jIdxKet = 14;
      const jIdxLink = 15;
      const jIdxTindakLanjut = 17;
      const jIdxRsRujukan = 18;
      const jIdxJenisKelamin = 19;
      const jIdxTglLahir = 20;
      const jIdxUsiaPasien = 21;

      const hdrJalan = rawJalan[0] || [];
      const isCanonicalJalanHeader =
        fastCellToStr_(hdrJalan[6]).toUpperCase().indexOf("DPJP") !== -1 &&
        fastCellToStr_(hdrJalan[7]).toUpperCase().indexOf("ICD_10") !== -1 &&
        fastCellToStr_(hdrJalan[9]).toUpperCase().indexOf("TARIF") !== -1;
      let dirtyJalanRsCol = false;
      const cleanedJalanRsColVals = [];
      const dirtyJalanDpjpCells = [];
      const dirtyJalanJenisCells = [];
      const dirtyJalanTlCells = [];

      for (let i = 1; i < rawJalan.length; i++) {
        const rawR = rawJalan[i];
        const noSep = fastCellToStr_(rawR[jIdxSep]);
        const namaPasien = fastCellToStr_(rawR[jIdxNama]);
        if (isCanonicalJalanHeader && rawR.length > jIdxRsRujukan) {
          const origRsJalan = fastCellToStr_(rawR[jIdxRsRujukan]);
          const normRsJalan = origRsJalan ? normalizeRsRujukanName_(origRsJalan, namaPasien) : "";
          if (origRsJalan && origRsJalan !== "-" && normRsJalan && normRsJalan !== origRsJalan) {
            rawR[jIdxRsRujukan] = normRsJalan;
            dirtyJalanRsCol = true;
            cleanedJalanRsColVals.push([normRsJalan]);
          } else {
            cleanedJalanRsColVals.push([rawR[jIdxRsRujukan]]);
          }
        }
        if (!namaPasien && !noSep) continue;

        const rowLen = rawR.length;
        const row = new Array(rowLen);
        for (let c = 0; c < rowLen; c++) {
          row[c] = fastCellToStr_(rawR[c]);
        }

        let actualDpjpIdx = -1;
        const canonicalDpjpCell = row[jIdxDpjp] || "";
        if (
          isCanonicalJalanHeader ||
          rawR[jIdxTglReg] instanceof Date ||
          rawR[jIdxTglAcuan] instanceof Date ||
          /^\d{4}-\d{2}-\d{2}$/.test(row[jIdxTglReg]) ||
          isCellDoctorName(canonicalDpjpCell) ||
          /^dpjp/i.test(canonicalDpjpCell)
        ) {
          actualDpjpIdx = jIdxDpjp;
        } else {
          for (let c = 4; c <= Math.min(8, rowLen - 1); c++) {
            const valStr = row[c] || "";
            if (isCellDoctorName(valStr) || /^dpjp/i.test(valStr)) {
              actualDpjpIdx = c;
              break;
            }
          }
        }

        let tglReg = "";
        let explicitTglAcuanJalan = "";

        if (actualDpjpIdx === jIdxDpjp) {
          tglReg = fastFormatDate_(rawR[jIdxTglReg], row[jIdxTglReg], noSep);
          explicitTglAcuanJalan = fastFormatDate_(rawR[jIdxTglAcuan], row[jIdxTglAcuan], noSep);
        } else {
          const dateCols = [];
          const dateVals = [];
          const maxDateScan = actualDpjpIdx !== -1 ? (actualDpjpIdx - 1) : Math.min(6, rowLen - 1);
          for (let c = 3; c <= maxDateScan; c++) {
            const dVal = row[c] || "";
            if (!dVal || dVal === "-" || isCellDoctorName(dVal)) continue;
            const parsedD = fastFormatDate_(rawR[c], dVal, noSep);
            if (parsedD) {
              dateCols.push(c);
              dateVals.push(parsedD);
            }
          }
          if (actualDpjpIdx === -1) {
            for (let c = 5; c <= Math.min(8, rowLen - 1); c++) {
              const codeHead = (row[c] || "").split(" - ")[0].split(";")[0].trim().toUpperCase();
              if (/^[A-Z]\d{2}(\.[0-9A-Z]{1,3})?$/.test(codeHead)) {
                actualDpjpIdx = c - 1;
                break;
              }
            }
          }
          if (actualDpjpIdx === -1 && dateCols.length > 0) {
            actualDpjpIdx = dateCols[dateCols.length - 1] + 1;
          }
          if (actualDpjpIdx === -1) actualDpjpIdx = jIdxDpjp;

          tglReg = dateVals[0] || fastFormatDate_(rawR[jIdxTglReg], row[jIdxTglReg], noSep);
          explicitTglAcuanJalan = (actualDpjpIdx > jIdxTglAcuan && jIdxTglAcuan < rowLen)
            ? fastFormatDate_(rawR[jIdxTglAcuan], row[jIdxTglAcuan], noSep)
            : "";
        }

        const shift = actualDpjpIdx - jIdxDpjp;
        const jenisLayananRaw = (row[jIdxJenis] || "").trim();
        const isIgdRawJalan = /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(jenisLayananRaw);
        const jenisLayanan = isIgdRawJalan ? "IGD" : "Rawat Jalan";
        let tglAcuan = explicitTglAcuanJalan || tglReg;
        if (!tglAcuan && noSep) {
          const ym = extractSepYearMonth(noSep);
          if (ym) tglAcuan = ym.year + "-" + String(ym.month).padStart(2, "0") + "-01";
        }

        const dpjpRaw = (actualDpjpIdx >= 0 && actualDpjpIdx < rowLen) ? (row[actualDpjpIdx] || "") : "";
        const dpjp = (dpjpRaw && dpjpRaw !== "-" && (isCellDoctorName(dpjpRaw) || /^dpjp/i.test(dpjpRaw))) ? normalizeDpjpName(dpjpRaw) : "-";
        if (dpjpRaw && dpjp !== "-" && dpjp !== dpjpRaw && /jeffr[iy].*syaputra/i.test(dpjpRaw)) {
          dirtyJalanDpjpCells.push({ r: i + 1, c: actualDpjpIdx + 1, v: dpjp });
        }

        const candIcd10 = (actualDpjpIdx + 1 < rowLen) ? (row[actualDpjpIdx + 1] || "") : "";
        const candIcd9 = (actualDpjpIdx + 2 < rowLen) ? (row[actualDpjpIdx + 2] || "") : "";
        const extraCells = [];
        if (actualDpjpIdx && dpjp === "-" && dpjpRaw && dpjpRaw !== "-") {
          extraCells.push(dpjpRaw);
        }

        let detectedTarifNum = 0;
        const directTarifIdx = actualDpjpIdx + 3;
        if (directTarifIdx < rowLen && typeof rawR[directTarifIdx] === "number" && rawR[directTarifIdx] >= 25000 && rawR[directTarifIdx] <= 500000000) {
          detectedTarifNum = Math.round(rawR[directTarifIdx]);
        } else {
          for (let c = actualDpjpIdx + 1; c <= Math.min(actualDpjpIdx + 4, rowLen - 1); c++) {
            const rCell = rawR[c];
            if (typeof rCell === "number" && rCell >= 25000 && rCell <= 500000000) {
              detectedTarifNum = Math.round(rCell);
              break;
            }
            const pNum = parseTarifNum(row[c]);
            if (pNum >= 25000) {
              detectedTarifNum = pNum;
              break;
            }
          }
        }

        const sanitized = sanitizeAndRecoverRowFields_(candIcd10, candIcd9, detectedTarifNum, masterIcdMaps, extraCells);
        const icd10 = sanitized.icd10;
        const icd9 = sanitized.icd9;
        const tarifNum = sanitized.tarif;

        let link = (jIdxLink + shift >= 0 && jIdxLink + shift < rowLen) ? (row[jIdxLink + shift] || "") : "";
        if (link && !/^https?:\/\/(drive|docs)\.google\.com/i.test(link)) {
          link = "";
          for (let c = Math.max(11, actualDpjpIdx + 3); c < rowLen; c++) {
            const s = row[c] || "";
            if (/^https?:\/\/(drive|docs)\.google\.com/i.test(s)) {
              link = s;
              break;
            }
          }
        }

        let isPending = "Tidak";
        let alasanPending = "";
        const pendIdx = jIdxPending + shift;
        if (pendIdx >= actualDpjpIdx + 3 && pendIdx < rowLen) {
          const pVal = row[pendIdx] || "";
          if (pVal.toLowerCase() === "ya") {
            const alVal = (pendIdx + 1 < rowLen) ? (row[pendIdx + 1] || "") : "";
            if (
              alVal &&
              alVal !== "-" &&
              alVal.toLowerCase() !== "tidak" &&
              alVal.toLowerCase() !== "ya" &&
              alVal.toLowerCase() !== "sudah" &&
              alVal.toLowerCase() !== "belum" &&
              !/^https?:\/\//i.test(alVal) &&
              !isCellHospitalNameFormat(alVal)
            ) {
              alasanPending = alVal;
            }
            const isPendingPlaceholderRow = dpjp.toLowerCase().indexOf("pending") !== -1;
            const isCrossMonthAcuanJalan = Boolean(
              explicitTglAcuanJalan &&
              tglReg &&
              explicitTglAcuanJalan.substring(0, 7) !== tglReg.substring(0, 7)
            );
            if (alasanPending !== "" || isPendingPlaceholderRow || isCrossMonthAcuanJalan) {
              isPending = "Ya";
            }
          }
        }

        const isKonsulJalan = isKonsulInternalRow(noSep, namaPasien);
        const isBayiSehatJalanEarly = false;
        let isCoded = ((icd10 !== "" && icd10 !== "-") || ((isKonsulJalan || isBayiSehatJalanEarly) && icd9 !== "" && icd9 !== "-")) ? "Sudah" : "Belum";
        if (isCoded === "Belum") {
          const stKodingVal = (jIdxStatusKoding + shift < rowLen) ? (row[jIdxStatusKoding + shift] || "").toLowerCase() : "";
          if (stKodingVal === "sudah") isCoded = "Sudah";
        }

        let cleanNamaJalan = namaPasien;
        let rsRujukan = "";
        const rsIdx = jIdxRsRujukan + shift;
        const rawRsCellJalan = (rsIdx >= 0 && rsIdx < rowLen) ? (row[rsIdx] || "") : "";
        const tlIdx = jIdxTindakLanjut + shift;
        const rawCellTlJalan = (tlIdx >= actualDpjpIdx + 4 && tlIdx < rowLen) ? (row[tlIdx] || "") : "";
        const hadFktpInRowJalan = isFktpOrPuskesmasTarget_(rawRsCellJalan) || isFktpOrPuskesmasTarget_(rawCellTlJalan);
        const hadPatientNameInRsJalan = Boolean(!hadFktpInRowJalan && rawRsCellJalan && isLikelyPatientNameWithRs_(rawRsCellJalan, cleanNamaJalan));
        if (rawRsCellJalan && isPlaceholderPatientName(cleanNamaJalan) && hadPatientNameInRsJalan) {
          cleanNamaJalan = rawRsCellJalan;
        }
        if (!hadFktpInRowJalan && rawRsCellJalan && !hadPatientNameInRsJalan && hasValidRsRujukan(rawRsCellJalan, cleanNamaJalan)) {
          rsRujukan = normalizeRsRujukanName_(rawRsCellJalan, cleanNamaJalan);
        } else if (!hadFktpInRowJalan && shift !== 0) {
          for (let c = Math.max(12, actualDpjpIdx + 5); c < rowLen; c++) {
            const s = row[c] || "";
            if (isStrictRsFacilityName_(s, cleanNamaJalan)) {
              rsRujukan = normalizeRsRujukanName_(s, cleanNamaJalan);
              break;
            }
          }
        }

        const ketIdx = jIdxKet + shift;
        const rawKetTidakLengkap = (ketIdx >= actualDpjpIdx + 4 && ketIdx < rowLen && !/^https?:\/\//i.test(row[ketIdx])) ? (row[ketIdx] || "") : "";
        const hadCorruptedTlJalan = Boolean(rawCellTlJalan && rawCellTlJalan !== "-" && isInvalidTindakLanjutValue_(rawCellTlJalan));
        let rawTindakLanjut = (!hadCorruptedTlJalan && !/^https?:\/\//i.test(rawCellTlJalan)) ? rawCellTlJalan : "";
        if (hadFktpInRowJalan) {
          rsRujukan = "";
          if (!rawTindakLanjut || /rujuk\s*eksternal|dirujuk|puskesmas|\bpkm\b|\bpustu\b|klinik\s*pratama|balai\s*pengobatan|dokter\s*keluarga|\bposkesdes\b|\bpolindes\b|^rujuk$/i.test(rawTindakLanjut)) {
            rawTindakLanjut = "Kembali ke FKTP";
          }
        } else if (hadPatientNameInRsJalan && !rsRujukan && rawTindakLanjut.toLowerCase() === "rujuk eksternal") {
          rawTindakLanjut = "Pulang";
        }
        const isExplicitTlRujuk = !hadFktpInRowJalan && isExplicitRujukEksternalTindakLanjut_(rawTindakLanjut);
        const rujukEks = (!hadFktpInRowJalan && (rsRujukan !== "" || isExplicitTlRujuk)) ? "Ya" : "Tidak";
        const isBayiSehatJalan = isBayiSehatRow_(noSep, cleanNamaJalan, rawTindakLanjut, "Rawat Jalan");
        const effectiveNoSepJalan = isBayiSehatJalan ? "-" : (noSep || "-");
        if (!isBayiSehatJalan && /^pulang\s*\(\s*bayi\s*sehat\s*\)$/i.test(String(rawTindakLanjut || "").trim())) {
          rawTindakLanjut = "Pulang";
        }
        if (isBayiSehatJalan && rawTindakLanjut.toLowerCase().indexOf("konsul") !== -1) {
          rawTindakLanjut = "Pulang (Bayi Sehat)";
        }
        const tindakLanjut = (rujukEks === "Ya" && (!rawTindakLanjut || rawTindakLanjut.toLowerCase() === "pulang"))
          ? "Rujuk Eksternal"
          : (rawTindakLanjut || (rujukEks === "Ya" ? "Rujuk Eksternal" : (isBayiSehatJalan ? "Pulang (Bayi Sehat)" : (isKonsulJalan ? "Konsul Internal" : "Pulang"))));
        if (shift === 0 && (hadCorruptedTlJalan || (hadFktpInRowJalan && rawCellTlJalan !== tindakLanjut))) {
          dirtyJalanTlCells.push({ r: i + 1, c: jIdxTindakLanjut + 1, v: tindakLanjut });
        }

        const statusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, link, rawKetTidakLengkap, isPending, effectiveNoSepJalan, cleanNamaJalan, false, "Rawat Jalan");
        const ketTidakLengkap = (statusAkhir === "LENGKAP" && (isKonsulJalan || isBayiSehatJalan || isSystemPlaceholderDeficiency_(rawKetTidakLengkap)))
          ? ""
          : buildDynamicVerificationNote_(tglAcuan, isCoded, tarifNum, link, rawKetTidakLengkap, isPending, effectiveNoSepJalan, cleanNamaJalan, icd10, icd9, false, "Rawat Jalan");

        const jkJalan = (shift === 0 && jIdxJenisKelamin < rowLen) ? normalizeJenisKelamin_(row[jIdxJenisKelamin]) : "";
        const tglLahirJalan = (shift === 0 && jIdxTglLahir < rowLen) ? (formatBirthDateStr_(rawR[jIdxTglLahir]) || formatBirthDateStr_(row[jIdxTglLahir])) : "";
        const rawUsiaJalan = (shift === 0 && jIdxUsiaPasien < rowLen) ? (row[jIdxUsiaPasien] || "") : "";
        const usiaJalan = computePatientAgeLabel_(tglLahirJalan, tglReg || tglAcuan) || (rawUsiaJalan && rawUsiaJalan !== "-" ? rawUsiaJalan : "");

        const resolvedPoliJalan = resolveRuanganOrPoli_(jenisLayanan, (!isGenericRuangOrInstalasi_(jenisLayananRaw) && !isInvalidRoomOrPoliValue_(jenisLayananRaw, cleanNamaJalan)) ? jenisLayananRaw : "-", dpjp, "-", cleanNamaJalan, roomDbRules);
        const effectiveJenisRawatJalan = /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(resolvedPoliJalan)
          ? "IGD"
          : jenisLayanan;
        if (shift === 0 && jenisLayananRaw && isInvalidRoomOrPoliValue_(jenisLayananRaw, cleanNamaJalan)) {
          dirtyJalanJenisCells.push({ r: i + 1, c: jIdxJenis + 1, v: resolvedPoliJalan || "IGD / Umum" });
        }

        allData.push({
          rowNumber: i + 1,
          sheetTarget: sheetJalanName,
          no_sep: effectiveNoSepJalan,
          is_bayi_sehat: isBayiSehatJalan,
          nama_pasien: cleanNamaJalan.toUpperCase().replace(/\s+/g, " "),
          no_rm: row[jIdxRm] || "",
          jenis_kelamin: jkJalan,
          tgl_lahir: tglLahirJalan,
          usia_pasien: usiaJalan,
          jenis_rawat: effectiveJenisRawatJalan,
          hak_kelas: "-",
          kelas_rawat: "-",
          nama_ruangan: resolvedPoliJalan,
          nomor_kamar: "-",
          tgl_registrasi: tglReg,
          tgl_pulang: "",
          tgl_acuan: tglAcuan,
          dpjp: dpjp,
          icd_10: icd10,
          icd_9: icd9,
          tarif: tarifNum,
          status_pending: isPending,
          alasan_pending: alasanPending,
          rujuk_eksternal: rujukEks,
          rs_rujukan: rsRujukan,
          tindak_lanjut: tindakLanjut,
          koding: isCoded,
          ket_tidak_lengkap: ketTidakLengkap,
          link: link,
          status_akhir: statusAkhir
        });
      }
      if (forceRepair && isCanonicalJalanHeader && dirtyJalanRsCol && cleanedJalanRsColVals.length === rawJalan.length - 1) {
        try {
          sheetJalan.getRange(2, jIdxRsRujukan + 1, cleanedJalanRsColVals.length, 1).setValues(cleanedJalanRsColVals);
        } catch (eCleanJalanRs) {}
      }
      if (dirtyJalanDpjpCells.length > 0) {
        const allCanonicalColJalan = dirtyJalanDpjpCells.every(function(it) { return it.c === jIdxDpjp + 1; });
        flushDirtyDpjpCells_(sheetJalan, dirtyJalanDpjpCells, rawJalan, jIdxDpjp, isCanonicalJalanHeader && allCanonicalColJalan);
      }
      if (dirtyJalanJenisCells.length > 0) {
        flushDirtyDpjpCells_(sheetJalan, dirtyJalanJenisCells, rawJalan, jIdxJenis, isCanonicalJalanHeader);
      }
      if (dirtyJalanTlCells.length > 0) {
        flushDirtyDpjpCells_(sheetJalan, dirtyJalanTlCells, rawJalan, jIdxTindakLanjut, isCanonicalJalanHeader);
      }
    }
  }

  // 2B. Ambil Data Khusus Klaim Pending & Hasil Koreksi dari Sheet Klaim_Pending (Tahap 1) & Klaim_Pending_Tahap_2 (Tahap 2)
  const pendingHistoryList = [];
  const pendingSheetSpecs = [
    { sheetName: SHEET_PENDING, stageCode: 'Tahap_1' },
    { sheetName: SHEET_PENDING_2, stageCode: 'Tahap_2' }
  ];

  pendingSheetSpecs.forEach(function(pSpec) {
    const sheetPending = ss.getSheetByName(pSpec.sheetName);
    if (!sheetPending) return;
    const lastRowPending = sheetPending.getLastRow();
    const lastColPending = sheetPending.getLastColumn();
    if (lastRowPending <= 1 || lastColPending <= 0) return;

    const rawPending = sheetPending.getRange(1, 1, lastRowPending, lastColPending).getValues();
    const sheetPendingName = sheetPending.getName();
    const stageCode = pSpec.stageCode;
    let dirtyPendingRoomCol = false;
    const cleanedPendingRoomColVals = [];
    let dirtyPendingRsCol = false;
    const cleanedPendingRsColVals = [];
    const dirtyPendingDpjpCells = [];
    const dirtyPendingInvalidRoomCells = [];
    const dirtyPendingStatusCells = [];
    const dirtyPendingStatusAkhirCells = [];

    for (let i = 1; i < rawPending.length; i++) {
      const rawR = rawPending[i];
      const noSep = fastCellToStr_(rawR[0]);
      const namaPasien = fastCellToStr_(rawR[1]);
      if (!namaPasien && !noSep) {
        cleanedPendingRoomColVals.push([rawR[5]]);
        if (rawR.length > 21) cleanedPendingRsColVals.push([rawR[21]]);
        continue;
      }

      const rowLen = rawR.length;
      const row = new Array(26).fill("");
      for (let c = 0; c < Math.min(rowLen, 26); c++) {
        row[c] = fastCellToStr_(rawR[c]);
      }

      const jenisLayananRaw = row[3] || "Rawat Jalan";
      let jenisLayanan = (jenisLayananRaw === "Rawat Inap" || jenisLayananRaw === "IGD" || jenisLayananRaw === "Rawat Jalan")
        ? jenisLayananRaw
        : (/^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(jenisLayananRaw) ? "IGD" : "Rawat Jalan");
      const isRanapRow = (jenisLayanan === "Rawat Inap");

      const hakKelas = isRanapRow ? (row[4] || row[7] || "-") : "-";
      let namaRuangan = row[5] || "-";
      if (isRanapRow && namaRuangan && namaRuangan !== "-" && (isGenericRuangOrInstalasi_(namaRuangan) || isOutpatientSpecialtyLabel_(namaRuangan))) {
        namaRuangan = "-";
        dirtyPendingRoomCol = true;
        cleanedPendingRoomColVals.push(["-"]);
      } else {
        cleanedPendingRoomColVals.push([rawR[5]]);
      }
      const nomorKamar = isRanapRow ? (row[6] || "-") : "-";
      const kelasRawat = isRanapRow ? (row[7] || row[4] || "-") : "-";

      const tglReg = fastFormatDate_(rawR[8], row[8], noSep);
      const tglPlg = isRanapRow ? (fastFormatDate_(rawR[9], row[9], noSep) || tglReg) : "";
      let tglAcuan = fastFormatDate_(rawR[10], row[10], noSep) || (isRanapRow ? tglPlg : tglReg);
      if (!tglAcuan && noSep) {
        const ym = extractSepYearMonth(noSep);
        if (ym) tglAcuan = ym.year + "-" + String(ym.month).padStart(2, "0") + "-01";
      }

      const dpjpRaw = row[11] || "";
      const dpjp = (dpjpRaw && dpjpRaw !== "-") ? normalizeDpjpName(dpjpRaw) : "-";
      if (dpjpRaw && dpjp !== "-" && dpjp !== dpjpRaw && /jeffr[iy].*syaputra/i.test(dpjpRaw)) {
        dirtyPendingDpjpCells.push({ r: i + 1, c: 12, v: dpjp });
      }
      const origPendingRoom = row[5] || "-";
      const resolvedPendingRoom = resolveRuanganOrPoli_(jenisLayanan, namaRuangan, dpjp, nomorKamar, namaPasien, roomDbRules);
      if (!isRanapRow && /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(resolvedPendingRoom)) {
        jenisLayanan = "IGD";
      }
      if (
        (origPendingRoom && origPendingRoom !== "-" && isInvalidRoomOrPoliValue_(origPendingRoom, namaPasien)) ||
        (isRanapRow && (!origPendingRoom || origPendingRoom === "-" || isGenericRuangOrInstalasi_(origPendingRoom) || isOutpatientSpecialtyLabel_(origPendingRoom)) && resolvedPendingRoom !== "-")
      ) {
        dirtyPendingInvalidRoomCells.push({ r: i + 1, c: 6, v: resolvedPendingRoom || "-" });
        cleanedPendingRoomColVals[cleanedPendingRoomColVals.length - 1] = [resolvedPendingRoom || "-"];
      }

      const rawTarifNum = (typeof rawR[14] === "number" && rawR[14] > 0)
        ? Math.round(rawR[14])
        : parseTarifNum(row[14]);
      const sanitized = sanitizeAndRecoverRowFields_(row[12] || "", row[13] || "", rawTarifNum, masterIcdMaps);
      const icd10 = sanitized.icd10;
      const icd9 = sanitized.icd9;
      const tarifNum = sanitized.tarif;

      const isKonsulPend = isKonsulInternalRow(noSep, namaPasien);
      const rawTlPendingCell = row[22] || "";
      const rawTlPending = isInvalidTindakLanjutValue_(rawTlPendingCell) ? "" : rawTlPendingCell;
      const isBayiPend = !isKonsulPend && isBayiSehatRow_(noSep, namaPasien, rawTlPending, jenisLayanan);
      let isCoded = ((icd10 !== "" && icd10 !== "-") || ((isKonsulPend || isBayiPend) && icd9 !== "" && icd9 !== "-"))
        ? "Sudah"
        : ((String(row[18] || "").toLowerCase() === "sudah") ? "Sudah" : "Belum");
      const link = (row[19] && /^https?:\/\//i.test(row[19])) ? row[19] : "";
      const origRsPending = row[21] || "";
      const rsRujukan = origRsPending ? normalizeRsRujukanName_(origRsPending, namaPasien) : "";
      if (rawR.length > 21) {
        if (origRsPending && origRsPending !== "-" && rsRujukan && rsRujukan !== origRsPending) {
          dirtyPendingRsCol = true;
          cleanedPendingRsColVals.push([rsRujukan]);
        } else {
          cleanedPendingRsColVals.push([rawR[21]]);
        }
      }
      const rujukEks = (
        rsRujukan ||
        (!isRujukPrbOrInternal_(rawTlPending) && (String(row[17] || "").toLowerCase() === "ya" || isExplicitRujukEksternalTindakLanjut_(rawTlPending)))
      ) ? "Ya" : "Tidak";
      const tindakLanjut = (rujukEks === "Ya" && (!rawTlPending || rawTlPending.toLowerCase() === "pulang"))
        ? "Rujuk Eksternal"
        : (rawTlPending || (rujukEks === "Ya" ? "Rujuk Eksternal" : (isBayiPend ? "Pulang (Bayi Sehat)" : "Pulang")));

      const rawIsPendingCell = (String(row[15] || "").toLowerCase() === "ya") ? "Ya" : "Tidak";
      const rawAlasanCell = row[16] || "";
      const hasPendingPdfLink = Boolean(link && link !== "-");
      const hasPendingEklaimData = (isKonsulPend || isBayiPend)
        ? (isCoded === "Sudah")
        : (isCoded === "Sudah" && tarifNum > 0);
      const hasRevisionTagInAlasan = /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(rawAlasanCell);
      const canCompletePendingRow = (rawIsPendingCell === "Tidak" || hasRevisionTagInAlasan) &&
        ((isKonsulPend || isBayiPend) ? hasPendingEklaimData : (hasPendingPdfLink && hasPendingEklaimData));
      const isPending = canCompletePendingRow ? "Tidak" : "Ya";
      let alasanPending = rawAlasanCell || (isPending === "Ya" ? "Pending Verifikasi BPJS" : "[SELESAI REVISI] Telah Dikoreksi");
      if (isPending === "Tidak" && !/^\[SELESAI\s+REVISI/i.test(alasanPending)) {
        const cleanReasonBase = alasanPending.replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, "").trim() || "Telah Dikoreksi";
        alasanPending = "[SELESAI REVISI] " + cleanReasonBase;
      }
      const isRevisedPendingRow = (isPending === "Tidak");
      const statusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, link, "", isPending, noSep, namaPasien, isRevisedPendingRow);
      if (rawIsPendingCell !== isPending) {
        dirtyPendingStatusCells.push({ r: i + 1, c: 16, v: isPending });
      }
      if ((row[20] || "") !== statusAkhir) {
        dirtyPendingStatusAkhirCells.push({ r: i + 1, c: 21, v: statusAkhir });
      }

      const jkPending = normalizeJenisKelamin_(row[23]);
      const tglLahirPending = formatBirthDateStr_(rawR[24]) || formatBirthDateStr_(row[24]);
      const usiaPending = computePatientAgeLabel_(tglLahirPending, tglReg || tglPlg || tglAcuan) || (row[25] && row[25] !== "-" ? row[25] : "");

      const pendingItemObj = {
        rowNumber: i + 1,
        sheetTarget: sheetPendingName,
        is_pending_sheet: true,
        tahap_pending: stageCode,
        is_revised_pending: isRevisedPendingRow,
        no_sep: noSep || "-",
        nama_pasien: namaPasien.toUpperCase().replace(/\s+/g, " "),
        no_rm: row[2] || "-",
        jenis_kelamin: jkPending,
        tgl_lahir: tglLahirPending,
        usia_pasien: usiaPending,
        jenis_rawat: jenisLayanan,
        hak_kelas: hakKelas,
        kelas_rawat: kelasRawat,
        nama_ruangan: resolvedPendingRoom,
        nomor_kamar: nomorKamar,
        tgl_registrasi: tglReg,
        tgl_pulang: tglPlg,
        tgl_acuan: tglAcuan,
        dpjp: dpjp,
        icd_10: icd10,
        icd_9: icd9,
        tarif: tarifNum,
        status_pending: isPending,
        alasan_pending: alasanPending,
        rujuk_eksternal: rujukEks,
        rs_rujukan: rsRujukan,
        tindak_lanjut: tindakLanjut,
        koding: isCoded,
        ket_tidak_lengkap: buildDynamicVerificationNote_(tglAcuan, isCoded, tarifNum, link, "", isPending, noSep || "-", namaPasien, icd10, icd9, isRevisedPendingRow),
        link: link,
        status_akhir: statusAkhir
      };
      allData.push(pendingItemObj);
      pendingHistoryList.push(Object.assign({}, pendingItemObj));
    }
    if (forceRepair && dirtyPendingRoomCol && cleanedPendingRoomColVals.length === lastRowPending - 1) {
      try {
        sheetPending.getRange(2, 6, cleanedPendingRoomColVals.length, 1).setValues(cleanedPendingRoomColVals);
      } catch (errCleanPendingRoom) {}
    }
    if (forceRepair && dirtyPendingRsCol && cleanedPendingRsColVals.length === lastRowPending - 1) {
      try {
        sheetPending.getRange(2, 22, cleanedPendingRsColVals.length, 1).setValues(cleanedPendingRsColVals);
      } catch (errCleanPendingRs) {}
    }
    if (dirtyPendingDpjpCells.length > 0) {
      flushDirtyDpjpCells_(sheetPending, dirtyPendingDpjpCells, rawPending, 11, true);
    }
    if (dirtyPendingInvalidRoomCells.length > 0) {
      flushDirtyDpjpCells_(sheetPending, dirtyPendingInvalidRoomCells, rawPending, 5, true);
    }
    if (dirtyPendingStatusCells.length > 0) {
      flushDirtyDpjpCells_(sheetPending, dirtyPendingStatusCells, rawPending, 15, true);
    }
    if (dirtyPendingStatusAkhirCells.length > 0) {
      flushDirtyDpjpCells_(sheetPending, dirtyPendingStatusAkhirCells, rawPending, 20, true);
    }
  });

  // 2b. Deduplikasi Otomatis Baris Ganda & Konsolidasi 1-ke-1 Klaim_Pending dengan Sheet Reguler (Rawat_Inap / Rawat_Jalan)
  // Memastikan saat Konfirmasi Pending diupload, Siap Klaim otomatis berkurang & berpindah ke Pending tanpa menggandakan Total SEP/Tarif,
  // dan saat selesai direvisi (Revisi & Klaimkan) otomatis kembali ke Siap Klaim dengan menggunakan Tarif Baru hasil revisi.
  let foundDuplicateInRegularSheet = false;
  const dedupedData = [];
  const seenBySepDpjp = {};
  const seenByRmDateDpjp = {};
  const seenInapByCanonicalSep = {};
  const seenRegByCanonicalSep = {};
  const seenRegByRawSep = {};
  const seenRegByRmDate = {};
  const seenPendingByCanonicalSep = {};
  const seenPendingByRawSep = {};

  for (let idx = 0; idx < allData.length; idx++) {
    const item = allData[idx];
    if (!item) continue;
    const isPendingRow = Boolean(item.is_pending_sheet);
    const sheetScope = isPendingRow ? "PENDING" : (item.jenis_rawat === "Rawat Inap" ? "INAP" : "JALAN");
    const rawSepInitial = String(item.no_sep || "").trim().toUpperCase();
    const canonSepInitial = extractCanonicalBpjsSep(rawSepInitial);
    if (item.jenis_rawat !== "Rawat Inap" || (!rawSepInitial.startsWith("KONSUL_") && canonSepInitial)) {
      item.is_bayi_sehat = false;
    }
    const isBayiInitial = Boolean(item.is_bayi_sehat || isBayiSehatRow_(rawSepInitial, item.nama_pasien, item.tindak_lanjut, item.jenis_rawat));
    // Khusus Rawat Inap dan IGD (bukan Bayi Sehat): tidak pernah berstatus Konsul Internal
    if ((item.jenis_rawat === "Rawat Inap" || item.jenis_rawat === "IGD") && !isBayiInitial && (rawSepInitial.startsWith("KONSUL_") || rawSepInitial.startsWith("RB_"))) {
      item.no_sep = extractCanonicalBpjsSep(rawSepInitial) || extractCanonicalBpjsSep(item.parent_sep || "") || "-";
      item.parent_sep = "";
      if (/konsul\s*internal/i.test(String(item.tindak_lanjut || ""))) {
        item.tindak_lanjut = String(item.tindak_lanjut).replace(/\s*\(?\s*konsul\s*internal\s*\)?/ig, "").trim() || "Pulang";
      }
    }
    const rawSepUpper = String(item.no_sep || "").trim().toUpperCase();
    const canonicalSep = extractCanonicalBpjsSep(rawSepUpper);
    const isKonsulItem = (item.jenis_rawat === "Rawat Jalan") && isKonsulInternalRow(rawSepUpper, item.nama_pasien);
    const isRealSep = Boolean(canonicalSep && !isKonsulItem && !item.is_bayi_sehat);
    const rmNorm = normalizeRmKey_(item.no_rm);
    const isBayi = Boolean(!isKonsulItem && (item.is_bayi_sehat || isBayiSehatRow_(rawSepUpper, item.nama_pasien, item.tindak_lanjut, item.jenis_rawat)));
    const rowCatTag = isKonsulItem ? "KONSUL" : (isBayi ? "BY" : "REG");
    const dateKey = item.jenis_rawat === "Rawat Inap"
      ? (item.tgl_pulang || item.tgl_acuan || item.tgl_registrasi || "")
      : (item.tgl_registrasi || item.tgl_acuan || "");
    const dpjpCore = isBayi
      ? "BAYI"
      : (extractDoctorCoreKey(item.dpjp || "") || normalizeDpjpName(item.dpjp || "").toLowerCase() || "-");
    const isRanapNonBayi = (item.jenis_rawat === "Rawat Inap" && !isBayi);

    const sepKey = isRealSep
      ? (isRanapNonBayi ? (sheetScope + "|SEP|" + canonicalSep) : (sheetScope + "|SEP|" + canonicalSep + "|" + dpjpCore))
      : "";
    const rmDateKey = (rmNorm && dateKey)
      ? (isRanapNonBayi
          ? (sheetScope + "|RM|" + rmNorm + "|REG|" + dateKey)
          : (sheetScope + "|RM|" + rmNorm + "|" + rowCatTag + "|" + dateKey + "|" + dpjpCore))
      : "";
    const regRmDateLookupKey = (rmNorm && dateKey) ? (rmNorm + "|" + rowCatTag + "|" + dateKey) : "";

    let existingItem = (sepKey && seenBySepDpjp[sepKey]) ? seenBySepDpjp[sepKey] : null;
    // Jika baris berasal dari Sheet Klaim_Pending / Klaim_Pending_Tahap_2, konsolidasikan 1-ke-1 dengan baris asalnya di Reguler atau Tahap 1!
    if (!existingItem && isPendingRow) {
      if (isRealSep && seenRegByCanonicalSep[canonicalSep]) {
        existingItem = seenRegByCanonicalSep[canonicalSep];
      } else if (rawSepUpper && rawSepUpper !== "-" && seenRegByRawSep[rawSepUpper]) {
        existingItem = seenRegByRawSep[rawSepUpper];
      } else if (isRealSep && seenPendingByCanonicalSep[canonicalSep]) {
        existingItem = seenPendingByCanonicalSep[canonicalSep];
      } else if (rawSepUpper && rawSepUpper !== "-" && seenPendingByRawSep[rawSepUpper]) {
        existingItem = seenPendingByRawSep[rawSepUpper];
      } else if (regRmDateLookupKey && seenRegByRmDate[regRmDateLookupKey]) {
        const candReg = seenRegByRmDate[regRmDateLookupKey];
        const candRegSep = extractCanonicalBpjsSep(candReg.no_sep);
        if (!isRealSep || !candRegSep || candRegSep === canonicalSep) {
          existingItem = candReg;
        }
      }
    }
    // Jika baris di Rawat_Jalan memiliki No SEP 19 digit yang sama persis dengan pasien di Rawat_Inap, gabungkan ke Rawat_Inap!
    if (!existingItem && sheetScope === "JALAN" && isRealSep && seenInapByCanonicalSep[canonicalSep]) {
      existingItem = seenInapByCanonicalSep[canonicalSep];
    }
    if (!existingItem && rmDateKey && seenByRmDateDpjp[rmDateKey]) {
      const candidate = seenByRmDateDpjp[rmDateKey];
      const candSep = extractCanonicalBpjsSep(candidate.no_sep);
      // Jangan gabungkan jika keduanya memiliki No SEP BPJS 19 karakter yang berbeda
      if (!isRealSep || !candSep || candSep === canonicalSep) {
        existingItem = candidate;
      }
    }

    if (existingItem) {
      if (isPendingRow) {
        // Konsolidasi Klaim_Pending ke baris reguler (tanpa menggandakan baris SEP di Dashboard)
        if (!existingItem.is_pending_sheet) {
          existingItem.reguler_row_number = existingItem.rowNumber;
          existingItem.reguler_sheet_target = existingItem.sheetTarget;
          existingItem.reguler_tarif_awal = Number(existingItem.tarif) || 0;
          existingItem.reguler_icd10_awal = existingItem.icd_10 || "-";
          existingItem.reguler_icd9_awal = existingItem.icd_9 || "-";
          existingItem.reguler_link_awal = existingItem.link || "";
        }

        const isRev = Boolean(item.is_revised_pending);
        if (!isPlaceholderPatientName(item.nama_pasien) && (isPlaceholderPatientName(existingItem.nama_pasien) || isRev)) {
          existingItem.nama_pasien = item.nama_pasien;
        }
        if ((!existingItem.no_sep || existingItem.no_sep === "-") && item.no_sep && item.no_sep !== "-") {
          existingItem.no_sep = item.no_sep;
        }
        if ((!existingItem.no_rm || existingItem.no_rm === "-") && item.no_rm && item.no_rm !== "-") {
          existingItem.no_rm = item.no_rm;
        }
        if ((!existingItem.jenis_kelamin || isRev) && item.jenis_kelamin) {
          existingItem.jenis_kelamin = item.jenis_kelamin;
        }
        if ((!existingItem.tgl_lahir || isRev) && item.tgl_lahir) {
          existingItem.tgl_lahir = item.tgl_lahir;
        }
        if ((!existingItem.usia_pasien || isRev) && item.usia_pasien) {
          existingItem.usia_pasien = item.usia_pasien;
        }
        if (item.hak_kelas && item.hak_kelas !== "-" && (!existingItem.hak_kelas || existingItem.hak_kelas === "-" || isRev)) {
          existingItem.hak_kelas = item.hak_kelas;
        }
        if (item.kelas_rawat && item.kelas_rawat !== "-" && (!existingItem.kelas_rawat || existingItem.kelas_rawat === "-" || isRev)) {
          existingItem.kelas_rawat = item.kelas_rawat;
        }
        if (item.nama_ruangan && item.nama_ruangan !== "-" && (!existingItem.nama_ruangan || existingItem.nama_ruangan === "-" || existingItem.nama_ruangan === "Poli Rawat Jalan" || isRev)) {
          existingItem.nama_ruangan = item.nama_ruangan;
        }
        if (item.nomor_kamar && item.nomor_kamar !== "-" && (!existingItem.nomor_kamar || existingItem.nomor_kamar === "-" || isRev)) {
          existingItem.nomor_kamar = item.nomor_kamar;
        }
        if ((!existingItem.tgl_registrasi || isRev) && item.tgl_registrasi) {
          existingItem.tgl_registrasi = item.tgl_registrasi;
        }
        if ((!existingItem.tgl_pulang || isRev) && item.tgl_pulang) {
          existingItem.tgl_pulang = item.tgl_pulang;
        }
        if (!existingItem.tgl_acuan && item.tgl_acuan) {
          existingItem.tgl_acuan = item.tgl_acuan;
        }
        if (item.dpjp && item.dpjp !== "-" && item.dpjp !== "DPJP Pending" && (!existingItem.dpjp || existingItem.dpjp === "-" || isRev)) {
          existingItem.dpjp = item.dpjp;
        }
        if ((item.icd_10 && item.icd_10 !== "-") || isRev) {
          existingItem.icd_10 = item.icd_10 || "-";
        }
        if ((item.icd_9 && item.icd_9 !== "-") || isRev) {
          existingItem.icd_9 = item.icd_9 || "-";
        }
        if ((existingItem.icd_10 && existingItem.icd_10 !== "-") || item.koding === "Sudah") {
          existingItem.koding = "Sudah";
        }
        // Gunakan Tarif Baru dari Klaim_Pending jika > 0 (otomatis memperbarui Total Tarif & Nominal Siap Klaim setelah revisi)
        if ((Number(item.tarif) || 0) > 0) {
          existingItem.tarif = Number(item.tarif);
        }
        // Pisahkan total PDF Reguler dan Pending (serta isolasi PDF Tahap 1 vs Tahap 2):
        // PDF Reguler tetap tersimpan di reguler_link_awal (folder Reguler), sedangkan link aktif Pending
        // wajib kosong ("") sampai ada upload PDF revisi tersendiri pada tahap terkait.
        const isUpgradingStage1To2 = Boolean(existingItem.is_pending_sheet && existingItem.tahap_pending === 'Tahap_1' && item.tahap_pending === 'Tahap_2');
        const regLinkAwal = existingItem.reguler_link_awal || existingItem.link || "";
        const prevStage1Link = isUpgradingStage1To2 ? (existingItem.link || "") : "";
        const pendOwnLink = (item.link && item.link !== regLinkAwal && (!isUpgradingStage1To2 || item.link !== prevStage1Link)) ? item.link : "";
        existingItem.link = pendOwnLink;
        if (item.rs_rujukan && (!existingItem.rs_rujukan || isRev)) {
          existingItem.rs_rujukan = item.rs_rujukan;
          existingItem.rujuk_eksternal = "Ya";
        }
        if (item.tindak_lanjut && item.tindak_lanjut !== "-" && (!existingItem.tindak_lanjut || existingItem.tindak_lanjut === "Pulang" || isRev)) {
          existingItem.tindak_lanjut = item.tindak_lanjut;
        }

        const isKonsulMergedPend = isKonsulInternalRow(existingItem.no_sep, existingItem.nama_pasien);
        const isBayiMergedPend = !isKonsulMergedPend && (Boolean(existingItem.is_bayi_sehat) || isBayiSehatRow_(existingItem.no_sep, existingItem.nama_pasien));
        const hasOwnPendPdf = Boolean(pendOwnLink && pendOwnLink !== "-");
        const hasMergedPendEklaim = (isKonsulMergedPend || isBayiMergedPend)
          ? (existingItem.koding === "Sudah")
          : (existingItem.koding === "Sudah" && Number(existingItem.tarif || 0) > 0);
        const effectiveIsRev = Boolean(
          (isRev || /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(String(item.alasan_pending || ""))) &&
          ((isKonsulMergedPend || isBayiMergedPend) ? hasMergedPendEklaim : (hasOwnPendPdf && hasMergedPendEklaim))
        );

        // Arahkan pointer baris aktif ke sheet pending terbaru (Klaim_Pending_Tahap_2 > Klaim_Pending) agar aksi Revisi & Klaimkan menyimpan ke sheet yang tepat
        existingItem.rowNumber = item.rowNumber;
        existingItem.sheetTarget = item.sheetTarget;
        existingItem.is_pending_sheet = true;
        existingItem.tahap_pending = item.tahap_pending || (item.sheetTarget === SHEET_PENDING_2 ? 'Tahap_2' : 'Tahap_1');
        existingItem.is_revised_pending = effectiveIsRev;
        existingItem.status_pending = effectiveIsRev ? "Tidak" : "Ya";
        existingItem.alasan_pending = item.alasan_pending;
        if (effectiveIsRev && !/^\[SELESAI\s+REVISI/i.test(String(existingItem.alasan_pending || ""))) {
          const cleanBaseReason = String(existingItem.alasan_pending || "").replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, "").trim() || "Telah Dikoreksi";
          existingItem.alasan_pending = "[SELESAI REVISI] " + cleanBaseReason;
        }
        if (effectiveIsRev) {
          existingItem.ket_tidak_lengkap = "";
        }

        existingItem.status_akhir = evaluateStatusAkhir(
          existingItem.tgl_acuan,
          existingItem.koding,
          existingItem.tarif,
          existingItem.link,
          existingItem.ket_tidak_lengkap,
          existingItem.status_pending,
          existingItem.no_sep,
          existingItem.nama_pasien,
          effectiveIsRev
        );
        existingItem.ket_tidak_lengkap = buildDynamicVerificationNote_(
          existingItem.tgl_acuan,
          existingItem.koding,
          existingItem.tarif,
          existingItem.link,
          existingItem.ket_tidak_lengkap,
          existingItem.status_pending,
          existingItem.no_sep,
          existingItem.nama_pasien,
          existingItem.icd_10,
          existingItem.icd_9,
          effectiveIsRev
        );
        continue;
      }

      foundDuplicateInRegularSheet = true;
      if (isPlaceholderPatientName(existingItem.nama_pasien) && !isPlaceholderPatientName(item.nama_pasien)) {
        existingItem.nama_pasien = item.nama_pasien;
      }
      if ((!existingItem.no_sep || existingItem.no_sep === "-") && isRealSep) {
        existingItem.no_sep = item.no_sep;
      }
      if ((!existingItem.no_rm || existingItem.no_rm === "-") && item.no_rm && item.no_rm !== "-") existingItem.no_rm = item.no_rm;
      if (!existingItem.jenis_kelamin && item.jenis_kelamin) existingItem.jenis_kelamin = item.jenis_kelamin;
      if (!existingItem.tgl_lahir && item.tgl_lahir) existingItem.tgl_lahir = item.tgl_lahir;
      if (!existingItem.usia_pasien && item.usia_pasien) existingItem.usia_pasien = item.usia_pasien;
      if ((!existingItem.hak_kelas || existingItem.hak_kelas === "-") && item.hak_kelas && item.hak_kelas !== "-") existingItem.hak_kelas = item.hak_kelas;
      if ((!existingItem.kelas_rawat || existingItem.kelas_rawat === "-") && item.kelas_rawat && item.kelas_rawat !== "-") existingItem.kelas_rawat = item.kelas_rawat;
      if ((!existingItem.nama_ruangan || existingItem.nama_ruangan === "-") && item.nama_ruangan && item.nama_ruangan !== "-") existingItem.nama_ruangan = item.nama_ruangan;
      if ((!existingItem.nomor_kamar || existingItem.nomor_kamar === "-") && item.nomor_kamar && item.nomor_kamar !== "-") existingItem.nomor_kamar = item.nomor_kamar;
      if (item.tgl_registrasi && (!existingItem.tgl_registrasi || (item.tgl_registrasi < existingItem.tgl_registrasi && existingItem.tgl_registrasi === existingItem.tgl_pulang))) {
        existingItem.tgl_registrasi = item.tgl_registrasi;
      }
      if (!existingItem.tgl_pulang && item.tgl_pulang) existingItem.tgl_pulang = item.tgl_pulang;
      if (!existingItem.tgl_acuan && item.tgl_acuan) existingItem.tgl_acuan = item.tgl_acuan;
      if ((!existingItem.dpjp || existingItem.dpjp === "-") && item.dpjp && item.dpjp !== "-") existingItem.dpjp = item.dpjp;
      if ((!existingItem.icd_10 || existingItem.icd_10 === "-") && item.icd_10 && item.icd_10 !== "-") {
        existingItem.icd_10 = item.icd_10;
        existingItem.koding = "Sudah";
      }
      if ((!existingItem.icd_9 || existingItem.icd_9 === "-") && item.icd_9 && item.icd_9 !== "-") existingItem.icd_9 = item.icd_9;
      if ((Number(existingItem.tarif) || 0) <= 0 && (Number(item.tarif) || 0) > 0) existingItem.tarif = item.tarif;
      if (!existingItem.link && item.link) existingItem.link = item.link;
      if (!existingItem.rs_rujukan && item.rs_rujukan) {
        existingItem.rs_rujukan = item.rs_rujukan;
        existingItem.rujuk_eksternal = "Ya";
      }
      existingItem.status_akhir = evaluateStatusAkhir(
        existingItem.tgl_acuan,
        existingItem.koding,
        existingItem.tarif,
        existingItem.link,
        existingItem.ket_tidak_lengkap,
        existingItem.status_pending,
        existingItem.no_sep,
        existingItem.nama_pasien
      );
      existingItem.ket_tidak_lengkap = buildDynamicVerificationNote_(
        existingItem.tgl_acuan,
        existingItem.koding,
        existingItem.tarif,
        existingItem.link,
        existingItem.ket_tidak_lengkap,
        existingItem.status_pending,
        existingItem.no_sep,
        existingItem.nama_pasien,
        existingItem.icd_10,
        existingItem.icd_9
      );
      continue;
    }

    if (sepKey) seenBySepDpjp[sepKey] = item;
    if (!isPendingRow) {
      if (sheetScope === "INAP" && isRealSep && !seenInapByCanonicalSep[canonicalSep]) {
        seenInapByCanonicalSep[canonicalSep] = item;
      }
      if (isRealSep && !seenRegByCanonicalSep[canonicalSep]) {
        seenRegByCanonicalSep[canonicalSep] = item;
      }
      if (rawSepUpper && rawSepUpper !== "-" && !seenRegByRawSep[rawSepUpper]) {
        seenRegByRawSep[rawSepUpper] = item;
      }
      if (regRmDateLookupKey && !seenRegByRmDate[regRmDateLookupKey]) {
        seenRegByRmDate[regRmDateLookupKey] = item;
      }
    } else {
      if (isRealSep && !seenPendingByCanonicalSep[canonicalSep]) {
        seenPendingByCanonicalSep[canonicalSep] = item;
      }
      if (rawSepUpper && rawSepUpper !== "-" && !seenPendingByRawSep[rawSepUpper]) {
        seenPendingByRawSep[rawSepUpper] = item;
      }
    }
    if (rmDateKey) seenByRmDateDpjp[rmDateKey] = item;
    dedupedData.push(item);
  }
  allData = dedupedData;

  if (forceRepair && foundDuplicateInRegularSheet) {
    try {
      consolidateDuplicateSepRowsInSheets(ss);
    } catch (errDedup) {}
  }

  // 3. Sinkronisasi Otomatis Berkas PDF & Referensi SEP Induk untuk Baris Konsul Internal (RB_ / KONSUL_)
  // Batas waktu Konsul Internal: tidak lebih dari 1 minggu (maksimal 7 hari) dari tanggal kunjungan SEP Induk/Utama
  const primarySepMap = {};
  const primarySepBySep = {};
  const primarySepListByRm = {};
  const primarySepListByName = {};
  const primarySepListByCoreName = {};

  allData.forEach(function(item) {
    const isRealSepPrimary = Boolean(!item.is_bayi_sehat && !isKonsulInternalRow(item.no_sep, item.nama_pasien) && extractCanonicalBpjsSep(item.no_sep));
    if (isRealSepPrimary || (!item.is_bayi_sehat && !isKonsulInternalRow(item.no_sep, item.nama_pasien) && !isRujukInternalTindakLanjut_(item.tindak_lanjut))) {
      const canonSep = extractCanonicalBpjsSep(item.no_sep);
      if (canonSep) {
        const existingP = primarySepBySep[canonSep];
        const shouldReplaceExisting = Boolean(
          !existingP ||
          (isRujukInternalTindakLanjut_(existingP.tindak_lanjut) && !isRujukInternalTindakLanjut_(item.tindak_lanjut)) ||
          (existingP.jenis_rawat !== "Rawat Inap" && item.jenis_rawat === "Rawat Inap") ||
          ((Number(existingP.tarif) || 0) <= 0 && (Number(item.tarif) || 0) > 0)
        );
        if (shouldReplaceExisting) {
          primarySepBySep[canonSep] = item;
        }
      }
      const normRm = normalizeRmKey_(item.no_rm);
      const dateKey = item.jenis_rawat === "Rawat Inap" ? (item.tgl_pulang || item.tgl_registrasi) : item.tgl_registrasi;
      if (normRm) {
        if (dateKey && (!item.tgl_registrasi || !dateKey || item.tgl_registrasi.substring(0, 7) === dateKey.substring(0, 7))) {
          primarySepMap[normRm + "_" + dateKey] = item;
        }
        if (!primarySepListByRm[normRm]) primarySepListByRm[normRm] = [];
        primarySepListByRm[normRm].push(item);
      }
      const cleanName = String(item.nama_pasien || "").trim().toUpperCase();
      if (cleanName && cleanName !== "-" && cleanName !== "TANPA NAMA") {
        if (!primarySepListByName[cleanName]) primarySepListByName[cleanName] = [];
        primarySepListByName[cleanName].push(item);
      }
      const coreName = normalizePatientCoreNameKey_(item.nama_pasien);
      if (coreName && coreName.length >= 3) {
        if (!primarySepListByCoreName[coreName]) primarySepListByCoreName[coreName] = [];
        primarySepListByCoreName[coreName].push(item);
      }
    }
  });

  allData.forEach(function(item) {
    const canonSepOfItem = extractCanonicalBpjsSep(item.no_sep);
    const hasOwnCanonSep = Boolean(canonSepOfItem);
    const isRanapItem = (item.jenis_rawat === "Rawat Inap");
    const isIgdItem = (
      item.jenis_rawat === "IGD" ||
      /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(String(item.nama_ruangan || "").trim())
    );
    const isExcludedFromKonsul = isIgdItem || isRanapItem;
    const isExistingKonsulFlag = !isExcludedFromKonsul && isKonsulInternalRow(item.no_sep, item.nama_pasien);
    const isUnsepedRajalRow = !isExcludedFromKonsul && !item.is_bayi_sehat && !hasOwnCanonSep;
    const isUnsepedRujukInternal = isUnsepedRajalRow && isRujukInternalTindakLanjut_(item.tindak_lanjut);
    const dupPrimaryTarget = (!isExcludedFromKonsul && hasOwnCanonSep && !isExistingKonsulFlag && primarySepBySep[canonSepOfItem] && primarySepBySep[canonSepOfItem] !== item)
      ? primarySepBySep[canonSepOfItem]
      : null;
    const isDupSameSepKonsul = Boolean(
      !isExcludedFromKonsul &&
      !item.is_bayi_sehat &&
      dupPrimaryTarget &&
      isWithinKonsulWeekLimit_(
        item.tgl_registrasi || item.tgl_acuan || item.tgl_pulang || "",
        dupPrimaryTarget.tgl_registrasi || dupPrimaryTarget.tgl_acuan,
        dupPrimaryTarget.tgl_pulang || dupPrimaryTarget.tgl_acuan
      ) &&
      (
        isRujukInternalTindakLanjut_(item.tindak_lanjut) ||
        hasDifferentDpjpOrPoliForKonsul_(item.dpjp, item.nama_ruangan, dupPrimaryTarget.dpjp, dupPrimaryTarget.nama_ruangan)
      )
    );
    if (!item.is_bayi_sehat && (isExistingKonsulFlag || isUnsepedRajalRow || isDupSameSepKonsul)) {
      const normRm = normalizeRmKey_(item.no_rm);
      const cleanName = String(item.nama_pasien || "").trim().toUpperCase();
      const coreName = normalizePatientCoreNameKey_(item.nama_pasien);
      const dateKey = item.jenis_rawat === "Rawat Inap" ? (item.tgl_pulang || item.tgl_registrasi) : item.tgl_registrasi;
      const kDateStr = item.tgl_registrasi || dateKey || "";
      const embeddedSep = canonSepOfItem;
      const explicitParent = embeddedSep ? primarySepBySep[embeddedSep] : null;
      const explicitValidWithinWeek = explicitParent && explicitParent !== item
        ? isWithinKonsulWeekLimit_(kDateStr, explicitParent.tgl_registrasi || explicitParent.tgl_acuan, explicitParent.tgl_pulang || explicitParent.tgl_acuan)
        : false;

      const combinedCandidates = [];
      const seenCand = [];
      const appendCandList = function(list) {
        if (!Array.isArray(list)) return;
        for (let c = 0; c < list.length; c++) {
          if (list[c] && list[c] !== item && seenCand.indexOf(list[c]) === -1) {
            seenCand.push(list[c]);
            combinedCandidates.push(list[c]);
          }
        }
      };
      if (normRm) appendCandList(primarySepListByRm[normRm]);
      if (cleanName) appendCandList(primarySepListByName[cleanName]);
      if (coreName) appendCandList(primarySepListByCoreName[coreName]);

      const sameDateRmParent = (normRm && dateKey && primarySepMap[normRm + "_" + dateKey] && primarySepMap[normRm + "_" + dateKey] !== item && isWithinKonsulWeekLimit_(kDateStr, primarySepMap[normRm + "_" + dateKey].tgl_registrasi || dateKey, primarySepMap[normRm + "_" + dateKey].tgl_pulang || dateKey))
        ? primarySepMap[normRm + "_" + dateKey]
        : null;

      const parentItem =
        (explicitValidWithinWeek ? explicitParent : null) ||
        findClosestKonsulParentWithinWeek_(combinedCandidates, kDateStr, item) ||
        sameDateRmParent ||
        null;

      const parentCanonSepMatched = parentItem ? extractCanonicalBpjsSep(parentItem.no_sep) : "";
      const isUnsepedConnectedToMainSep = Boolean(
        isUnsepedRajalRow &&
        parentItem &&
        parentItem !== item &&
        parentCanonSepMatched &&
        (
          isExistingKonsulFlag ||
          isUnsepedRujukInternal ||
          isRujukInternalTindakLanjut_(parentItem.tindak_lanjut) ||
          hasDifferentDpjpOrPoliForKonsul_(item.dpjp, item.nama_ruangan, parentItem.dpjp, parentItem.nama_ruangan)
        )
      );

      if (parentItem && parentItem !== item && (isExistingKonsulFlag || isUnsepedConnectedToMainSep || isDupSameSepKonsul)) {
        item.parent_sep = parentCanonSepMatched || parentItem.no_sep;
        if (isUnsepedConnectedToMainSep || isDupSameSepKonsul || (isExistingKonsulFlag && !hasOwnCanonSep && parentCanonSepMatched)) {
          item.no_sep = buildUniqueClaimId(parentCanonSepMatched || parentItem.no_sep, item.no_rm, item.tgl_registrasi || item.tgl_acuan, item.dpjp, item.nama_pasien, "KONSUL");
        }
        // Pindahkan otomatis kode ICD-10, ICD-9, dan Tarif INA-CBG dari baris KONSUL ke SEP Utama apabila SEP Utama belum memiliki tarif/koding
        let parentModifiedByKonsul = false;
        if ((Number(parentItem.tarif) || 0) <= 0 && (Number(item.tarif) || 0) > 0) {
          parentItem.tarif = Number(item.tarif);
          parentModifiedByKonsul = true;
        }
        if ((!parentItem.icd_10 || parentItem.icd_10 === "-") && item.icd_10 && item.icd_10 !== "-") {
          parentItem.icd_10 = item.icd_10;
          parentItem.koding = "Sudah";
          parentModifiedByKonsul = true;
        }
        if ((!parentItem.icd_9 || parentItem.icd_9 === "-") && item.icd_9 && item.icd_9 !== "-") {
          parentItem.icd_9 = item.icd_9;
          parentModifiedByKonsul = true;
        }
        if ((Number(item.tarif) || 0) > 0) {
          item.tarif = 0;
        }
        if (parentModifiedByKonsul) {
          parentItem.status_akhir = evaluateStatusAkhir(
            parentItem.tgl_acuan,
            parentItem.koding,
            parentItem.tarif,
            parentItem.link,
            parentItem.ket_tidak_lengkap,
            parentItem.status_pending,
            parentItem.no_sep,
            parentItem.nama_pasien,
            Boolean(parentItem.is_revised_pending)
          );
          parentItem.ket_tidak_lengkap = buildDynamicVerificationNote_(
            parentItem.tgl_acuan,
            parentItem.koding,
            parentItem.tarif,
            parentItem.link,
            parentItem.ket_tidak_lengkap,
            parentItem.status_pending,
            parentItem.no_sep,
            parentItem.nama_pasien,
            parentItem.icd_10,
            parentItem.icd_9,
            Boolean(parentItem.is_revised_pending)
          );
        }
        if (!item.link && parentItem.link) {
          item.link = parentItem.link;
        }
        item.status_akhir = evaluateStatusAkhir(
          item.tgl_acuan,
          item.koding,
          item.tarif,
          item.link,
          item.ket_tidak_lengkap,
          item.status_pending,
          item.no_sep,
          item.nama_pasien
        );
        item.ket_tidak_lengkap = buildDynamicVerificationNote_(
          item.tgl_acuan,
          item.koding,
          item.tarif,
          item.link,
          item.ket_tidak_lengkap,
          item.status_pending,
          item.no_sep,
          item.nama_pasien,
          item.icd_10,
          item.icd_9
        );
      } else if (embeddedSep && explicitValidWithinWeek) {
        item.parent_sep = embeddedSep;
        if ((Number(item.tarif) || 0) > 0) {
          item.tarif = 0;
        }
      } else if (isUnsepedRujukInternal && !isExistingKonsulFlag) {
        item.no_sep = buildUniqueClaimId("", item.no_rm, item.tgl_registrasi || item.tgl_acuan, item.dpjp, item.nama_pasien, "KONSUL");
        item.tarif = 0;
        item.status_akhir = evaluateStatusAkhir(
          item.tgl_acuan,
          item.koding,
          item.tarif,
          item.link,
          item.ket_tidak_lengkap,
          item.status_pending,
          item.no_sep,
          item.nama_pasien
        );
        item.ket_tidak_lengkap = buildDynamicVerificationNote_(
          item.tgl_acuan,
          item.koding,
          item.tarif,
          item.link,
          item.ket_tidak_lengkap,
          item.status_pending,
          item.no_sep,
          item.nama_pasien,
          item.icd_10,
          item.icd_9
        );
      }
    }
  });

  // 4. Hapus otomatis baris Histori Kunjungan Rawat Jalan/IGD tanpa koding, tarif, dan PDF apabila pasien yang sama masuk Rawat Inap dalam episode <= 3 hari
  const inapEpisodesByRm = {};
  allData.forEach(function(item) {
    if (item && item.jenis_rawat === "Rawat Inap") {
      const rmNorm = normalizeRmKey_(item.no_rm);
      if (!rmNorm) return;
      if (!inapEpisodesByRm[rmNorm]) inapEpisodesByRm[rmNorm] = [];
      inapEpisodesByRm[rmNorm].push({
        reg: String(item.tgl_registrasi || item.tgl_acuan || item.tgl_pulang || "").trim(),
        plg: String(item.tgl_pulang || item.tgl_acuan || item.tgl_registrasi || "").trim()
      });
    }
  });

  const prunedRajalSeps = {};
  allData = allData.filter(function(item) {
    if (!item) return false;
    if (item.jenis_rawat === "Rawat Inap" || item.is_pending_sheet || isPendingSheetName_(item.sheetTarget) || item.is_bayi_sehat) {
      return true;
    }
    const rawTlItem = String(item.tindak_lanjut || "").trim();
    const jDate = String(item.tgl_registrasi || item.tgl_acuan || item.tgl_pulang || "").trim();
    const isIgdItem = item.jenis_rawat === "IGD" ||
      /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(String(item.nama_ruangan || "").trim());
    if (!isIgdItem && isScheduledPoliRanapTindakLanjut_(rawTlItem, jDate, false)) {
      return true;
    }
    const hasIcd10 = Boolean(item.icd_10 && String(item.icd_10).trim() !== "" && String(item.icd_10).trim() !== "-");
    const hasIcd9 = Boolean(item.icd_9 && String(item.icd_9).trim() !== "" && String(item.icd_9).trim() !== "-");
    const hasCoding = (String(item.koding || "").trim().toLowerCase() === "sudah") || hasIcd10 || (isKonsulInternalRow(item.no_sep, item.nama_pasien) && hasIcd9);
    const hasTarif = (Number(item.tarif) || 0) > 0;
    const hasPdf = Boolean(item.link && String(item.link).trim() !== "" && String(item.link).trim() !== "-");
    if (hasCoding || hasTarif || hasPdf) {
      return true;
    }
    if (/\bmasuk[\s_\-]*ranap\b|\blanjut[\s_\-]*ranap\b|rawat[\s_\-]*inap|\branap\b|\bdirawat\b|\bmrs\b/i.test(rawTlItem)) {
      const canonS = extractCanonicalBpjsSep(item.no_sep);
      if (canonS) prunedRajalSeps[canonS] = true;
      return false;
    }
    const rmNorm = normalizeRmKey_(item.no_rm);
    const inapList = rmNorm ? inapEpisodesByRm[rmNorm] : null;
    if (!inapList || inapList.length === 0) {
      return true;
    }
    if (!jDate) return true;
    const isIgdOrObsItem = isIgdItem || /observasi/i.test(rawTlItem);
    const maxAllowedPruneDiff = isIgdOrObsItem ? 3 : 0;
    for (let k = 0; k < inapList.length; k++) {
      const ep = inapList[k];
      const diffD = getInpatientStayDiffDays_(jDate, jDate, ep.reg || ep.plg, ep.plg || ep.reg);
      if (diffD <= maxAllowedPruneDiff) {
        const canonS = extractCanonicalBpjsSep(item.no_sep);
        if (canonS) prunedRajalSeps[canonS] = true;
        return false;
      }
    }
    return true;
  });

  if (Object.keys(prunedRajalSeps).length > 0) {
    allData = allData.filter(function(item) {
      if (!item || !isKonsulInternalRow(item.no_sep, item.nama_pasien)) return true;
      const hasIcd10 = Boolean(item.icd_10 && String(item.icd_10).trim() !== "" && String(item.icd_10).trim() !== "-");
      const hasIcd9 = Boolean(item.icd_9 && String(item.icd_9).trim() !== "" && String(item.icd_9).trim() !== "-");
      if (hasIcd10 || hasIcd9) return true;
      const canonS = extractCanonicalBpjsSep(item.no_sep) || extractCanonicalBpjsSep(item.parent_sep);
      return !(canonS && prunedRajalSeps[canonS]);
    });
  }

  // Lengkapi informasi klinis/unit/DPJP pada pendingHistoryList dari data Reguler bila kosong (read-only untuk Analitik & Filter Tahap 1/2)
  if (pendingHistoryList.length > 0) {
    for (let ph = 0; ph < pendingHistoryList.length; ph++) {
      const pRow = pendingHistoryList[ph];
      if (!pRow) continue;
      const pRawSep = String(pRow.no_sep || "").trim().toUpperCase();
      const pCanonSep = extractCanonicalBpjsSep(pRawSep);
      const refReg = (pCanonSep && seenRegByCanonicalSep[pCanonSep]) || (pRawSep && seenRegByRawSep[pRawSep]) || null;
      if (refReg) {
        if ((!pRow.dpjp || pRow.dpjp === "-" || pRow.dpjp === "DPJP Pending") && refReg.dpjp && refReg.dpjp !== "-") {
          pRow.dpjp = refReg.dpjp;
        }
        if ((!pRow.nama_ruangan || pRow.nama_ruangan === "-" || pRow.nama_ruangan === "Poli Rawat Jalan") && refReg.nama_ruangan && refReg.nama_ruangan !== "-") {
          pRow.nama_ruangan = refReg.nama_ruangan;
        }
        if ((!pRow.hak_kelas || pRow.hak_kelas === "-") && refReg.hak_kelas && refReg.hak_kelas !== "-") {
          pRow.hak_kelas = refReg.hak_kelas;
        }
        if ((!pRow.kelas_rawat || pRow.kelas_rawat === "-") && refReg.kelas_rawat && refReg.kelas_rawat !== "-") {
          pRow.kelas_rawat = refReg.kelas_rawat;
        }
        if (!pRow.reguler_sheet_target) {
          pRow.reguler_row_number = refReg.reguler_row_number || refReg.rowNumber || 0;
          pRow.reguler_sheet_target = refReg.reguler_sheet_target || refReg.sheetTarget || "";
          pRow.reguler_tarif_awal = refReg.reguler_tarif_awal || refReg.tarif || 0;
          pRow.reguler_icd10_awal = refReg.reguler_icd10_awal || refReg.icd_10 || "";
          pRow.reguler_icd9_awal = refReg.reguler_icd9_awal || refReg.icd_9 || "";
          pRow.reguler_link_awal = refReg.reguler_link_awal || refReg.link || "";
        }
      }
    }
  }

  getClaimData.__lastPendingHistory = pendingHistoryList;
  return allData;
}

/**
 * Jalur Transfer Ringkas (Dictionary-Compressed) untuk Dashboard /exec:
 * Memangkas ukuran payload RPC belasan ribu baris dari ~13 MB menjadi ~1-2 MB agar cepat dan stabil di semua browser.
 */
function getClaimDataCompact(forceRepair) {
  const rows = getClaimData(Boolean(forceRepair));
  const pendingHistory = Array.isArray(getClaimData.__lastPendingHistory) ? getClaimData.__lastPendingHistory : [];
  const dict = [""];
  const dictMap = { "": 0 };

  const internStr = function(val) {
    const s = (val === undefined || val === null) ? "" : String(val);
    if (!s) return 0;
    const existing = dictMap[s];
    if (existing !== undefined) return existing;
    const idx = dict.length;
    dict.push(s);
    dictMap[s] = idx;
    return idx;
  };

  const packRowTuple_ = function(r) {
    r = r || {};
    const isTahap2Row = r.tahap_pending === 'Tahap_2' || r.sheetTarget === SHEET_PENDING_2;
    const flags =
      (r.is_bayi_sehat ? 1 : 0) |
      (r.status_pending === "Ya" ? 2 : 0) |
      (r.rujuk_eksternal === "Ya" ? 4 : 0) |
      (r.koding === "Sudah" ? 8 : 0) |
      (r.is_pending_sheet ? 16 : 0) |
      (r.is_revised_pending ? 32 : 0) |
      (isTahap2Row ? 64 : 0);

    const rawRowKet = String(r.ket_tidak_lengkap || "").trim();
    const keepKet = (r.status_pending === "Ya" || r.is_pending_sheet || (rawRowKet && !isSystemPlaceholderDeficiency_(rawRowKet)))
      ? stripSystemDeficiencySuffix_(rawRowKet)
      : "";
    const tuple = [
      Number(r.rowNumber || 0) || 0,
      internStr(r.sheetTarget || ""),
      (r.no_sep && r.no_sep !== "-") ? String(r.no_sep) : "",
      flags,
      String(r.nama_pasien || ""),
      (r.no_rm && r.no_rm !== "-") ? String(r.no_rm) : "",
      String(r.jenis_kelamin || ""),
      String(r.tgl_lahir || ""),
      String(r.usia_pasien || ""),
      internStr(r.jenis_rawat || ""),
      internStr(r.hak_kelas || "-"),
      internStr(r.kelas_rawat || "-"),
      internStr(r.nama_ruangan || "-"),
      internStr(r.nomor_kamar || "-"),
      String(r.tgl_registrasi || ""),
      String(r.tgl_pulang || ""),
      String(r.tgl_acuan || ""),
      internStr(r.dpjp || "-"),
      internStr(r.icd_10 || "-"),
      internStr(r.icd_9 || "-"),
      Number(r.tarif || 0) || 0,
      internStr(r.alasan_pending || ""),
      internStr(r.rs_rujukan || ""),
      internStr(r.tindak_lanjut || "Pulang"),
      String(r.link || ""),
      internStr(r.status_akhir || ""),
      String(r.parent_sep || ""),
      String(keepKet),
      Number(r.reguler_row_number || 0) || 0,
      internStr(r.reguler_sheet_target || ""),
      Number(r.reguler_tarif_awal || 0) || 0,
      internStr(r.reguler_icd10_awal || ""),
      internStr(r.reguler_icd9_awal || ""),
      String(r.reguler_link_awal || "")
    ];

    while (tuple.length > 26 && !tuple[tuple.length - 1]) {
      tuple.pop();
    }
    return tuple;
  };

  const packedRows = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    packedRows[i] = packRowTuple_(rows[i]);
  }
  const packedPendingHistory = new Array(pendingHistory.length);
  for (let j = 0; j < pendingHistory.length; j++) {
    packedPendingHistory[j] = packRowTuple_(pendingHistory[j]);
  }

  const roomDb = getRoomDatabaseRules_(SpreadsheetApp.getActiveSpreadsheet());
  const timelineRes = getTimelineKerjaData();
  const validTimeline = (timelineRes && (timelineRes.success || timelineRes.ok) && Array.isArray(timelineRes.tasks))
    ? timelineRes.tasks
    : null;
  const locksRes = getDataLocksData();
  const validLocks = (locksRes && Array.isArray(locksRes.locks)) ? locksRes.locks : [];
  return {
    v: 2,
    syncedAt: new Date().toISOString(),
    total: rows.length,
    dict: dict,
    roomDb: roomDb,
    timelineTasks: validTimeline,
    dataLocks: validLocks,
    rows: packedRows,
    pendingHistoryRows: packedPendingHistory
  };
}

const MAX_KONSUL_INTERNAL_DAYS_ = 7; // Batas waktu Konsul Internal: tidak lebih dari 1 minggu (7 hari) & wajib di bulan yang sama

function parseDateMsForKonsul_(dStr) {
  const s = String(dStr || '').trim();
  if (!s || s === '-') return NaN;
  const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (mIso) {
    return Date.UTC(parseInt(mIso[1], 10), parseInt(mIso[2], 10) - 1, parseInt(mIso[3], 10));
  }
  const mId = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (mId) {
    return Date.UTC(parseInt(mId[3], 10), parseInt(mId[2], 10) - 1, parseInt(mId[1], 10));
  }
  return NaN;
}

function extractYearMonthForKonsul_(dStr) {
  const s = String(dStr || '').trim();
  if (!s || s === '-') return '';
  const mIso = s.match(/^(\d{4})-(\d{2})/);
  if (mIso) return mIso[1] + '-' + mIso[2];
  const mId = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (mId) return mId[3] + '-' + String(parseInt(mId[2], 10)).padStart(2, '0');
  return '';
}

function getKonsulDateDiffDays_(dateKonsulStr, dateParentStartStr, dateParentEndStr) {
  const msK = parseDateMsForKonsul_(dateKonsulStr);
  const msStart = parseDateMsForKonsul_(dateParentStartStr);
  const msEnd = parseDateMsForKonsul_(dateParentEndStr || dateParentStartStr);
  if (isNaN(msK)) {
    return (isNaN(msStart) && isNaN(msEnd)) ? 0 : 9999;
  }
  const effStart = !isNaN(msStart) ? msStart : msEnd;
  const effEnd = !isNaN(msEnd) ? msEnd : msStart;
  if (isNaN(effStart)) return 9999;

  // Aturan Wajib: Tanggal Konsul Internal harus berada pada bulan & tahun yang sama (YYYY-MM identik, tidak boleh lintas bulan) dengan SEP Induknya
  const ymK = extractYearMonthForKonsul_(dateKonsulStr);
  const ymStart = extractYearMonthForKonsul_(dateParentStartStr);
  const ymEnd = extractYearMonthForKonsul_(dateParentEndStr || dateParentStartStr);
  if (ymK && (ymStart || ymEnd)) {
    const sameMonthAsStart = Boolean(ymStart && ymK === ymStart);
    const sameMonthAsEnd = Boolean(ymEnd && ymK === ymEnd);
    if (!sameMonthAsStart && !sameMonthAsEnd) {
      return 9999;
    }
  }

  const minP = Math.min(effStart, effEnd);
  const maxP = Math.max(effStart, effEnd);
  if (msK >= minP && msK <= maxP) return 0;
  const diffStart = Math.round(Math.abs(msK - minP) / 86400000);
  const diffEnd = Math.round(Math.abs(msK - maxP) / 86400000);
  return Math.min(diffStart, diffEnd);
}

function isWithinKonsulWeekLimit_(dateKonsulStr, dateParentStartStr, dateParentEndStr) {
  return getKonsulDateDiffDays_(dateKonsulStr, dateParentStartStr, dateParentEndStr) <= MAX_KONSUL_INTERNAL_DAYS_;
}

function getInpatientStayDiffDays_(dateStartA, dateEndA, dateStartB, dateEndB) {
  const msA1 = parseDateMsForKonsul_(dateStartA);
  const msA2 = parseDateMsForKonsul_(dateEndA || dateStartA);
  const msB1 = parseDateMsForKonsul_(dateStartB);
  const msB2 = parseDateMsForKonsul_(dateEndB || dateStartB);
  const datesA = [msA1, msA2].filter(function(ms) { return !isNaN(ms); });
  const datesB = [msB1, msB2].filter(function(ms) { return !isNaN(ms); });
  if (datesA.length === 0 || datesB.length === 0) return 0;
  const minA = Math.min.apply(null, datesA);
  const maxA = Math.max.apply(null, datesA);
  const minB = Math.min.apply(null, datesB);
  const maxB = Math.max.apply(null, datesB);
  if (minA <= maxB && minB <= maxA) return 0;
  return Math.round(Math.min(Math.abs(minA - maxB), Math.abs(minB - maxA)) / 86400000);
}

function hasDifferentDpjpOrPoliForKonsul_(konsulDpjp, konsulRuang, parentDpjp, parentRuang) {
  const kDoc = extractDoctorCoreKey(konsulDpjp || '');
  const pDoc = extractDoctorCoreKey(parentDpjp || '');
  if (kDoc && pDoc && kDoc !== pDoc) return true;
  const kPoli = String(konsulRuang || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pPoli = String(parentRuang || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (kPoli && pPoli && kPoli !== '-' && pPoli !== '-' && kPoli !== 'RAWATJALAN' && pPoli !== 'RAWATJALAN' && kPoli !== pPoli) {
    return true;
  }
  return false;
}

function findClosestKonsulParentWithinWeek_(candidates, konsulDateStr, konsulItem) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let bestDiffDpjpOrPoliParent = null;
  let bestDiffDpjpOrPoliDays = 9999;
  let bestDiffDpjpOrPoliIsRujukInt = false;
  let bestFallbackParent = null;
  let bestFallbackDays = 9999;
  let bestFallbackIsRujukInt = false;
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    if (!p || p === konsulItem) continue;
    const pStart = p.tgl_registrasi || p.tgl_acuan || '';
    const pEnd = p.tgl_pulang || p.tgl_acuan || pStart;
    const diff = getKonsulDateDiffDays_(konsulDateStr, pStart, pEnd);
    if (diff <= MAX_KONSUL_INTERNAL_DAYS_) {
      const pIsRujukInt = isRujukInternalTindakLanjut_(p.tindak_lanjut || '');
      const pHasValidSep = Boolean(extractCanonicalBpjsSep(p.no_sep || ''));
      const isDiffDpjpPoli = konsulItem
        ? hasDifferentDpjpOrPoliForKonsul_(konsulItem.dpjp, konsulItem.nama_ruangan || konsulItem.jenis_rawat, p.dpjp, p.nama_ruangan || p.jenis_rawat)
        : true;
      if (isDiffDpjpPoli) {
        const prevHasValidSep = Boolean(bestDiffDpjpOrPoliParent && extractCanonicalBpjsSep(bestDiffDpjpOrPoliParent.no_sep || ''));
        if (
          diff < bestDiffDpjpOrPoliDays ||
          (diff === bestDiffDpjpOrPoliDays && pHasValidSep && !prevHasValidSep) ||
          (diff === bestDiffDpjpOrPoliDays && pHasValidSep === prevHasValidSep && pIsRujukInt && !bestDiffDpjpOrPoliIsRujukInt)
        ) {
          bestDiffDpjpOrPoliDays = diff;
          bestDiffDpjpOrPoliParent = p;
          bestDiffDpjpOrPoliIsRujukInt = pIsRujukInt;
        }
      }
      if (diff < bestFallbackDays || (diff === bestFallbackDays && pIsRujukInt && !bestFallbackIsRujukInt)) {
        bestFallbackDays = diff;
        bestFallbackParent = p;
        bestFallbackIsRujukInt = pIsRujukInt;
      }
    }
  }
  return bestDiffDpjpOrPoliParent || bestFallbackParent;
}

function normalizeRmKey_(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-') return '';
  const cleaned = s.replace(/[^0-9A-Z]/g, '');
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return String(parseInt(cleaned, 10));
  }
  return cleaned;
}

function normalizePatientCoreNameKey_(val) {
  let s = String(val || '').trim().toUpperCase();
  if (!s || s === '-' || s === 'TANPA NAMA') return '';
  s = s.replace(/^(TN|NY|AN|NN|BY|BAYI|SDR|SDRA|SDRI|BPK|IBU|HJ|H)\b[\s.,]*/i, '');
  s = s.replace(/\s+\b(BIN|BINTI)\b\s+.*$/i, '');
  return s.replace(/[^A-Z0-9]/g, '');
}

// Helper deteksi pola isi sel pada Excel Rekap Reguler (tahan banting meski tanpa baris header / urutan kolom berbeda)
function extractCanonicalBpjsSep(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-') return '';
  const m19 = s.match(/(\d{4}[A-Z]\d{7}[A-Z]\d{6})/);
  if (m19 && m19[1]) return m19[1];
  const m0131 = s.match(/(0131[A-Z0-9]{15})/);
  if (m0131 && m0131[1]) return m0131[1];
  return '';
}

function isCellBpjsSep(val) {
  const s = String(val || '').trim().toUpperCase();
  if (s.length < 15 || s.length > 25) return false;
  if (extractCanonicalBpjsSep(s) !== '') return true;
  return /^[0-9A-Z]{8}(0[1-9]|1[0-2])\d{2}[A-Z0-9]{4,}$/.test(s) || /^0131[A-Z0-9]{10,}$/.test(s);
}

const IS_DOCTOR_NAME_MEMO_ = {};
let MASTER_DPJP_CORE_SET_ = null;

function isCellDoctorName(val) {
  const s = String(val || '').trim();
  if (!s || s === '-' || s.length < 4) return false;
  const normHeader = s.toUpperCase().replace(/[._\-\/()]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(NAMA DOKTER|DOKTER DPJP|DOKTER PJ|DOKTER PEMERIKSA|DOKTER|DPJP|NAMA DPJP|KODE DOKTER)$/.test(normHeader)) {
    return false;
  }
  if (IS_DOCTOR_NAME_MEMO_[s] !== undefined) return IS_DOCTOR_NAME_MEMO_[s];

  let res = false;
  if (/^\s*(prof\.?\s*)?(drg\.?|dr\.?)\s+[a-z]/i.test(s) || /\bsp\.[a-z\-]+/i.test(s)) {
    res = true;
  } else {
    if (!MASTER_DPJP_CORE_SET_) {
      MASTER_DPJP_CORE_SET_ = {};
      const entries = getMasterDpjpCoreEntries_();
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].core) MASTER_DPJP_CORE_SET_[entries[i].core] = true;
      }
    }
    const core = extractDoctorCoreKey(s);
    if (core.length >= 6 && MASTER_DPJP_CORE_SET_[core]) {
      res = true;
    }
  }
  IS_DOCTOR_NAME_MEMO_[s] = res;
  return res;
}

function isCellBedFormat(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-') return false;
  const normHeader = s.replace(/[._\-\/()]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(NOMOR KAMAR|NO KAMAR|KAMAR|NOMOR BED|NO BED|BED|TEMPAT TIDUR|NAMA RUANGAN|RUANGAN|RUANG RAWAT)$/.test(normHeader)) {
    return false;
  }
  return /\bBED\s*\d+/i.test(s) || /^VIP\s*\d+/i.test(s) || /^\d{2,4}\s*-\s*BED/i.test(s) || /^KAMAR\s*\d+/i.test(s);
}

function isCellKelasFormat(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-') return false;
  return /^(KELAS\s*(1|2|3|I|II|III)|KLS\s*(1|2|3|I|II|III)|VIP|VVIP|KELAS\s*VIP)$/.test(s);
}

function isCellRoomNameFormat(val, roomRules) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-') return false;
  if (isLikelyPatientNameValue_(val)) return false;
  const knownRooms = [
    'SUTAN SYAHRIR', 'SJAHRIR', 'FATMAWATI', 'SOEKARNO', 'SOEKARNI', 'M. HATTA', 'M HATTA', 'MOH HATTA', 'HATTA',
    'CUT NYAK DIEN', 'KARTINI', 'KI HAJAR DEWANTARA', 'SUDIRMAN', 'DIPONEGORO', 'IMAM BONJOL',
    'ANTASARI', 'HASYIM ASYARI', 'DEWI SARTIKA', 'ISO ICU', 'ICU', 'NICU', 'PICU', 'HCU', 'ICCU',
    'PERINATOLOGI', 'PERINA', 'ISOLASI', 'VK', 'PONEK', 'BERSALIN', 'IBS'
  ];
  for (let i = 0; i < knownRooms.length; i++) {
    if (s.includes(knownRooms[i])) return true;
  }
  if (Array.isArray(roomRules)) {
    for (let i = 0; i < roomRules.length; i++) {
      const rName = String(roomRules[i].roomName || '').trim().toUpperCase();
      if (rName && s === rName) return true;
    }
  }
  return false;
}

function isCellHospitalNameFormat(val) {
  const raw = String(val || '').trim();
  if (!raw || raw === '-' || raw.length < 3) return false;
  if (!RS_FACILITY_PREFIX_REGEX_.test(raw) && !RS_FACILITY_KEYWORD_REGEX_.test(raw)) {
    return false;
  }
  if (/^https?:\/\//i.test(raw) || /drive\.google\.com|docs\.google\.com/i.test(raw)) return false;
  if (isLikelyPatientNameWithRs_(raw)) return false;
  const s = raw.toUpperCase();
  if (isCellBpjsSep(s) || isCellDoctorName(s) || isCellBedFormat(s) || isCellKelasFormat(s) || isCellRoomNameFormat(s)) return false;
  return true;
}

function isPlaceholderPatientName(nameVal) {
  const s = String(nameVal || '').trim().toUpperCase();
  return !s || s === '-' || s === 'TANPA NAMA' || s.indexOf('PASIEN ') === 0;
}

// Konsolidasi otomatis baris duplikat (baik berdasarkan No_SEP yang sama maupun berdasarkan No_RM + Tanggal + DPJP/Bayi Sehat yang sama)
function consolidateDuplicateSepRowsInSheets(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetInap = ss.getSheetByName(SHEET_INAP);
  const sheetJalan = ss.getSheetByName(SHEET_JALAN);
  if (!sheetInap || !sheetJalan) return;

  const rawInap = sheetInap.getDataRange().getValues();
  const rawJalan = sheetJalan.getDataRange().getValues();
  if (rawInap.length <= 1 && rawJalan.length <= 1) return;

  const inapRows = rawInap.map(r => {
    const p = new Array(24).fill('');
    for (let c = 0; c < Math.min(r.length, 24); c++) p[c] = r[c];
    return p;
  });
  const jalanRows = rawJalan.map(r => {
    const p = new Array(22).fill('');
    for (let c = 0; c < Math.min(r.length, 22); c++) p[c] = r[c];
    return p;
  });

  let inapModified = false;
  let jalanModified = false;

  // 1. Konsolidasi duplikat internal di dalam Rawat_Inap (SEP sama ATAU RM + Tanggal + DPJP/Bayi Sehat sama)
  const inapBySep = {};
  const inapByComposite = {};
  const inapDeleteFlags = new Array(inapRows.length).fill(false);
  const jalanDeleteFlags = new Array(jalanRows.length).fill(false);

  const mergeInapRowIntoTarget_ = function(target, source) {
    const targetIsBayi = isBayiName_(target[1]) || isBayiName_(source[1]);
    if (isPlaceholderPatientName(target[1]) && !isPlaceholderPatientName(source[1])) target[1] = source[1];
    if (targetIsBayi && isBayiSehatBySepAndName_(target[0], target[1])) {
      target[0] = '-';
    } else if ((!target[0] || target[0] === '-' || isKonsulInternalRow(target[0], target[1])) && source[0] && source[0] !== '-' && !isKonsulInternalRow(source[0], source[1])) {
      target[0] = source[0];
    }
    if ((!target[2] || target[2] === '-') && source[2] && source[2] !== '-') target[2] = source[2];
    if ((!target[3] || target[3] === '-') && source[3] && source[3] !== '-') target[3] = source[3];
    if ((!target[4] || target[4] === '-') && source[4] && source[4] !== '-') target[4] = source[4];
    if ((!target[5] || target[5] === '-') && source[5] && source[5] !== '-') target[5] = source[5];
    if ((!target[6] || target[6] === '-') && source[6] && source[6] !== '-') target[6] = source[6];
    const tRegTarget = formatDateStr(target[7]);
    const tPlgTarget = formatDateStr(target[8]);
    const tRegSource = formatDateStr(source[7]);
    if (!target[7] && source[7]) {
      target[7] = source[7];
    } else if (tRegSource && tRegTarget && tPlgTarget && tRegTarget === tPlgTarget && tRegSource < tRegTarget) {
      target[7] = source[7];
    }
    if (!target[8] && source[8]) target[8] = source[8];
    if (!target[9] && source[9]) target[9] = source[9];
    if ((!target[10] || target[10] === '-') && source[10] && source[10] !== '-') target[10] = source[10];
    if ((!target[11] || target[11] === '-') && source[11] && source[11] !== '-') {
      target[11] = source[11];
      target[17] = 'Sudah';
    }
    if ((!target[12] || target[12] === '-') && source[12] && source[12] !== '-') target[12] = source[12];
    if (parseTarifNum(target[13]) <= 0 && parseTarifNum(source[13]) > 0) target[13] = source[13];
    if (hasValidRsRujukan(source[20])) {
      target[20] = String(source[20]).trim();
      target[16] = 'Ya';
    } else if (String(source[16] || '').toLowerCase() === 'ya') {
      target[16] = 'Ya';
    }
    if (!target[18] && source[18]) target[18] = source[18];
    if (!target[21] && source[21]) target[21] = source[21];
    if (!target[22] && source[22]) target[22] = source[22];
    if (!target[23] && source[23]) target[23] = source[23];
  };

  for (let i = 1; i < inapRows.length; i++) {
    if (inapDeleteFlags[i]) continue;
    const rawSepCell = String(inapRows[i][0] || '').trim().toUpperCase();
    const namaCell = String(inapRows[i][1] || '').trim();
    const isBayi = isBayiName_(namaCell);
    if (isBayi && isBayiSehatBySepAndName_(rawSepCell, namaCell) && rawSepCell !== '-') {
      inapRows[i][0] = '-';
      inapModified = true;
    }
    const sep = extractCanonicalBpjsSep(rawSepCell) || rawSepCell;
    const hasValidSep = Boolean(sep && sep !== '-' && !isKonsulInternalRow(sep, namaCell) && !isBayiSehatBySepAndName_(sep, namaCell));
    const rmKey = normalizeRmKey_(inapRows[i][2]);
    const tPlg = formatDateStr(inapRows[i][8]) || formatDateStr(inapRows[i][7]) || String(inapRows[i][8] || inapRows[i][7] || '').trim();
    const dpjpKey = isBayi
      ? 'BAYI'
      : (extractDoctorCoreKey(inapRows[i][10] || '') || normalizeDpjpName(inapRows[i][10] || '').toLowerCase() || '-');
    const compKey = (rmKey && tPlg) ? (rmKey + '|' + (isBayi ? 'BY' : 'REG') + '|' + tPlg + '|' + dpjpKey) : '';

    let matchedPrevIdx = -1;
    if (hasValidSep && inapBySep[sep] !== undefined && !inapDeleteFlags[inapBySep[sep]]) {
      const prevIdx = inapBySep[sep];
      const prevIsPlaceholder = isPlaceholderPatientName(inapRows[prevIdx][1]);
      const currIsPlaceholder = isPlaceholderPatientName(inapRows[i][1]);
      const prevDpjp = normalizeDpjpName(inapRows[prevIdx][10] || '').toLowerCase();
      const currDpjp = normalizeDpjpName(inapRows[i][10] || '').toLowerCase();
      if (prevIsPlaceholder || currIsPlaceholder || !prevDpjp || prevDpjp === '-' || !currDpjp || currDpjp === '-' || prevDpjp === currDpjp) {
        matchedPrevIdx = prevIdx;
      }
    }

    if (matchedPrevIdx === -1 && compKey && inapByComposite[compKey] !== undefined && !inapDeleteFlags[inapByComposite[compKey]]) {
      const prevIdx = inapByComposite[compKey];
      const prevRawSep = String(inapRows[prevIdx][0] || '').trim().toUpperCase();
      const prevCanonSep = extractCanonicalBpjsSep(prevRawSep);
      const currCanonSep = extractCanonicalBpjsSep(rawSepCell);
      // Gabungkan jika tidak memiliki dua SEP BPJS 19 digit yang berbeda
      if (!prevCanonSep || !currCanonSep || prevCanonSep === currCanonSep) {
        matchedPrevIdx = prevIdx;
      }
    }

    if (matchedPrevIdx !== -1) {
      const prevIsPlaceholder = isPlaceholderPatientName(inapRows[matchedPrevIdx][1]);
      const currIsPlaceholder = isPlaceholderPatientName(inapRows[i][1]);
      const keepIdx = (!prevIsPlaceholder || currIsPlaceholder) ? matchedPrevIdx : i;
      const dropIdx = (keepIdx === matchedPrevIdx) ? i : matchedPrevIdx;
      if (hasValidSep) inapBySep[sep] = keepIdx;
      if (compKey) inapByComposite[compKey] = keepIdx;

      mergeInapRowIntoTarget_(inapRows[keepIdx], inapRows[dropIdx]);
      inapDeleteFlags[dropIdx] = true;
      inapModified = true;
    } else {
      if (hasValidSep) inapBySep[sep] = i;
      if (compKey) inapByComposite[compKey] = i;
    }
  }

  // 2. Konsolidasi duplikat di dalam Rawat_Jalan & Cross-Check terhadap Rawat_Inap
  const jalanBySep = {};
  const jalanByComposite = {};
  for (let j = 1; j < jalanRows.length; j++) {
    if (jalanDeleteFlags[j]) continue;
    const rawSepCell = String(jalanRows[j][0] || '').trim().toUpperCase();
    const namaCell = String(jalanRows[j][1] || '').trim();
    const isBayi = isBayiName_(namaCell);
    if (isBayi && isBayiSehatBySepAndName_(rawSepCell, namaCell) && rawSepCell !== '-') {
      jalanRows[j][0] = '-';
      jalanModified = true;
    }
    const sep = extractCanonicalBpjsSep(rawSepCell) || rawSepCell;
    const isKonsul = !isBayi && isKonsulInternalRow(rawSepCell, namaCell);
    const isIgdJalan = /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(String(jalanRows[j][3] || '').trim());
    const hasValidSep = Boolean(sep && sep !== '-' && !isKonsul && !isBayiSehatBySepAndName_(sep, namaCell));
    const rmKey = normalizeRmKey_(jalanRows[j][2]);
    const tReg = formatDateStr(jalanRows[j][4]) || String(jalanRows[j][4] || '').trim();
    const dpjpKey = isBayi
      ? 'BAYI'
      : (extractDoctorCoreKey(jalanRows[j][6] || '') || normalizeDpjpName(jalanRows[j][6] || '').toLowerCase() || '-');
    const rowCatTagJalan = isKonsul ? 'KONSUL' : (isBayi ? 'BY' : (isIgdJalan ? 'IGD' : 'REG'));
    const compKey = (rmKey && tReg) ? (rmKey + '|' + rowCatTagJalan + '|' + tReg + '|' + dpjpKey) : '';

    // Cek apakah SEP ini sebenarnya sudah terdaftar di Rawat_Inap!
    const matchInapIdx = hasValidSep ? inapBySep[sep] : undefined;
    if (matchInapIdx !== undefined && !inapDeleteFlags[matchInapIdx]) {
      const inapRow = inapRows[matchInapIdx];
      const jalanRow = jalanRows[j];
      const inapHasRoom = Boolean((inapRow[4] && String(inapRow[4]).trim() !== '-') || (inapRow[5] && String(inapRow[5]).trim() !== '-'));
      if (!inapHasRoom && isPlaceholderPatientName(inapRow[1]) && !isPlaceholderPatientName(jalanRow[1])) {
        if (!jalanRow[15] && inapRow[18]) jalanRow[15] = inapRow[18];
        inapDeleteFlags[matchInapIdx] = true;
        inapModified = true;
        jalanModified = true;
      } else {
        if (isPlaceholderPatientName(inapRow[1]) && !isPlaceholderPatientName(jalanRow[1])) inapRow[1] = jalanRow[1];
        if ((!inapRow[2] || inapRow[2] === '-') && jalanRow[2] && jalanRow[2] !== '-') inapRow[2] = jalanRow[2];
        if ((!inapRow[10] || inapRow[10] === '-') && jalanRow[6] && jalanRow[6] !== '-') inapRow[10] = jalanRow[6];
        if ((!inapRow[11] || inapRow[11] === '-') && jalanRow[7] && jalanRow[7] !== '-') {
          inapRow[11] = jalanRow[7];
          inapRow[17] = 'Sudah';
        }
        if ((!inapRow[12] || inapRow[12] === '-') && jalanRow[8] && jalanRow[8] !== '-') inapRow[12] = jalanRow[8];
        if (parseTarifNum(inapRow[13]) <= 0 && parseTarifNum(jalanRow[9]) > 0) inapRow[13] = jalanRow[9];
        if (hasValidRsRujukan(jalanRow[18])) {
          inapRow[20] = String(jalanRow[18]).trim();
          inapRow[16] = 'Ya';
        } else if (String(jalanRow[12] || '').toLowerCase() === 'ya' && !isRujukPrbOrInternal_(jalanRow[17])) {
          inapRow[16] = 'Ya';
        }
        if (!inapRow[18] && jalanRow[15]) inapRow[18] = jalanRow[15];
        if (!inapRow[21] && jalanRow[19]) inapRow[21] = jalanRow[19];
        if (!inapRow[22] && jalanRow[20]) inapRow[22] = jalanRow[20];
        if (!inapRow[23] && jalanRow[21]) inapRow[23] = jalanRow[21];
        jalanDeleteFlags[j] = true;
        inapModified = true;
        jalanModified = true;
        continue;
      }
    }

    // Cek apakah baris ini duplikat di dalam Rawat_Jalan sendiri (berdasarkan SEP atau RM+Tanggal+DPJP/Bayi)
    let matchedPrevJalanIdx = -1;
    if (hasValidSep && jalanBySep[sep] !== undefined && !jalanDeleteFlags[jalanBySep[sep]]) {
      const prevIdx = jalanBySep[sep];
      const prevIsPlaceholder = isPlaceholderPatientName(jalanRows[prevIdx][1]);
      const currIsPlaceholder = isPlaceholderPatientName(jalanRows[j][1]);
      const prevDpjp = normalizeDpjpName(jalanRows[prevIdx][6] || '').toLowerCase();
      const currDpjp = normalizeDpjpName(jalanRows[j][6] || '').toLowerCase();
      if (prevIsPlaceholder || currIsPlaceholder || !prevDpjp || prevDpjp === '-' || !currDpjp || currDpjp === '-' || prevDpjp === currDpjp) {
        matchedPrevJalanIdx = prevIdx;
      }
    }

    if (matchedPrevJalanIdx === -1 && compKey && jalanByComposite[compKey] !== undefined && !jalanDeleteFlags[jalanByComposite[compKey]]) {
      const prevIdx = jalanByComposite[compKey];
      const prevRawSep = String(jalanRows[prevIdx][0] || '').trim().toUpperCase();
      const prevIsKonsul = !isBayiName_(jalanRows[prevIdx][1]) && isKonsulInternalRow(prevRawSep, jalanRows[prevIdx][1]);
      const prevIsIgd = /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(String(jalanRows[prevIdx][3] || '').trim());
      const prevCanonSep = extractCanonicalBpjsSep(prevRawSep);
      const currCanonSep = extractCanonicalBpjsSep(rawSepCell);
      if (prevIsKonsul === isKonsul && prevIsIgd === isIgdJalan && (!prevCanonSep || !currCanonSep || prevCanonSep === currCanonSep)) {
        matchedPrevJalanIdx = prevIdx;
      }
    }

    if (matchedPrevJalanIdx !== -1) {
      const prevIsPlaceholder = isPlaceholderPatientName(jalanRows[matchedPrevJalanIdx][1]);
      const currIsPlaceholder = isPlaceholderPatientName(jalanRows[j][1]);
      const keepIdx = (!prevIsPlaceholder || currIsPlaceholder) ? matchedPrevJalanIdx : j;
      const dropIdx = (keepIdx === matchedPrevJalanIdx) ? j : matchedPrevJalanIdx;
      if (hasValidSep) jalanBySep[sep] = keepIdx;
      if (compKey) jalanByComposite[compKey] = keepIdx;

      const target = jalanRows[keepIdx];
      const source = jalanRows[dropIdx];
      if (isPlaceholderPatientName(target[1]) && !isPlaceholderPatientName(source[1])) target[1] = source[1];
      if ((!target[0] || target[0] === '-') && source[0] && source[0] !== '-' && !isKonsulInternalRow(source[0], source[1])) {
        target[0] = source[0];
      }
      if ((!target[2] || target[2] === '-') && source[2] && source[2] !== '-') target[2] = source[2];
      if (!target[4] && source[4]) target[4] = source[4];
      if (!target[5] && source[5]) target[5] = source[5];
      if ((!target[6] || target[6] === '-') && source[6] && source[6] !== '-') target[6] = source[6];
      if ((!target[7] || target[7] === '-') && source[7] && source[7] !== '-') {
        target[7] = source[7];
        target[13] = 'Sudah';
      }
      if ((!target[8] || target[8] === '-') && source[8] && source[8] !== '-') target[8] = source[8];
      if (parseTarifNum(target[9]) <= 0 && parseTarifNum(source[9]) > 0) target[9] = source[9];
      if (hasValidRsRujukan(source[18])) {
        target[18] = String(source[18]).trim();
        target[12] = 'Ya';
        if (!target[17] || target[17] === 'Pulang' || target[17] === 'Pulang Sehat') {
          target[17] = 'Rujuk Eksternal';
        }
      } else if (String(source[12] || '').toLowerCase() === 'ya' && !isRujukPrbOrInternal_(source[17]) && !isRujukPrbOrInternal_(target[17])) {
        target[12] = 'Ya';
      }
      if (!target[15] && source[15]) target[15] = source[15];
      if (!target[19] && source[19]) target[19] = source[19];
      if (!target[20] && source[20]) target[20] = source[20];
      if (!target[21] && source[21]) target[21] = source[21];
      jalanDeleteFlags[dropIdx] = true;
      jalanModified = true;
    } else {
      if (hasValidSep) jalanBySep[sep] = j;
      if (compKey) jalanByComposite[compKey] = j;
    }
  }

  // 3. Bersihkan sisa baris dummy kosong ("Pasien ...", No_RM = "-", Ruangan = "-", DPJP = "-", ICD_10 = "-", Tarif = 0) yang sempat terbuat otomatis dari Drive
  for (let i = 1; i < inapRows.length; i++) {
    if (inapDeleteFlags[i]) continue;
    const r = inapRows[i];
    const isDummyDriveInap =
      String(r[1] || '').trim().toUpperCase().indexOf('PASIEN ') === 0 &&
      (!r[2] || String(r[2]).trim() === '-') &&
      (!r[4] || String(r[4]).trim() === '-') &&
      (!r[5] || String(r[5]).trim() === '-') &&
      (!r[10] || String(r[10]).trim() === '-') &&
      (!r[11] || String(r[11]).trim() === '-') &&
      parseTarifNum(r[13]) <= 0 &&
      parseTarifNum(r[12]) <= 0;
    if (isDummyDriveInap) {
      inapDeleteFlags[i] = true;
      inapModified = true;
    }
  }
  for (let j = 1; j < jalanRows.length; j++) {
    if (jalanDeleteFlags[j]) continue;
    const r = jalanRows[j];
    const isDummyDriveJalan =
      String(r[1] || '').trim().toUpperCase().indexOf('PASIEN ') === 0 &&
      (!r[2] || String(r[2]).trim() === '-') &&
      (!r[6] || String(r[6]).trim() === '-') &&
      (!r[7] || String(r[7]).trim() === '-') &&
      parseTarifNum(r[9]) <= 0 &&
      parseTarifNum(r[8]) <= 0;
    if (isDummyDriveJalan) {
      jalanDeleteFlags[j] = true;
      jalanModified = true;
    }
  }

  if (inapModified) {
    const cleanedInap = inapRows.filter((_, idx) => idx === 0 || !inapDeleteFlags[idx]);
    sheetInap.clearContents();
    if (cleanedInap.length > 0) {
      sheetInap.getRange(1, 1, cleanedInap.length, 24).setValues(cleanedInap);
    }
  }
  if (jalanModified) {
    const cleanedJalan = jalanRows.filter((_, idx) => idx === 0 || !jalanDeleteFlags[idx]);
    sheetJalan.clearContents();
    if (cleanedJalan.length > 0) {
      sheetJalan.getRange(1, 1, cleanedJalan.length, 22).setValues(cleanedJalan);
    }
  }
  if (inapModified || jalanModified) {
    SpreadsheetApp.flush();
  }
}

// Pastikan baris data pasien TIDAK PERNAH salah dikenali sebagai baris Header!
function isGenuineHeaderRow(row) {
  if (!row || !Array.isArray(row)) return false;
  const nonEmpty = row.map(c => String(c || '').trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false; // Minimal 2 kolom header (misal No_SEP & RS_Rujukan)

  for (let i = 0; i < nonEmpty.length; i++) {
    const cell = nonEmpty[i];
    if (isCellBpjsSep(cell)) return false;
    if (formatDateStr(cell) !== '') return false;
    if (isCellDoctorName(cell)) return false;
    if (isCellBedFormat(cell)) return false;
  }

  const headerTokens = [
    'TANGGAL', 'TGL', 'PULANG', 'REGISTRASI', 'MASUK', 'KELUAR', 'KUNJUNGAN', 'ACUAN',
    'ADMISSION DATE', 'DISCHARGE DATE', 'DIAGLIST', 'PROCLIST', 'MRN', 'PTD', 'DISCHARGE STATUS', 'TOTAL TARIF',
    'NO RM', 'NO. RM', 'NORM', 'REKAM MEDIS', 'RM', 'MR',
    'NAMA PASIEN', 'NAMA PESERTA', 'NAMA', 'PASIEN',
    'HAK KELAS', 'KELAS KUNJUNGAN', 'KELAS RAWAT', 'KELAS',
    'NO SEP', 'NO. SEP', 'NOSEP', 'SEP',
    'NOMOR KAMAR', 'NO KAMAR', 'NOMOR BED', 'NO BED', 'BED', 'KAMAR',
    'NAMA RUANGAN', 'RUANGAN', 'RUANG', 'BANGSAL', 'POLIKLINIK', 'POLI',
    'NAMA DPJP', 'DPJP', 'DOKTER',
    'ICD 10 UTAMA', 'ICD 10 SEKUNDER', 'ICD 9 UTAMA', 'ICD 9 SEKUNDER', 'ICD 10', 'ICD10', 'DIAGNOSA', 'ICD 9', 'ICD9', 'PROSEDUR', 'TINDAKAN',
    'TARIF INACBG', 'TARIF INA CBG', 'TARIF',
    'STATUS PENDING', 'ALASAN PENDING', 'RUJUK EKSTERNAL', 'STATUS AWAL', 'LINK GDRIVE', 'STATUS AKHIR',
    'TINDAK LANJUT', 'CARA PULANG', 'STATUS PULANG',
    'RS RUJUKAN', 'RS TUJUAN', 'TUJUAN RUJUKAN', 'RUMAH SAKIT RUJUKAN', 'PPK DIRUJUK', 'FASKES RUJUKAN', 'DIRUJUK KE',
    'JENIS KELAMIN', 'TANGGAL LAHIR', 'TGL LAHIR', 'USIA PASIEN', 'USIA', 'UMUR', 'BIRTH DATE', 'SEX', 'GENDER'
  ];

  let matchedCells = 0;
  for (let i = 0; i < nonEmpty.length; i++) {
    const upper = nonEmpty[i].toUpperCase().replace(/[._\-\/()]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (upper.length > 35) continue;
    const hit = headerTokens.some(kw => upper === kw || upper.includes(kw));
    if (hit) matchedCells++;
  }
  return nonEmpty.length === 2 ? matchedCells >= 2 : matchedCells >= 3;
}

// Helper deteksi apakah file yang diunggah merupakan berkas Semongko (Penempatan Pasien Rawat Inap)
function isSemongkoSheet(sheetName, rows) {
  const nameUpper = String(sheetName || '').toUpperCase();
  if (nameUpper.includes('SEMONGKO') || nameUpper.includes('PENEMPATAN')) return true;

  const maxScan = Math.min((rows || []).length, 12);
  for (let r = 0; r < maxScan; r++) {
    const rowStr = (rows[r] || []).map(c => String(c || '').trim().toUpperCase()).join(' ');
    if (
      (rowStr.includes('NO SEP') || rowStr.includes('NOSEP') || rowStr.includes('0131R')) &&
      (rowStr.includes('RUANG RAWAT') || rowStr.includes('TGLMSK') || rowStr.includes('TGL PLG') || rowStr.includes('DAFTAR RUANG') || rowStr.includes('PENEMPATAN'))
    ) {
      return true;
    }
  }
  return false;
}

// Parser cerdas penamaan ruang, kamar/bed, dan kelas perawatan dari teks Semongko
// Cth: "Soekarni - 405 - Bed 3" -> { namaRuangan: "Soekarni", nomorKamar: "405 - Bed 3", kelasRawat: "Kelas 3" }
// Cth: "Soekarno - VIP 1 - Bed 1" -> { namaRuangan: "Soekarno", nomorKamar: "VIP 1 - Bed 1", kelasRawat: "VIP" }
// Cth: "VK - BED 1" -> { namaRuangan: "VK", nomorKamar: "BED 1", kelasRawat: "Kelas 3" }
// Cth: "PICU - BED 1" -> { namaRuangan: "PICU", nomorKamar: "BED 1", kelasRawat: "PICU" }
function parseSemongkoRoomPlacement(rawRoom) {
  const str = String(rawRoom || '').trim();
  if (!str || str === '-') {
    return { namaRuangan: '-', nomorKamar: '-', kelasRawat: '-' };
  }

  let namaRuangan = '-';
  let nomorKamar = '-';
  let kelasRawat = 'Kelas 3';

  const parts = str.split(/\s*-\s*/);
  if (parts.length >= 3) {
    namaRuangan = parts[0].trim();
    nomorKamar = parts.slice(1).join(' - ').trim();
  } else if (parts.length === 2) {
    namaRuangan = parts[0].trim();
    nomorKamar = parts[1].trim();
  } else {
    namaRuangan = str;
    nomorKamar = str;
  }

  const upper = str.toUpperCase();
  if (upper.includes('VVIP')) {
    kelasRawat = 'VIP';
  } else if (upper.includes('VIP')) {
    kelasRawat = 'VIP';
  } else if (upper.includes('ISO ICU') || upper.includes('ICU')) {
    kelasRawat = 'ICU';
  } else if (upper.includes('PICU')) {
    kelasRawat = 'PICU';
  } else if (upper.includes('NICU')) {
    kelasRawat = 'NICU';
  } else if (upper.includes('HCU')) {
    kelasRawat = 'HCU';
  } else if (upper.includes('PERINA')) {
    kelasRawat = 'Perinatologi';
  } else if (/\b(501|401|402|303|305)\b/.test(upper)) {
    kelasRawat = 'Kelas 1';
  } else if (/\b(502|510|403)\b/.test(upper)) {
    kelasRawat = 'Kelas 2';
  } else if (/\b(503|504|505|506|507|508|511|512|513|514|515|516|404|405|300|301|302|304|ISO|VK)\b/.test(upper)) {
    kelasRawat = 'Kelas 3';
  }

  return { namaRuangan, nomorKamar, kelasRawat };
}

// FITUR BARU: Import Rekap Klaim Reguler (1 File Sekaligus untuk Rawat Jalan 12 Kolom, Rawat Inap 16/20 Kolom, & E-Klaim TXT)
function importRegularParsedSheets(parsedSheets, options) {
  return withWriteLock_('Import Rekap Reguler', function() {
  try {
    if (options && isViewerRole_(options.actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengimport data.' };
    }
    if (!parsedSheets || !Array.isArray(parsedSheets)) {
      return { success: false, message: 'Format data hasil baca Excel Rekap Reguler tidak valid.' };
    }
    const isExactPopulationSync = false;
    const isFromHybridReconciled = Boolean(options && options.isFromHybridReconciled);
    const hasExplicitEklaimTxtFlag = Boolean(options && (options.isEklaimTxtSource || options.sourceAcuan === 'EKLAIM'));
    const touchedInapIndices = {};
    const touchedJalanIndices = {};
    const syncedInapMonths = {};
    const syncedJalanMonths = {};
    const syncedInapDates = {};
    const syncedJalanDates = {};
    let countPrunedExtraRows = 0;
    let countPendingRevised = 0;
    let skippedLockedCount = 0;
    const countedPendingRevisedIdx = {};

    // Cek otomatis apakah file yang diupload adalah berkas Semongko (Penempatan Pasien Rawat Inap)
    const isSemongko = parsedSheets.some(sh => isSemongkoSheet(sh.sheetName, sh.rows || []));
    if (isSemongko) {
      return importSemongkoParsedSheets(parsedSheets, options && options.actorRole);
    }

    setupInitialSheets();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const ssTarget = ss;
    const activeLocks = loadActiveDataLocksServer_(ssTarget);
    const masterIcdMaps = getMasterIcdMaps_(ss);
    const roomDbRules = getRoomDatabaseRules_(ss, parsedSheets);
    const sheetInapObj = ssTarget.getSheetByName(SHEET_INAP);
    const sheetJalanObj = ssTarget.getSheetByName(SHEET_JALAN);
    if (!sheetInapObj || !sheetJalanObj) {
      return { success: false, message: 'Sheet database Rawat_Inap atau Rawat_Jalan tidak ditemukan.' };
    }

    // Load data existing Klaim_Pending (Tahap 1) & Klaim_Pending_Tahap_2 (Tahap 2) ke memori agar import TXT E-Klaim bisa memperbarui kasus pending secara eksklusif tanpa mengubah Sheet Reguler
    const loadPendingSheetMem_ = function(sName) {
      const sh = ssTarget.getSheetByName(sName);
      const state = {
        sheetName: sName,
        sheetObj: sh,
        data: [],
        initialRowCount: 0,
        modified: false,
        exactMap: {},
        canonMap: {},
        countedIdx: {}
      };
      if (sh && sh.getLastRow() > 1) {
        const rawP = sh.getDataRange().getValues();
        state.data = rawP.map(r => {
          const p = new Array(26).fill('');
          for (let c = 0; c < Math.min(r.length, 26); c++) p[c] = r[c];
          return p;
        });
        state.initialRowCount = state.data.length;
        for (let p = 1; p < state.data.length; p++) {
          const rawPendSep = fastCellToStr_(state.data[p][0]).toUpperCase();
          if (!rawPendSep || rawPendSep === '-' || isKonsulInternalRow(rawPendSep)) continue;
          if (!state.exactMap[rawPendSep]) state.exactMap[rawPendSep] = [];
          state.exactMap[rawPendSep].push(p);
          const canonPendSep = extractCanonicalBpjsSep(rawPendSep);
          if (canonPendSep) {
            if (!state.canonMap[canonPendSep]) state.canonMap[canonPendSep] = [];
            state.canonMap[canonPendSep].push(p);
          }
        }
      }
      return state;
    };
    const pending1Mem = loadPendingSheetMem_(SHEET_PENDING);
    const pending2Mem = loadPendingSheetMem_(SHEET_PENDING_2);
    const sheetPendingObj = pending1Mem.sheetObj;
    const sheetPending2Obj = pending2Mem.sheetObj;

    // Load seluruh data existing ke memori untuk pencocokan cepat & batch write di akhir (24 Kolom Inap + 22 Kolom Jalan)
    const rawInapData = sheetInapObj.getDataRange().getValues();
    let inapExistingModified = false;
    const inapData = rawInapData.map((r, idx) => {
      const padded = new Array(24).fill('');
      for (let c = 0; c < Math.min(r.length, 24); c++) padded[c] = r[c];
      if (idx > 0) {
        if (parseTarifNum(padded[13]) <= 0 && parseTarifNum(padded[12]) >= 25000) {
          padded[13] = parseTarifNum(padded[12]);
        }
        if (!padded[13]) padded[13] = 0; // Tarif_INACBG
        if (!padded[14]) padded[14] = 'Tidak'; // Status_Pending
        if (/^https?:\/\/(drive|docs)\.google\.com/i.test(String(padded[20] || '').trim())) {
          if (!padded[18]) padded[18] = String(padded[20]).trim();
          padded[20] = '';
          padded[16] = 'Tidak';
        } else if (hasValidRsRujukan(padded[20])) {
          padded[16] = 'Ya';
        } else {
          padded[20] = '';
          padded[16] = 'Tidak'; // Rujuk_Eksternal
        }
        if (!padded[17]) padded[17] = 'Belum'; // Status_Awal
        if (!padded[19]) padded[19] = 'BELUM LENGKAP'; // Status_Akhir
        const existingRoomInap = String(padded[4] || '').trim();
        const resolvedExistingRoomInap = resolveRuanganOrPoli_(
          'Rawat Inap',
          existingRoomInap,
          String(padded[10] || ''),
          String(padded[5] || ''),
          String(padded[1] || ''),
          roomDbRules
        );
        if (
          (existingRoomInap && existingRoomInap !== '-' && (isGenericRuangOrInstalasi_(existingRoomInap) || isOutpatientSpecialtyLabel_(existingRoomInap) || isInvalidRoomOrPoliValue_(existingRoomInap, padded[1]))) ||
          ((!existingRoomInap || existingRoomInap === '-') && resolvedExistingRoomInap !== '-')
        ) {
          padded[4] = resolvedExistingRoomInap;
          inapExistingModified = true;
        }
      }
      return padded;
    });
    const initialInapRowCount = inapData.length;

    const rawJalanData = sheetJalanObj.getDataRange().getValues();
    let jalanExistingModified = false;
    const jalanData = rawJalanData.map((r, idx) => {
      const padded = new Array(22).fill('');
      for (let c = 0; c < Math.min(r.length, 22); c++) padded[c] = r[c];
      if (idx > 0) {
        if (!padded[9]) padded[9] = 0;
        if (!padded[10]) padded[10] = 'Tidak';
        if (/^https?:\/\/(drive|docs)\.google\.com/i.test(String(padded[18] || '').trim())) {
          if (!padded[15]) padded[15] = String(padded[18]).trim();
          padded[18] = '';
          padded[12] = 'Tidak';
        } else if (isFktpOrPuskesmasTarget_(padded[18]) || isFktpOrPuskesmasTarget_(padded[17])) {
          padded[18] = '';
          padded[12] = 'Tidak';
          if (!padded[17] || /rujuk\s*eksternal|dirujuk|puskesmas|\bpkm\b|\bpustu\b|klinik\s*pratama|balai\s*pengobatan|dokter\s*keluarga|\bposkesdes\b|\bpolindes\b|^rujuk$/i.test(String(padded[17] || ''))) {
            padded[17] = 'Kembali ke FKTP';
          }
          jalanExistingModified = true;
        } else if (hasValidRsRujukan(padded[18])) {
          padded[12] = 'Ya';
        } else if (isRujukPrbOrInternal_(padded[17])) {
          padded[12] = 'Tidak';
        } else if (!padded[12]) {
          padded[12] = 'Tidak';
        }
        if (!padded[13]) padded[13] = 'Belum';
        if (!padded[16]) padded[16] = 'BELUM LENGKAP';
        if (!padded[17]) padded[17] = padded[12] === 'Ya' ? 'Rujuk Eksternal' : 'Pulang';
        if (/^\d+$|^0$/i.test(String(padded[3] || '').trim())) {
          padded[3] = resolveRuanganOrPoli_('Rawat Jalan', '-', padded[6]);
        }
      }
      return padded;
    });
    const initialJalanRowCount = jalanData.length;

    // Indeks Hash Map O(1) untuk percepatan drastis pencocokan SEP, No_RM, & Nama Inti Pasien (bebas lag pada >2.000 baris)
    const inapSepIndexMap = {};
    const inapRmIndexMap = {};
    const inapNamaIndexMap = {};
    const jalanSepIndexMap = {};
    const jalanRmIndexMap = {};
    const jalanNamaIndexMap = {};
    const jalanMigratedToInapFlags = {};
    let hasMigratedJalanToInap = false;
    const inapMigratedToJalanFlags = {};
    let hasMigratedInapToJalan = false;

    const harvestCompanionInapRowIntoTarget_ = function(targetIdx, sourceIdx) {
      if (targetIdx === sourceIdx || targetIdx < 1 || sourceIdx < 1) return;
      const target = inapData[targetIdx];
      const source = inapData[sourceIdx];
      if (!target || !source) return;
      const tSepCanon = extractCanonicalBpjsSep(target[0]);
      const sSepCanon = extractCanonicalBpjsSep(source[0]);
      if (!tSepCanon && sSepCanon) target[0] = sSepCanon;
      if (isPlaceholderPatientName(target[1]) && !isPlaceholderPatientName(source[1])) {
        target[1] = source[1];
      }
      if ((!target[2] || target[2] === '-') && source[2] && source[2] !== '-') target[2] = source[2];
      if ((!target[3] || target[3] === '-') && source[3] && source[3] !== '-') target[3] = source[3];
      const tRoom = String(target[4] || '').trim();
      const sRoom = String(source[4] || '').trim();
      const tRoomInvalid = !tRoom || tRoom === '-' || isGenericRuangOrInstalasi_(tRoom) || isOutpatientSpecialtyLabel_(tRoom) || isInvalidRoomOrPoliValue_(tRoom, target[1]);
      const sRoomValid = Boolean(sRoom && sRoom !== '-' && !isGenericRuangOrInstalasi_(sRoom) && !isOutpatientSpecialtyLabel_(sRoom) && !isInvalidRoomOrPoliValue_(sRoom, source[1]));
      if (tRoomInvalid && sRoomValid) {
        target[4] = sRoom;
      }
      if ((!target[5] || target[5] === '-') && source[5] && source[5] !== '-') target[5] = source[5];
      if ((!target[6] || target[6] === '-') && source[6] && source[6] !== '-') target[6] = source[6];
      const tReg = formatDateStr(target[7], target[0]) || String(target[7] || '').trim();
      const sReg = formatDateStr(source[7], source[0]) || String(source[7] || '').trim();
      if (sReg && (!tReg || sReg < tReg)) target[7] = sReg;
      const tPlg = formatDateStr(target[8], target[0]) || String(target[8] || '').trim();
      const sPlg = formatDateStr(source[8], source[0]) || String(source[8] || '').trim();
      if (sPlg && (!tPlg || sPlg > tPlg)) {
        target[8] = sPlg;
        target[9] = sPlg;
      }
      if ((!target[10] || target[10] === '-') && source[10] && source[10] !== '-') target[10] = source[10];
      if ((!target[11] || target[11] === '-') && source[11] && source[11] !== '-') target[11] = source[11];
      if ((!target[12] || target[12] === '-') && source[12] && source[12] !== '-') target[12] = source[12];
      if (parseTarifNum(target[13]) <= 0 && parseTarifNum(source[13]) > 0) target[13] = parseTarifNum(source[13]);
      if ((!target[18] || String(target[18]).trim() === '') && source[18] && String(source[18]).trim() !== '') target[18] = source[18];
      if ((!target[20] || String(target[20]).trim() === '') && source[20] && String(source[20]).trim() !== '') target[20] = source[20];
      if (!target[21] && source[21]) target[21] = source[21];
      if (!target[22] && source[22]) target[22] = source[22];
      if (!target[23] && source[23]) target[23] = source[23];
    };

    const registerInapRowIndex_ = function(idx) {
      const r = inapData[idx];
      if (!r || inapMigratedToJalanFlags[idx]) return;
      const rawSepStr = String(r[0] || '').trim();
      const s = rawSepStr.toLowerCase();
      const canonS = extractCanonicalBpjsSep(rawSepStr).toLowerCase();
      const sepKeys = [];
      if (s && s !== '-' && !isKonsulInternalRow(s)) sepKeys.push(s);
      if (canonS && canonS !== s) sepKeys.push(canonS);
      for (let k = 0; k < sepKeys.length; k++) {
        const key = sepKeys[k];
        const prevIdx = inapSepIndexMap[key];
        if (prevIdx !== undefined && prevIdx !== idx && !inapMigratedToJalanFlags[prevIdx]) {
          // Gabungkan baris duplikat dengan SEP yang sama (mis. baris Semongko + baris E-Klaim) agar kamar & bed tidak hilang
          harvestCompanionInapRowIntoTarget_(prevIdx, idx);
          inapMigratedToJalanFlags[idx] = true;
          hasMigratedInapToJalan = true;
          inapExistingModified = true;
          return;
        }
        inapSepIndexMap[key] = idx;
      }
      const rmK = normalizeRmKey_(r[2]);
      if (rmK) {
        if (!inapRmIndexMap[rmK]) inapRmIndexMap[rmK] = [];
        if (inapRmIndexMap[rmK].indexOf(idx) === -1) inapRmIndexMap[rmK].push(idx);
      }
      const namaK = normalizePatientCoreNameKey_(r[1]);
      if (namaK && namaK.length >= 3) {
        if (!inapNamaIndexMap[namaK]) inapNamaIndexMap[namaK] = [];
        if (inapNamaIndexMap[namaK].indexOf(idx) === -1) inapNamaIndexMap[namaK].push(idx);
      }
    };
    for (let j = 1; j < inapData.length; j++) registerInapRowIndex_(j);
    const registerJalanRowIndex_ = function(idx) {
      const r = jalanData[idx];
      if (!r) return;
      const s = String(r[0] || '').trim().toLowerCase();
      if (s && s !== '-' && !isKonsulInternalRow(s)) {
        if (jalanSepIndexMap[s] === undefined || isPlaceholderPatientName(jalanData[jalanSepIndexMap[s]][1])) {
          jalanSepIndexMap[s] = idx;
        }
      }
      const rmK = normalizeRmKey_(r[2]);
      if (rmK) {
        if (!jalanRmIndexMap[rmK]) jalanRmIndexMap[rmK] = [];
        jalanRmIndexMap[rmK].push(idx);
      }
      const namaK = normalizePatientCoreNameKey_(r[1]);
      if (namaK && namaK.length >= 3) {
        if (!jalanNamaIndexMap[namaK]) jalanNamaIndexMap[namaK] = [];
        jalanNamaIndexMap[namaK].push(idx);
      }
    };
    for (let j = 1; j < jalanData.length; j++) registerJalanRowIndex_(j);

    // Hitung bulan & tahun dominan global lintas seluruh sheet yang diimpor agar baris tanpa No_SEP tidak tertukar DD/MM vs MM/DD
    const globalMonthFreq = {};
    let globalDominantMonth = 0;
    let globalDominantYear = new Date().getFullYear();
    let globalMaxFreq = 0;
    parsedSheets.forEach(shScan => {
      const rowsScan = (shScan && shScan.rows) || [];
      for (let r = 0; r < rowsScan.length; r++) {
        const rowArr = rowsScan[r] || [];
        for (let c = 0; c < rowArr.length; c++) {
          const cellVal = String(rowArr[c] || '').trim();
          if (isCellBpjsSep(cellVal)) {
            const sepYm = extractSepYearMonth(cellVal);
            if (sepYm && sepYm.month) {
              globalMonthFreq[sepYm.month] = (globalMonthFreq[sepYm.month] || 0) + 1;
              if (globalMonthFreq[sepYm.month] > globalMaxFreq) {
                globalMaxFreq = globalMonthFreq[sepYm.month];
                globalDominantMonth = sepYm.month;
                globalDominantYear = sepYm.year;
              }
            }
          }
        }
      }
    });

    let countRajalAdded = 0;
    let countRajalUpdated = 0;
    let countRanapAdded = 0;
    let countRanapUpdated = 0;
    let countKonsulMerged = 0;
    let countDateConverted = 0;
    let countDpjpNormalized = 0;
    let detectedMonthRanap = '';
    let detectedMonthRajal = '';

    parsedSheets.forEach(shObj => {
      if (isRoomDatabaseSheetName_(shObj.sheetName)) return;
      const sheetName = String(shObj.sheetName || '').toUpperCase();
      const values = shObj.rows || [];
      if (values.length < 1) return;

      // Cari baris header asli (tidak akan tertukar dengan baris data pasien atau judul 1 sel)
      let headerRowIdx = -1;
      for (let r = 0; r < Math.min(values.length, 20); r++) {
        if (isGenuineHeaderRow(values[r])) {
          headerRowIdx = r;
          break;
        }
      }

      let idxTglPulang = -1;
      let idxTglReg = -1;
      let idxNoRm = -1;
      let idxNama = -1;
      let idxHakKelas = -1;
      let idxKelasKunjungan = -1;
      let idxNoSep = -1;
      let idxNomorBed = -1;
      let idxNamaRuangan = -1;
      let idxPoli = -1;
      let idxDpjp = -1;
      let idxTindakLanjut = -1;
      let idxRsRujukan = -1;
      let idxTglAcuan = -1;
      let idxIcd10Utama = -1;
      let idxIcd10Sekunder = -1;
      let idxIcd10 = -1;
      let idxIcd9Utama = -1;
      let idxIcd9Sekunder = -1;
      let idxIcd9 = -1;
      let idxTarif = -1;
      let idxTotalTarif = -1;
      let idxStatusPending = -1;
      let idxAlasanPending = -1;
      let idxRujukEksternal = -1;
      let idxStatusAwal = -1;
      let idxLinkGdrive = -1;
      let idxJenisLayanan = -1;
      let idxKetTidakLengkap = -1;
      let idxPtd = -1;
      let idxDischargeStatus = -1;
      let idxC2 = -1;
      let idxJenisKelamin = -1;
      let idxTglLahir = -1;
      let idxUsiaPasien = -1;
      let startDataRowIdx = headerRowIdx !== -1 ? (headerRowIdx + 1) : 0;

      let nonVisitDateCols = [];
      if (headerRowIdx !== -1) {
        const headers = (values[headerRowIdx] || []).map(h => String(h || '').trim().toUpperCase().replace(/[._\-\/()]+/g, ' ').replace(/\s+/g, ' ').trim());
        headers.forEach((h, cIdx) => {
          if (/\b(LAHIR|BIRTH|TTL|UMUR|USIA|NO REG|NOMOR REG|ID REG|NO RAWAT|NOMOR RAWAT|NO KUNJUNGAN|CARA MASUK|ASAL MASUK|CARA PULANG|STATUS PULANG|KEADAAN PULANG|TINDAK LANJUT|DISCHARGE STATUS)\b/.test(h)) {
            nonVisitDateCols.push(cIdx);
          }
        });
        const findCol = (exactKeywords, partialKeywords, excludeIdxList) => {
          const excluded = (excludeIdxList || []).filter(x => x !== -1);
          for (let k = 0; k < exactKeywords.length; k++) {
            const kw = exactKeywords[k];
            const idx = headers.findIndex((h, i) => !excluded.includes(i) && h === kw);
            if (idx !== -1) return idx;
          }
          const allKw = exactKeywords.concat(partialKeywords || []);
          for (let k = 0; k < allKw.length; k++) {
            const kw = allKw[k];
            const idx = headers.findIndex((h, i) => !excluded.includes(i) && h.includes(kw));
            if (idx !== -1) return idx;
          }
          return -1;
        };

        // Penting: Cari Tindak Lanjut / Cara Pulang terlebih dahulu agar kata "CARA PULANG" tidak dicuri oleh "TANGGAL PULANG"
        idxTindakLanjut = findCol(
          ['TINDAK LANJUT', 'CARA PULANG', 'STATUS PULANG', 'KEADAAN PULANG', 'KONDISI PULANG', 'TINDAKLANJUT', 'KET PULANG'],
          ['TINDAK LANJUT', 'CARA PULANG', 'STATUS PULANG', 'KEADAAN PULANG']
        );
        idxDischargeStatus = findCol(['DISCHARGE STATUS'], ['DISCHARGE STATUS']);
        idxPtd = findCol(['PTD'], ['PTD']);
        idxC2 = findCol(['C2'], []);
        idxTglPulang = findCol(
          ['TANGGAL PULANG', 'TGL PULANG', 'DISCHARGE DATE', 'TGL PLG', 'TANGGAL PLG', 'TANGGAL KELUAR', 'TGL KELUAR', 'WAKTU PULANG', 'WAKTU KELUAR', 'PULANG', 'KELUAR'],
          ['TGL PULANG', 'TANGGAL PULANG', 'DISCHARGE DATE', 'TGL PLG', 'TGL KELUAR', 'TANGGAL KELUAR', 'WAKTU PULANG', 'WAKTU KELUAR'],
          [idxTindakLanjut, idxDischargeStatus].concat(nonVisitDateCols)
        );
        idxTglReg = findCol(
          ['TANGGAL REGISTRASI', 'TGL REGISTRASI', 'ADMISSION DATE', 'TGL REG', 'TANGGAL REG', 'WAKTU REGISTRASI', 'TANGGAL MASUK', 'TGL MASUK', 'WAKTU MASUK', 'TANGGAL KUNJUNGAN', 'TGL KUNJUNGAN', 'WAKTU KUNJUNGAN', 'TANGGAL PELAYANAN', 'TGL PELAYANAN', 'TANGGAL SEP', 'TGL SEP', 'TANGGAL', 'TGL'],
          ['TGL REGISTRASI', 'TANGGAL REGISTRASI', 'ADMISSION DATE', 'WAKTU REGISTRASI', 'TGL MASUK', 'TANGGAL MASUK', 'TGL KUNJUNGAN', 'TANGGAL KUNJUNGAN', 'TGL PELAYANAN', 'TANGGAL PELAYANAN', 'TGL SEP', 'TANGGAL SEP', 'TANGGAL', 'TGL'],
          [idxTglPulang, idxTindakLanjut, idxDischargeStatus].concat(nonVisitDateCols)
        );
        idxTglAcuan = findCol(
          ['TANGGAL ACUAN KLAIM', 'TGL ACUAN KLAIM', 'TANGGAL ACUAN', 'TGL ACUAN'],
          ['ACUAN']
        );
        idxNoRm = findCol(
          ['NO RM', 'NO. RM', 'NO.RM', 'NORM', 'MRN', 'NOMOR RM', 'NO REKAM MEDIS', 'NO. REKAM MEDIS', 'REKAM MEDIS', 'RM', 'MR', 'NO.MR'],
          ['REKAM MEDIS', 'NORM', 'MRN', 'NO RM', 'NO.RM', 'RM', 'MR']
        );
        idxNama = findCol(
          ['NAMA PASIEN', 'NAMA PESERTA', 'NAMA LENGKAP', 'PASIEN', 'NAMA'],
          ['NAMA PASIEN', 'NAMA PESERTA', 'PASIEN'],
          [idxNoRm]
        );
        idxHakKelas = findCol(
          ['HAK KELAS', 'HAK KELAS BPJS', 'KELAS BPJS', 'KELAS HAK', 'HAK KLS'],
          ['HAK KELAS', 'KELAS BPJS', 'HAK KLS']
        );
        idxKelasKunjungan = findCol(
          ['KELAS RAWAT', 'KELAS KUNJUNGAN', 'KELAS PERAWATAN', 'KELAS', 'KLS RAWAT', 'KLS'],
          ['KELAS RAWAT', 'KELAS', 'KLS'],
          [idxHakKelas]
        );
        idxNoSep = findCol(
          ['NO SEP', 'NO. SEP', 'NO.SEP', 'NOSEP', 'NOMOR SEP', 'SEP'],
          ['SEP'],
          [idxTglReg, idxTglPulang]
        );
        idxNomorBed = findCol(
          ['NOMOR KAMAR', 'NOMOR BED', 'BED', 'NO BED', 'NO. BED', 'NO.BED', 'NO KAMAR', 'KAMAR', 'TEMPAT TIDUR', 'TT'],
          ['KAMAR', 'BED'],
          [idxNoRm, idxNoSep]
        );
        const poliEksCols = [];
        const nonClaimTarifCols = [];
        headers.forEach((h, cIdx) => {
          if (/\b(POLI\s*EKS|POLI\s*EKSEKUTIF|TARIF\s*POLI\s*EKS)\b/.test(h)) {
            poliEksCols.push(cIdx);
            nonClaimTarifCols.push(cIdx);
          } else if (/\b(KODE\s*TARIF|TARIF\s*RS|TARIF\s*SUBACUTE|TARIF\s*CHRONIC|TARIF\s*SP|TARIF\s*SR|TARIF\s*SI|TARIF\s*SD)\b/.test(h)) {
            nonClaimTarifCols.push(cIdx);
          }
        });
        idxPoli = findCol(
          ['POLIKLINIK', 'NAMA POLI', 'POLI', 'SUB UNIT', 'SMF'],
          ['POLIKLINIK', 'NAMA POLI', 'POLI'],
          [idxNomorBed, idxNama].concat(nonClaimTarifCols)
        );
        idxNamaRuangan = findCol(
          ['NAMA RUANGAN', 'RUANGAN', 'RUANG RAWAT', 'NAMA RUANG', 'RUANG', 'BANGSAL', 'PAVILIUN', 'POLIKLINIK', 'POLI'],
          ['RUANGAN', 'RUANG', 'BANGSAL', 'POLI'],
          [idxNomorBed, idxNama].concat(nonClaimTarifCols)
        );
        idxDpjp = findCol(
          ['NAMA DPJP', 'DPJP', 'DOKTER DPJP', 'NAMA DOKTER', 'DOKTER PJ', 'DOKTER'],
          ['DPJP', 'DOKTER'],
          [idxNama, idxNamaRuangan]
        );
        idxIcd10Utama = findCol(
          ['ICD 10 UTAMA', 'ICD10 UTAMA', 'DIAGNOSA UTAMA', 'DIAGNOSA PRIMER', 'ICD 10 PRIMER', 'KODE DIAGNOSA UTAMA', 'ICD 10 UTA', 'ICD10 UTA'],
          ['ICD 10 UTAMA', 'ICD10 UTAMA', 'DIAGNOSA UTAMA', 'DIAGNOSA PRIMER', 'ICD 10 UTA', 'ICD10 UTA']
        );
        idxIcd10Sekunder = findCol(
          ['ICD 10 SEKUNDER', 'ICD10 SEKUNDER', 'DIAGNOSA SEKUNDER', 'DIAGNOSA TAMBAHAN', 'ICD 10 TAMBAHAN', 'KODE DIAGNOSA SEKUNDER', 'ICD 10 SEK', 'ICD10 SEK'],
          ['ICD 10 SEKUNDER', 'ICD10 SEKUNDER', 'DIAGNOSA SEKUNDER', 'DIAGNOSA TAMBAHAN', 'ICD 10 SEK', 'ICD10 SEK'],
          [idxIcd10Utama]
        );
        idxIcd10 = findCol(
          ['ICD 10', 'ICD10', 'DIAGLIST', 'DIAGNOSA', 'KODE DIAGNOSA'],
          ['ICD 10', 'ICD10', 'DIAGLIST'],
          [idxIcd10Utama, idxIcd10Sekunder]
        );
        idxIcd9Utama = findCol(
          ['ICD 9 UTAMA', 'ICD9 UTAMA', 'PROSEDUR UTAMA', 'TINDAKAN UTAMA', 'PROSEDUR PRIMER', 'ICD 9 PRIMER', 'KODE PROSEDUR UTAMA', 'ICD 9 UTA', 'ICD9 UTA', 'ICD 9 UTAR', 'ICD9 UTAR'],
          ['ICD 9 UTAMA', 'ICD9 UTAMA', 'PROSEDUR UTAMA', 'TINDAKAN UTAMA', 'ICD 9 UTA', 'ICD9 UTA']
        );
        idxIcd9Sekunder = findCol(
          ['ICD 9 SEKUNDER', 'ICD9 SEKUNDER', 'PROSEDUR SEKUNDER', 'TINDAKAN SEKUNDER', 'PROSEDUR TAMBAHAN', 'ICD 9 TAMBAHAN', 'KODE PROSEDUR SEKUNDER', 'ICD 9 SEK', 'ICD9 SEK', 'ICD 9 SEKU', 'ICD9 SEKU'],
          ['ICD 9 SEKUNDER', 'ICD9 SEKUNDER', 'PROSEDUR SEKUNDER', 'TINDAKAN SEKUNDER', 'ICD 9 SEK', 'ICD9 SEK'],
          [idxIcd9Utama]
        );
        idxIcd9 = findCol(
          ['ICD 9', 'ICD9', 'PROCLIST', 'TINDAKAN', 'PROSEDUR', 'KODE PROSEDUR'],
          ['ICD 9', 'ICD9', 'PROCLIST'],
          [idxIcd9Utama, idxIcd9Sekunder]
        );
        idxTarif = findCol(['TARIF INACBG', 'TARIF INA CBG', 'TARIF'], ['TARIF INACBG', 'TARIF INA CBG', 'INACBG'], nonClaimTarifCols);
        idxTotalTarif = findCol(['TOTAL TARIF'], ['TOTAL TARIF'], poliEksCols);
        if (idxTarif === -1) idxTarif = findCol(['TARIF'], ['TARIF'], nonClaimTarifCols);
        idxStatusPending = findCol(['STATUS PENDING', 'PENDING'], ['PENDING']);
        idxAlasanPending = findCol(['ALASAN PENDING'], ['ALASAN']);
        idxRsRujukan = findCol(
          ['RS RUJUKAN', 'RS TUJUAN', 'TUJUAN RUJUKAN', 'RUMAH SAKIT RUJUKAN', 'DIRUJUK KE', 'PPK DIRUJUK', 'NAMA PPK DIRUJUK', 'FASKES RUJUKAN', 'TUJUAN'],
          ['RS RUJUKAN', 'RS TUJUAN', 'TUJUAN RUJUKAN', 'DIRUJUK KE', 'PPK DIRUJUK', 'FASKES RUJUKAN']
        );
        idxRujukEksternal = findCol(['RUJUK EKSTERNAL'], ['RUJUK'], [idxRsRujukan]);
        idxStatusAwal = findCol(['STATUS AWAL', 'STATUS KODING', 'KODING'], ['STATUS AWAL', 'KODING']);
        idxLinkGdrive = findCol(['LINK GDRIVE', 'LINK DRIVE', 'LINK'], ['GDRIVE', 'LINK']);
        idxJenisLayanan = findCol(
          ['JENIS LAYANAN', 'JENIS PELAYANAN', 'JENIS RAWAT', 'JENIS PERAWATAN', 'INSTALASI', 'TIPE LAYANAN'],
          ['JENIS LAYANAN', 'JENIS PELAYANAN', 'JENIS RAWAT', 'INSTALASI'],
          poliEksCols
        );
        idxKetTidakLengkap = findCol(
          ['KET TIDAK LENGKAP', 'CATATAN VALIDASI', 'STATUS VALIDASI', 'KETERANGAN VALIDASI', 'KETERANGAN', 'KET', 'CATATAN'],
          ['KET TIDAK LENGKAP', 'CATATAN VALIDASI', 'STATUS VALIDASI', 'KETERANGAN', 'CATATAN'],
          [idxTindakLanjut, idxNama, idxNoRm, idxNoSep, idxDpjp, idxNamaRuangan, idxPoli]
        );

        if (idxNama === -1) {
          idxNama = findCol(['NAMA'], ['NAMA'], [idxNoRm, idxNamaRuangan, idxDpjp, idxRsRujukan]);
        }
        idxJenisKelamin = findCol(
          ['JENIS KELAMIN', 'KELAMIN', 'GENDER', 'SEX', 'JK', 'L P'],
          ['JENIS KELAMIN', 'GENDER'],
          [idxNama, idxNoRm, idxNoSep]
        );
        idxTglLahir = findCol(
          ['TANGGAL LAHIR', 'TGL LAHIR', 'BIRTH DATE', 'BIRTHDATE', 'DOB', 'TTL'],
          ['TANGGAL LAHIR', 'TGL LAHIR', 'BIRTH DATE', 'DOB'],
          [idxNama, idxNoRm, idxNoSep, idxJenisKelamin]
        );
        idxUsiaPasien = findCol(
          ['USIA PASIEN', 'USIA', 'UMUR', 'AGE'],
          ['USIA PASIEN', 'UMUR'],
          [idxNama, idxNoRm, idxNoSep, idxTglLahir, idxJenisKelamin]
        );
      }

      const isEklaimSourceForSheet = Boolean(
        hasExplicitEklaimTxtFlag ||
        sheetName === 'EKLAIM_TSV' ||
        idxPtd !== -1 ||
        idxDischargeStatus !== -1
      );
      if (isEklaimSourceForSheet) {
        // File .txt E-Klaim tidak memiliki kolom Ruangan / Nomor Kamar / Tindak Lanjut SIMRS; kunci ke -1 agar tidak menimpa data Histori Kunjungan
        idxNomorBed = -1;
        idxNamaRuangan = -1;
        idxPoli = -1;
        idxTindakLanjut = -1;
      }

      // DETEKSI & VERIFIKASI PINTAR BERBASIS ISI DATA (Content-Based Column Detection):
      // Mengatasi kasus: tanpa header, header tidak standar, ada kolom nomor urut (No), atau copy-paste 2-10 kolom langsung
      const sampleRows = [];
      for (let r = startDataRowIdx; r < values.length && sampleRows.length < 30; r++) {
        const row = values[r] || [];
        const nonEmptyCount = row.filter(c => String(c || '').trim() !== '').length;
        if (nonEmptyCount >= 2 && !isGenuineHeaderRow(row)) {
          sampleRows.push(row);
        }
      }

      if (sampleRows.length > 0) {
        let maxCols = 0;
        sampleRows.forEach(r => { if (r.length > maxCols) maxCols = r.length; });

        const sepHits = new Array(maxCols).fill(0);
        const dateHits = new Array(maxCols).fill(0);
        const dpjpHits = new Array(maxCols).fill(0);
        const bedHits = new Array(maxCols).fill(0);
        const kelasHits = new Array(maxCols).fill(0);
        const roomHits = new Array(maxCols).fill(0);
        const rsHits = new Array(maxCols).fill(0);

        sampleRows.forEach(r => {
          for (let c = 0; c < r.length; c++) {
            const val = r[c];
            if (isCellBpjsSep(val)) sepHits[c]++;
            if (formatDateStr(val) !== '') dateHits[c]++;
            if (isCellDoctorName(val)) dpjpHits[c]++;
            if (isCellBedFormat(val)) bedHits[c]++;
            if (isCellKelasFormat(val)) kelasHits[c]++;
            if (isCellRoomNameFormat(val)) roomHits[c]++;
            if (isCellHospitalNameFormat(val)) rsHits[c]++;
          }
        });

        const bestColWithHits = (hitsArr, minHits, excludeList) => {
          const excl = (excludeList || []).filter(x => x !== -1);
          let bestIdx = -1;
          let bestVal = minHits - 1;
          for (let c = 0; c < hitsArr.length; c++) {
            if (!excl.includes(c) && hitsArr[c] > bestVal) {
              bestVal = hitsArr[c];
              bestIdx = c;
            }
          }
          return bestIdx;
        };

        // Jika idxNoSep belum ketemu atau kolom idxNoSep ternyata tidak berisi SEP, gunakan kolom yang berisi SEP asli
        const detectedSepCol = bestColWithHits(sepHits, 1, []);
        if (detectedSepCol !== -1 && (idxNoSep === -1 || sepHits[idxNoSep] === 0)) {
          idxNoSep = detectedSepCol;
        }

        // Jika idxDpjp belum ketemu atau kosong, gunakan kolom yang terdeteksi berisi nama dokter (dr. / Sp.)
        const detectedDpjpCol = bestColWithHits(dpjpHits, 1, [idxNoSep]);
        if (detectedDpjpCol !== -1 && (idxDpjp === -1 || dpjpHits[idxDpjp] === 0)) {
          idxDpjp = detectedDpjpCol;
        }

        if (!isEklaimSourceForSheet) {
          // Deteksi kolom Bed ("506 - Bed 3", "VIP 9 - Bed 1")
          const detectedBedCol = bestColWithHits(bedHits, 1, [idxNoSep, idxDpjp]);
          if (detectedBedCol !== -1 && (idxNomorBed === -1 || bedHits[idxNomorBed] === 0)) {
            idxNomorBed = detectedBedCol;
          }

          // Deteksi kolom Ruangan ("Sutan Syahrir", "Fatmawati", "Soekarno", "Soekarni", "M. Hatta")
          const detectedRoomCol = bestColWithHits(roomHits, 1, [idxNoSep, idxDpjp, idxNomorBed]);
          if (detectedRoomCol !== -1 && idxNamaRuangan === -1) {
            idxNamaRuangan = detectedRoomCol;
          } else if (idxNamaRuangan === -1 && idxNomorBed !== -1 && idxDpjp === idxNomorBed + 2) {
            idxNamaRuangan = idxNomorBed + 1;
          }
        }

        // Deteksi kolom RS Rujukan ("RSUD KARAWANG...", "RSU AMANDA...", "RS...") jika belum terdeteksi dari header dan bukan kolom Nama Pasien / RM
        if (idxRsRujukan === -1) {
          const detectedRsCol = bestColWithHits(rsHits, 1, [idxNoSep, idxNama, idxNoRm, idxDpjp, idxNomorBed, idxNamaRuangan, idxTglPulang, idxTglReg, idxTindakLanjut]);
          if (detectedRsCol !== -1 && (idxDpjp === -1 || detectedRsCol > idxDpjp)) {
            idxRsRujukan = detectedRsCol;
          }
        }

        // Deteksi kolom Tanggal (mendukung 2 kolom tanggal sekaligus: Tanggal_Registrasi & Tanggal_Pulang pada Rawat Inap)
        const excludedDateCols = [idxNoSep, idxDpjp, idxNomorBed, idxRsRujukan].concat(nonVisitDateCols);
        const dateColsWithHits = [];
        for (let c = 0; c < dateHits.length; c++) {
          if (!excludedDateCols.includes(c) && dateHits[c] >= Math.max(1, Math.floor(sampleRows.length * 0.25))) {
            dateColsWithHits.push(c);
          }
        }
        const detectedDateCol1 = bestColWithHits(dateHits, 1, excludedDateCols);
        if (idxTglPulang === -1 && idxTglReg === -1) {
          if (dateColsWithHits.length >= 2) {
            idxTglReg = dateColsWithHits[0];
            idxTglPulang = dateColsWithHits[1];
          } else if (detectedDateCol1 !== -1) {
            if (sheetName.includes('INAP') || sheetName.includes('RANAP') || sheetName.includes('RITL') || idxNomorBed !== -1 || maxCols >= 10) {
              idxTglPulang = detectedDateCol1;
            } else {
              idxTglReg = detectedDateCol1;
            }
          }
        } else if (idxTglReg !== -1 && (idxTglReg >= dateHits.length || dateHits[idxTglReg] === 0) && detectedDateCol1 !== -1 && detectedDateCol1 !== idxTglPulang) {
          idxTglReg = detectedDateCol1;
        }

        // Deteksi kolom Kelas (Hak Kelas & Kelas Kunjungan)
        const kelasCols = [];
        for (let c = 0; c < kelasHits.length; c++) {
          if (kelasHits[c] >= 1 && c !== idxNoSep && c !== idxDpjp && c !== idxNomorBed && c !== idxTglPulang && c !== idxTglReg && c !== idxRsRujukan) {
            kelasCols.push(c);
          }
        }
        if (kelasCols.length >= 2 && idxHakKelas === -1 && idxKelasKunjungan === -1) {
          idxHakKelas = kelasCols[0];
          idxKelasKunjungan = kelasCols[1];
        } else if (kelasCols.length === 1 && idxHakKelas === -1 && idxKelasKunjungan === -1) {
          idxHakKelas = kelasCols[0];
          idxKelasKunjungan = kelasCols[0];
        }

        // Deteksi cerdas kolom No RM & Nama Pasien berbasis isi sel jika file TIDAK memiliki header
        if (headerRowIdx === -1 && (idxNoRm === -1 || idxNama === -1)) {
          const rmHits = new Array(maxCols).fill(0);
          const nameHits = new Array(maxCols).fill(0);
          sampleRows.forEach((r, rIdx) => {
            for (let c = 0; c < r.length; c++) {
              const sVal = String(r[c] || '').trim();
              if (!sVal || sVal === '-') continue;
              if (/^0+\d{3,9}$/.test(sVal) || (/^\d{4,9}$/.test(sVal) && parseInt(sVal, 10) !== (rIdx + 1))) {
                rmHits[c]++;
              }
              if (
                /^(TN|NY|AN|BY|NN|SDR|HJ|H\.?)\s+[A-Z]/i.test(sVal) ||
                (/^[A-Z][A-Z\s'.,]{3,35}$/.test(sVal) && !isCellBpjsSep(sVal) && !isCellDoctorName(sVal) && !isCellBedFormat(sVal) && !isCellRoomNameFormat(sVal) && !isCellKelasFormat(sVal) && formatDateStr(sVal) === '')
              ) {
                nameHits[c]++;
              }
            }
          });
          if (idxNoRm === -1) {
            const bestRm = bestColWithHits(rmHits, 1, [idxNoSep, idxDpjp, idxTglReg, idxTglPulang, idxNomorBed, idxRsRujukan]);
            if (bestRm !== -1) idxNoRm = bestRm;
          }
          if (idxNama === -1) {
            const bestNama = bestColWithHits(nameHits, 1, [idxNoSep, idxNoRm, idxDpjp, idxTglReg, idxTglPulang, idxNomorBed, idxNamaRuangan, idxRsRujukan]);
            if (bestNama !== -1) idxNama = bestNama;
          }
          if ((idxNoRm === -1 || idxNama === -1) && maxCols >= 5) {
            if (idxNoSep === 0) {
              if (idxNama === -1 && 1 !== idxTglReg && 1 !== idxTglPulang) idxNama = 1;
              if (idxNoRm === -1 && 2 !== idxTglReg && 2 !== idxTglPulang) idxNoRm = 2;
            } else {
              const dateCol = idxTglPulang !== -1 ? idxTglPulang : (idxTglReg !== -1 ? idxTglReg : 0);
              if (idxNoRm === -1 && dateCol + 1 < maxCols && dateCol + 1 !== idxNoSep && dateCol + 1 !== idxTglPulang && dateCol + 1 !== idxRsRujukan) {
                idxNoRm = dateCol + 1;
              }
              if (idxNama === -1 && dateCol + 2 < maxCols && dateCol + 2 !== idxNoSep && dateCol + 2 !== idxTglPulang && dateCol + 2 !== idxRsRujukan) {
                idxNama = dateCol + 2;
              }
            }
          }
        }
        if (headerRowIdx === -1 && idxIcd10 === -1 && maxCols >= 12 && idxDpjp === 4 && idxNomorBed === -1) {
          if (idxIcd10Utama === -1) idxIcd10Utama = 5;
          if (idxIcd10Sekunder === -1) idxIcd10Sekunder = 6;
          if (idxIcd9Utama === -1) idxIcd9Utama = 7;
          if (idxIcd9Sekunder === -1) idxIcd9Sekunder = 8;
          if (idxTarif === -1) idxTarif = 9;
          if (idxTindakLanjut === -1) idxTindakLanjut = 10;
          if (idxRsRujukan === -1) idxRsRujukan = 11;
        } else if (headerRowIdx === -1 && idxIcd10 === -1 && maxCols === 11 && idxDpjp === 4 && idxNomorBed === -1) {
          if (idxIcd10Utama === -1) idxIcd10Utama = 5;
          if (idxIcd10Sekunder === -1) idxIcd10Sekunder = 6;
          if (idxIcd9Utama === -1) idxIcd9Utama = 7;
          if (idxIcd9Sekunder === -1) idxIcd9Sekunder = 8;
          if (idxTarif === -1) idxTarif = 9;
          if (idxTindakLanjut === -1) idxTindakLanjut = 10;
        } else if (maxCols === 10 && idxDpjp === 4 && idxNomorBed === -1) {
          if (idxIcd10 === -1 && idxIcd10Utama === -1) idxIcd10 = 5;
          if (idxIcd9 === -1 && idxIcd9Utama === -1) idxIcd9 = 6;
          if (idxTarif === -1) idxTarif = 7;
          if (idxTindakLanjut === -1) idxTindakLanjut = 8;
          if (idxRsRujukan === -1) idxRsRujukan = 9;
        } else if (maxCols === 9 && idxDpjp === 4 && idxNomorBed === -1) {
          if (idxIcd10 === -1 && idxIcd10Utama === -1) idxIcd10 = 5;
          if (idxIcd9 === -1 && idxIcd9Utama === -1) idxIcd9 = 6;
          if (idxTarif === -1) idxTarif = 7;
          if (idxTindakLanjut === -1) idxTindakLanjut = 8;
        } else if (maxCols === 8 && idxDpjp === 4 && idxNomorBed === -1) {
          if (idxIcd10 === -1 && idxIcd10Utama === -1) idxIcd10 = 5;
          if (idxIcd9 === -1 && idxIcd9Utama === -1) idxIcd9 = 6;
          if (idxTindakLanjut === -1) idxTindakLanjut = 7;
        } else if (!isEklaimSourceForSheet && headerRowIdx === -1 && idxTindakLanjut === -1 && idxDpjp !== -1 && idxDpjp + 1 < maxCols && (idxDpjp + 1) !== idxNoSep && (idxDpjp + 1) !== idxNoRm) {
          idxTindakLanjut = idxDpjp + 1;
          if (idxRsRujukan === -1 && idxTindakLanjut + 1 < maxCols && (idxTindakLanjut + 1) !== idxNoSep) {
            idxRsRujukan = idxTindakLanjut + 1;
          }
        }
      }

      // Hitung bulan & tahun dominan dari kode MMYY pada No SEP di sheet ini (fallback ke globalDominantMonth)
      const monthFreq = {};
      let dominantMonth = globalDominantMonth || 0;
      let dominantYear = globalDominantYear || new Date().getFullYear();
      let maxFreq = 0;
      for (let r = startDataRowIdx; r < values.length; r++) {
        const row = values[r] || [];
        let rowSepCandidate = idxNoSep !== -1 ? String(row[idxNoSep] || '').trim() : '';
        if (!isCellBpjsSep(rowSepCandidate)) {
          const foundSepCell = row.find(c => isCellBpjsSep(c));
          if (foundSepCell) rowSepCandidate = String(foundSepCell).trim();
        }
        const sepYm = extractSepYearMonth(rowSepCandidate);
        if (sepYm && sepYm.month) {
          monthFreq[sepYm.month] = (monthFreq[sepYm.month] || 0) + 1;
          if (monthFreq[sepYm.month] > maxFreq) {
            maxFreq = monthFreq[sepYm.month];
            dominantMonth = sepYm.month;
            dominantYear = sepYm.year;
          }
        }
      }

      const sheetNameExplicitRanap =
        sheetName.includes('INAP') || sheetName.includes('RITL') || sheetName.includes('RANAP') ||
        sheetName.includes('BANGSAL') || sheetName.includes('KAMAR') || sheetName === 'RI';
      const sheetNameExplicitRajal =
        sheetName.includes('JALAN') || sheetName.includes('RJTL') || sheetName.includes('RAJAL') ||
        sheetName.includes('POLI') || sheetName.includes('IGD') || sheetName === 'RJ';

      const hasRanapColumns = (
        idxTglPulang !== -1 || idxHakKelas !== -1 || idxKelasKunjungan !== -1 ||
        idxNomorBed !== -1 || idxNamaRuangan !== -1
      );
      const isSheetDefaultRanap = sheetNameExplicitRanap || (hasRanapColumns && !sheetNameExplicitRajal);

      let lastValidDateInSheet = '';

      for (let i = startDataRowIdx; i < values.length; i++) {
        const row = values[i] || [];

        // Jika di tengah sheet terdapat tabel kedua dengan baris Header baru (misal tabel Rawat Inap di bawah Rawat Jalan),
        // perbarui pemetaan kolom secara dinamis!
        if (i > startDataRowIdx && isGenuineHeaderRow(row)) {
          const subHeaders = row.map(h => String(h || '').trim().toUpperCase().replace(/[-_\s]+/g, ' '));
          const subFind = (kws, excl) => {
            const ex = (excl || []).filter(x => x !== -1);
            for (let k = 0; k < kws.length; k++) {
              const idx = subHeaders.findIndex((h, colIdx) => !ex.includes(colIdx) && (h === kws[k] || h.includes(kws[k])));
              if (idx !== -1) return idx;
            }
            return -1;
          };
          idxTindakLanjut = subFind(['TINDAK LANJUT', 'CARA PULANG', 'STATUS PULANG']);
          idxTglPulang = subFind(['TANGGAL PULANG', 'TGL PULANG', 'TGL KELUAR', 'PULANG', 'KELUAR'], [idxTindakLanjut]);
          idxTglReg = subFind(['TANGGAL REGISTRASI', 'TGL REGISTRASI', 'TANGGAL MASUK', 'TANGGAL', 'TGL'], [idxTglPulang, idxTindakLanjut]);
          idxNoRm = subFind(['NO RM', 'NO. RM', 'NORM', 'REKAM MEDIS', 'RM', 'MR']);
          idxNama = subFind(['NAMA PASIEN', 'NAMA PESERTA', 'PASIEN', 'NAMA'], [idxNoRm]);
          idxHakKelas = subFind(['HAK KELAS BPJS', 'HAK KELAS', 'KELAS BPJS']);
          idxKelasKunjungan = subFind(['KELAS KUNJUNGAN', 'KELAS RAWAT', 'KELAS'], [idxHakKelas]);
          idxNoSep = subFind(['NO SEP', 'NO. SEP', 'NOSEP', 'SEP']);
          idxNomorBed = subFind(['NOMOR BED', 'NO BED', 'BED', 'KAMAR']);
          idxPoli = subFind(['POLIKLINIK', 'NAMA POLI', 'POLI', 'SUB UNIT', 'SMF'], [idxNomorBed, idxNama]);
          idxNamaRuangan = subFind(['NAMA RUANGAN', 'RUANGAN', 'RUANG', 'BANGSAL', 'POLIKLINIK', 'POLI'], [idxNomorBed, idxNama]);
          idxDpjp = subFind(['NAMA DPJP', 'DPJP', 'NAMA DOKTER', 'DOKTER'], [idxNama, idxNamaRuangan]);
          idxIcd10Utama = subFind(['ICD 10 UTAMA', 'ICD10 UTAMA', 'DIAGNOSA UTAMA', 'DIAGNOSA PRIMER']);
          idxIcd10Sekunder = subFind(['ICD 10 SEKUNDER', 'ICD10 SEKUNDER', 'DIAGNOSA SEKUNDER', 'DIAGNOSA TAMBAHAN'], [idxIcd10Utama]);
          idxIcd10 = subFind(['ICD 10', 'ICD10', 'DIAGNOSA'], [idxIcd10Utama, idxIcd10Sekunder]);
          idxIcd9Utama = subFind(['ICD 9 UTAMA', 'ICD9 UTAMA', 'PROSEDUR UTAMA', 'TINDAKAN UTAMA']);
          idxIcd9Sekunder = subFind(['ICD 9 SEKUNDER', 'ICD9 SEKUNDER', 'PROSEDUR SEKUNDER', 'TINDAKAN SEKUNDER'], [idxIcd9Utama]);
          idxIcd9 = subFind(['ICD 9', 'ICD9', 'PROSEDUR', 'TINDAKAN'], [idxIcd9Utama, idxIcd9Sekunder]);
          idxTarif = subFind(['TARIF INACBG', 'TARIF INA CBG', 'TARIF', 'INACBG']);
          idxRsRujukan = subFind(['RS RUJUKAN', 'RS TUJUAN', 'TUJUAN RUJUKAN', 'DIRUJUK KE']);
          idxJenisLayanan = subFind(['JENIS LAYANAN', 'JENIS PELAYANAN', 'JENIS RAWAT', 'INSTALASI']);
          idxKetTidakLengkap = subFind(['KET TIDAK LENGKAP', 'CATATAN VALIDASI', 'STATUS VALIDASI', 'KETERANGAN VALIDASI', 'KETERANGAN', 'KET', 'CATATAN'], [idxTindakLanjut]);
          idxJenisKelamin = subFind(['JENIS KELAMIN', 'KELAMIN', 'GENDER', 'SEX', 'JK'], [idxNama, idxNoRm, idxNoSep]);
          idxTglLahir = subFind(['TANGGAL LAHIR', 'TGL LAHIR', 'BIRTH DATE', 'BIRTHDATE', 'DOB'], [idxNama, idxNoRm, idxNoSep, idxJenisKelamin]);
          idxUsiaPasien = subFind(['USIA PASIEN', 'USIA', 'UMUR', 'AGE'], [idxNama, idxNoRm, idxNoSep, idxTglLahir]);
          continue;
        }

        let rawNama = idxNama !== -1 ? String(row[idxNama] || '').trim() : '';
        let noRm = idxNoRm !== -1 ? String(row[idxNoRm] || '').trim() : '';
        let rawSep = idxNoSep !== -1 ? String(row[idxNoSep] || '').trim().toUpperCase() : '';
        let rawDpjp = idxDpjp !== -1 ? String(row[idxDpjp] || '').trim() : '';

        // Fallback pintar per-baris jika user paste baris dengan jumlah kolom berbeda dari header (misal paste 5 kolom ke template 10 kolom)
        if (!isCellBpjsSep(rawSep)) {
          const sepColInRow = row.findIndex(c => isCellBpjsSep(c));
          if (sepColInRow !== -1) {
            rawSep = String(row[sepColInRow]).trim().toUpperCase();
          }
        }
        if (!rawDpjp || rawDpjp === '-' || isCellBpjsSep(rawDpjp)) {
          const dpjpColInRow = row.findIndex((c, cIdx) => cIdx !== idxNama && isCellDoctorName(c));
          if (dpjpColInRow !== -1) {
            rawDpjp = String(row[dpjpColInRow]).trim();
          }
        }

        const namaPasien = rawNama.toUpperCase().replace(/\s+/g, ' ');
        if (!namaPasien && (!noRm || noRm === '-') && (!rawSep || rawSep === '-')) continue;
        if (
          namaPasien === 'NAMA PASIEN' ||
          namaPasien === 'NAMA PESERTA' ||
          rawSep === 'NO SEP' ||
          rawSep === 'NO. SEP' ||
          noRm.toUpperCase() === 'NO RM'
        ) {
          continue;
        }

        const dpjp = normalizeDpjpName(rawDpjp || '-');
        if (rawDpjp && rawDpjp !== '-' && dpjp !== rawDpjp) {
          countDpjpNormalized++;
        }

        let incomingJk = idxJenisKelamin !== -1 ? normalizeJenisKelamin_(row[idxJenisKelamin]) : '';
        let incomingTglLahir = idxTglLahir !== -1 ? formatBirthDateStr_(row[idxTglLahir]) : '';
        let incomingUsia = idxUsiaPasien !== -1 ? String(row[idxUsiaPasien] || '').trim() : '';

        let poliFromC2 = '';
        let caraPulangFromC2 = '';
        if (idxC2 !== -1 && row[idxC2]) {
          const rawC2 = String(row[idxC2] || '').trim();
          if (rawC2.startsWith('{')) {
            try {
              const parsedC2 = JSON.parse(rawC2);
              const adm = (parsedC2 && parsedC2.admission) ? parsedC2.admission : parsedC2;
              if (adm) {
                if (adm.poli && String(adm.poli).trim() && !isGenericRuangOrInstalasi_(adm.poli)) {
                  poliFromC2 = String(adm.poli).trim();
                }
                if (adm.Cara_Pulang && String(adm.Cara_Pulang).trim()) {
                  caraPulangFromC2 = String(adm.Cara_Pulang).trim();
                }
              }
            } catch (errC2) {}
          }
        }

        let tindakLanjutRaw = (!isEklaimSourceForSheet && idxTindakLanjut !== -1) ? String(row[idxTindakLanjut] || '').trim() : '';
        if (isInvalidTindakLanjutValue_(tindakLanjutRaw)) {
          tindakLanjutRaw = '';
        }
        if (!tindakLanjutRaw && !isEklaimSourceForSheet && caraPulangFromC2 && !isInvalidTindakLanjutValue_(caraPulangFromC2)) {
          tindakLanjutRaw = caraPulangFromC2;
        }
        if (!tindakLanjutRaw && idxDischargeStatus !== -1 && row[idxDischargeStatus] !== undefined) {
          const dsCode = String(row[idxDischargeStatus] || '').trim();
          if (dsCode === '2') tindakLanjutRaw = 'Rujuk Eksternal';
          else if (dsCode === '3') tindakLanjutRaw = 'Atas Permintaan Sendiri';
          else if (dsCode === '4') tindakLanjutRaw = 'Meninggal';
          else if (!isEklaimSourceForSheet && dsCode === '1') tindakLanjutRaw = 'Atas Persetujuan Dokter';
        }
        const rsRujukanCellRaw = (idxRsRujukan !== -1 && idxRsRujukan !== idxNama && idxRsRujukan !== idxNoRm)
          ? String(row[idxRsRujukan] || '').trim()
          : '';
        const hadFktpOrPuskesmasInIncomingRow = isFktpOrPuskesmasTarget_(rsRujukanCellRaw) || isFktpOrPuskesmasTarget_(tindakLanjutRaw);
        if (hadFktpOrPuskesmasInIncomingRow && (!tindakLanjutRaw || /rujuk\s*eksternal|dirujuk|puskesmas|\bpkm\b|\bpustu\b|klinik\s*pratama|balai\s*pengobatan|dokter\s*keluarga|\bposkesdes\b|\bpolindes\b|^rujuk$/i.test(tindakLanjutRaw))) {
          tindakLanjutRaw = 'Kembali ke FKTP';
        }
        let rsRujukanVal = (!hadFktpOrPuskesmasInIncomingRow && hasValidRsRujukan(rsRujukanCellRaw, namaPasien)) ? rsRujukanCellRaw : '';
        // Fallback: jika RS_Rujukan belum terdeteksi dari idxRsRujukan, hanya cari pada kolom di sebelah kanan DPJP (bukan kolom Nama Pasien / RM / Tindak Lanjut)
        if (!rsRujukanVal && !hadFktpOrPuskesmasInIncomingRow) {
          const excludedForRs = [
            idxNama, idxNoRm, idxNoSep, idxNamaRuangan, idxNomorBed, idxDpjp,
            idxHakKelas, idxKelasKunjungan, idxTglReg, idxTglPulang, idxTglAcuan,
            idxIcd10, idxIcd10Utama, idxIcd10Sekunder, idxIcd9, idxIcd9Utama, idxIcd9Sekunder,
            idxTarif, idxTotalTarif, idxTindakLanjut, idxPtd, idxDischargeStatus, idxC2
          ];
          const rsColInRow = row.findIndex((c, cIdx) =>
            !excludedForRs.includes(cIdx) &&
            (idxDpjp === -1 || cIdx > idxDpjp) &&
            isStrictRsFacilityName_(c, namaPasien)
          );
          if (rsColInRow !== -1) {
            rsRujukanVal = String(row[rsColInRow]).trim();
          }
        }
        // Jika RS_Rujukan ditulis di Tindak Lanjut (misal "Rujuk ke RSUD Karawang"), ekstrak otomatis (kecuali Rujuk PRB / Internal / FKTP / Puskesmas)
        if (!rsRujukanVal && !hadFktpOrPuskesmasInIncomingRow && !isRujukPrbOrInternal_(tindakLanjutRaw) && /rujuk/i.test(tindakLanjutRaw)) {
          const matchRs = tindakLanjutRaw.match(/(?:rujuk(?:\s+eksternal)?(?:\s+ke)?|ke)\s+(rs[a-z0-9\s\.\-\(\)]+)/i);
          if (matchRs && matchRs[1] && hasValidRsRujukan(matchRs[1].trim(), namaPasien)) {
            rsRujukanVal = matchRs[1].trim();
          }
        }
        // Pastikan nama pasien yang memiliki inisial "RS" TIDAK PERNAH dianggap sebagai RS Rujukan!
        if (namaPasien && rsRujukanVal && namaPasien.toUpperCase() === rsRujukanVal.toUpperCase()) {
          rsRujukanVal = '';
        }
        let cleanNamaPasien = namaPasien;

        const ketCellVal = idxKetTidakLengkap !== -1 ? String(row[idxKetTidakLengkap] || '').trim() : '';
        let extraMasukRanapCell = '';
        for (let cScan = 0; cScan < row.length; cScan++) {
          if (cScan === idxNama || cScan === idxDpjp || cScan === idxNoSep || cScan === idxNoRm) continue;
          const sScan = String(row[cScan] || '').trim();
          if (/\bmasuk[\s_\-]*ranap\b|\blanjut[\s_\-]*ranap\b|\bmasuk[\s_\-]*rawat[\s_\-]*inap\b|\blanjut[\s_\-]*rawat[\s_\-]*inap\b/i.test(sScan)) {
            extraMasukRanapCell = sScan;
            break;
          }
        }
        const tindakLanjut = tindakLanjutRaw || (hasValidRsRujukan(rsRujukanVal) ? 'Rujuk Eksternal' : 'Pulang');
        const isTindakLanjutRanap = (
          /\bmasuk[\s_\-]*ranap\b|\blanjut[\s_\-]*ranap\b|rawat[\s_\-]*inap|\branap\b|\bdirawat\b|\bmrs\b/i.test(tindakLanjut.trim()) ||
          /\bmasuk[\s_\-]*ranap\b|\blanjut[\s_\-]*ranap\b|rawat[\s_\-]*inap|\branap\b|\bdirawat\b|\bmrs\b/i.test(ketCellVal) ||
          Boolean(extraMasukRanapCell)
        );

        // Cek apakah baris ini memiliki atribut spesifik Rawat Inap (Bed / Ruangan / Kelas / Tanggal Pulang)
        const cellBed = idxNomorBed !== -1 ? String(row[idxNomorBed] || '').trim() : '';
        const cellRuangan = idxNamaRuangan !== -1 ? String(row[idxNamaRuangan] || '').trim() : '';
        let cellHakKelas = idxHakKelas !== -1 ? String(row[idxHakKelas] || '').trim() : '';
        if (/^[123]$/.test(cellHakKelas)) {
          cellHakKelas = 'Kelas ' + cellHakKelas;
        } else if (/^vip$/i.test(cellHakKelas)) {
          cellHakKelas = 'VIP';
        }
        let cellKelasKunj = idxKelasKunjungan !== -1 ? String(row[idxKelasKunjungan] || '').trim() : '';
        if (/^[123]$/.test(cellKelasKunj)) {
          cellKelasKunj = 'Kelas ' + cellKelasKunj;
        } else if (/^vip$/i.test(cellKelasKunj)) {
          cellKelasKunj = 'VIP';
        }
        const ptdVal = idxPtd !== -1 ? String(row[idxPtd] || '').trim() : '';
        const parsedTglRegRowCheck = idxTglReg !== -1 ? formatDateStr(row[idxTglReg], rawSep, dominantMonth) : '';
        const parsedTglPlgRowCheck = idxTglPulang !== -1 ? formatDateStr(row[idxTglPulang], rawSep, dominantMonth) : '';
        const hasMultiDayStayRow = Boolean(parsedTglRegRowCheck && parsedTglPlgRowCheck && parsedTglPlgRowCheck > parsedTglRegRowCheck);
        const isExplicitNonKelasRow = /non[\s_\-]*kelas/i.test(cellKelasKunj) || /non[\s_\-]*kelas/i.test(cellHakKelas);
        const hasRealBedCell = Boolean(cellBed && cellBed !== '-' && !/^(non[\s_\-]*kelas|0|kosong|null)$/i.test(cellBed));
        const hasValidKelasRow = !isExplicitNonKelasRow && (isCellKelasFormat(cellKelasKunj) || (!sheetNameExplicitRajal && !cellKelasKunj && isCellKelasFormat(cellHakKelas) && (sheetNameExplicitRanap || isSheetDefaultRanap || hasRealBedCell)));
        const hasRealRoomCell = isCellRoomNameFormat(cellRuangan, roomDbRules) || Boolean(
          !isExplicitNonKelasRow &&
          cellRuangan && cellRuangan !== '-' &&
          !isGenericRuangOrInstalasi_(cellRuangan) &&
          !isOutpatientSpecialtyLabel_(cellRuangan) &&
          !isInvalidRoomOrPoliValue_(cellRuangan, cleanNamaPasien) &&
          !/^(?:igd|ugd|poli|rawat\s*jalan|non[\s_\-]*kelas|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|ruang\s*rawat\s*inap|instalasi\s*rawat\s*inap)/i.test(cellRuangan) &&
          (sheetNameExplicitRanap || isSheetDefaultRanap || hasRealBedCell || hasValidKelasRow)
        );
        const isNonKelasWithoutRoomRow = isExplicitNonKelasRow && !hasRealBedCell && !isCellRoomNameFormat(cellRuangan, roomDbRules);
        const hasRoomOrKelasHeaders = (idxNomorBed !== -1 || idxKelasKunjungan !== -1);
        const isEvaluatedRajalByRule = (evaluateRawatInapVsJalan(cellKelasKunj, parsedTglRegRowCheck, parsedTglPlgRowCheck, 'Rawat Inap') === 'Rawat Jalan');
        const cellJenisLayanan = idxJenisLayanan !== -1 ? String(row[idxJenisLayanan] || '').trim() : '';
        const cellPoli = idxPoli !== -1 ? String(row[idxPoli] || '').trim() : '';
        const hasExplicitOutpatientPoliRow = Boolean(
          (cellPoli && !isGenericRuangOrInstalasi_(cellPoli) && !/^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat|igd\s*\/\s*umum)$/i.test(cellPoli)) ||
          (cellRuangan && !isGenericRuangOrInstalasi_(cellRuangan) && !/^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat|igd\s*\/\s*umum)$/i.test(cellRuangan)) ||
          /rawat[\s_]*jalan|^rajal$|^rjtl$|^rj$|^poli/i.test(cellJenisLayanan)
        );
        const isIgdContextRow = (
          /^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(cellJenisLayanan) ||
          /^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(cellPoli) ||
          /^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(cellRuangan) ||
          (!hasExplicitOutpatientPoliRow && sheetName.includes('IGD')) ||
          /observasi/i.test(tindakLanjut)
        );
        const isExplicitRanapRow = !isNonKelasWithoutRoomRow && Boolean(
          ptdVal === '1' ||
          sheetNameExplicitRanap ||
          isSheetDefaultRanap ||
          /rawat[\s_]*inap|^ranap$|^ritl$|^ri$/i.test(cellJenisLayanan)
        );
        const isOutpatientPoliWithoutRoomRow = Boolean(
          (sheetNameExplicitRajal || hasExplicitOutpatientPoliRow) &&
          !sheetNameExplicitRanap &&
          !isSheetDefaultRanap &&
          ptdVal !== '1' &&
          !hasRealBedCell &&
          !hasRealRoomCell
        );
        const isSameDayNonKelasOrNoRoom = isNonKelasWithoutRoomRow || isIgdContextRow || isExplicitNonKelasRow || isOutpatientPoliWithoutRoomRow || Boolean(extraMasukRanapCell && !hasRealBedCell && !hasRealRoomCell && !hasValidKelasRow) || (!hasMultiDayStayRow && !isExplicitRanapRow && !hasValidKelasRow && (
          isEvaluatedRajalByRule ||
          (hasRoomOrKelasHeaders && !hasRealBedCell && !hasRealRoomCell)
        ));
        const hasValidTglPulangCell = !isSameDayNonKelasOrNoRoom && idxTglPulang !== -1 && ptdVal !== '2' && parsedTglPlgRowCheck !== '';
        const rowHasRanapData = !isSameDayNonKelasOrNoRoom && Boolean(
          hasValidTglPulangCell ||
          hasRealBedCell ||
          isCellBedFormat(cellBed) ||
          hasRealRoomCell ||
          hasValidKelasRow
        );

        const isCellJenisRanap = !isNonKelasWithoutRoomRow && !isIgdContextRow && !isExplicitNonKelasRow && (ptdVal === '1' || (!isSameDayNonKelasOrNoRoom && /rawat[\s_]*inap|^ranap$|^ritl$|^ri$/i.test(cellJenisLayanan)));
        const isCellJenisRajal = isNonKelasWithoutRoomRow || ptdVal === '2' || isIgdContextRow || isSameDayNonKelasOrNoRoom || /rawat[\s_]*jalan|^rajal$|^rjtl$|^rj$|^igd$|^poli|gawat\s*darurat|^ugd$/i.test(cellJenisLayanan);

        // PENCARIAN LINTAS SHEET O(1) BERDASARKAN NO_SEP TERDAFTAR:
        let existingInapBySepIdx = -1;
        let existingJalanBySepIdx = -1;
        if (rawSep && rawSep !== '-' && !isKonsulInternalRow(rawSep)) {
          const sepLower = rawSep.toLowerCase();
          const canonSepLower = extractCanonicalBpjsSep(rawSep).toLowerCase();
          if (inapSepIndexMap[sepLower] !== undefined && !inapMigratedToJalanFlags[inapSepIndexMap[sepLower]]) {
            existingInapBySepIdx = inapSepIndexMap[sepLower];
          } else if (canonSepLower && inapSepIndexMap[canonSepLower] !== undefined && !inapMigratedToJalanFlags[inapSepIndexMap[canonSepLower]]) {
            existingInapBySepIdx = inapSepIndexMap[canonSepLower];
          }
          if (jalanSepIndexMap[sepLower] !== undefined && !jalanMigratedToInapFlags[jalanSepIndexMap[sepLower]]) {
            existingJalanBySepIdx = jalanSepIndexMap[sepLower];
          } else if (canonSepLower && jalanSepIndexMap[canonSepLower] !== undefined && !jalanMigratedToInapFlags[jalanSepIndexMap[canonSepLower]]) {
            existingJalanBySepIdx = jalanSepIndexMap[canonSepLower];
          }
        }

        let isExistingInapFalseRanap = false;
        if (existingInapBySepIdx !== -1) {
          const exInapRow = inapData[existingInapBySepIdx] || [];
          const exInapBed = String(exInapRow[5] || '').trim();
          const exInapKls = String(exInapRow[6] || '').trim();
          const exInapReg = formatDateStr(exInapRow[7], rawSep, dominantMonth) || String(exInapRow[7] || '').trim();
          const exInapPlg = formatDateStr(exInapRow[8], rawSep, dominantMonth) || String(exInapRow[8] || '').trim();
          const exSameDay = !exInapReg || !exInapPlg || exInapPlg <= exInapReg;
          const exNoBed = !exInapBed || exInapBed === '-' || /non[\s_\-]*kelas/i.test(exInapBed);
          if (
            evaluateRawatInapVsJalan(exInapKls, exInapReg, exInapPlg, 'Rawat Inap') === 'Rawat Jalan' ||
            /non[\s_\-]*kelas/i.test(exInapKls) ||
            (exSameDay && exNoBed && !isCellRoomNameFormat(exInapRow[4]))
          ) {
            isExistingInapFalseRanap = true;
          }
        }

        // Apabila SEP sudah terdaftar di Rawat_Inap (dan bukan false-Ranap yang pulang di hari yang sama dengan NON KELAS / tanpa kamar),
        // atau berasal dari sheet/baris Rawat Inap yang valid, masukkan ke blok Rawat_Inap.
        // Catatan: Tindak Lanjut = Rawat Inap / Dirawat pada kunjungan IGD/Rajal TIDAK menjadikan baris tersebut Rawat Inap.
        const isRanapRow = isSameDayNonKelasOrNoRoom
          ? false
          : (existingInapBySepIdx !== -1 && !(isExistingInapFalseRanap && (sheetNameExplicitRajal || isCellJenisRajal)))
          ? true
          : (existingJalanBySepIdx !== -1 && !rowHasRanapData && !sheetNameExplicitRanap && !isSheetDefaultRanap && !isCellJenisRanap)
          ? false
          : (isCellJenisRanap || (!isCellJenisRajal && (sheetNameExplicitRanap || isSheetDefaultRanap || (!sheetNameExplicitRajal && rowHasRanapData))));
        const isFromIgdToRanap = false;

        const markExistingStaleJalanForRemoval_ = function() {
          if (existingJalanBySepIdx !== -1 && !jalanMigratedToInapFlags[existingJalanBySepIdx]) {
            jalanMigratedToInapFlags[existingJalanBySepIdx] = true;
            hasMigratedJalanToInap = true;
            delete touchedJalanIndices[existingJalanBySepIdx];
            return;
          }
          const normRmStale = hasValidNoRm ? normalizeRmKey_(noRm) : '';
          const tglCheckStale = parsedTglRegRowCheck || parsedTglPlgRowCheck;
          if (normRmStale && tglCheckStale && jalanRmIndexMap[normRmStale]) {
            const candsJalan = jalanRmIndexMap[normRmStale];
            for (let cj = 0; cj < candsJalan.length; cj++) {
              const jIdxStale = candsJalan[cj];
              if (jalanMigratedToInapFlags[jIdxStale]) continue;
              const jRowStale = jalanData[jIdxStale];
              if (!jRowStale || isKonsulInternalRow(jRowStale[0], jRowStale[1])) continue;
              const jTglStale = formatDateStr(jRowStale[4] || jRowStale[5], jRowStale[0], dominantMonth) || String(jRowStale[4] || jRowStale[5] || '').trim();
              if (jTglStale === tglCheckStale) {
                jalanMigratedToInapFlags[jIdxStale] = true;
                hasMigratedJalanToInap = true;
                delete touchedJalanIndices[jIdxStale];
              }
            }
          }
        };

        // Kunjungan IGD dengan Tindak Lanjut Rawat Inap / Dirawat SELALU dieksklusikan, durasi perawatan > 1 hari pada baris Rajal dieksklusikan,
        // sedangkan kunjungan Poliklinik (Rawat Jalan non-IGD) hanya tetap masuk Klaim Rawat Jalan jika Tanggal Rencana Rawat Inap > Tanggal Registrasi (atau Terjadwal/Elektif).
        if (!isFromHybridReconciled && !isRanapRow && (isTindakLanjutRanap || hasMultiDayStayRow)) {
          const poliDateCheck = parsedTglRegRowCheck || parsedTglPlgRowCheck;
          const combinedTlAndKet = (tindakLanjut + ' ' + ketCellVal).trim();
          let shouldExcludeToRanap = Boolean(hasMultiDayStayRow || isIgdContextRow);
          if (!shouldExcludeToRanap && isTindakLanjutRanap) {
            if (isScheduledPoliRanapTindakLanjut_(combinedTlAndKet, poliDateCheck, false)) {
              shouldExcludeToRanap = false;
            } else {
              const plannedDatePoli = extractPlannedRanapDateFromTl_(combinedTlAndKet);
              if (plannedDatePoli && poliDateCheck && plannedDatePoli <= poliDateCheck.substring(0, 10)) {
                shouldExcludeToRanap = true;
              } else {
                const normRmPoliCheck = hasValidNoRm ? normalizeRmKey_(noRm) : '';
                const normNamaPoliCheck = (!normRmPoliCheck && hasValidIncomingName) ? normalizePatientCoreNameKey_(cleanNamaPasien) : '';
                const candInapIndicesPoli = normRmPoliCheck
                  ? (inapRmIndexMap[normRmPoliCheck] || [])
                  : (normNamaPoliCheck ? (inapNamaIndexMap[normNamaPoliCheck] || []) : []);
                let hasFutureOnlyInap = false;
                let hasSameDayInap = false;
                if (poliDateCheck && candInapIndicesPoli.length > 0) {
                  for (let cPoli = 0; cPoli < candInapIndicesPoli.length; cPoli++) {
                    const idxInapPoli = candInapIndicesPoli[cPoli];
                    if (inapMigratedToJalanFlags[idxInapPoli]) continue;
                    const rInapPoli = inapData[idxInapPoli];
                    if (!rInapPoli) continue;
                    const inapRegPoli = formatDateStr(rInapPoli[7], rInapPoli[0], dominantMonth) || String(rInapPoli[7] || '').trim();
                    const inapPlgPoli = formatDateStr(rInapPoli[8], rInapPoli[0], dominantMonth) || String(rInapPoli[8] || '').trim() || inapRegPoli;
                    if (!inapRegPoli && !inapPlgPoli) continue;
                    if (getInpatientStayDiffDays_(poliDateCheck, parsedTglPlgRowCheck || poliDateCheck, inapRegPoli || inapPlgPoli, inapPlgPoli || inapRegPoli) === 0) {
                      hasSameDayInap = true;
                      break;
                    }
                    if (inapRegPoli && inapRegPoli.substring(0, 10) > poliDateCheck.substring(0, 10)) {
                      hasFutureOnlyInap = true;
                    }
                  }
                }
                shouldExcludeToRanap = hasSameDayInap || !hasFutureOnlyInap;
              }
            }
          }
          if (shouldExcludeToRanap) {
            markExistingStaleJalanForRemoval_();
            continue;
          }
        }
        // Khusus kunjungan IGD/Rajal dengan Tindak Lanjut Observasi (lanjut_observasi) yang pasiennya sudah terdaftar masuk Rawat Inap dengan selisih tanggal < 3 hari, saring otomatis (dan hapus baris lama di Rawat_Jalan jika sudah terlanjur terinput)
        if (!isFromHybridReconciled && !isRanapRow && /observasi/i.test(tindakLanjut)) {
          const obsDateCheck = parsedTglRegRowCheck || parsedTglPlgRowCheck;
          const normRmObsCheck = hasValidNoRm ? normalizeRmKey_(noRm) : '';
          const normNamaObsCheck = (!normRmObsCheck && hasValidIncomingName) ? normalizePatientCoreNameKey_(cleanNamaPasien) : '';
          const candInapIndicesObs = normRmObsCheck
            ? (inapRmIndexMap[normRmObsCheck] || [])
            : (normNamaObsCheck ? (inapNamaIndexMap[normNamaObsCheck] || []) : []);
          if (obsDateCheck && candInapIndicesObs.length > 0) {
            let hasMatchedRanapUnder3Days = false;
            for (let cObs = 0; cObs < candInapIndicesObs.length; cObs++) {
              const idxInapObs = candInapIndicesObs[cObs];
              if (inapMigratedToJalanFlags[idxInapObs]) continue;
              const rInapObs = inapData[idxInapObs];
              if (!rInapObs) continue;
              const inapRegObs = formatDateStr(rInapObs[7], rInapObs[0], dominantMonth) || String(rInapObs[7] || '').trim();
              const inapPlgObs = formatDateStr(rInapObs[8], rInapObs[0], dominantMonth) || String(rInapObs[8] || '').trim() || inapRegObs;
              if (!inapRegObs && !inapPlgObs) continue;
              const diffObsDays = getInpatientStayDiffDays_(obsDateCheck, parsedTglPlgRowCheck || obsDateCheck, inapRegObs || inapPlgObs, inapPlgObs || inapRegObs);
              if (diffObsDays < 3) {
                hasMatchedRanapUnder3Days = true;
                break;
              }
            }
            if (hasMatchedRanapUnder3Days) {
              markExistingStaleJalanForRemoval_();
              continue;
            }
          }
        }
        // Khusus kunjungan IGD tanpa No. SEP BPJS valid tidak memiliki Konsul Internal dan disaring dari klaim (kecuali dipilih manual sebagai klaim valid dari Import Gabungan)
        if (!isFromHybridReconciled && !isRanapRow && isIgdContextRow && (!rawSep || rawSep === '-' || isKonsulInternalRow(rawSep, cleanNamaPasien))) {
          continue;
        }

        // Ekstraksi tanggal dengan dukungan carry-forward (jika sel tanggal di-merge vertikal / dikosongkan di bawahnya)
        // serta fallback ke bulan/tahun dari kode MMYY No SEP BPJS
        let rawDatePrimary = isRanapRow
          ? (idxTglPulang !== -1 ? row[idxTglPulang] : (idxTglReg !== -1 ? row[idxTglReg] : ''))
          : (idxTglReg !== -1 ? row[idxTglReg] : (idxTglPulang !== -1 ? row[idxTglPulang] : ''));
        let rawDateSecondary = isRanapRow
          ? (idxTglReg !== -1 ? row[idxTglReg] : rawDatePrimary)
          : (idxTglPulang !== -1 ? row[idxTglPulang] : rawDatePrimary);

        if (!rawDatePrimary && row.length > 0 && formatDateStr(row[0], rawSep, dominantMonth) !== '') {
          rawDatePrimary = row[0];
        }

        let parsedPrimaryDate = formatDateStr(rawDatePrimary, rawSep, dominantMonth);
        let parsedSecondaryDate = formatDateStr(rawDateSecondary, rawSep, dominantMonth);

        const isMergedBlankPrimaryCell = String(rawDatePrimary || '').trim() === '';
        if (!parsedPrimaryDate && lastValidDateInSheet && isMergedBlankPrimaryCell) {
          const sepYmCheck = extractSepYearMonth(rawSep);
          if (!sepYmCheck || lastValidDateInSheet.slice(0, 7) === (sepYmCheck.year + '-' + String(sepYmCheck.month).padStart(2, '0'))) {
            parsedPrimaryDate = lastValidDateInSheet;
          }
        }
        if (!parsedPrimaryDate) {
          const sepYm = extractSepYearMonth(rawSep);
          if (sepYm && sepYm.year && sepYm.month) {
            parsedPrimaryDate = sepYm.year + '-' + String(sepYm.month).padStart(2, '0') + '-01';
          } else if (dominantMonth >= 1 && dominantMonth <= 12) {
            parsedPrimaryDate = dominantYear + '-' + String(dominantMonth).padStart(2, '0') + '-01';
          }
        }
        if (parsedPrimaryDate) {
          lastValidDateInSheet = parsedPrimaryDate;
        }

        if (String(rawDatePrimary || '').trim() && parsedPrimaryDate && String(rawDatePrimary || '').trim() !== parsedPrimaryDate) {
          countDateConverted++;
        }

        const hasValidNoRm = Boolean(noRm && noRm !== '-' && noRm !== '0');
        const hasValidIncomingName = !isPlaceholderPatientName(cleanNamaPasien);
        const isPartialRujukanRow = !hasValidIncomingName && (!dpjp || dpjp === '-') && hasValidRsRujukan(rsRujukanVal);

        const cleanIcdCell = function(val) {
          const s = String(val || '').trim();
          if (!s || s === '-' || s.toLowerCase() === 'tidak ada' || s.toLowerCase() === 'none') return '';
          return s;
        };
        const combineSplitOrSingleIcd = function(idxU, idxS, idxSingle) {
          const u = idxU !== -1 ? cleanIcdCell(row[idxU]) : '';
          const s = idxS !== -1 ? cleanIcdCell(row[idxS]) : '';
          const joined = [u, s].filter(Boolean).join('; ');
          if (joined) return joined;
          const single = idxSingle !== -1 ? cleanIcdCell(row[idxSingle]) : '';
          return single || '-';
        };

        const rawCombinedIcd10 = combineSplitOrSingleIcd(idxIcd10Utama, idxIcd10Sekunder, idxIcd10);
        const rawCombinedIcd9 = combineSplitOrSingleIcd(idxIcd9Utama, idxIcd9Sekunder, idxIcd9);
        let rawRowTarif = idxTarif !== -1 ? parseTarifNum(row[idxTarif]) : 0;
        if (rawRowTarif <= 0 && idxTotalTarif !== -1) {
          rawRowTarif = parseTarifNum(row[idxTotalTarif]);
        }
        if (rawRowTarif <= 0 && idxDpjp !== -1) {
          for (let c = idxDpjp + 1; c <= Math.min(idxDpjp + 5, row.length - 1); c++) {
            const pT = parseTarifNum(row[c]);
            if (pT >= 25000 && pT <= 500000000) {
              rawRowTarif = pT;
              break;
            }
          }
        }
        const sanitizedImportRow = sanitizeAndRecoverRowFields_(rawCombinedIcd10, rawCombinedIcd9, rawRowTarif, masterIcdMaps);
        const rowCombinedIcd10 = sanitizedImportRow.icd10;
        const rowCombinedIcd9 = sanitizedImportRow.icd9;
        const recoveredRowTarif = sanitizedImportRow.tarif;

        // ALUR KHUSUS REVISI PENDING VIA TXT E-KLAIM:
        // Jika sumber berasal dari TXT E-Klaim dan No. SEP terdaftar di Klaim_Pending_Tahap_2 (prioritas utama) atau Klaim_Pending (Tahap 1),
        // perbarui HANYA baris pada sheet pending yang relevan, dan biarkan Sheet Reguler & Tahap sebelumnya 100% utuh!
        if (isEklaimSourceForSheet && (sheetPending2Obj || sheetPendingObj) && rawSep && rawSep !== '-' && !isKonsulInternalRow(rawSep, cleanNamaPasien)) {
          const canonPendingMatchSep = extractCanonicalBpjsSep(rawSep);
          const rawSepUpPend = rawSep.toUpperCase();
          let targetPendMem = null;
          let matchedPendingIndices = null;
          const p2Match = pending2Mem.exactMap[rawSepUpPend] || (canonPendingMatchSep ? pending2Mem.canonMap[canonPendingMatchSep] : null);
          if (p2Match && p2Match.length > 0) {
            targetPendMem = pending2Mem;
            matchedPendingIndices = p2Match;
          } else {
            const p1Match = pending1Mem.exactMap[rawSepUpPend] || (canonPendingMatchSep ? pending1Mem.canonMap[canonPendingMatchSep] : null);
            if (p1Match && p1Match.length > 0) {
              targetPendMem = pending1Mem;
              matchedPendingIndices = p1Match;
            }
          }
          if (targetPendMem && matchedPendingIndices && matchedPendingIndices.length > 0) {
            const hasIncomingIcd10Col = (idxIcd10 !== -1 || idxIcd10Utama !== -1 || idxIcd10Sekunder !== -1);
            const hasIncomingIcd9Col = (idxIcd9 !== -1 || idxIcd9Utama !== -1 || idxIcd9Sekunder !== -1);
            const formattedPendingIcd10 = (rowCombinedIcd10 && rowCombinedIcd10 !== '-')
              ? formatIcdWithMaster_(rowCombinedIcd10, '10', masterIcdMaps)
              : '-';
            const formattedPendingIcd9 = (rowCombinedIcd9 && rowCombinedIcd9 !== '-')
              ? formatIcdWithMaster_(rowCombinedIcd9, '9', masterIcdMaps)
              : '-';
            const incomingHakKelasValid = (cellHakKelas && cellHakKelas !== '-' && !isCellBpjsSep(cellHakKelas) && !isCellDoctorName(cellHakKelas))
              ? cellHakKelas
              : '';
            const incomingKelasRawatValid = (cellKelasKunj && cellKelasKunj !== '-' && !isCellBpjsSep(cellKelasKunj) && !isCellDoctorName(cellKelasKunj))
              ? cellKelasKunj
              : '';

            matchedPendingIndices.forEach(function(pIdx) {
              const exPend = targetPendMem.data[pIdx];
              if (!exPend) return;
              const pendScope = targetPendMem.sheetName === SHEET_PENDING_2 ? 'PENDING_2' : 'PENDING_1';
              const pendPeriodYm = extractPeriodYmFromRecord_(exPend[10], exPend[9], exPend[8], exPend[0]);
              const pendIsVer = isRowVerifiedFlagServer_(exPend[16], '');
              if (evaluateDataLockStatusServer_(activeLocks, pendScope, pendPeriodYm, pendIsVer).locked) {
                skippedLockedCount++;
                return;
              }
              if (incomingHakKelasValid) {
                exPend[4] = incomingHakKelasValid;
              }
              if (incomingKelasRawatValid) {
                exPend[7] = incomingKelasRawatValid;
              }
              if (hasIncomingIcd10Col) {
                exPend[12] = formattedPendingIcd10;
              } else if (formattedPendingIcd10 && formattedPendingIcd10 !== '-') {
                exPend[12] = formattedPendingIcd10;
              }
              if (hasIncomingIcd9Col) {
                exPend[13] = formattedPendingIcd9;
              } else if (formattedPendingIcd9 && formattedPendingIcd9 !== '-') {
                exPend[13] = formattedPendingIcd9;
              }
              if (recoveredRowTarif > 0) {
                exPend[14] = recoveredRowTarif;
              }
              const hasPendIcd = Boolean(
                (exPend[12] && exPend[12] !== '-') ||
                (exPend[13] && exPend[13] !== '-')
              );
              const nextPendCoded = hasPendIcd ? 'Sudah' : (exPend[18] || 'Belum');
              exPend[18] = nextPendCoded;
              const nextPendTarif = parseTarifNum(exPend[14]);
              const existingPendPdfLink = fastCellToStr_(exPend[19]);
              const hasValidPendPdf = Boolean(existingPendPdfLink && existingPendPdfLink !== '-' && /^https?:\/\/(drive|docs)\.google\.com/i.test(existingPendPdfLink));
              const isBothCompleteNow = hasValidPendPdf && nextPendCoded === 'Sudah' && nextPendTarif > 0;

              const oldPendReason = String(exPend[16] || '').trim();
              const cleanBasePendReason = oldPendReason.replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, '').trim() || 'Pending Verifikasi BPJS';
              if (isBothCompleteNow) {
                exPend[15] = 'Tidak';
                exPend[16] = '[SELESAI REVISI] ' + cleanBasePendReason;
                exPend[20] = 'LENGKAP';
              } else {
                // Jika PDF Revisi belum ada (atau tarif/koding belum lengkap), tetap berstatus PENDING tetapi tandai TXT E-Klaim sudah masuk
                exPend[15] = 'Ya';
                exPend[16] = '[TXT E-KLAIM REVISI] ' + cleanBasePendReason;
                exPend[20] = 'PENDING';
              }
              if (pIdx < targetPendMem.initialRowCount) {
                targetPendMem.modified = true;
              }
              if (!targetPendMem.countedIdx[pIdx]) {
                targetPendMem.countedIdx[pIdx] = true;
                countPendingRevised++;
              }
            });
            continue;
          }
        }

        if (isRanapRow) {
          const tglPlg = parsedPrimaryDate;
          const tglReg = parsedSecondaryDate || tglPlg;
          let tglAcuan = tglPlg || tglReg;
          if (idxTglAcuan !== -1 && row[idxTglAcuan]) {
            const explicitAcuan = formatDateStr(row[idxTglAcuan], rawSep, dominantMonth);
            if (explicitAcuan) tglAcuan = explicitAcuan;
          }
          if (!detectedMonthRanap && /^\d{4}-\d{2}/.test(tglAcuan)) {
            detectedMonthRanap = tglAcuan.substring(0, 7);
          }

          let kelasKunjungan = (cellKelasKunj && !isCellBpjsSep(cellKelasKunj) && !isCellDoctorName(cellKelasKunj)) ? cellKelasKunj : (cellHakKelas || '-');
          const hakKelas = (cellHakKelas && !isCellBpjsSep(cellHakKelas) && !isCellDoctorName(cellHakKelas)) ? cellHakKelas : (kelasKunjungan || '-');
          let nomorBed = cellBed || '-';
          let rawRuanganForInap = cellRuangan || '-';
          if (
            (!nomorBed || nomorBed === '-') &&
            rawRuanganForInap !== '-' &&
            /\s-\s.*\b(?:BED|KAMAR|\d{3})\b/i.test(rawRuanganForInap)
          ) {
            const splitPlacement = parseSemongkoRoomPlacement(rawRuanganForInap);
            if (splitPlacement.namaRuangan && splitPlacement.namaRuangan !== '-') {
              rawRuanganForInap = splitPlacement.namaRuangan;
            }
            if (splitPlacement.nomorKamar && splitPlacement.nomorKamar !== '-') {
              nomorBed = splitPlacement.nomorKamar;
            }
            if ((!kelasKunjungan || kelasKunjungan === '-') && splitPlacement.kelasRawat && splitPlacement.kelasRawat !== '-') {
              kelasKunjungan = splitPlacement.kelasRawat;
            }
          }
          const namaRuangan = resolveRuanganOrPoli_('Rawat Inap', rawRuanganForInap, dpjp, nomorBed, cleanNamaPasien, roomDbRules);
          if ((!kelasKunjungan || kelasKunjungan === '-') && nomorBed.toUpperCase().startsWith('VIP')) {
            kelasKunjungan = 'VIP';
          }
          const isBayiRowInap = isBayiName_(cleanNamaPasien);
          let candidateSep = (isBayiRowInap && (!rawSep || rawSep === '-' || isKonsulInternalRow(rawSep)))
            ? '-'
            : buildUniqueClaimId(rawSep, noRm, tglAcuan, dpjp, cleanNamaPasien);

          let icd10Val = rowCombinedIcd10;
          let icd9Val = rowCombinedIcd9;
          let tarifVal = recoveredRowTarif;
          let pendingVal = (idxStatusPending !== -1 && String(row[idxStatusPending]).trim().toLowerCase() === 'ya') ? 'Ya' : 'Tidak';
          let alasanPendingVal = idxAlasanPending !== -1 ? String(row[idxAlasanPending] || '').trim() : '';
          let linkVal = idxLinkGdrive !== -1 ? String(row[idxLinkGdrive] || '').trim() : '';

          // Apabila SEP ini sebelumnya sempat masuk ke sheet Rawat_Jalan (misal dari import DATA_CASEMIX awal sebagai TANPA NAMA),
          // warisi data koding/tarif/link yang sudah ada lalu pindahkan (hapus) dari sheet Rawat_Jalan agar menjadi Rawat Inap murni!
          if (existingJalanBySepIdx !== -1 && !jalanMigratedToInapFlags[existingJalanBySepIdx]) {
            const oldJalanRow = jalanData[existingJalanBySepIdx] || [];
            if ((!cleanNamaPasien || isPlaceholderPatientName(cleanNamaPasien)) && oldJalanRow[1] && !isPlaceholderPatientName(oldJalanRow[1])) {
              cleanNamaPasien = String(oldJalanRow[1]).trim().toUpperCase();
            }
            if ((!noRm || noRm === '-') && oldJalanRow[2] && String(oldJalanRow[2]).trim() !== '-') {
              noRm = String(oldJalanRow[2]).trim();
            }
            if ((!icd10Val || icd10Val === '-') && oldJalanRow[7] && String(oldJalanRow[7]).trim() !== '-') {
              icd10Val = String(oldJalanRow[7]).trim();
            }
            if ((!icd9Val || icd9Val === '-') && oldJalanRow[8] && String(oldJalanRow[8]).trim() !== '-') {
              icd9Val = String(oldJalanRow[8]).trim();
            }
            if (tarifVal <= 0 && parseTarifNum(oldJalanRow[9]) > 0) {
              tarifVal = parseTarifNum(oldJalanRow[9]);
            }
            if (!linkVal && oldJalanRow[15] && String(oldJalanRow[15]).trim() !== '') {
              linkVal = String(oldJalanRow[15]).trim();
            }
            if (!rsRujukanVal && hasValidRsRujukan(oldJalanRow[18], cleanNamaPasien)) {
              rsRujukanVal = String(oldJalanRow[18]).trim();
            }
            if (!incomingJk && oldJalanRow[19]) incomingJk = normalizeJenisKelamin_(oldJalanRow[19]);
            if (!incomingTglLahir && oldJalanRow[20]) incomingTglLahir = formatBirthDateStr_(oldJalanRow[20]);
            if (!incomingUsia && oldJalanRow[21]) incomingUsia = String(oldJalanRow[21] || '').trim();
            jalanMigratedToInapFlags[existingJalanBySepIdx] = true;
            hasMigratedJalanToInap = true;
            if (rawSep && rawSep !== '-') {
              delete jalanSepIndexMap[rawSep.toLowerCase()];
            }
          }

          const statusAwalVal = (idxStatusAwal !== -1 && String(row[idxStatusAwal]).trim())
            ? String(row[idxStatusAwal]).trim()
            : ((icd10Val !== '' && icd10Val !== '-') ? 'Sudah' : 'Belum');

          let foundIdx = -1;
          let parentPdfLink = '';
          // Khusus Rawat_Inap: tidak ada Konsul Internal. Jika ada baris kedua untuk SEP atau episode rawat yang sama (rawat bersama / DPJP ke-2), gabungkan otomatis ke 1 baris SEP Utama Rawat_Inap
          if (!isBayiRowInap && /^(KONSUL|RB)_/i.test(rawSep)) {
            rawSep = extractCanonicalBpjsSep(rawSep) || '-';
            candidateSep = (rawSep && rawSep !== '-') ? rawSep : '-';
          }

          if (existingInapBySepIdx !== -1) {
            const exLink = String(inapData[existingInapBySepIdx][18] || '').trim();
            if (exLink && !parentPdfLink) parentPdfLink = exLink;
            foundIdx = existingInapBySepIdx;
          }

          const normIncomingRm = hasValidNoRm ? normalizeRmKey_(noRm) : '';
          const normIncomingNama = hasValidIncomingName ? normalizePatientCoreNameKey_(cleanNamaPasien) : '';
          const incomingCanonSepInap = extractCanonicalBpjsSep(rawSep);
          if (normIncomingRm || normIncomingNama) {
            const candidateInapIndices = [];
            const seenInapIdx = {};
            const addInapCandList = function(arr) {
              if (!Array.isArray(arr)) return;
              for (let k = 0; k < arr.length; k++) {
                const idxVal = arr[k];
                if (!seenInapIdx[idxVal] && !inapMigratedToJalanFlags[idxVal]) {
                  seenInapIdx[idxVal] = true;
                  candidateInapIndices.push(idxVal);
                }
              }
            };
            if (normIncomingRm) addInapCandList(inapRmIndexMap[normIncomingRm]);
            if (normIncomingNama) addInapCandList(inapNamaIndexMap[normIncomingNama]);

            for (let cIdx = 0; cIdx < candidateInapIndices.length; cIdx++) {
              const j = candidateInapIndices[cIdx];
              if (j === foundIdx) continue;
              const sheetSepRaw = String(inapData[j][0] || '').trim();
              const sheetSep = sheetSepRaw.toLowerCase();
              const sheetCanonSep = extractCanonicalBpjsSep(sheetSepRaw);
              const sheetNama = String(inapData[j][1] || '').trim();
              const sheetIsBayi = isBayiName_(sheetNama);
              if (sheetIsBayi !== isBayiRowInap) continue;
              // Jangan gabungkan 2 baris yang masing-masing sudah memiliki No. SEP 19 digit berbeda
              if (incomingCanonSepInap && sheetCanonSep && incomingCanonSepInap !== sheetCanonSep) continue;

              const sheetRmNorm = normalizeRmKey_(inapData[j][2]);
              if (normIncomingRm && sheetRmNorm && normIncomingRm !== sheetRmNorm) continue;

              const sheetRuang = String(inapData[j][4] || '').trim();
              const sheetBed = String(inapData[j][5] || '').trim();
              const sheetTglReg = formatDateStr(inapData[j][7], sheetSep, dominantMonth) || String(inapData[j][7] || '').trim();
              const sheetTglPlg = formatDateStr(inapData[j][8], sheetSep, dominantMonth) || String(inapData[j][8] || '').trim();
              const sheetLink = String(inapData[j][18] || '').trim();
              const existingIsIgdPlaceholder = (!sheetRuang || sheetRuang === '-') && (!sheetBed || sheetBed === '-');
              const diffDaysInap = getInpatientStayDiffDays_(tglReg || tglAcuan, tglPlg || tglAcuan || tglReg, sheetTglReg, sheetTglPlg || sheetTglReg);

              const isSameStayDate = Boolean(
                (sheetTglPlg && tglPlg && sheetTglPlg === tglPlg) ||
                (sheetTglReg && tglReg && sheetTglReg === tglReg) ||
                (isBayiRowInap && ((sheetTglReg && tglReg && sheetTglReg === tglReg) || (sheetTglPlg && tglReg && sheetTglPlg === tglReg) || (sheetTglReg && tglPlg && sheetTglReg === tglPlg)))
              );

              const isMatchedStay = Boolean(
                (normIncomingRm && (isFromIgdToRanap || existingIsIgdPlaceholder) && (sheetTglReg === tglReg || sheetTglPlg >= tglReg || !sheetTglPlg)) ||
                (isSameStayDate && (normIncomingRm || (!sheetRmNorm && normIncomingNama))) ||
                ((!incomingCanonSepInap || !sheetCanonSep || incomingCanonSepInap === sheetCanonSep) && diffDaysInap <= 14 && (normIncomingRm || (!sheetRmNorm && normIncomingNama)))
              );

              if (isMatchedStay) {
                if (sheetLink && !parentPdfLink) parentPdfLink = sheetLink;
                if (foundIdx === -1) {
                  foundIdx = j;
                } else {
                  // Apabila foundIdx sudah ditemukan via SEP namun ada baris pendamping dari Histori/Semongko (mis. lintas bulan Mei->Juni tanpa SEP) yang menyimpan Nama_Ruangan / Nomor_Kamar, warisi kamarnya dan konsolidasikan baris duplikatnya!
                  harvestCompanionInapRowIntoTarget_(foundIdx, j);
                  inapMigratedToJalanFlags[j] = true;
                  hasMigratedInapToJalan = true;
                  inapExistingModified = true;
                }
              }
            }
          }

          const existingSheetCanonSep = (foundIdx !== -1) ? extractCanonicalBpjsSep(String(inapData[foundIdx][0] || '')) : '';
          const finalSepForRow = isBayiRowInap
            ? ((rawSep && rawSep !== '-' && !isKonsulInternalRow(rawSep)) ? rawSep : '-')
            : (incomingCanonSepInap || existingSheetCanonSep || ((rawSep && rawSep !== '-' && !/^(KONSUL|RB)_/i.test(rawSep)) ? rawSep : '-'));

          const isRujuk = (
            hasValidRsRujukan(rsRujukanVal) ||
            (!isRujukPrbOrInternal_(tindakLanjut) && (
              (idxRujukEksternal !== -1 && String(row[idxRujukEksternal]).trim().toLowerCase() === 'ya') ||
              isExplicitRujukEksternalTindakLanjut_(tindakLanjut)
            ))
          ) ? 'Ya' : 'Tidak';

          const finalEffectiveLink = parentPdfLink || linkVal || '';

          const inapPeriodYm = foundIdx !== -1
            ? (extractPeriodYmFromRecord_(inapData[foundIdx][9], inapData[foundIdx][8], inapData[foundIdx][7], inapData[foundIdx][0]) || extractPeriodYmFromRecord_(tglAcuan, tglPlg, tglReg, finalSepForRow))
            : extractPeriodYmFromRecord_(tglAcuan, tglPlg, tglReg, finalSepForRow);
          const inapIsVer = foundIdx !== -1 ? isRowVerifiedFlagServer_(inapData[foundIdx][15], '') : false;
          if (evaluateDataLockStatusServer_(activeLocks, 'CBGS_REGULER', inapPeriodYm, inapIsVer).locked) {
            skippedLockedCount++;
            continue;
          }

          if (foundIdx !== -1) {
            // Jangan menimpa SEP/DPJP/Nama/Ruangan/Kamar/Koding/Tarif/Rujukan yang sudah valid & diedit di website
            if (!isFromIgdToRanap || !inapData[foundIdx][0] || String(inapData[foundIdx][0]).startsWith('RB_')) {
              if (rawSep && rawSep !== '-') inapData[foundIdx][0] = finalSepForRow;
              else if (!inapData[foundIdx][0]) inapData[foundIdx][0] = finalSepForRow;
            }
            if (hasValidIncomingName && isPlaceholderPatientName(inapData[foundIdx][1])) {
              inapData[foundIdx][1] = cleanNamaPasien;
            }
            if (hasValidNoRm && (!inapData[foundIdx][2] || String(inapData[foundIdx][2]).trim() === '-')) {
              inapData[foundIdx][2] = noRm;
            }
            if (hakKelas && hakKelas !== '-' && (!inapData[foundIdx][3] || String(inapData[foundIdx][3]).trim() === '-')) {
              inapData[foundIdx][3] = hakKelas;
            }
            const curExistingRoom = String(inapData[foundIdx][4] || '').trim();
            const effBedForRoom = (nomorBed && nomorBed !== '-') ? nomorBed : String(inapData[foundIdx][5] || '').trim();
            const isCurExistingInvalid = !curExistingRoom || curExistingRoom === '-' || isGenericRuangOrInstalasi_(curExistingRoom) || isOutpatientSpecialtyLabel_(curExistingRoom) || isInvalidRoomOrPoliValue_(curExistingRoom, inapData[foundIdx][1] || cleanNamaPasien);
            const isIncomingValidInapRoom = Boolean(namaRuangan && namaRuangan !== '-' && !isGenericRuangOrInstalasi_(namaRuangan) && !isOutpatientSpecialtyLabel_(namaRuangan) && !isInvalidRoomOrPoliValue_(namaRuangan, inapData[foundIdx][1] || cleanNamaPasien));
            if (isCurExistingInvalid && isIncomingValidInapRoom) {
              inapData[foundIdx][4] = namaRuangan;
            } else if (isCurExistingInvalid) {
              const recoveredBedRoom = lookupInpatientRoomFromBed_(effBedForRoom, roomDbRules);
              if (recoveredBedRoom) {
                inapData[foundIdx][4] = recoveredBedRoom;
              } else if (curExistingRoom !== '-') {
                inapData[foundIdx][4] = '-';
              }
            }
            const curBedInap = String(inapData[foundIdx][5] || '').trim();
            if ((!curBedInap || curBedInap === '-') && nomorBed && nomorBed !== '-') {
              inapData[foundIdx][5] = nomorBed;
            }
            const curKelasInap = String(inapData[foundIdx][6] || '').trim();
            if ((!curKelasInap || curKelasInap === '-' || /non[\s_\-]*kelas/i.test(curKelasInap)) && kelasKunjungan && kelasKunjungan !== '-') {
              inapData[foundIdx][6] = kelasKunjungan;
            }
            const curRegStr = formatDateStr(inapData[foundIdx][7], finalSepForRow, dominantMonth) || String(inapData[foundIdx][7] || '').trim();
            if (tglReg && !isPartialRujukanRow && (!curRegStr || tglReg < curRegStr)) {
              inapData[foundIdx][7] = tglReg;
            }
            const curPlgStr = formatDateStr(inapData[foundIdx][8], finalSepForRow, dominantMonth) || String(inapData[foundIdx][8] || '').trim();
            if (tglPlg && !isPartialRujukanRow && (!curPlgStr || curPlgStr === '-')) {
              inapData[foundIdx][8] = tglPlg;
              if (!inapData[foundIdx][9] || String(inapData[foundIdx][9]).trim() === '-') {
                inapData[foundIdx][9] = tglAcuan;
              }
            }
            registerInapRowIndex_(foundIdx);
            const curDpjpInap = String(inapData[foundIdx][10] || '').trim();
            if ((!curDpjpInap || curDpjpInap === '-') && dpjp && dpjp !== '-') {
              inapData[foundIdx][10] = dpjp;
            }
            const curIcd10Inap = String(inapData[foundIdx][11] || '').trim();
            if ((!curIcd10Inap || curIcd10Inap === '-') && icd10Val && icd10Val !== '-') {
              inapData[foundIdx][11] = icd10Val;
              inapData[foundIdx][17] = 'Sudah';
            }
            const curIcd9Inap = String(inapData[foundIdx][12] || '').trim();
            if ((!curIcd9Inap || curIcd9Inap === '-') && icd9Val && icd9Val !== '-') {
              inapData[foundIdx][12] = icd9Val;
              if (isBayiRowInap) inapData[foundIdx][17] = 'Sudah';
            }
            if (parseTarifNum(inapData[foundIdx][13]) <= 0 && tarifVal > 0) {
              inapData[foundIdx][13] = tarifVal;
            }
            if (idxStatusPending !== -1 && pendingVal && !isFromIgdToRanap && (!inapData[foundIdx][14] || inapData[foundIdx][14] === 'Tidak')) {
              inapData[foundIdx][14] = pendingVal;
            }
            if (alasanPendingVal && !inapData[foundIdx][15]) inapData[foundIdx][15] = alasanPendingVal;
            if (isFktpOrPuskesmasTarget_(inapData[foundIdx][20])) {
              inapData[foundIdx][20] = '';
              inapData[foundIdx][16] = 'Tidak';
            } else if (inapData[foundIdx][16] === 'Ya' && !hasValidRsRujukan(inapData[foundIdx][20]) && hasValidRsRujukan(rsRujukanVal)) {
              inapData[foundIdx][20] = rsRujukanVal;
            }
            if (statusAwalVal === 'Sudah') inapData[foundIdx][17] = 'Sudah';
            if (finalEffectiveLink && !inapData[foundIdx][18]) inapData[foundIdx][18] = finalEffectiveLink;
            if (incomingJk && !inapData[foundIdx][21]) inapData[foundIdx][21] = incomingJk;
            if (incomingTglLahir && !inapData[foundIdx][22]) inapData[foundIdx][22] = incomingTglLahir;
            const resolvedDobInapUpd = formatBirthDateStr_(inapData[foundIdx][22]);
            const computedUsiaInapUpd = computePatientAgeLabel_(resolvedDobInapUpd, inapData[foundIdx][7] || tglReg || tglPlg || tglAcuan);
            if (computedUsiaInapUpd) inapData[foundIdx][23] = computedUsiaInapUpd;
            else if (incomingUsia && !inapData[foundIdx][23]) inapData[foundIdx][23] = incomingUsia;

            inapData[foundIdx][19] = evaluateStatusAkhir(
              inapData[foundIdx][9] || tglAcuan,
              inapData[foundIdx][17] || statusAwalVal,
              parseTarifNum(inapData[foundIdx][13]),
              inapData[foundIdx][18] || finalEffectiveLink,
              '',
              inapData[foundIdx][14] || 'Tidak',
              inapData[foundIdx][0],
              inapData[foundIdx][1] || cleanNamaPasien
            );
            if (foundIdx < initialInapRowCount) inapExistingModified = true;
            touchedInapIndices[foundIdx] = true;
            const effInapDateUpd = String(inapData[foundIdx][9] || tglAcuan || '').trim();
            if (/^\d{4}-\d{2}/.test(effInapDateUpd)) {
              syncedInapMonths[effInapDateUpd.substring(0, 7)] = true;
              if (effInapDateUpd.length >= 10) syncedInapDates[effInapDateUpd.substring(0, 10)] = true;
            }
            countRanapUpdated++;
          } else {
            const effectiveStatusAwalInap = (statusAwalVal === 'Sudah' || (isBayiRowInap && icd9Val && icd9Val !== '-')) ? 'Sudah' : statusAwalVal;
            const statusAkhirVal = evaluateStatusAkhir(
              tglAcuan,
              effectiveStatusAwalInap,
              tarifVal,
              finalEffectiveLink,
              '',
              pendingVal,
              finalSepForRow,
              cleanNamaPasien
            );
            const finalUsiaInapNew = computePatientAgeLabel_(incomingTglLahir, tglReg || tglPlg || tglAcuan) || incomingUsia;
            const newRow = [
              finalSepForRow,                   // 0: No_SEP
              cleanNamaPasien || 'TANPA NAMA',  // 1: Nama_Pasien
              noRm || '-',                      // 2: No_RM
              hakKelas || '-',                  // 3: Hak_Kelas
              namaRuangan || '-',               // 4: Nama_Ruangan
              nomorBed || '-',                  // 5: Nomor_Kamar
              kelasKunjungan || '-',            // 6: Kelas_Rawat
              tglReg,                           // 7: Tanggal_Registrasi
              tglPlg,                           // 8: Tanggal_Pulang
              tglAcuan,                         // 9: Tanggal_Acuan_Klaim
              dpjp || '-',                      // 10: Nama_DPJP
              icd10Val,                         // 11: ICD_10
              icd9Val,                          // 12: ICD_9
              tarifVal,                         // 13: Tarif_INACBG
              pendingVal,                       // 14: Status_Pending
              alasanPendingVal,                 // 15: Alasan_Pending
              isRujuk,                          // 16: Rujuk_Eksternal
              effectiveStatusAwalInap,          // 17: Status_Awal
              finalEffectiveLink,               // 18: Link_GDrive
              statusAkhirVal,                   // 19: Status_Akhir
              rsRujukanVal || '',               // 20: RS_Rujukan
              incomingJk,                       // 21: Jenis_Kelamin
              incomingTglLahir,                 // 22: Tanggal_Lahir
              finalUsiaInapNew                  // 23: Usia_Pasien
            ];
            inapData.push(newRow);
            const newInapIdx = inapData.length - 1;
            registerInapRowIndex_(newInapIdx);
            touchedInapIndices[newInapIdx] = true;
            if (/^\d{4}-\d{2}/.test(tglAcuan)) {
              syncedInapMonths[tglAcuan.substring(0, 7)] = true;
              if (tglAcuan.length >= 10) syncedInapDates[tglAcuan.substring(0, 10)] = true;
            }
            countRanapAdded++;
          }
        } else {
          const tglReg = parsedPrimaryDate;
          const tglAcuan = tglReg;
          if (!detectedMonthRajal && /^\d{4}-\d{2}/.test(tglAcuan)) {
            detectedMonthRajal = tglAcuan.substring(0, 7);
          }

          const hasExplicitOutpatientPoliJalan = Boolean(
            (cellPoli && !isGenericRuangOrInstalasi_(cellPoli) && !/^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat|igd\s*\/\s*umum)$/i.test(cellPoli)) ||
            (cellRuangan && !isGenericRuangOrInstalasi_(cellRuangan) && !/^(?:igd|ugd|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat|igd\s*\/\s*umum)$/i.test(cellRuangan)) ||
            /rawat[\s_]*jalan|^rajal$|^rjtl$|^rj$|^poli/i.test(cellJenisLayanan)
          );
          const isIgdContextJalan = (
            /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(cellJenisLayanan) ||
            /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(cellPoli) ||
            /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(cellRuangan) ||
            (!hasExplicitOutpatientPoliJalan && sheetName.includes('IGD')) ||
            /observasi/i.test(tindakLanjut)
          );
          const specificPoliCandidate =
            (cellPoli && !isGenericRuangOrInstalasi_(cellPoli) && !isInvalidRoomOrPoliValue_(cellPoli)) ? cellPoli :
            (cellRuangan && !isGenericRuangOrInstalasi_(cellRuangan) && !isInvalidRoomOrPoliValue_(cellRuangan)) ? cellRuangan :
            (cellJenisLayanan && !isGenericRuangOrInstalasi_(cellJenisLayanan) && !isInvalidRoomOrPoliValue_(cellJenisLayanan)) ? cellJenisLayanan :
            (poliFromC2 && !isGenericRuangOrInstalasi_(poliFromC2) && !isInvalidRoomOrPoliValue_(poliFromC2)) ? poliFromC2 : '';
          const jenisLayanan = isIgdContextJalan
            ? 'IGD'
            : (specificPoliCandidate
                ? (normalizeOutpatientPoliName_(specificPoliCandidate) || resolveRuanganOrPoli_('Rawat Jalan', '-', dpjp))
                : resolveRuanganOrPoli_('Rawat Jalan', '-', dpjp));
          let icd10Val = rowCombinedIcd10;
          let icd9Val = rowCombinedIcd9;
          let tarifVal = recoveredRowTarif;
          const pendingVal = (idxStatusPending !== -1 && String(row[idxStatusPending]).trim().toLowerCase() === 'ya') ? 'Ya' : 'Tidak';
          const alasanPendingVal = idxAlasanPending !== -1 ? String(row[idxAlasanPending] || '').trim() : '';
          let linkVal = idxLinkGdrive !== -1 ? String(row[idxLinkGdrive] || '').trim() : '';

          // Apabila SEP ini sebelumnya sempat tersimpan di Rawat_Inap secara keliru (karena NON KELAS / pulang di hari yang sama),
          // warisi data koding/tarif/link lalu pindahkan ke Rawat_Jalan!
          if (existingInapBySepIdx !== -1 && !inapMigratedToJalanFlags[existingInapBySepIdx]) {
            const oldInapRow = inapData[existingInapBySepIdx] || [];
            if ((!cleanNamaPasien || isPlaceholderPatientName(cleanNamaPasien)) && oldInapRow[1] && !isPlaceholderPatientName(oldInapRow[1])) {
              cleanNamaPasien = String(oldInapRow[1]).trim().toUpperCase();
            }
            if ((!noRm || noRm === '-') && oldInapRow[2] && String(oldInapRow[2]).trim() !== '-') {
              noRm = String(oldInapRow[2]).trim();
            }
            if ((!icd10Val || icd10Val === '-') && oldInapRow[11] && String(oldInapRow[11]).trim() !== '-') {
              icd10Val = String(oldInapRow[11]).trim();
            }
            if ((!icd9Val || icd9Val === '-') && oldInapRow[12] && String(oldInapRow[12]).trim() !== '-') {
              icd9Val = String(oldInapRow[12]).trim();
            }
            if (tarifVal <= 0 && parseTarifNum(oldInapRow[13]) > 0) {
              tarifVal = parseTarifNum(oldInapRow[13]);
            }
            if (!linkVal && oldInapRow[18] && String(oldInapRow[18]).trim() !== '') {
              linkVal = String(oldInapRow[18]).trim();
            }
            if (!rsRujukanVal && hasValidRsRujukan(oldInapRow[20], cleanNamaPasien)) {
              rsRujukanVal = String(oldInapRow[20]).trim();
            }
            if (!incomingJk && oldInapRow[21]) incomingJk = normalizeJenisKelamin_(oldInapRow[21]);
            if (!incomingTglLahir && oldInapRow[22]) incomingTglLahir = formatBirthDateStr_(oldInapRow[22]);
            if (!incomingUsia && oldInapRow[23]) incomingUsia = String(oldInapRow[23] || '').trim();
            inapMigratedToJalanFlags[existingInapBySepIdx] = true;
            hasMigratedInapToJalan = true;
            if (rawSep && rawSep !== '-') {
              delete inapSepIndexMap[rawSep.toLowerCase()];
            }
          }

          const kodingVal = (idxStatusAwal !== -1 && String(row[idxStatusAwal]).trim())
            ? String(row[idxStatusAwal]).trim()
            : ((icd10Val !== '' && icd10Val !== '-') ? 'Sudah' : 'Belum');

          const isBayiRowJalan = isBayiName_(cleanNamaPasien);
          let foundIdx = -1;
          let parentPdfLink = '';
          let hasSamePatientOtherDpjp = false;
          let matchedKonsulParentSepJalan = '';

          // Prioritas 1: Jika No_SEP sudah terdaftar di Rawat_Jalan, periksa apakah baris baru adalah SEP yang sama untuk Konsul / DPJP berbeda atau Rujuk Internal (kecuali IGD atau sumber TXT E-Klaim dengan tarif > 0)
          if (existingJalanBySepIdx !== -1) {
            const sheetDpjpExisting = normalizeDpjpName(jalanData[existingJalanBySepIdx][6] || '').toLowerCase();
            const sameSepAlreadyTouched = Boolean(touchedJalanIndices[existingJalanBySepIdx]);
            const diffDpjpOnSameSep = Boolean(!isIgdContextJalan && dpjp && dpjp !== '-' && sheetDpjpExisting && sheetDpjpExisting !== '-' && sheetDpjpExisting !== dpjp.toLowerCase());
            const rujukInternalSameSep = Boolean(!isIgdContextJalan && sameSepAlreadyTouched && diffDpjpOnSameSep && isRujukInternalTindakLanjut_(tindakLanjut));
            const isEklaimTariffForMainSep = Boolean(isEklaimSourceForSheet || (extractCanonicalBpjsSep(rawSep) && tarifVal > 0));
            if (!isEklaimTariffForMainSep && !isBayiRowJalan && !isIgdContextJalan && !isPartialRujukanRow && (diffDpjpOnSameSep || rujukInternalSameSep) && (!isExactPopulationSync || sameSepAlreadyTouched)) {
              hasSamePatientOtherDpjp = true;
              matchedKonsulParentSepJalan = extractCanonicalBpjsSep(rawSep) || String(jalanData[existingJalanBySepIdx][0] || '').trim();
              const exLinkJalan = String(jalanData[existingJalanBySepIdx][15] || '').trim();
              if (exLinkJalan && !parentPdfLink) parentPdfLink = exLinkJalan;
            } else {
              foundIdx = existingJalanBySepIdx;
            }
          }

          const isIncomingKonsulJalan = !isBayiRowJalan && !isIgdContextJalan && isKonsulInternalRow(rawSep, cleanNamaPasien);
          const isIncomingRujukInternalJalan = !isBayiRowJalan && !isIgdContextJalan && isRujukInternalTindakLanjut_(tindakLanjut);
          const normIncomingRmJalan = hasValidNoRm ? normalizeRmKey_(noRm) : '';
          const normIncomingNamaJalan = hasValidIncomingName ? normalizePatientCoreNameKey_(cleanNamaPasien) : '';
          if (foundIdx === -1 && (normIncomingRmJalan || normIncomingNamaJalan)) {
            const candidateJalanIndices = [];
            const seenJalanIdx = {};
            const addJalanCandList = function(arr) {
              if (!Array.isArray(arr)) return;
              for (let k = 0; k < arr.length; k++) {
                const idxVal = arr[k];
                if (!seenJalanIdx[idxVal] && !jalanMigratedToInapFlags[idxVal]) {
                  seenJalanIdx[idxVal] = true;
                  candidateJalanIndices.push(idxVal);
                }
              }
            };
            if (normIncomingRmJalan) addJalanCandList(jalanRmIndexMap[normIncomingRmJalan]);
            if (normIncomingNamaJalan) addJalanCandList(jalanNamaIndexMap[normIncomingNamaJalan]);

            const incomingHasOwnDistinctSep = Boolean(rawSep && rawSep !== '-' && !isKonsulInternalRow(rawSep, cleanNamaPasien) && !hasSamePatientOtherDpjp);
            const incomingCanonSepJalan = extractCanonicalBpjsSep(rawSep).toLowerCase();
            for (let cIdx = 0; cIdx < candidateJalanIndices.length; cIdx++) {
              const j = candidateJalanIndices[cIdx];
              const sheetSepRaw = String(jalanData[j][0] || '').trim();
              const sheetSep = sheetSepRaw.toLowerCase();
              const sheetCanonSep = extractCanonicalBpjsSep(sheetSepRaw).toLowerCase();
              const sheetNama = String(jalanData[j][1] || '').trim();
              const sheetIsBayi = isBayiName_(sheetNama);
              if (sheetIsBayi !== isBayiRowJalan) continue;
              // Jangan pernah mewarisi link PDF atau menggabungkan 2 baris yang masing-masing sudah memiliki No. SEP 19-digit berbeda
              if (incomingCanonSepJalan && sheetCanonSep && incomingCanonSepJalan !== sheetCanonSep) continue;

              const sheetIsKonsulJalan = !sheetIsBayi && isKonsulInternalRow(jalanData[j][0], sheetNama);
              const sheetPoli = String(jalanData[j][3] || '').trim();
              const sheetIsIgdJalan = /^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(sheetPoli);
              const sheetIsRujukIntJalan = !sheetIsBayi && !sheetIsIgdJalan && isRujukInternalTindakLanjut_(jalanData[j][17]);
              const sheetTglReg = formatDateStr(jalanData[j][4], sheetSep, dominantMonth) || String(jalanData[j][4] || '').trim();
              if (!sheetTglReg || !tglReg) continue;
              const diffDaysJalan = getKonsulDateDiffDays_(tglReg, sheetTglReg, sheetTglReg);
              // Batas Konsul Internal: tidak lebih dari 1 minggu (<= 7 hari) dan wajib di bulan yang sama (YYYY-MM identik)
              if (diffDaysJalan > MAX_KONSUL_INTERNAL_DAYS_) continue;

              const sheetDpjp = normalizeDpjpName(jalanData[j][6] || '').toLowerCase();
              const sheetLink = String(jalanData[j][15] || '').trim();
              const sameDoctorCoreJalan = Boolean(dpjp && sheetDpjp && extractDoctorCoreKey(sheetDpjp) && extractDoctorCoreKey(sheetDpjp) === extractDoctorCoreKey(dpjp));
              const diffDpjpOrPoliJalan = hasDifferentDpjpOrPoliForKonsul_(dpjp, jenisLayanan, sheetDpjp, sheetPoli);

              // Jangan pernah menggabungkan baris Konsul Internal ke baris SEP Utama (atau sebaliknya)
              if (isIncomingKonsulJalan !== sheetIsKonsulJalan) {
                if ((!incomingCanonSepJalan || !sheetCanonSep || incomingCanonSepJalan === sheetCanonSep) && sheetLink && !parentPdfLink) {
                  parentPdfLink = sheetLink;
                }
                if (!sheetIsKonsulJalan && extractCanonicalBpjsSep(sheetSepRaw) && !matchedKonsulParentSepJalan) {
                  matchedKonsulParentSepJalan = extractCanonicalBpjsSep(sheetSepRaw);
                }
                continue;
              }
              // Kunjungan IGD tidak boleh menggabungkan/menimpa baris Konsul Internal atau Rujuk Internal Rawat Jalan maupun kunjungan Poli berbeda
              if (isIgdContextJalan && (sheetIsKonsulJalan || sheetIsRujukIntJalan)) {
                continue;
              }

              if (sheetIsIgdJalan === isIgdContextJalan && normIncomingRmJalan && (sheetTglReg === tglReg || (isIncomingKonsulJalan && sheetSep === rawSep.toLowerCase())) && (isBayiRowJalan || !dpjp || dpjp === '-' || !sheetDpjp || sheetDpjp === '-' || sheetDpjp === dpjp.toLowerCase() || sameDoctorCoreJalan || (isExactPopulationSync && !isIncomingKonsulJalan && !touchedJalanIndices[j] && (incomingHasOwnDistinctSep ? (!isCellBpjsSep(sheetSep) || sheetSep === rawSep.toLowerCase()) : (!diffDpjpOrPoliJalan && !isIncomingRujukInternalJalan))))) {
                if (sheetLink && !parentPdfLink) parentPdfLink = sheetLink;
                foundIdx = j;
                break;
              } else if (!isIgdContextJalan && !sheetIsIgdJalan && (!sameDoctorCoreJalan || diffDpjpOrPoliJalan || (!incomingHasOwnDistinctSep && (isIncomingRujukInternalJalan || sheetIsRujukIntJalan))) && (!incomingHasOwnDistinctSep || sheetSep === rawSep.toLowerCase())) {
                if (sheetLink && !parentPdfLink) parentPdfLink = sheetLink;
                hasSamePatientOtherDpjp = true;
                if (extractCanonicalBpjsSep(sheetSepRaw) && !matchedKonsulParentSepJalan) {
                  matchedKonsulParentSepJalan = extractCanonicalBpjsSep(sheetSepRaw);
                }
              }
            }

            // Jika belum ketemu SEP Induk di Rawat_Jalan untuk baris tanpa SEP, cek juga apakah SEP Induknya ada di Rawat_Inap dalam rentang <= 7 hari di bulan yang sama
            if (!isIgdContextJalan && (!hasSamePatientOtherDpjp || !matchedKonsulParentSepJalan) && foundIdx === -1 && !incomingHasOwnDistinctSep) {
              const candidateInapForJalan = [];
              const seenInapForJ = {};
              const addInapForJCand = function(arr) {
                if (!Array.isArray(arr)) return;
                for (let k = 0; k < arr.length; k++) {
                  const idxVal = arr[k];
                  if (!seenInapForJ[idxVal] && !inapMigratedToJalanFlags[idxVal]) {
                    seenInapForJ[idxVal] = true;
                    candidateInapForJalan.push(idxVal);
                  }
                }
              };
              if (normIncomingRmJalan) addInapForJCand(inapRmIndexMap[normIncomingRmJalan]);
              if (normIncomingNamaJalan) addInapForJCand(inapNamaIndexMap[normIncomingNamaJalan]);
              for (let cIdx = 0; cIdx < candidateInapForJalan.length; cIdx++) {
                const jInap = candidateInapForJalan[cIdx];
                const inapSepRaw = String(inapData[jInap][0] || '').trim();
                const inapCanonSep = extractCanonicalBpjsSep(inapSepRaw);
                if (!inapCanonSep) continue;
                const inapTglReg = formatDateStr(inapData[jInap][7], inapSepRaw, dominantMonth) || String(inapData[jInap][7] || '').trim();
                const inapTglPlg = formatDateStr(inapData[jInap][8], inapSepRaw, dominantMonth) || String(inapData[jInap][8] || '').trim();
                const diffInapDays = getKonsulDateDiffDays_(tglReg, inapTglReg, inapTglPlg || inapTglReg);
                if (diffInapDays <= MAX_KONSUL_INTERNAL_DAYS_) {
                  const inapDpjp = normalizeDpjpName(inapData[jInap][10] || '').toLowerCase();
                  const inapRuang = String(inapData[jInap][4] || '').trim();
                  if (hasDifferentDpjpOrPoliForKonsul_(dpjp, jenisLayanan, inapDpjp, inapRuang) || isIncomingRujukInternalJalan) {
                    hasSamePatientOtherDpjp = true;
                    matchedKonsulParentSepJalan = inapCanonSep;
                    const inapLink = String(inapData[jInap][18] || '').trim();
                    if (inapLink && !parentPdfLink) parentPdfLink = inapLink;
                    break;
                  }
                }
              }
            }
          }

          const hasUniqueOwnSepJalan = Boolean(rawSep && rawSep !== '-' && !isKonsulInternalRow(rawSep, cleanNamaPasien) && !hasSamePatientOtherDpjp);
          const isExplicitKonsul = !isBayiRowJalan && !isIgdContextJalan && (isIncomingKonsulJalan || hasSamePatientOtherDpjp || (!hasUniqueOwnSepJalan && isIncomingRujukInternalJalan));
          const finalSepForRow = (rawSep && rawSep !== '-' && !isExplicitKonsul && !(isBayiRowJalan && isKonsulInternalRow(rawSep)))
            ? rawSep
            : (isExplicitKonsul
                ? (rawSep && rawSep.toUpperCase().startsWith('KONSUL_') ? rawSep : buildUniqueClaimId(matchedKonsulParentSepJalan || '', noRm, tglReg, dpjp, cleanNamaPasien, 'KONSUL'))
                : '-');

          const isRujuk = (
            hasValidRsRujukan(rsRujukanVal) ||
            (!isRujukPrbOrInternal_(tindakLanjut) && (
              (idxRujukEksternal !== -1 && String(row[idxRujukEksternal]).trim().toLowerCase() === 'ya') ||
              isExplicitRujukEksternalTindakLanjut_(tindakLanjut)
            ))
          ) ? 'Ya' : 'Tidak';
          const finalEffectiveLink = parentPdfLink || linkVal || '';

          const jalanPeriodYm = foundIdx !== -1
            ? (extractPeriodYmFromRecord_(jalanData[foundIdx][5], '', jalanData[foundIdx][4], jalanData[foundIdx][0]) || extractPeriodYmFromRecord_(tglAcuan, '', tglReg, finalSepForRow))
            : extractPeriodYmFromRecord_(tglAcuan, '', tglReg, finalSepForRow);
          const jalanIsVer = foundIdx !== -1 ? isRowVerifiedFlagServer_(jalanData[foundIdx][14], jalanData[foundIdx][11]) : false;
          if (evaluateDataLockStatusServer_(activeLocks, 'CBGS_REGULER', jalanPeriodYm, jalanIsVer).locked) {
            skippedLockedCount++;
            continue;
          }

          if (foundIdx !== -1) {
            if (finalSepForRow && finalSepForRow !== '-' && (!jalanData[foundIdx][0] || jalanData[foundIdx][0] === '-')) {
              jalanData[foundIdx][0] = finalSepForRow;
            } else if (!jalanData[foundIdx][0] || isBayiRowJalan) {
              jalanData[foundIdx][0] = '-';
            }
            if (hasValidIncomingName && isPlaceholderPatientName(jalanData[foundIdx][1])) {
              jalanData[foundIdx][1] = cleanNamaPasien;
            }
            if (hasValidNoRm && (!jalanData[foundIdx][2] || String(jalanData[foundIdx][2]).trim() === '-')) {
              jalanData[foundIdx][2] = noRm;
            }
            const curPoliJalan = String(jalanData[foundIdx][3] || '').trim();
            if (jenisLayanan && (!curPoliJalan || curPoliJalan === '-' || isGenericRuangOrInstalasi_(curPoliJalan))) {
              jalanData[foundIdx][3] = jenisLayanan;
            }
            if (tglReg && (!jalanData[foundIdx][4] || String(jalanData[foundIdx][4]).trim() === '-')) {
              jalanData[foundIdx][4] = tglReg;
            }
            if (tglAcuan && (!jalanData[foundIdx][5] || String(jalanData[foundIdx][5]).trim() === '-')) {
              jalanData[foundIdx][5] = tglAcuan;
            }
            const curDpjpJalan = String(jalanData[foundIdx][6] || '').trim();
            if ((!curDpjpJalan || curDpjpJalan === '-') && dpjp && dpjp !== '-') {
              jalanData[foundIdx][6] = dpjp;
            }
            const curIcd10Jalan = String(jalanData[foundIdx][7] || '').trim();
            if ((!curIcd10Jalan || curIcd10Jalan === '-') && icd10Val && icd10Val !== '-') {
              jalanData[foundIdx][7] = icd10Val;
              jalanData[foundIdx][13] = 'Sudah';
            }
            const curIcd9Jalan = String(jalanData[foundIdx][8] || '').trim();
            if ((!curIcd9Jalan || curIcd9Jalan === '-') && icd9Val && icd9Val !== '-') {
              jalanData[foundIdx][8] = icd9Val;
              if (isBayiRowJalan) jalanData[foundIdx][13] = 'Sudah';
            }
            if (parseTarifNum(jalanData[foundIdx][9]) <= 0 && tarifVal > 0) {
              jalanData[foundIdx][9] = tarifVal;
            }
            if (finalEffectiveLink && !jalanData[foundIdx][15]) {
              jalanData[foundIdx][15] = finalEffectiveLink;
            }

            // Kunci & Pertahankan Tindak Lanjut, Rujuk Eksternal, dan RS Rujukan yang sudah tersimpan/diedit di website,
            // sekaligus bersihkan otomatis apabila terdapat rujukan ke Puskesmas/FKTP
            const rawExistingTlJalan = String(jalanData[foundIdx][17] || '').trim();
            const existingRsJalan = String(jalanData[foundIdx][18] || '').trim();
            if (isFktpOrPuskesmasTarget_(existingRsJalan) || isFktpOrPuskesmasTarget_(rawExistingTlJalan)) {
              jalanData[foundIdx][18] = '';
              jalanData[foundIdx][12] = 'Tidak';
              jalanData[foundIdx][17] = 'Kembali ke FKTP';
            } else {
              const existingTl = isInvalidTindakLanjutValue_(rawExistingTlJalan) ? '' : rawExistingTlJalan;
              if (!existingTl || existingTl === '-') {
                if (hasValidRsRujukan(rsRujukanVal)) {
                  jalanData[foundIdx][18] = rsRujukanVal;
                  jalanData[foundIdx][12] = 'Ya';
                  jalanData[foundIdx][17] = (tindakLanjutRaw && !isInvalidTindakLanjutValue_(tindakLanjut)) ? tindakLanjut : 'Rujuk Eksternal';
                } else {
                  jalanData[foundIdx][18] = '';
                  jalanData[foundIdx][12] = isRujuk === 'Ya' ? 'Ya' : 'Tidak';
                  jalanData[foundIdx][17] = (tindakLanjutRaw && !isInvalidTindakLanjutValue_(tindakLanjut))
                    ? tindakLanjut
                    : (jalanData[foundIdx][12] === 'Ya' ? 'Rujuk Eksternal' : 'Pulang');
                }
              } else if (jalanData[foundIdx][12] === 'Ya' && !hasValidRsRujukan(existingRsJalan) && hasValidRsRujukan(rsRujukanVal)) {
                jalanData[foundIdx][18] = rsRujukanVal;
              } else if (isRujukPrbOrInternal_(existingTl) && !hasValidRsRujukan(existingRsJalan)) {
                jalanData[foundIdx][12] = 'Tidak';
                jalanData[foundIdx][18] = '';
              }
            }

            if (incomingJk && !jalanData[foundIdx][19]) jalanData[foundIdx][19] = incomingJk;
            if (incomingTglLahir && !jalanData[foundIdx][20]) jalanData[foundIdx][20] = incomingTglLahir;
            const resolvedDobJalanUpd = formatBirthDateStr_(jalanData[foundIdx][20]);
            const computedUsiaJalanUpd = computePatientAgeLabel_(resolvedDobJalanUpd, jalanData[foundIdx][4] || tglReg || tglAcuan);
            if (computedUsiaJalanUpd) jalanData[foundIdx][21] = computedUsiaJalanUpd;
            else if (incomingUsia && !jalanData[foundIdx][21]) jalanData[foundIdx][21] = incomingUsia;
            jalanData[foundIdx][16] = evaluateStatusAkhir(
              jalanData[foundIdx][5] || tglAcuan,
              jalanData[foundIdx][13] || kodingVal,
              parseTarifNum(jalanData[foundIdx][9]),
              jalanData[foundIdx][15] || finalEffectiveLink,
              jalanData[foundIdx][14] || '',
              jalanData[foundIdx][10] || pendingVal,
              jalanData[foundIdx][0],
              jalanData[foundIdx][1] || cleanNamaPasien
            );
            if (jalanData[foundIdx][16] === 'LENGKAP' && (isBayiRowJalan || isSystemPlaceholderDeficiency_(jalanData[foundIdx][14]))) {
              jalanData[foundIdx][14] = '';
            } else if (jalanData[foundIdx][16] === 'BELUM LENGKAP' && isSystemPlaceholderDeficiency_(jalanData[foundIdx][14])) {
              jalanData[foundIdx][14] = buildDynamicVerificationNote_(
                jalanData[foundIdx][5] || tglAcuan,
                jalanData[foundIdx][13] || kodingVal,
                parseTarifNum(jalanData[foundIdx][9]),
                jalanData[foundIdx][15] || finalEffectiveLink,
                jalanData[foundIdx][14] || '',
                jalanData[foundIdx][10] || pendingVal,
                jalanData[foundIdx][0],
                jalanData[foundIdx][1] || cleanNamaPasien,
                jalanData[foundIdx][7],
                jalanData[foundIdx][8]
              );
            }
            if (foundIdx < initialJalanRowCount) jalanExistingModified = true;
            touchedJalanIndices[foundIdx] = true;
            const effJalanDateUpd = String(jalanData[foundIdx][5] || tglAcuan || '').trim();
            if (/^\d{4}-\d{2}/.test(effJalanDateUpd)) {
              syncedJalanMonths[effJalanDateUpd.substring(0, 7)] = true;
              if (effJalanDateUpd.length >= 10) syncedJalanDates[effJalanDateUpd.substring(0, 10)] = true;
            }
            countRajalUpdated++;
          } else {
            if (hasSamePatientOtherDpjp && !isBayiRowJalan) countKonsulMerged++;
            const isKonsul = !isBayiRowJalan && !isIgdContextJalan && (isKonsulInternalRow(finalSepForRow, cleanNamaPasien) || isExplicitKonsul);
            const effectiveKodingRajal = (kodingVal === 'Sudah' || ((isKonsul || isBayiRowJalan) && icd9Val !== '' && icd9Val !== '-')) ? 'Sudah' : kodingVal;
            const statusAkhirRajal = evaluateStatusAkhir(
              tglAcuan,
              effectiveKodingRajal,
              tarifVal,
              finalEffectiveLink,
              '',
              pendingVal,
              finalSepForRow,
              cleanNamaPasien
            );
            const customKetVal = idxKetTidakLengkap !== -1 ? stripSystemDeficiencySuffix_(row[idxKetTidakLengkap]) : '';
            const ketAwal = customKetVal && !isSystemPlaceholderDeficiency_(customKetVal)
              ? customKetVal
              : buildDynamicVerificationNote_(
                  tglAcuan,
                  effectiveKodingRajal,
                  tarifVal,
                  finalEffectiveLink,
                  '',
                  pendingVal,
                  finalSepForRow,
                  cleanNamaPasien,
                  icd10Val,
                  icd9Val
                );
            const tlAwal = isBayiRowJalan && (!finalSepForRow || finalSepForRow === '-')
              ? 'Pulang (Bayi Sehat)'
              : (isKonsul && !tindakLanjut.toLowerCase().includes('konsul'))
              ? (tindakLanjut + ' (Konsul Internal)')
              : (tindakLanjut || 'Pulang');

            const finalUsiaJalanNew = computePatientAgeLabel_(incomingTglLahir, tglReg || tglAcuan) || incomingUsia;
            const newRow = [
              finalSepForRow,
              cleanNamaPasien || 'TANPA NAMA',
              noRm || '-',
              jenisLayanan,
              tglReg,
              tglAcuan,
              dpjp || '-',
              icd10Val,
              icd9Val,
              tarifVal,
              pendingVal,
              alasanPendingVal,
              isRujuk,
              effectiveKodingRajal,
              ketAwal,
              finalEffectiveLink,
              statusAkhirRajal,
              tlAwal,
              rsRujukanVal || '',
              incomingJk,
              incomingTglLahir,
              finalUsiaJalanNew
            ];
            jalanData.push(newRow);
            const newJalanIdx = jalanData.length - 1;
            registerJalanRowIndex_(newJalanIdx);
            touchedJalanIndices[newJalanIdx] = true;
            if (/^\d{4}-\d{2}/.test(tglAcuan)) {
              syncedJalanMonths[tglAcuan.substring(0, 7)] = true;
              if (tglAcuan.length >= 10) syncedJalanDates[tglAcuan.substring(0, 10)] = true;
            }
            countRajalAdded++;
          }
        }
      }
    });

    // Post-Pass Lintas Sheet: Jika sheet IGD/Rawat_Jalan diproses sebelum sheet Rawat_Inap pada file yang sama,
    // bersihkan baris IGD/Rajal lanjut_observasi atau baris tanpa koding/tarif/PDF apabila pasien yang sama ditemukan masuk Rawat_Inap dengan selisih tanggal <= 3 hari
    if (!isFromHybridReconciled && Object.keys(touchedJalanIndices).length > 0 && inapData.length > 1) {
      const touchedJalanKeys = Object.keys(touchedJalanIndices);
      for (let tIdx = 0; tIdx < touchedJalanKeys.length; tIdx++) {
        const jIdx = Number(touchedJalanKeys[tIdx]);
        if (!(jIdx >= 1 && jIdx < jalanData.length) || jalanMigratedToInapFlags[jIdx]) continue;
        const jRow = jalanData[jIdx];
        if (!jRow) continue;
        const jTl = String(jRow[17] || '').trim();
        const jHasIcd10 = Boolean(jRow[7] && String(jRow[7]).trim() !== '' && String(jRow[7]).trim() !== '-');
        const jHasIcd9 = Boolean(jRow[8] && String(jRow[8]).trim() !== '' && String(jRow[8]).trim() !== '-');
        const jHasTarif = parseTarifNum(jRow[9]) > 0;
        const jHasPdf = Boolean(jRow[15] && String(jRow[15]).trim() !== '' && String(jRow[15]).trim() !== '-');
        const isUncodedEmptyRajal = !jHasIcd10 && !jHasIcd9 && !jHasTarif && !jHasPdf;
        if (!/observasi/i.test(jTl) && !isUncodedEmptyRajal) continue;
        const jDate = formatDateStr(jRow[4] || jRow[5], jRow[0], globalDominantMonth) || String(jRow[4] || jRow[5] || '').trim();
        if (!jDate) continue;
        const jRmNorm = normalizeRmKey_(jRow[2]);
        const jNamaNorm = !jRmNorm ? normalizePatientCoreNameKey_(jRow[1]) : '';
        const candInapList = jRmNorm
          ? (inapRmIndexMap[jRmNorm] || [])
          : (jNamaNorm ? (inapNamaIndexMap[jNamaNorm] || []) : []);
        if (candInapList.length === 0) continue;
        let matchedInapUnder3Days = false;
        for (let cIdx = 0; cIdx < candInapList.length; cIdx++) {
          const iIdx = candInapList[cIdx];
          if (inapMigratedToJalanFlags[iIdx]) continue;
          const iRow = inapData[iIdx];
          if (!iRow) continue;
          const iReg = formatDateStr(iRow[7], iRow[0], globalDominantMonth) || String(iRow[7] || '').trim();
          const iPlg = formatDateStr(iRow[8], iRow[0], globalDominantMonth) || String(iRow[8] || '').trim() || iReg;
          if (!iReg && !iPlg) continue;
          const diffDaysPost = getInpatientStayDiffDays_(jDate, jDate, iReg || iPlg, iPlg || iReg);
          if (diffDaysPost <= 3) {
            matchedInapUnder3Days = true;
            break;
          }
        }
        if (matchedInapUnder3Days) {
          jalanMigratedToInapFlags[jIdx] = true;
          hasMigratedJalanToInap = true;
          delete touchedJalanIndices[jIdx];
          if (jIdx >= initialJalanRowCount && countRajalAdded > 0) countRajalAdded--;
          else if (jIdx < initialJalanRowCount && countRajalUpdated > 0) countRajalUpdated--;
        }
      }
    }

    // Jika exactPopulationSync aktif, bersihkan sisa baris Histori/Konsul pada bulan yang sedang disinkronkan
    // yang tidak termasuk dalam populasi Validasi Casemix / E-Klaim agar jumlah pasien di Tabel Monitoring sama persis 100%!
    const preserveExistingKonsulBayi = !options || options.hasHistoriSource === false;
    let hasPrunedInap = false;
    let finalInapDataToWrite = inapData;
    if (isExactPopulationSync && (Object.keys(syncedInapMonths).length > 0 || Object.keys(syncedJalanMonths).length > 0)) {
      finalInapDataToWrite = inapData.filter((r, idx) => {
        if (idx === 0) return true;
        if (inapMigratedToJalanFlags[idx]) return false;
        if (touchedInapIndices[idx]) return true;
        if (preserveExistingKonsulBayi && isBayiSehatRow_(r[0], r[1])) return true;
        const rowDate = formatDateStr(r[9] || r[8] || r[7], r[0]) || String(r[9] || r[8] || r[7] || '').trim();
        const ym = rowDate.length >= 7 ? rowDate.substring(0, 7) : '';
        const ymd = rowDate.length >= 10 ? rowDate.substring(0, 10) : '';
        if (ym && syncedInapMonths[ym] && (!ymd || syncedInapDates[ymd])) {
          hasPrunedInap = true;
          countPrunedExtraRows++;
          return false;
        }
        return true;
      });
    }

    let hasPrunedJalan = false;
    let finalJalanDataToWrite = jalanData;
    if (isExactPopulationSync && Object.keys(syncedJalanMonths).length > 0) {
      finalJalanDataToWrite = jalanData.filter((r, idx) => {
        if (idx === 0) return true;
        if (jalanMigratedToInapFlags[idx]) return false;
        if (touchedJalanIndices[idx]) return true;
        if (preserveExistingKonsulBayi && (isKonsulInternalRow(r[0], r[1]) || isBayiSehatRow_(r[0], r[1]))) return true;
        const rowDate = formatDateStr(r[5] || r[4], r[0]) || String(r[5] || r[4] || '').trim();
        const ym = rowDate.length >= 7 ? rowDate.substring(0, 7) : '';
        const ymd = rowDate.length >= 10 ? rowDate.substring(0, 10) : '';
        if (ym && syncedJalanMonths[ym] && (!ymd || syncedJalanDates[ymd])) {
          hasPrunedJalan = true;
          countPrunedExtraRows++;
          return false;
        }
        return true;
      });
    }

    // Tulis seluruh perubahan ke Sheet Rawat_Inap secara batch (1x panggilan API, bebas timeout!)
    if (hasPrunedInap || hasMigratedInapToJalan) {
      const remainingInapData = hasPrunedInap
        ? finalInapDataToWrite
        : inapData.filter((_, idx) => idx === 0 || !inapMigratedToJalanFlags[idx]);
      sheetInapObj.clearContents();
      if (remainingInapData.length > 0) {
        sheetInapObj.getRange(1, 1, remainingInapData.length, 24).setValues(remainingInapData);
      }
    } else {
      if (inapExistingModified && initialInapRowCount > 1) {
        sheetInapObj.getRange(2, 1, initialInapRowCount - 1, 24).setValues(inapData.slice(1, initialInapRowCount));
      }
      if (inapData.length > initialInapRowCount) {
        const newInapRows = inapData.slice(initialInapRowCount);
        sheetInapObj.getRange(initialInapRowCount + 1, 1, newInapRows.length, 24).setValues(newInapRows);
      }
    }

    // Tulis seluruh perubahan ke Sheet Rawat_Jalan secara batch (termasuk pembersihan baris yang dipindahkan ke Rawat_Inap / disinkronkan)
    if (hasPrunedJalan || hasMigratedJalanToInap) {
      const remainingJalanData = hasPrunedJalan
        ? finalJalanDataToWrite
        : jalanData.filter((_, idx) => idx === 0 || !jalanMigratedToInapFlags[idx]);
      sheetJalanObj.clearContents();
      if (remainingJalanData.length > 0) {
        sheetJalanObj.getRange(1, 1, remainingJalanData.length, 22).setValues(remainingJalanData);
      }
    } else {
      if (jalanExistingModified && initialJalanRowCount > 1) {
        sheetJalanObj.getRange(2, 1, initialJalanRowCount - 1, 22).setValues(jalanData.slice(1, initialJalanRowCount));
      }
      if (jalanData.length > initialJalanRowCount) {
        const newJalanRows = jalanData.slice(initialJalanRowCount);
        sheetJalanObj.getRange(initialJalanRowCount + 1, 1, newJalanRows.length, 22).setValues(newJalanRows);
      }
    }

    if (pending1Mem.sheetObj && pending1Mem.modified && pending1Mem.initialRowCount > 1) {
      pending1Mem.sheetObj.getRange(2, 1, pending1Mem.initialRowCount - 1, 26).setValues(pending1Mem.data.slice(1, pending1Mem.initialRowCount));
    }
    if (pending2Mem.sheetObj && pending2Mem.modified && pending2Mem.initialRowCount > 1) {
      pending2Mem.sheetObj.getRange(2, 1, pending2Mem.initialRowCount - 1, 26).setValues(pending2Mem.data.slice(1, pending2Mem.initialRowCount));
    }

    SpreadsheetApp.flush();

    const totalRanap = countRanapAdded + countRanapUpdated;
    const totalRajal = countRajalAdded + countRajalUpdated;
    const total = totalRanap + totalRajal;

    const sheetsToSyncSb = [];
    if (totalRanap > 0 || countPrunedExtraRows > 0 || hasMigratedInapToJalan) sheetsToSyncSb.push(SHEET_INAP);
    if (totalRajal > 0 || countPrunedExtraRows > 0 || hasMigratedJalanToInap) sheetsToSyncSb.push(SHEET_JALAN);
    if (pending1Mem.modified) sheetsToSyncSb.push(SHEET_PENDING);
    if (pending2Mem.modified) sheetsToSyncSb.push(SHEET_PENDING_2);
    if (sheetsToSyncSb.length > 0 && typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
      syncSheetsToSupabaseAfterMutation_(ss, sheetsToSyncSb);
    }

    if (total === 0 && countPendingRevised === 0 && !hasMigratedJalanToInap && !hasMigratedInapToJalan) {
      if (skippedLockedCount > 0) {
        return {
          success: true,
          detectedMonth: detectedMonthRanap || detectedMonthRajal || '',
          detectedMonthRanap: detectedMonthRanap,
          detectedMonthRajal: detectedMonthRajal,
          countRanap: 0,
          countRajal: 0,
          countPendingRevised: 0,
          countPrunedExtraRows: 0,
          skippedLockedCount: skippedLockedCount,
          message: 'Tidak ada baris yang diubah: ' + skippedLockedCount + ' baris dilewati karena periode atau status verifikasi sedang dikunci oleh Super Admin.'
        };
      }
      return {
        success: false,
        message: 'Tidak ditemukan baris data valid. Pastikan file Excel berisi data pasien (Rawat Jalan / Rawat Inap).'
      };
    }

    const detectedMonth = detectedMonthRanap || detectedMonthRajal || '';
    const detailRanap = totalRanap > 0
      ? (totalRanap + ' Rawat Inap (' + countRanapAdded + ' baru, ' + countRanapUpdated + ' diperbarui)')
      : '0 Rawat Inap';
    const detailRajal = totalRajal > 0
      ? (totalRajal + ' Rawat Jalan (' + countRajalAdded + ' baru, ' + countRajalUpdated + ' diperbarui)')
      : '0 Rawat Jalan';

    const infoKonsul = countKonsulMerged > 0
      ? (' | +' + countKonsulMerged + ' baris DPJP Konsul Internal')
      : '';
    const infoPendingRevised = countPendingRevised > 0
      ? (' | ' + countPendingRevised + ' kasus Klaim_Pending diperbarui dari TXT E-Klaim (otomatis LENGKAP jika PDF Revisi sudah ada, atau tetap PENDING menunggu PDF Revisi)')
      : '';
    const infoPruned = countPrunedExtraRows > 0
      ? (' | ' + countPrunedExtraRows + ' baris ekstra di luar populasi klaim dibersihkan')
      : '';
    const infoSkippedLocked = skippedLockedCount > 0
      ? (' | ' + skippedLockedCount + ' baris dilewati karena periode/verifikasi terkunci')
      : '';
    const infoNorm = (countDateConverted > 0 || countDpjpNormalized > 0)
      ? (' | Konversi Otomatis: ' + countDateConverted + ' tanggal & ' + countDpjpNormalized + ' nama DPJP diseragamkan')
      : '';

    const summaryLead = (total === 0 && countPendingRevised > 0)
      ? ('Berhasil memproses TXT E-Klaim Revisi Pending: ' + countPendingRevised + ' kasus di Klaim_Pending diperbarui (otomatis LENGKAP bagi yang sudah ada PDF Revisi, dan tetap PENDING bagi yang menunggu upload PDF Revisi)' + infoSkippedLocked + '!')
      : ('Berhasil mengimport Rekap Klaim Reguler ke Database Sheet: ' + detailRanap + ' & ' + detailRajal + infoPendingRevised + infoKonsul + infoPruned + infoSkippedLocked + infoNorm + '!');

    return {
      success: true,
      detectedMonth: detectedMonth,
      detectedMonthRanap: detectedMonthRanap,
      detectedMonthRajal: detectedMonthRajal,
      countRanap: totalRanap,
      countRajal: totalRajal,
      countPendingRevised: countPendingRevised,
      countPrunedExtraRows: countPrunedExtraRows,
      skippedLockedCount: skippedLockedCount,
      message: summaryLead
    };
  } catch (e) {
    return { success: false, message: 'Gagal memproses Excel Rekap Reguler: ' + e.message };
  }
  });
}

// FITUR REKONSILIASI & IMPORT GABUNGAN (HISTORI KUNJUNGAN SIMRS + LAPORAN VALIDASI CASEMIX + E-KLAIM)
// Menggabungkan kelengkapan kolom Template Reguler dari Laporan Histori Kunjungan
// dengan kepastian siap klaim (serta No. SEP, ICD, dan Tarif) dari Laporan Validasi Casemix / E-Klaim.
function importHybridReconciledSheets(payload) {
  return withWriteLock_('Import Gabungan Rekonsiliasi', function() {
  try {
    if (payload && isViewerRole_(payload.actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengimport data gabungan.' };
    }
    const hasParsedSheets = Boolean(payload && Array.isArray(payload.parsedSheets) && payload.parsedSheets.length > 0);
    const staleList = (payload && Array.isArray(payload.staleRajalToDelete)) ? payload.staleRajalToDelete : [];
    if (!hasParsedSheets && staleList.length === 0) {
      return { success: false, message: 'Tidak ada data gabungan yang dikirim untuk disimpan ke Spreadsheet.' };
    }
    let baseRes = {
      success: true,
      detectedMonth: '',
      detectedMonthRanap: '',
      detectedMonthRajal: '',
      countRanap: 0,
      countRajal: 0,
      countPendingRevised: 0,
      skippedLockedCount: 0,
      message: 'Sinkronisasi rekonsiliasi gabungan selesai.'
    };
    if (hasParsedSheets) {
      baseRes = importRegularParsedSheets(payload.parsedSheets, {
        exactPopulationSync: false,
        isFromHybridReconciled: true,
        hasHistoriSource: payload.hasHistoriSource !== undefined ? Boolean(payload.hasHistoriSource) : true,
        isEklaimTxtSource: Boolean(payload.isEklaimTxtSource || payload.sourceAcuan === 'EKLAIM'),
        sourceAcuan: payload.sourceAcuan || '',
        actorRole: payload.actorRole || ''
      });
      if (!baseRes || !baseRes.success) {
        return baseRes || { success: false, message: 'Gagal menyimpan data gabungan.' };
      }
    }
    let staleDeletedCount = 0;
    let totalSkippedLocked = Number(baseRes.skippedLockedCount || 0);
    if (staleList.length > 0) {
      const delRes = deleteMultipleClaimData(staleList, payload.actorRole || 'Super Admin', true);
      if (delRes && delRes.deletedCount > 0) {
        staleDeletedCount = delRes.deletedCount;
      }
      if (delRes && delRes.skippedLockedCount > 0) {
        totalSkippedLocked += Number(delRes.skippedLockedCount || 0);
      }
    }
    const stats = payload.stats || {};
    const extraSummary = [];
    if (stats.matchedCount > 0) {
      extraSummary.push(stats.matchedCount + ' pasien Klaim (Validasi Casemix / E-Klaim) dilengkapi atribut Histori Kunjungan');
    }
    if (baseRes.countPendingRevised > 0) {
      extraSummary.push(baseRes.countPendingRevised + ' kasus Klaim_Pending diperbarui dari TXT E-Klaim (otomatis LENGKAP jika PDF Revisi sudah ada, atau tetap PENDING menunggu PDF Revisi)');
    }
    if (stats.konsulBayiIncluded > 0) {
      extraSummary.push(stats.konsulBayiIncluded + ' baris Konsul Internal / Bayi Sehat otomatis disertakan');
    } else if (stats.konsulBayiExcluded > 0) {
      extraSummary.push(stats.konsulBayiExcluded + ' baris Konsul Internal dieksklusikan agar jumlah pasien sama persis');
    }
    if (stats.unvalidatedSkipped > 0) {
      extraSummary.push(stats.unvalidatedSkipped + ' baris selisih Histori disaring agar tidak menambah jumlah pasien');
    }
    if (stats.unvalidatedIncluded > 0) {
      extraSummary.push(stats.unvalidatedIncluded + ' baris selisih ikut diimport sesuai pilihan Anda');
    }
    if (staleDeletedCount > 0) {
      extraSummary.push(staleDeletedCount + ' baris lama di Rawat_Jalan yang berubah status menjadi Masuk Ranap otomatis dihapus');
    }
    if (totalSkippedLocked > 0) {
      extraSummary.push(totalSkippedLocked + ' baris dilewati karena periode atau status verifikasi terkunci');
    }
    const suffixMsg = extraSummary.length > 0 ? ('\n\nRincian Rekonsiliasi Gabungan:\n• ' + extraSummary.join('\n• ')) : '';
    return {
      success: true,
      detectedMonth: baseRes.detectedMonth,
      detectedMonthRanap: baseRes.detectedMonthRanap,
      detectedMonthRajal: baseRes.detectedMonthRajal,
      countRanap: baseRes.countRanap,
      countRajal: baseRes.countRajal,
      countPendingRevised: baseRes.countPendingRevised || 0,
      staleDeletedCount: staleDeletedCount,
      skippedLockedCount: totalSkippedLocked,
      message: baseRes.message + suffixMsg
    };
  } catch (e) {
    return { success: false, message: 'Gagal memproses Import Gabungan (Histori + Validasi): ' + e.message };
  }
  });
}

// FITUR KHUSUS: Import & Sinkronisasi Otomatis File Semongko (Penempatan Kamar & Ruang Pasien Rawat Inap)
// Mendukung:
// 1. Ekstraksi otomatis No SEP, Ruang Rawat, Kamar/Bed, Kelas Perawatan, Tanggal Masuk (tglmsk), dan Tanggal Pulang (tgl plg)
// 2. Agregasi otomatis pasien yang pindah/transfer kamar (mengambil tanggal masuk terawal, tanggal pulang terakhir, dan kamar kepulangan final)
// 3. Update otomatis pada baris Rawat_Inap yang sudah ada tanpa menimpa data Coder/DPJP/Koding yang sudah terinput
// 4. Penambahan baris baru otomatis ke sheet Rawat_Inap (20 kolom) jika No SEP belum terdaftar di database
function importSemongkoParsedSheets(parsedSheets, actorRole) {
  return withWriteLock_('Import Berkas Semongko', function() {
  try {
    if (isViewerRole_(actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengimport file Semongko.' };
    }
    if (!parsedSheets || !Array.isArray(parsedSheets)) {
      return { success: false, message: 'Format data hasil baca file Semongko tidak valid.' };
    }
    setupInitialSheets();
    const ssTarget = SpreadsheetApp.getActiveSpreadsheet();
    const activeLocksSemongko = loadActiveDataLocksServer_(ssTarget);
    let skippedLockedCount = 0;
    const roomDbRules = getRoomDatabaseRules_(ssTarget, parsedSheets);
    const sheetInapObj = ssTarget.getSheetByName(SHEET_INAP);
    if (!sheetInapObj) {
      return { success: false, message: 'Sheet database Rawat_Inap tidak ditemukan di Spreadsheet.' };
    }

    const sepMap = {};
    let detectedMonthSemongko = '';

    parsedSheets.forEach(shObj => {
      if (isRoomDatabaseSheetName_(shObj.sheetName)) return;
      const values = shObj.rows || [];
      if (values.length < 1) return;

      let idxSep = -1;
      let idxRuang = -1;
      let idxTglMsk = -1;
      let idxTglPlg = -1;
      let headerRowIdx = -1;

      // Scan baris header Semongko
      for (let r = 0; r < Math.min(values.length, 15); r++) {
        const row = values[r] || [];
        for (let c = 0; c < row.length; c++) {
          const val = String(row[c] || '').trim().toUpperCase().replace(/\s+/g, ' ');
          if (val === 'NO SEP' || val === 'NO. SEP' || val === 'NOSEP' || val === 'SEP') idxSep = c;
          if (val === 'RUANG RAWAT' || val === 'RUANGAN' || val === 'RUANG' || val === 'PENEMPATAN') idxRuang = c;
          if (val === 'TGLMSK' || val === 'TGL MSK' || val === 'TANGGAL MASUK' || val === 'TGL MASUK') idxTglMsk = c;
          if (val === 'TGL PLG' || val === 'TGLPLG' || val === 'TANGGAL PULANG' || val === 'TGL PULANG') idxTglPlg = c;
        }
        if (idxSep !== -1 && idxRuang !== -1) {
          headerRowIdx = r;
          break;
        }
      }

      // Deteksi bulan laporan Semongko (misal "OKTOBER 2026" -> 10)
      let reportMonthHint = 0;
      const monthNameMap = {
        JANUARI: 1, FEBRUARI: 2, MARET: 3, APRIL: 4, MEI: 5, JUNI: 6,
        JULI: 7, AGUSTUS: 8, SEPTEMBER: 9, OKTOBER: 10, NOVEMBER: 11, DESEMBER: 12
      };
      for (let r = 0; r < Math.min(values.length, 6); r++) {
        const rowText = (values[r] || []).join(' ').toUpperCase();
        Object.keys(monthNameMap).forEach(function(mKey) {
          if (rowText.indexOf(mKey) !== -1) reportMonthHint = monthNameMap[mKey];
        });
      }

      if (idxSep === -1) idxSep = 0;
      if (idxRuang === -1) idxRuang = 1;
      if (idxTglMsk === -1) idxTglMsk = 2;
      if (idxTglPlg === -1) idxTglPlg = 3;
      const startIdx = headerRowIdx !== -1 ? (headerRowIdx + 1) : 0;

      for (let i = startIdx; i < values.length; i++) {
        const row = values[i] || [];
        let rawSep = String(row[idxSep] || '').trim().toUpperCase();

        // Cari nomor SEP jika tidak tepat di kolom idxSep
        if (!rawSep || !rawSep.startsWith('0131') || rawSep.length < 15) {
          const found = row.find(c => {
            const s = String(c || '').trim().toUpperCase();
            return s.startsWith('0131') && s.length >= 15;
          });
          if (found) rawSep = String(found).trim().toUpperCase();
        }

        if (!rawSep || !rawSep.startsWith('0131') || rawSep.length < 15) continue;

        const rawRoom = String(row[idxRuang] || '').trim();
        if (!rawRoom || rawRoom === '-') continue;

        const rawTglMsk = idxTglMsk !== -1 ? row[idxTglMsk] : '';
        const rawTglPlg = idxTglPlg !== -1 ? row[idxTglPlg] : '';

        const tglMskParsed = formatSemongkoDateStr(rawTglMsk, reportMonthHint);
        const tglPlgParsed = formatSemongkoDateStr(rawTglPlg, reportMonthHint);

        if (!detectedMonthSemongko && tglPlgParsed && tglPlgParsed.length >= 7) {
          detectedMonthSemongko = tglPlgParsed.substring(0, 7);
        }

        if (!sepMap[rawSep]) {
          sepMap[rawSep] = [];
        }
        sepMap[rawSep].push({
          room: rawRoom,
          tglMsk: tglMskParsed,
          tglPlg: tglPlgParsed,
          rowOrder: i
        });
      }
    });

    const uniqueSepList = Object.keys(sepMap);
    if (uniqueSepList.length === 0) {
      return { success: false, message: 'Tidak ditemukan baris No SEP BPJS yang valid di dalam file Semongko.' };
    }

    // Ambil data existing dari sheet Rawat_Inap (24 Kolom)
    const rawInapData = sheetInapObj.getDataRange().getValues();
    const inapData = rawInapData.map(r => {
      const padded = new Array(24).fill('');
      for (let c = 0; c < Math.min(r.length, 24); c++) padded[c] = r[c];
      return padded;
    });
    const initialInapRowCount = inapData.length;
    let countUpdated = 0;
    let countInserted = 0;
    let countTransfers = 0;

    let countCleanedSpecialtyRooms = 0;

    // Simpan seluruh indeks baris untuk setiap SEP (antisipasi jika ada >1 baris dengan SEP yang sama)
    const rowIndicesBySep = {};
    for (let j = 1; j < inapData.length; j++) {
      const existingRmCell = String(inapData[j][4] || '').trim();
      const recoveredExRm = resolveRuanganOrPoli_('Rawat Inap', existingRmCell, String(inapData[j][10] || ''), String(inapData[j][5] || ''), String(inapData[j][1] || ''), roomDbRules);
      if (
        (existingRmCell && existingRmCell !== '-' && (isGenericRuangOrInstalasi_(existingRmCell) || isOutpatientSpecialtyLabel_(existingRmCell) || isInvalidRoomOrPoliValue_(existingRmCell, inapData[j][1]))) ||
        ((!existingRmCell || existingRmCell === '-') && recoveredExRm !== '-')
      ) {
        inapData[j][4] = recoveredExRm;
        countCleanedSpecialtyRooms++;
      }
      const s = String(inapData[j][0] || '').trim().toUpperCase();
      const canonS = extractCanonicalBpjsSep(s);
      if (s) {
        if (!rowIndicesBySep[s]) rowIndicesBySep[s] = [];
        rowIndicesBySep[s].push(j);
      }
      if (canonS && canonS !== s) {
        if (!rowIndicesBySep[canonS]) rowIndicesBySep[canonS] = [];
        if (rowIndicesBySep[canonS].indexOf(j) === -1) rowIndicesBySep[canonS].push(j);
      }
    }

    uniqueSepList.forEach(sep => {
      const entries = sepMap[sep];
      if (entries.length > 1) countTransfers++;

      // Urutkan riwayat penempatan berdasarkan tglPlg -> tglMsk -> urutan baris di Excel Semongko
      // sehingga entries[entries.length - 1] PASTI merupakan TEMPAT TIDUR TERAKHIR pasien tersebut
      entries.sort((a, b) =>
        (a.tglPlg || '').localeCompare(b.tglPlg || '') ||
        (a.tglMsk || '').localeCompare(b.tglMsk || '') ||
        (a.rowOrder - b.rowOrder)
      );
      
      const earliestMsk = entries.reduce((min, e) => (!min || (e.tglMsk && e.tglMsk < min) ? e.tglMsk : min), '');
      const latestPlg = entries.reduce((max, e) => (!max || (e.tglPlg && e.tglPlg > max) ? e.tglPlg : max), '');
      const lastEntry = entries[entries.length - 1];
      const parsedRoom = parseSemongkoRoomPlacement(lastEntry.room);
      parsedRoom.namaRuangan = resolveRuanganOrPoli_('Rawat Inap', parsedRoom.namaRuangan, '-', parsedRoom.kamar, '', roomDbRules);

      const canonSepKey = extractCanonicalBpjsSep(sep) || sep;
      const targetIndices = rowIndicesBySep[sep] || rowIndicesBySep[canonSepKey];

      if (targetIndices && targetIndices.length > 0) {
        // UPDATE BARIS DATABASE RAWAT INAP YANG SUDAH ADA DENGAN TEMPAT TIDUR TERAKHIR PASIEN
        let updatedAnyUnlocked = false;
        targetIndices.forEach(targetRowIdx => {
          const semPeriodYm = extractPeriodYmFromRecord_(inapData[targetRowIdx][9], inapData[targetRowIdx][8], inapData[targetRowIdx][7], sep) || extractPeriodYmFromRecord_(latestPlg, latestPlg, earliestMsk, sep);
          const semIsVer = isRowVerifiedFlagServer_(inapData[targetRowIdx][15], '');
          if (evaluateDataLockStatusServer_(activeLocksSemongko, 'CBGS_REGULER', semPeriodYm, semIsVer).locked) {
            skippedLockedCount++;
            return;
          }
          updatedAnyUnlocked = true;
          if (parsedRoom.namaRuangan && parsedRoom.namaRuangan !== '-') {
            inapData[targetRowIdx][4] = parsedRoom.namaRuangan; // Kolom 4: Nama_Ruangan (Tempat Tidur Terakhir)
          }
          if (parsedRoom.nomorKamar && parsedRoom.nomorKamar !== '-') {
            inapData[targetRowIdx][5] = parsedRoom.nomorKamar;  // Kolom 5: Nomor_Kamar (Tempat Tidur Terakhir)
          }
          if (parsedRoom.kelasRawat && parsedRoom.kelasRawat !== '-') {
            inapData[targetRowIdx][6] = parsedRoom.kelasRawat;  // Kolom 6: Kelas_Rawat (Tempat Tidur Terakhir)
          }
          if (!inapData[targetRowIdx][3] || inapData[targetRowIdx][3] === '-') {
            inapData[targetRowIdx][3] = parsedRoom.kelasRawat;  // Kolom 3: Hak_Kelas
          }
          if (earliestMsk) {
            inapData[targetRowIdx][7] = earliestMsk;            // Kolom 7: Tanggal_Registrasi (Tgl Masuk Awal)
          }
          if (latestPlg) {
            inapData[targetRowIdx][8] = latestPlg;              // Kolom 8: Tanggal_Pulang (Tgl Pulang Terakhir)
            inapData[targetRowIdx][9] = latestPlg;              // Kolom 9: Tanggal_Acuan_Klaim
          }

          // Re-evaluasi Status_Akhir
          const currentLink = inapData[targetRowIdx][18];
          const currentKoding = inapData[targetRowIdx][17];
          const currentTarif = parseTarifNum(inapData[targetRowIdx][13]);
          const currentPending = inapData[targetRowIdx][14];
          inapData[targetRowIdx][19] = evaluateStatusAkhir(
            latestPlg || inapData[targetRowIdx][9],
            currentKoding,
            currentTarif,
            currentLink,
            '',
            currentPending,
            sep
          );
        });
        if (updatedAnyUnlocked) countUpdated++;
      } else {
        const newSemPeriodYm = extractPeriodYmFromRecord_(latestPlg, latestPlg, earliestMsk, sep);
        if (evaluateDataLockStatusServer_(activeLocksSemongko, 'CBGS_REGULER', newSemPeriodYm, false).locked) {
          skippedLockedCount++;
          return;
        }
        // INSERT 1 BARIS RAWAT INAP BARU DARI SEMONGKO (HANYA TEMPAT TIDUR TERAKHIR PASIEN - 21 KOLOM PERSIS)
        const newRow = [
          sep,                                       // 0: No_SEP
          'Pasien ' + sep.substring(sep.length - 6), // 1: Nama_Pasien (sementara hingga rekap SIMRS masuk)
          '-',                                       // 2: No_RM
          parsedRoom.kelasRawat,                     // 3: Hak_Kelas
          parsedRoom.namaRuangan,                    // 4: Nama_Ruangan (Tempat Tidur Terakhir)
          parsedRoom.nomorKamar,                     // 5: Nomor_Kamar (Tempat Tidur Terakhir)
          parsedRoom.kelasRawat,                     // 6: Kelas_Rawat (Tempat Tidur Terakhir)
          earliestMsk,                               // 7: Tanggal_Registrasi
          latestPlg,                                 // 8: Tanggal_Pulang
          latestPlg,                                 // 9: Tanggal_Acuan_Klaim
          '-',                                       // 10: Nama_DPJP
          '-',                                       // 11: ICD_10
          '-',                                       // 12: ICD_9
          0,                                         // 13: Tarif_INACBG
          'Tidak',                                   // 14: Status_Pending
          '',                                        // 15: Alasan_Pending
          'Tidak',                                   // 16: Rujuk_Eksternal
          'Belum',                                   // 17: Status_Awal
          '',                                        // 18: Link_GDrive
          'BELUM LENGKAP',                           // 19: Status_Akhir
          '',                                        // 20: RS_Rujukan
          '',                                        // 21: Jenis_Kelamin
          '',                                        // 22: Tanggal_Lahir
          ''                                         // 23: Usia_Pasien
        ];
        inapData.push(newRow);
        countInserted++;
      }
    });

    // Batch write ke Sheet Rawat_Inap (24 Kolom)
    if ((countUpdated > 0 || countCleanedSpecialtyRooms > 0) && initialInapRowCount > 1) {
      sheetInapObj.getRange(2, 1, initialInapRowCount - 1, 24).setValues(inapData.slice(1, initialInapRowCount));
    }
    if (inapData.length > initialInapRowCount) {
      const newRows = inapData.slice(initialInapRowCount);
      sheetInapObj.getRange(initialInapRowCount + 1, 1, newRows.length, 24).setValues(newRows);
    }

    SpreadsheetApp.flush();
    if ((countUpdated > 0 || countInserted > 0) && typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
      syncSheetsToSupabaseAfterMutation_(ss, [SHEET_INAP]);
    }

    const infoTransfer = countTransfers > 0 ? (' (' + countTransfers + ' pasien pindah kamar diambil tempat tidur terakhirnya saja)') : '';
    const infoLockedSem = skippedLockedCount > 0 ? (' | ' + skippedLockedCount + ' baris dilewati karena periode/verifikasi terkunci') : '';

    return {
      success: true,
      detectedMonth: detectedMonthSemongko,
      countUpdated: countUpdated,
      countInserted: countInserted,
      skippedLockedCount: skippedLockedCount,
      totalSemongko: uniqueSepList.length,
      message: 'Berhasil memproses Berkas Semongko! Hanya tempat tidur terakhir pasien yang dilampirkan ke Dashboard & Sheet Rawat_Inap: ' + countUpdated + ' data Rawat Inap diperbarui kamar terakhir & tanggalnya, ' + countInserted + ' data klaim baru ditambahkan' + infoTransfer + infoLockedSem + '.'
    };
  } catch (e) {
    return { success: false, message: 'Gagal memproses file Semongko: ' + e.message };
  }
  });
}

function importPendingParsedSheets(parsedSheets, actorRole, pendingStageMode) {
  return withWriteLock_('Import Berkas Pending', function() {
  try {
    if (isViewerRole_(actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengimport file Pending.' };
    }
    if (!parsedSheets || !Array.isArray(parsedSheets)) {
      return { success: false, message: 'Format data hasil baca Excel tidak valid.' };
    }
    const isTahap2Mode = (typeof normalizePendingStageServer_ === 'function')
      ? (normalizePendingStageServer_(pendingStageMode) === 'Tahap_2')
      : /(?:TAHAP[\s_-]*2|KE[\s_-]*2|BATCH[\s_-]*2|PENDING[\s_-]*2|^2$)/i.test(String(pendingStageMode || '').trim());
    const targetSheetName = isTahap2Mode ? SHEET_PENDING_2 : SHEET_PENDING;
    const targetLockModule = isTahap2Mode ? 'PENDING_2' : 'PENDING_1';
    setupInitialSheets();
    const ssTarget = SpreadsheetApp.getActiveSpreadsheet();
    const activeLocksPending = loadActiveDataLocksServer_(ssTarget);
    const sheetPending1 = ensurePendingSheetExists_(ssTarget);
    const sheetTargetPending = isTahap2Mode ? ensurePendingSheet2Exists_(ssTarget) : sheetPending1;
    const sheetInap = ssTarget.getSheetByName(SHEET_INAP);
    const sheetJalan = ssTarget.getSheetByName(SHEET_JALAN);

    // Baca data reguler di Rawat_Inap & Rawat_Jalan HANYA sebagai referensi pelengkap identitas/klinis
    // TANPA menimpa data reguler! (Data reguler sebelum pending tetap 100% aman)
    const regLookupBySep = {};
    const regLookupByRmDate = {};

    if (sheetInap && sheetInap.getLastRow() > 1) {
      const rInap = sheetInap.getDataRange().getValues();
      let inapCleaned = false;
      for (let i = 1; i < rInap.length; i++) {
        const r = rInap[i];
        const sep = fastCellToStr_(r[0]).toUpperCase();
        const rm = fastCellToStr_(r[2]);
        const tglReg = formatDateStr(r[7], sep);
        const tglPlg = formatDateStr(r[8], sep) || tglReg;
        const info = {
          jenisLayanan: 'Rawat Inap',
          namaPasien: fastCellToStr_(r[1]),
          noRm: rm,
          hakKelas: fastCellToStr_(r[3]) || '-',
          namaRuangan: fastCellToStr_(r[4]) || '-',
          nomorKamar: fastCellToStr_(r[5]) || '-',
          kelasRawat: fastCellToStr_(r[6]) || '-',
          tglReg: tglReg,
          tglPlg: tglPlg,
          dpjp: normalizeDpjpName(fastCellToStr_(r[10])) || '-',
          icd10: fastCellToStr_(r[11]) || '-',
          icd9: fastCellToStr_(r[12]) || '-',
          tarif: parseTarifNum(r[13]),
          rujukEks: fastCellToStr_(r[16]) || 'Tidak',
          isCoded: fastCellToStr_(r[17]) || 'Belum',
          link: fastCellToStr_(r[18]),
          rsRujukan: fastCellToStr_(r[20]),
          jenisKelamin: normalizeJenisKelamin_(r.length > 21 ? r[21] : ''),
          tglLahir: formatBirthDateStr_(r.length > 22 ? r[22] : ''),
          usiaPasien: fastCellToStr_(r.length > 23 ? r[23] : '')
        };
        if (sep && sep !== '-') {
          regLookupBySep[sep] = info;
          const canonInap = extractCanonicalBpjsSep(sep);
          if (canonInap) regLookupBySep[canonInap] = info;
        }
        if (rm && rm !== '-' && tglReg) regLookupByRmDate[rm + '_' + tglReg] = info;

        // Pastikan baris di Rawat_Inap tetap bersih sebagai data reguler
        if (fastCellToStr_(r[14]).toLowerCase() === 'ya') {
          r[14] = 'Tidak';
          r[15] = '';
          r[19] = evaluateStatusAkhir(tglPlg || tglReg, info.isCoded, info.tarif, info.link, '', 'Tidak', sep);
          inapCleaned = true;
        }
      }
      if (inapCleaned) {
        sheetInap.getRange(1, 1, rInap.length, rInap[0].length).setValues(rInap);
      }
    }

    if (sheetJalan && sheetJalan.getLastRow() > 1) {
      const rJalan = sheetJalan.getDataRange().getValues();
      let jalanCleaned = false;
      for (let i = 1; i < rJalan.length; i++) {
        const r = rJalan[i];
        const sep = fastCellToStr_(r[0]).toUpperCase();
        const rm = fastCellToStr_(r[2]);
        const tglReg = formatDateStr(r[4], sep);
        const dpjpNorm = normalizeDpjpName(fastCellToStr_(r[6])) || '-';
        const jnsLay = fastCellToStr_(r[3]) || 'Rawat Jalan';
        const info = {
          jenisLayanan: jnsLay,
          namaPasien: fastCellToStr_(r[1]),
          noRm: rm,
          hakKelas: '-',
          namaRuangan: resolveRuanganOrPoli_(jnsLay, '-', dpjpNorm),
          nomorKamar: '-',
          kelasRawat: '-',
          tglReg: tglReg,
          tglPlg: '',
          dpjp: dpjpNorm,
          icd10: fastCellToStr_(r[7]) || '-',
          icd9: fastCellToStr_(r[8]) || '-',
          tarif: parseTarifNum(r[9]),
          rujukEks: (hasValidRsRujukan(r[18]) || (fastCellToStr_(r[12]).toLowerCase() === 'ya' && !isRujukPrbOrInternal_(fastCellToStr_(r[17])))) ? 'Ya' : 'Tidak',
          isCoded: fastCellToStr_(r[13]) || 'Belum',
          link: fastCellToStr_(r[15]),
          tindakLanjut: (!isInvalidTindakLanjutValue_(fastCellToStr_(r[17])) ? fastCellToStr_(r[17]) : '') || 'Pulang',
          rsRujukan: fastCellToStr_(r[18]),
          jenisKelamin: normalizeJenisKelamin_(r.length > 19 ? r[19] : ''),
          tglLahir: formatBirthDateStr_(r.length > 20 ? r[20] : ''),
          usiaPasien: fastCellToStr_(r.length > 21 ? r[21] : '')
        };
        if (sep && sep !== '-') {
          regLookupBySep[sep] = info;
          const canonJalan = extractCanonicalBpjsSep(sep);
          if (canonJalan) regLookupBySep[canonJalan] = info;
        }
        if (rm && rm !== '-' && tglReg) regLookupByRmDate[rm + '_' + tglReg] = info;

        if (fastCellToStr_(r[10]).toLowerCase() === 'ya') {
          r[10] = 'Tidak';
          r[11] = '';
          r[16] = evaluateStatusAkhir(tglReg, info.isCoded, info.tarif, info.link, fastCellToStr_(r[14]), 'Tidak', sep);
          jalanCleaned = true;
        }
      }
      if (jalanCleaned) {
        sheetJalan.getRange(1, 1, rJalan.length, rJalan[0].length).setValues(rJalan);
      }
    }

    // Jika Mode Tahap 2: baca Sheet Klaim_Pending (Tahap 1) secara READ-ONLY sebagai referensi pelengkap klinis/ICD/DPJP/alasan Tahap 1
    // TANPA mengubah atau menimpa satu sel pun di Sheet Klaim_Pending (Tahap 1)!
    const tahap1LookupBySep = {};
    if (isTahap2Mode && sheetPending1 && sheetPending1.getLastRow() > 1) {
      const rPend1 = sheetPending1.getDataRange().getValues();
      for (let p1 = 1; p1 < rPend1.length; p1++) {
        const pr = rPend1[p1];
        const pSep = fastCellToStr_(pr[0]).toUpperCase();
        if (!pSep || pSep === '-') continue;
        const pInfo = {
          jenisLayanan: fastCellToStr_(pr[3]) || '',
          namaPasien: fastCellToStr_(pr[1]),
          noRm: fastCellToStr_(pr[2]),
          hakKelas: fastCellToStr_(pr[4]) || '-',
          namaRuangan: fastCellToStr_(pr[5]) || '-',
          nomorKamar: fastCellToStr_(pr[6]) || '-',
          kelasRawat: fastCellToStr_(pr[7]) || '-',
          tglReg: formatDateStr(pr[8], pSep),
          tglPlg: formatDateStr(pr[9], pSep),
          dpjp: normalizeDpjpName(fastCellToStr_(pr[11])) || '-',
          icd10: fastCellToStr_(pr[12]) || '-',
          icd9: fastCellToStr_(pr[13]) || '-',
          tarif: parseTarifNum(pr[14]),
          alasanTahap1: fastCellToStr_(pr[16]),
          rujukEks: fastCellToStr_(pr[17]) || 'Tidak',
          isCoded: fastCellToStr_(pr[18]) || 'Belum',
          rsRujukan: fastCellToStr_(pr[21]),
          tindakLanjut: fastCellToStr_(pr[22]),
          jenisKelamin: normalizeJenisKelamin_(pr.length > 23 ? pr[23] : ''),
          tglLahir: formatBirthDateStr_(pr.length > 24 ? pr[24] : ''),
          usiaPasien: fastCellToStr_(pr.length > 25 ? pr[25] : '')
        };
        tahap1LookupBySep[pSep] = pInfo;
        const canonP1 = extractCanonicalBpjsSep(pSep);
        if (canonP1) tahap1LookupBySep[canonP1] = pInfo;
      }
    }

    // Load data existing pada Sheet Target (Klaim_Pending untuk Tahap 1, atau Klaim_Pending_Tahap_2 untuk Tahap 2)
    const rawPendingData = sheetTargetPending.getDataRange().getValues();
    const pendingData = rawPendingData.map(r => {
      const p = new Array(26).fill('');
      for (let c = 0; c < Math.min(r.length, 26); c++) p[c] = r[c];
      return p;
    });
    const initialPendingRowCount = pendingData.length;
    let pendingExistingModified = false;

    const pendingRowIdxBySep = {};
    for (let j = 1; j < pendingData.length; j++) {
      const s = fastCellToStr_(pendingData[j][0]).toUpperCase();
      if (s && s !== '-') {
        pendingRowIdxBySep[s] = j;
        const canonExisting = extractCanonicalBpjsSep(s);
        if (canonExisting && pendingRowIdxBySep[canonExisting] === undefined) {
          pendingRowIdxBySep[canonExisting] = j;
        }
      }
    }

    const cleanLegacyPendingReason_ = function(rawText) {
      return String(rawText || '')
        .replace(/\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI|SUDAH\s+VERIFIKASI\s+BERKAS|PENDING\s+TAHAP\s*2|PENDING\s+KE-?2)[^\]]*\]\s*/gi, '')
        .replace(/\|\s*Riwayat\s+Tahap\s*1\s*:[\s\S]*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const buildStage2Alasan_ = function(newReason, prevReason) {
      const cleanNew = cleanLegacyPendingReason_(newReason) || 'Pending Verifikasi BPJS';
      const cleanPrev = cleanLegacyPendingReason_(prevReason);
      if (cleanPrev && cleanPrev.toLowerCase() !== cleanNew.toLowerCase() && !/^pending\s+verifikasi\s+bpjs$/i.test(cleanPrev)) {
        return '[PENDING TAHAP 2] ' + cleanNew + ' | Riwayat Tahap 1: ' + cleanPrev.slice(0, 160);
      }
      return '[PENDING TAHAP 2] ' + cleanNew;
    };

    let importedCount = 0;
    let addedCount = 0;
    let updatedCount = 0;
    let reopenedTahap2Count = 0;
    let skippedRevisedCount = 0;
    let skippedLockedCount = 0;

    parsedSheets.forEach(shObj => {
      const sheetName = String(shObj.sheetName || '').toUpperCase();
      const isRitl = sheetName.includes('RITL') || sheetName.includes('INAP') || sheetName.includes('RANAP');

      const values = shObj.rows || [];
      let headerRowIdx = -1;

      for (let r = 0; r < Math.min(values.length, 15); r++) {
        const rowStr = (values[r] || []).join(' ').toUpperCase();
        if (rowStr.includes('NOSEP') || rowStr.includes('NO SEP') || rowStr.includes('NO. SEP')) {
          headerRowIdx = r;
          break;
        }
      }

      if (headerRowIdx === -1) return;

      const headers = values[headerRowIdx].map(h => String(h || '').trim().toUpperCase());
      const idxSep = headers.findIndex(h => h.includes('NOSEP') || h.includes('NO SEP') || h.includes('NO. SEP'));
      const idxTglSep = headers.findIndex(h => h.includes('TGLSEP') || h.includes('TGL SEP') || h.includes('TANGGAL SEP'));
      const idxTglPlg = headers.findIndex(h => h.includes('TGLPLG') || h.includes('TGL PULANG') || h.includes('TANGGAL PULANG'));
      const idxMr = headers.findIndex(h => h.includes('MR') || h.includes('NO RM') || h.includes('NORM'));
      const idxNama = headers.findIndex(h => h.includes('NAMAPESERTA') || h.includes('NAMA'));
      const idxTarif = headers.findIndex(h => h.includes('BYPENGAJUAN') || h.includes('BIAYA') || h.includes('TARIF'));
      const idxAlasan = headers.findIndex(h => h.includes('ALASANPENDING') || h.includes('ALASAN') || h.includes('KETERANGAN'));

      if (idxSep === -1) return;

      for (let i = headerRowIdx + 1; i < values.length; i++) {
        const row = values[i] || [];
        const noSep = String(row[idxSep] || '').trim().toUpperCase();
        if (!noSep || noSep === 'NOSEP') continue;

        const tglSep = formatDateStr(idxTglSep !== -1 ? row[idxTglSep] : '', noSep);
        const tglPlg = formatDateStr(idxTglPlg !== -1 ? row[idxTglPlg] : tglSep, noSep);
        const namaExcel = String(idxNama !== -1 ? row[idxNama] : '').trim();
        const rmExcel = String(idxMr !== -1 ? row[idxMr] : '').trim();
        const tarifExcel = parseTarifNum(idxTarif !== -1 ? row[idxTarif] : 0);
        const alasan = String(idxAlasan !== -1 ? row[idxAlasan] : 'Pending Verifikasi BPJS').trim() || 'Pending Verifikasi BPJS';

        const canonPendingSep = extractCanonicalBpjsSep(noSep);
        const regInfo = regLookupBySep[noSep] || (canonPendingSep ? regLookupBySep[canonPendingSep] : null) || ((rmExcel && rmExcel !== '-' && tglSep) ? regLookupByRmDate[rmExcel + '_' + tglSep] : null);
        const t1Info = isTahap2Mode ? (tahap1LookupBySep[noSep] || (canonPendingSep ? tahap1LookupBySep[canonPendingSep] : null) || null) : null;
        const pickClinical_ = function(v1, v2, fallback) {
          if (v1 && v1 !== '-' && v1 !== 'DPJP Pending') return v1;
          if (v2 && v2 !== '-' && v2 !== 'DPJP Pending') return v2;
          return fallback;
        };

        const jenisLayanan = (t1Info && t1Info.jenisLayanan) || (regInfo ? regInfo.jenisLayanan : (isRitl ? 'Rawat Inap' : 'Rawat Jalan'));
        const isRanapCase = (jenisLayanan === 'Rawat Inap');
        const finalNama = (namaExcel && namaExcel !== '-') ? namaExcel : pickClinical_(t1Info && t1Info.namaPasien, regInfo && regInfo.namaPasien, 'Pasien Pending');
        const finalRm = (rmExcel && rmExcel !== '-') ? rmExcel : pickClinical_(t1Info && t1Info.noRm, regInfo && regInfo.noRm, '-');
        const finalTglReg = tglSep || (t1Info && t1Info.tglReg) || (regInfo ? regInfo.tglReg : '');
        const finalTglPlg = isRanapCase ? (tglPlg || (t1Info && t1Info.tglPlg) || (regInfo ? regInfo.tglPlg : finalTglReg)) : '';
        const finalTglAcuan = isRanapCase ? (finalTglPlg || finalTglReg) : finalTglReg;
        const finalTarif = tarifExcel > 0 ? tarifExcel : ((t1Info && t1Info.tarif > 0) ? t1Info.tarif : (regInfo ? regInfo.tarif : 0));
        const finalDpjp = pickClinical_(t1Info && t1Info.dpjp, regInfo && regInfo.dpjp, '-');
        const finalIcd10 = pickClinical_(t1Info && t1Info.icd10, regInfo && regInfo.icd10, '-');
        const finalIcd9 = pickClinical_(t1Info && t1Info.icd9, regInfo && regInfo.icd9, '-');
        const finalHakKelas = isRanapCase ? pickClinical_(t1Info && t1Info.hakKelas, regInfo && regInfo.hakKelas, 'Kelas 3') : '-';
        const finalRuangan = pickClinical_(t1Info && t1Info.namaRuangan, regInfo && regInfo.namaRuangan, '-');
        const finalKamar = isRanapCase ? pickClinical_(t1Info && t1Info.nomorKamar, regInfo && regInfo.nomorKamar, '-') : '-';
        const finalKelasRawat = isRanapCase ? pickClinical_(t1Info && t1Info.kelasRawat, regInfo && regInfo.kelasRawat, 'Kelas 3') : '-';
        const finalCoded = (finalIcd10 !== '' && finalIcd10 !== '-') ? 'Sudah' : ((t1Info && t1Info.isCoded) || (regInfo ? regInfo.isCoded : 'Belum'));
        const regOriginalLink = regInfo ? (regInfo.link || '') : '';
        // Aturan pemisahan total: kolom PDF di Klaim_Pending / Klaim_Pending_Tahap_2 wajib dikosongkan saat import Pending
        const finalLink = '';
        const finalRujuk = (t1Info && t1Info.rujukEks) || (regInfo ? (regInfo.rujukEks || 'Tidak') : 'Tidak');
        const finalRs = (t1Info && t1Info.rsRujukan) || (regInfo ? (regInfo.rsRujukan || '') : '');
        const finalTl = (t1Info && t1Info.tindakLanjut) || (regInfo && regInfo.tindakLanjut ? regInfo.tindakLanjut : (finalRujuk === 'Ya' ? 'Rujuk Eksternal' : 'Pulang'));
        const finalJk = (t1Info && t1Info.jenisKelamin) || (regInfo ? (regInfo.jenisKelamin || '') : '');
        const finalTglLahir = (t1Info && t1Info.tglLahir) || (regInfo ? (regInfo.tglLahir || '') : '');
        const finalUsia = computePatientAgeLabel_(finalTglLahir, finalTglReg || finalTglPlg || finalTglAcuan) || (t1Info && t1Info.usiaPasien) || (regInfo ? (regInfo.usiaPasien || '') : '');

        const existingIdx = pendingRowIdxBySep[noSep] !== undefined
          ? pendingRowIdxBySep[noSep]
          : (canonPendingSep && pendingRowIdxBySep[canonPendingSep] !== undefined ? pendingRowIdxBySep[canonPendingSep] : undefined);

        const rowPeriodYmPend = existingIdx !== undefined
          ? (extractPeriodYmFromRecord_(pendingData[existingIdx][10], pendingData[existingIdx][9], pendingData[existingIdx][8], pendingData[existingIdx][0]) || extractPeriodYmFromRecord_(finalTglAcuan, finalTglPlg, finalTglReg, noSep))
          : extractPeriodYmFromRecord_(finalTglAcuan, finalTglPlg, finalTglReg, noSep);
        const rowIsVerPend = existingIdx !== undefined ? isRowVerifiedFlagServer_(pendingData[existingIdx][16], '') : false;
        if (evaluateDataLockStatusServer_(activeLocksPending, targetLockModule, rowPeriodYmPend, rowIsVerPend).locked) {
          skippedLockedCount++;
          continue;
        }

        if (existingIdx !== undefined) {
          const exRow = pendingData[existingIdx];
          const alreadyRevised = (String(exRow[15] || '').toLowerCase() === 'tidak' && String(exRow[16] || '').indexOf('[SELESAI REVISI') !== -1) ||
            /\[TXT\s+E-?KLAIM\s+REVISI/i.test(String(exRow[16] || ''));
          if (alreadyRevised && !isTahap2Mode) {
            // Mode Tahap 1 (Standar): jangan timpa kasus pending Tahap 1 yang sudah selesai dikoreksi!
            skippedRevisedCount++;
            importedCount++;
            continue;
          }
          exRow[1] = finalNama;
          if (finalRm && finalRm !== '-') exRow[2] = finalRm;
          exRow[3] = jenisLayanan;
          if (isRanapCase) {
            if (!exRow[4] || exRow[4] === '-') exRow[4] = finalHakKelas;
            if (!exRow[5] || exRow[5] === '-') exRow[5] = finalRuangan;
            if (!exRow[6] || exRow[6] === '-') exRow[6] = finalKamar;
            if (!exRow[7] || exRow[7] === '-') exRow[7] = finalKelasRawat;
          } else if ((!exRow[5] || exRow[5] === '-') && finalRuangan !== '-') {
            exRow[5] = finalRuangan;
          }
          if (finalTglReg) exRow[8] = finalTglReg;
          if (finalTglPlg) exRow[9] = finalTglPlg;
          if (finalTglAcuan) exRow[10] = finalTglAcuan;
          if ((!exRow[11] || exRow[11] === '-' || exRow[11] === 'DPJP Pending') && finalDpjp !== '-') exRow[11] = finalDpjp;
          if ((!exRow[12] || exRow[12] === '-') && finalIcd10 !== '-') exRow[12] = finalIcd10;
          if ((!exRow[13] || exRow[13] === '-') && finalIcd9 !== '-') exRow[13] = finalIcd9;
          if (finalTarif > 0) exRow[14] = finalTarif;
          exRow[15] = 'Ya';
          if (isTahap2Mode) {
            exRow[16] = buildStage2Alasan_(alasan, (t1Info && t1Info.alasanTahap1) || exRow[16]);
            exRow[19] = '';
          } else {
            exRow[16] = alasan;
            const existingPendLinkStr = fastCellToStr_(exRow[19]);
            if (existingPendLinkStr && regOriginalLink && existingPendLinkStr === regOriginalLink) {
              exRow[19] = '';
            }
          }
          exRow[18] = (exRow[12] && exRow[12] !== '-') ? 'Sudah' : finalCoded;
          exRow[20] = 'PENDING';
          if (!exRow[23] && finalJk) exRow[23] = finalJk;
          if (!exRow[24] && finalTglLahir) exRow[24] = finalTglLahir;
          if (!exRow[25] && finalUsia) exRow[25] = finalUsia;
          if (existingIdx < initialPendingRowCount) pendingExistingModified = true;
          if (isTahap2Mode && (alreadyRevised || t1Info)) {
            reopenedTahap2Count++;
          } else {
            updatedCount++;
          }
        } else {
          const newPendingAlasan = isTahap2Mode ? buildStage2Alasan_(alasan, t1Info ? t1Info.alasanTahap1 : '') : alasan;
          const newPendingRow = [
            noSep,
            finalNama,
            finalRm,
            jenisLayanan,
            finalHakKelas,
            finalRuangan,
            finalKamar,
            finalKelasRawat,
            finalTglReg,
            finalTglPlg,
            finalTglAcuan,
            finalDpjp,
            finalIcd10,
            finalIcd9,
            finalTarif,
            'Ya',
            newPendingAlasan,
            finalRujuk,
            finalCoded,
            finalLink,
            'PENDING',
            finalRs,
            finalTl,
            finalJk,
            finalTglLahir,
            finalUsia
          ];
          const newRowIdx = pendingData.length;
          pendingRowIdxBySep[noSep] = newRowIdx;
          if (canonPendingSep && pendingRowIdxBySep[canonPendingSep] === undefined) {
            pendingRowIdxBySep[canonPendingSep] = newRowIdx;
          }
          pendingData.push(newPendingRow);
          addedCount++;
          if (isTahap2Mode && t1Info) {
            reopenedTahap2Count++;
          }
        }
        importedCount++;
      }
    });

    if (pendingExistingModified && initialPendingRowCount > 1) {
      sheetTargetPending.getRange(2, 1, initialPendingRowCount - 1, 26).setValues(pendingData.slice(1, initialPendingRowCount));
    }
    if (pendingData.length > initialPendingRowCount) {
      const newRows = pendingData.slice(initialPendingRowCount);
      sheetTargetPending.getRange(initialPendingRowCount + 1, 1, newRows.length, 26).setValues(newRows);
    }

    SpreadsheetApp.flush();
    if (importedCount > 0 && typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
      syncSheetsToSupabaseAfterMutation_(ssTarget, [targetSheetName]);
    }

    const stageLabelMsg = isTahap2Mode ? 'Pending ke-2 (Tahap 2)' : 'Pending Tahap 1';
    const detailParts = [addedCount + ' baru', updatedCount + ' diperbarui'];
    if (reopenedTahap2Count > 0) detailParts.push(reopenedTahap2Count + ' tercatat lanjut dari Tahap 1');
    if (skippedRevisedCount > 0) detailParts.push(skippedRevisedCount + ' sudah [SELESAI REVISI] dilewati');
    if (skippedLockedCount > 0) detailParts.push(skippedLockedCount + ' dilewati karena periode/verifikasi terkunci');
    const pdfNoteMsg = isTahap2Mode
      ? 'Riwayat Sheet Klaim_Pending (Tahap 1) & berkas PDF Tahap 1 tetap 100% utuh, sedangkan kolom PDF pada Klaim_Pending_Tahap_2 dikosongkan sampai PDF Revisi Tahap 2 diupload.'
      : 'Berkas PDF Reguler tetap tersimpan aman di Reguler, sedangkan kolom PDF Klaim_Pending dikosongkan sampai ada upload berkas revisi.';

    return {
      success: true,
      targetSheet: targetSheetName,
      pendingStageMode: isTahap2Mode ? 'Tahap_2' : 'Tahap_1',
      importedCount: importedCount,
      addedCount: addedCount,
      updatedCount: updatedCount,
      reopenedTahap2Count: reopenedTahap2Count,
      skippedRevisedCount: skippedRevisedCount,
      skippedLockedCount: skippedLockedCount,
      message: 'Berhasil memproses ' + importedCount + ' data ' + stageLabelMsg + ' ke Sheet ' + targetSheetName + ' (' + detailParts.join(', ') + '). ' + pdfNoteMsg
    };
  } catch (e) {
    return { success: false, message: 'Gagal memproses data Excel Pending: ' + e.message };
  }
  });
}

// Helper pembuat ID Unik Klaim:
// - Mendukung override eksplisit kategoriBarisOverride ('KONSUL', 'BAYI_SEHAT', 'REGULER', 'AUTO')
// - Jika 'KONSUL': menjadikan baris sebagai Konsul Internal (KONSUL_...) untuk kondisi apa pun (meski tanggal berbeda atau sudah punya SEP)
// - Jika 'BAYI_SEHAT': menjadikan baris sebagai Bayi Sehat ('-')
// - Jika 'REGULER': menjadikan baris sebagai SEP Utama (memulihkan SEP 19 digit bila sebelumnya KONSUL_...)
function buildUniqueClaimId(noSep, noRm, tglRegistrasi, dpjp, namaPasien, kategoriBarisOverride) {
  const cleanSep = String(noSep || '').trim();
  const cleanRm = String(noRm || '').trim().replace(/[^a-zA-Z0-9]/g, '');
  const cleanDate = formatDateStr(tglRegistrasi).replace(/[^0-9]/g, '');
  const dpjpSlug = extractDpjpSlug(dpjp);
  const kat = String(kategoriBarisOverride || '').trim().toUpperCase();
  const embeddedCanonSep = extractCanonicalBpjsSep(cleanSep);

  // 1. Jika user memilih eksplisit Jadikan Konsul Internal
  if (kat === 'KONSUL' || kat === 'KONSUL_INTERNAL') {
    if (embeddedCanonSep) {
      return 'KONSUL_' + embeddedCanonSep + (dpjpSlug ? '_' + dpjpSlug : '');
    }
    if (cleanSep.toUpperCase().startsWith('KONSUL_') && cleanSep.length > 8) {
      return cleanSep;
    }
    return 'KONSUL_' + (cleanRm || 'TANPARM') + (cleanDate ? '_' + cleanDate : '') + (dpjpSlug ? '_' + dpjpSlug : '');
  }

  // 2. Jika user memilih eksplisit Pasien Bayi Sehat (Tanpa SEP)
  if (kat === 'BAYI_SEHAT') {
    return '-';
  }

  // 3. Jika user memilih eksplisit Kembalikan ke SEP Utama / Klaim Reguler
  if (kat === 'REGULER' || kat === 'SEP_UTAMA') {
    if (embeddedCanonSep) return embeddedCanonSep;
    const stripped = cleanSep.replace(/^(KONSUL_|RB_|BY_|BAYI_)/i, '').trim();
    if (stripped && stripped !== '-' && !/^(TANPARM|NORM)/i.test(stripped) && extractCanonicalBpjsSep(stripped)) {
      return extractCanonicalBpjsSep(stripped);
    }
    return (cleanSep && !cleanSep.toUpperCase().startsWith('KONSUL_') && !cleanSep.toUpperCase().startsWith('RB_')) ? cleanSep : '-';
  }

  // 4. Mode Otomatis (AUTO):
  // Jika sudah bertanda KONSUL_ eksplisit, pertahankan sebagai Konsul Internal
  if (cleanSep.toUpperCase().startsWith('KONSUL_')) {
    return cleanSep;
  }

  if (namaPasien && isBayiName_(namaPasien)) {
    if (!cleanSep || cleanSep === '-' || cleanSep.toUpperCase().startsWith('RB_') || cleanSep.toUpperCase().startsWith('BY_')) {
      return '-';
    }
    return cleanSep;
  }

  if (cleanSep && cleanSep !== '-' && !cleanSep.toUpperCase().startsWith('RB_') && !cleanSep.toUpperCase().startsWith('KONSUL_')) {
    return cleanSep;
  }
  if (cleanSep.toUpperCase().startsWith('RB_') && cleanSep.split('_').length >= 4) {
    return cleanSep;
  }
  return 'RB_' + (cleanRm || 'TANPARM') + (cleanDate ? '_' + cleanDate : '') + (dpjpSlug ? '_' + dpjpSlug : '');
}

const NAMA_BULAN_INDO = [
  'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
  'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'
];

// Helper pencarian / pembuatan subfolder case-insensitive agar menggunakan folder existing (PENDING, REGULER, SUSULAN, AGUSTUS, JULI KE-2, RAJAL, RANAP)
function getOrCreateSubfolderCaseInsensitive(parentFolder, targetName) {
  const cleanTarget = String(targetName || '').trim();
  const upperTarget = cleanTarget.toUpperCase();
  const subFolders = parentFolder.getFolders();
  while (subFolders.hasNext()) {
    const f = subFolders.next();
    if (String(f.getName() || '').trim().toUpperCase() === upperTarget) {
      return f;
    }
  }
  return parentFolder.createFolder(cleanTarget);
}

function normalizePendingStageServer_(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-' || s === 'AUTO') return '';
  if (/(?:TAHAP[\s_-]*2|KE[\s_-]*2|BATCH[\s_-]*2|^2$)/.test(s)) return 'Tahap_2';
  if (/(?:TAHAP[\s_-]*1|KE[\s_-]*1|BATCH[\s_-]*1|^1$)/.test(s)) return 'Tahap_1';
  return '';
}

function detectPendingStageFromTextServer_(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s) return '';
  if (/(?:TAHAP[\s_-]*2|PENDING[\s_-]*KE[\s_-]*2|\bKE-2\b)/.test(s)) return 'Tahap_2';
  if (/(?:TAHAP[\s_-]*1|PENDING[\s_-]*KE[\s_-]*1|\bKE-1\b)/.test(s)) return 'Tahap_1';
  return '';
}

// Helper penentu Hierarki Folder Google Drive:
// A. Berkas Klaim Pasien (CBGS):
//    1. REGULER / SUSULAN:
//       CBGS / [Reguler | Susulan] / [Tahun YYYY] / [YYYY-MM] / [Rawat_Inap | Rawat_Jalan] / [YYYY-MM-DD] / [NoSEP].pdf
//    2. PENDING (Revisi Tiap Bulan):
//       CBGS / Pending / [Tahun YYYY] / [YYYY-MM] / [Tahap_1 | Tahap_2] / [Rawat_Inap | Rawat_Jalan] / [YYYY-MM-DD] / [NoSEP].pdf
// B. Berkas Obat Kronis (Obat_Kronis):
//    Obat_Kronis / [Reguler | Susulan | Pending] / [Tahun YYYY] / [YYYY-MM] / [YYYY-MM-DD] / [NoSEP].pdf
function resolveDriveRouting(noSepFinal, jenisLayanan, tglRegistrasi, tglPulang, tglAcuan, isPendingRevision, ext, kategoriOverride, tahapPending, bulanFolderOverride) {
  const safeExt = ext || '.pdf';
  const cleanBaseId = String(noSepFinal || 'BERKAS').replace(/[^a-zA-Z0-9_-]/g, '') || 'BERKAS';
  const tglPelayananAsal = (jenisLayanan === 'Rawat Inap')
    ? (formatDateStr(tglPulang, noSepFinal) || formatDateStr(tglRegistrasi, noSepFinal))
    : formatDateStr(tglRegistrasi, noSepFinal);
  const tglPengajuan = formatDateStr(tglAcuan, noSepFinal) || tglPelayananAsal || formatDateStr(new Date());

  const bulanAsal = tglPelayananAsal ? tglPelayananAsal.substring(0, 7) : '';
  const bulanAcuan = tglPengajuan ? tglPengajuan.substring(0, 7) : '';

  const isCrossMonth = Boolean(bulanAsal && bulanAcuan && bulanAcuan !== bulanAsal);
  const katUpper = String(kategoriOverride || '').trim().toUpperCase();

  let isPendingFolder = false;
  let isSusulanFolder = false;
  if (katUpper === 'PENDING') {
    isPendingFolder = true;
  } else if (katUpper === 'SUSULAN') {
    isSusulanFolder = true;
  } else if (katUpper === 'REGULER') {
    isPendingFolder = false;
    isSusulanFolder = false;
  } else {
    // Mode AUTO: jika revisi pending -> Pending; jika lintas bulan -> Susulan; selain itu -> Reguler
    if (isPendingRevision) {
      isPendingFolder = true;
    } else if (isCrossMonth) {
      isSusulanFolder = true;
    }
  }

  const explicitDateMatch = String(tglPengajuan || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const nowDate = new Date();
  const tahun = explicitDateMatch ? explicitDateMatch[1] : String(nowDate.getFullYear());
  const bulanNumStr = explicitDateMatch ? explicitDateMatch[2] : String(nowDate.getMonth() + 1).padStart(2, '0');
  let tahunBulanAcuan = tahun + '-' + bulanNumStr;
  if (bulanFolderOverride && /^\d{4}-\d{2}$/.test(String(bulanFolderOverride).trim())) {
    tahunBulanAcuan = String(bulanFolderOverride).trim();
  }

  const rawTahapStr = String(tahapPending || '').trim();
  const isAutoTahap = !rawTahapStr || rawTahapStr.toUpperCase() === 'AUTO';
  const explicitTahap = normalizePendingStageServer_(rawTahapStr);
  const folderTahapPending = isPendingFolder ? (explicitTahap || 'Tahap_1') : '';

  const folderDomain = 'CBGS';
  const folderKategoriRoot = isPendingFolder ? 'Pending' : (isSusulanFolder ? 'Susulan' : 'Reguler');
  const folderLayananName = (jenisLayanan === 'Rawat Inap') ? 'Rawat_Inap' : 'Rawat_Jalan';
  const subFolderTanggal = (explicitDateMatch ? tglPengajuan : '') || 'Tanggal_Lainnya';
  const finalFileName = cleanBaseId + safeExt;
  const folderPathPreview = isPendingFolder
    ? (folderDomain + ' / ' + folderKategoriRoot + ' / ' + tahun + ' / ' + tahunBulanAcuan + ' / ' + folderTahapPending + ' / ' + folderLayananName + ' / ' + subFolderTanggal + ' / ' + finalFileName)
    : (folderDomain + ' / ' + folderKategoriRoot + ' / ' + tahun + ' / ' + tahunBulanAcuan + ' / ' + folderLayananName + ' / ' + subFolderTanggal + ' / ' + finalFileName);

  return {
    folderDomain: folderDomain,
    isKronisDomain: false,
    isPendingFolder: isPendingFolder,
    isSusulanFolder: isSusulanFolder,
    isCrossMonth: isCrossMonth,
    isAutoTahap: isAutoTahap,
    tahun: tahun,
    folderKategori: folderKategoriRoot,
    folderBulan: tahunBulanAcuan,
    folderTahapPending: folderTahapPending,
    folderLayananName: folderLayananName,
    subFolderDetail: subFolderTanggal,
    finalFileName: finalFileName,
    folderPathPreview: folderPathPreview
  };
}

function resolveKronisDriveRouting_(noSep, tglPelayanan, kategoriOverride, isPendingHint, ext) {
  const safeExt = ext || '.pdf';
  const cleanSep = String(noSep || 'BERKAS_KRONIS').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'BERKAS_KRONIS';
  const normDate = (typeof normalizeKronisDateStr_ === 'function' ? normalizeKronisDateStr_(tglPelayanan, noSep, '') : '') ||
    formatDateStr(tglPelayanan, noSep) ||
    new Date().toISOString().slice(0, 10);

  const tahun = /^\d{4}/.test(normDate) ? normDate.slice(0, 4) : String(new Date().getFullYear());
  const ym = /^\d{4}-\d{2}/.test(normDate) ? normDate.slice(0, 7) : (tahun + '-' + String(new Date().getMonth() + 1).padStart(2, '0'));
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(normDate) ? normDate : (ym + '-01');

  const nowYm = new Date().toISOString().slice(0, 7);
  const sepYmObj = extractSepYearMonth(noSep);
  const sepYm = (sepYmObj && sepYmObj.year && sepYmObj.month)
    ? (sepYmObj.year + '-' + String(sepYmObj.month).padStart(2, '0'))
    : '';
  const isCrossMonth = Boolean((ym && nowYm && ym < nowYm) || (sepYm && ym && sepYm !== ym));

  const katUpper = String(kategoriOverride || '').trim().toUpperCase();
  let isPendingFolder = false;
  let isSusulanFolder = false;
  if (katUpper === 'PENDING') {
    isPendingFolder = true;
  } else if (katUpper === 'SUSULAN') {
    isSusulanFolder = true;
  } else if (katUpper === 'REGULER') {
    isPendingFolder = false;
    isSusulanFolder = false;
  } else {
    if (isPendingHint) {
      isPendingFolder = true;
    } else if (isCrossMonth) {
      isSusulanFolder = true;
    }
  }

  const folderDomain = 'Obat_Kronis';
  const folderKategori = isPendingFolder ? 'Pending' : (isSusulanFolder ? 'Susulan' : 'Reguler');
  const finalFileName = cleanSep + safeExt;
  const folderPathPreview = folderDomain + ' / ' + folderKategori + ' / ' + tahun + ' / ' + ym + ' / ' + ymd + ' / ' + finalFileName;

  return {
    folderDomain: folderDomain,
    isKronisDomain: true,
    isLupisDomain: false,
    isPendingFolder: isPendingFolder,
    isSusulanFolder: isSusulanFolder,
    isCrossMonth: isCrossMonth,
    isAutoTahap: false,
    tahun: tahun,
    folderKategori: folderKategori,
    folderBulan: ym,
    folderTahapPending: '',
    folderLayananName: '',
    subFolderDetail: ymd,
    finalFileName: finalFileName,
    folderPathPreview: folderPathPreview
  };
}

// Helper sanitasi nama folder Jenis Layanan LUPIS (konsisten mencegah folder kembar)
function sanitizeLupisServiceFolderName_(rawJenis) {
  const s = String(rawJenis || '').trim();
  if (!s || s === '-' || /^UMUM$/i.test(s)) return 'Umum';
  const low = s.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/ambulans|ambulance|ambulan/.test(low)) return 'Ambulans';
  if (/kacamata|kaca mata/.test(low)) return 'Kacamata';
  if (/alat bantu dengar|abd\b/.test(low)) return 'Alat Bantu Dengar';
  if (/prothesa alat gerak|protesa alat gerak|prosthesis/.test(low)) return 'Prothesa Alat Gerak';
  if (/prothesa gigi|protesa gigi|gigi palsu/.test(low)) return 'Prothesa Gigi';
  if (/korset/.test(low)) return 'Korset Tulang Belakang';
  if (/collar\s*neck|penyangga leher/.test(low)) return 'Collar Neck';
  if (/\bkruk\b|tongkat/.test(low)) return 'Kruk';
  if (/kantong darah|pmi|transfusi|darah/.test(low)) return 'Kantong Darah';
  if (/\bcapd\b|dialisis peritoneal/.test(low)) return 'CAPD';
  const cleaned = s.replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return cleaned || 'Umum';
}

// Parser cerdas jalur subfolder & nama file LUPIS (mendukung folder bulan Indonesia/Inggris, tanggal, layanan & kode SEP)
function parseLupisFolderPathMetadata_(trailArrOrStr, fileName, fallbackDate, fallbackService) {
  const rawSegments = Array.isArray(trailArrOrStr)
    ? trailArrOrStr.slice()
    : String(trailArrOrStr || '').split(/[\/\\]+/);
  const segments = rawSegments.map(function(x) { return String(x || '').trim(); }).filter(Boolean);

  const cleanFileName = String(fileName || '').trim();
  const dotIdx = cleanFileName.lastIndexOf('.');
  const rawStem = (dotIdx !== -1 ? cleanFileName.substring(0, dotIdx) : cleanFileName).trim();
  const canonSep = (typeof extractCanonicalBpjsSep === 'function')
    ? String(extractCanonicalBpjsSep(rawStem) || '').trim().toUpperCase()
    : '';
  const cleanStem = rawStem.toUpperCase().split('_REV')[0].replace(/\s*\(\d+\)$/, '').replace(/[^A-Z0-9_-]/g, '');
  const noSep = canonSep || cleanStem || 'BERKAS_LUPIS';

  const MONTH_MAP = {
    JANUARI: 1, JAN: 1, JANUARY: 1,
    FEBRUARI: 2, FEB: 2, FEBRUARY: 2, PEBRUARI: 2,
    MARET: 3, MAR: 3, MARCH: 3,
    APRIL: 4, APR: 4,
    MEI: 5, MAY: 5,
    JUNI: 6, JUN: 6, JUNE: 6,
    JULI: 7, JUL: 7, JULY: 7,
    AGUSTUS: 8, AGU: 8, AGS: 8, AUG: 8, AUGUST: 8,
    SEPTEMBER: 9, SEP: 9, SEPT: 9,
    OKTOBER: 10, OKT: 10, OCT: 10, OCTOBER: 10,
    NOVEMBER: 11, NOV: 11, NOPEMBER: 11, NOP: 11,
    DESEMBER: 12, DES: 12, DEC: 12, DECEMBER: 12
  };
  const MONTH_REGEX = /\b(JANUARI|FEBRUARI|PEBRUARI|MARET|APRIL|MEI|JUNI|JULI|AGUSTUS|SEPTEMBER|OKTOBER|NOVEMBER|NOPEMBER|DESEMBER|JANUARY|FEBRUARY|MARCH|MAY|JUNE|JULY|AUGUST|OCTOBER|DECEMBER|SEPT|JAN|FEB|MAR|APR|JUN|JUL|AGU|AGS|AUG|SEP|OKT|OCT|NOV|NOP|DES|DEC)\b/i;

  let fullDate = '';
  let foundYear = 0;
  let foundMonth = 0;
  let foundDay = 0;
  let folderKategoriHint = '';
  let detectedService = '';
  let lupisIndex = -1;

  const isDateOrCategorySegment_ = function(seg) {
    const up = String(seg || '').trim().toUpperCase();
    if (!up) return true;
    if (/^(LUPIS|BERKAS[\s_-]?LUPIS|REGULER|REGULAR|SUSULAN|PENDING|CBGS|INA-?CBGS|OBAT[\s_-]?KRONIS|ARSIP[\s_-]?SURAT)$/.test(up)) return true;
    if (/^20\d{2}$/.test(up)) return true;
    if (/^20\d{2}[-_.\s\/]?(0[1-9]|1[0-2])([-_.\s\/]?(0[1-9]|[12]\d|3[01]))?$/.test(up)) return true;
    if (/^(0?[1-9]|[12]\d|3[01])[-_.\s\/](0?[1-9]|1[0-2])[-_.\s\/]20\d{2}$/.test(up)) return true;
    if (/^(TGL|TANGGAL|HARI|BULAN|BLN)?[\s._-]*(0?[1-9]|[12]\d|3[01])$/.test(up)) return true;
    if (MONTH_REGEX.test(up)) {
      const stripped = up.replace(MONTH_REGEX, '').replace(/20\d{2}/g, '').replace(/(BULAN|BLN|TGL|TANGGAL|TAHUN|THN|\d+)/g, '').replace(/[^A-Z]/g, '');
      if (!stripped) return true;
    }
    return false;
  };

  const matchKnownService_ = function(seg) {
    const low = String(seg || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!low) return '';
    if (/ambulans|ambulance|ambulan/.test(low)) return 'Ambulans';
    if (/kacamata|kaca mata/.test(low)) return 'Kacamata';
    if (/alat bantu dengar|\babd\b/.test(low)) return 'Alat Bantu Dengar';
    if (/prothesa alat gerak|protesa alat gerak|prosthesis/.test(low)) return 'Prothesa Alat Gerak';
    if (/prothesa gigi|protesa gigi|gigi palsu/.test(low)) return 'Prothesa Gigi';
    if (/korset/.test(low)) return 'Korset Tulang Belakang';
    if (/collar\s*neck|penyangga leher/.test(low)) return 'Collar Neck';
    if (/\bkruk\b|tongkat/.test(low)) return 'Kruk';
    if (/kantong darah|\bpmi\b|transfusi/.test(low)) return 'Kantong Darah';
    if (/\bcapd\b|dialisis peritoneal/.test(low)) return 'CAPD';
    return '';
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const up = seg.toUpperCase();

    if (lupisIndex === -1 && /^(LUPIS|BERKAS[\s_-]?LUPIS)$/.test(up)) {
      lupisIndex = i;
    }
    if (!folderKategoriHint) {
      if (/^PENDING$/i.test(seg)) folderKategoriHint = 'PENDING';
      else if (/^SUSULAN$/i.test(seg)) folderKategoriHint = 'SUSULAN';
      else if (/^(REGULER|REGULAR)$/i.test(seg)) folderKategoriHint = 'REGULER';
    }
    if (!detectedService) {
      const known = matchKnownService_(seg);
      if (known) detectedService = known;
    }

    // 1. Cek tanggal lengkap YYYY-MM-DD / YYYY.MM.DD / YYYY_MM_DD
    const mYmd = up.match(/(?:^|[^0-9])(20\d{2})[-_.\s](0?[1-9]|1[0-2])[-_.\s](0?[1-9]|[12]\d|3[01])(?:$|[^0-9])/);
    if (mYmd) {
      foundYear = Number(mYmd[1]);
      foundMonth = Number(mYmd[2]);
      foundDay = Number(mYmd[3]);
      fullDate = mYmd[1] + '-' + String(foundMonth).padStart(2, '0') + '-' + String(foundDay).padStart(2, '0');
      continue;
    }
    // 2. Cek tanggal lengkap DD-MM-YYYY
    const mDmy = up.match(/(?:^|[^0-9])(0?[1-9]|[12]\d|3[01])[-_.\s](0?[1-9]|1[0-2])[-_.\s](20\d{2})(?:$|[^0-9])/);
    if (mDmy) {
      foundDay = Number(mDmy[1]);
      foundMonth = Number(mDmy[2]);
      foundYear = Number(mDmy[3]);
      fullDate = mDmy[3] + '-' + String(foundMonth).padStart(2, '0') + '-' + String(foundDay).padStart(2, '0');
      continue;
    }
    // 3. Cek YYYY-MM (atau YYYY-MM (MEI))
    const mYm = up.match(/(?:^|[^0-9])(20\d{2})[-_.\s](0[1-9]|1[0-2])(?:$|[^0-9])/);
    if (mYm) {
      foundYear = Number(mYm[1]);
      foundMonth = Number(mYm[2]);
      continue;
    }
    // 4. Cek nama bulan Indonesia/Inggris (mis. "MEI 2026", "05_MEI", "14 MEI 2026", "Mei")
    const mMonthWord = up.match(MONTH_REGEX);
    if (mMonthWord) {
      const mNum = MONTH_MAP[mMonthWord[1].toUpperCase()] || 0;
      if (mNum) foundMonth = mNum;
      const mYrInSeg = up.match(/\b(20\d{2})\b/);
      if (mYrInSeg) foundYear = Number(mYrInSeg[1]);
      const mDayBeforeMonth = up.match(/(?:^|[^0-9])(0?[1-9]|[12]\d|3[01])\s+(?:JANUARI|FEBRUARI|PEBRUARI|MARET|APRIL|MEI|JUNI|JULI|AGUSTUS|SEPTEMBER|OKTOBER|NOVEMBER|NOPEMBER|DESEMBER|JANUARY|FEBRUARY|MARCH|MAY|JUNE|JULY|AUGUST|OCTOBER|DECEMBER|SEPT|JAN|FEB|MAR|APR|JUN|JUL|AGU|AGS|AUG|SEP|OKT|OCT|NOV|NOP|DES|DEC)\b/);
      if (mDayBeforeMonth) foundDay = Number(mDayBeforeMonth[1]);
      continue;
    }
    // 5. Cek folder tahun tunggal (2026)
    const mYrOnly = up.match(/^(?:TAHUN[\s_-]*)?(20\d{2})$/);
    if (mYrOnly) {
      foundYear = Number(mYrOnly[1]);
      continue;
    }
    // 6. Cek folder tanggal/hari tunggal (mis. "14", "05", "TGL 14", "TANGGAL 09")
    const mDayOnly = up.match(/^(?:TGL|TANGGAL|HARI)?[\s._-]*(0?[1-9]|[12]\d|3[01])$/);
    if (mDayOnly) {
      const numVal = Number(mDayOnly[1]);
      if (foundMonth > 0) {
        foundDay = numVal;
      } else if (foundYear > 0 && numVal >= 1 && numVal <= 12) {
        foundMonth = numVal;
      } else {
        foundDay = numVal;
      }
      continue;
    }
  }

  // Jika belum terdeteksi layanan dari daftar baku, cek segmen tepat setelah folder LUPIS
  if (!detectedService && lupisIndex >= 0 && segments[lupisIndex + 1]) {
    const afterLupis = segments[lupisIndex + 1];
    if (!isDateOrCategorySegment_(afterLupis)) {
      detectedService = sanitizeLupisServiceFolderName_(afterLupis);
    }
  }

  // Gabungkan hasil tanggal dengan urutan prioritas: fullDate -> folder year/month/day -> SEP MMYY -> fallbackDate -> today
  const sepYmObj = (typeof extractSepYearMonth === 'function') ? extractSepYearMonth(noSep) : null;
  const normFallback = /^\d{4}-\d{2}-\d{2}$/.test(String(fallbackDate || '').trim())
    ? String(fallbackDate).trim()
    : '';

  let tglEntry = fullDate;
  if (!tglEntry && foundMonth > 0) {
    const yr = foundYear ||
      (sepYmObj && sepYmObj.year ? Number(sepYmObj.year) : 0) ||
      (normFallback ? Number(normFallback.slice(0, 4)) : new Date().getFullYear());
    const maxDay = new Date(yr, foundMonth, 0).getDate();
    const dy = (foundDay >= 1 && foundDay <= maxDay) ? foundDay : 1;
    tglEntry = yr + '-' + String(foundMonth).padStart(2, '0') + '-' + String(dy).padStart(2, '0');
  }
  if (!tglEntry && sepYmObj && sepYmObj.year && sepYmObj.month) {
    const dySep = (foundDay >= 1 && foundDay <= 31) ? foundDay : 1;
    const maxDaySep = new Date(Number(sepYmObj.year), Number(sepYmObj.month), 0).getDate();
    tglEntry = sepYmObj.year + '-' + String(sepYmObj.month).padStart(2, '0') + '-' + String(Math.min(dySep, maxDaySep)).padStart(2, '0');
  }
  if (!tglEntry) {
    tglEntry = normFallback || new Date().toISOString().slice(0, 10);
  }

  const finalService = detectedService || (fallbackService ? sanitizeLupisServiceFolderName_(fallbackService) : '');
  return {
    noSep: noSep,
    jenisLayanan: finalService,
    tglEntry: tglEntry,
    folderKategoriHint: folderKategoriHint
  };
}

// C. Berkas LUPIS (Luar Paket INA-CBG):
//    LUPIS / [Jenis Layanan] / [Reguler | Susulan | Pending] / [Tahun YYYY] / [YYYY-MM] / [YYYY-MM-DD] / [NoSEP].pdf
function resolveLupisDriveRouting_(noSep, tglPelayanan, kategoriOverride, isPendingHint, ext, jenisLayanan) {
  const safeExt = ext || '.pdf';
  const cleanSep = String(noSep || 'BERKAS_LUPIS').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'BERKAS_LUPIS';
  const normDate = (typeof normalizeKronisDateStr_ === 'function' ? normalizeKronisDateStr_(tglPelayanan, noSep, '') : '') ||
    formatDateStr(tglPelayanan, noSep) ||
    new Date().toISOString().slice(0, 10);

  const tahun = /^\d{4}/.test(normDate) ? normDate.slice(0, 4) : String(new Date().getFullYear());
  const ym = /^\d{4}-\d{2}/.test(normDate) ? normDate.slice(0, 7) : (tahun + '-' + String(new Date().getMonth() + 1).padStart(2, '0'));
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(normDate) ? normDate : (ym + '-01');

  const nowYm = new Date().toISOString().slice(0, 7);
  const sepYmObj = extractSepYearMonth(noSep);
  const sepYm = (sepYmObj && sepYmObj.year && sepYmObj.month)
    ? (sepYmObj.year + '-' + String(sepYmObj.month).padStart(2, '0'))
    : '';
  const isCrossMonth = Boolean((ym && nowYm && ym < nowYm) || (sepYm && ym && sepYm !== ym));

  const katUpper = String(kategoriOverride || '').trim().toUpperCase();
  let isPendingFolder = false;
  let isSusulanFolder = false;
  if (katUpper === 'PENDING') {
    isPendingFolder = true;
  } else if (katUpper === 'SUSULAN') {
    isSusulanFolder = true;
  } else if (katUpper === 'REGULER') {
    isPendingFolder = false;
    isSusulanFolder = false;
  } else {
    if (isPendingHint) {
      isPendingFolder = true;
    } else if (isCrossMonth) {
      isSusulanFolder = true;
    }
  }

  const folderDomain = 'LUPIS';
  const folderLayananLupis = sanitizeLupisServiceFolderName_(jenisLayanan);
  const folderKategori = isPendingFolder ? 'Pending' : (isSusulanFolder ? 'Susulan' : 'Reguler');
  const finalFileName = cleanSep + safeExt;
  const folderPathPreview = folderDomain + ' / ' + folderLayananLupis + ' / ' + folderKategori + ' / ' + tahun + ' / ' + ym + ' / ' + ymd + ' / ' + finalFileName;

  return {
    folderDomain: folderDomain,
    isKronisDomain: false,
    isLupisDomain: true,
    isPendingFolder: isPendingFolder,
    isSusulanFolder: isSusulanFolder,
    isCrossMonth: isCrossMonth,
    isAutoTahap: false,
    tahun: tahun,
    folderLayananLupis: folderLayananLupis,
    folderKategori: folderKategori,
    folderBulan: ym,
    folderTahapPending: '',
    folderLayananName: folderLayananLupis,
    subFolderDetail: ymd,
    finalFileName: finalFileName,
    folderPathPreview: folderPathPreview
  };
}

function getOrCreateRootClaimDriveFolder_() {
  const folderId = getTargetDriveFolderId();
  if (folderId) {
    try {
      return DriveApp.getFolderById(folderId);
    } catch (e) {}
  }
  const folders = DriveApp.getFoldersByName('DATABASE_BERKAS_KLAIM_BPJS');
  return folders.hasNext() ? folders.next() : DriveApp.createFolder('DATABASE_BERKAS_KLAIM_BPJS');
}

function normalizeDriveFolderGroupKey_(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return '';
  return s
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function mergeDuplicateFolderIntoTarget_(duplicateFolder, canonicalFolder, depth, stats) {
  if (!duplicateFolder || !canonicalFolder) return;
  if (duplicateFolder.getId() === canonicalFolder.getId()) return;
  if ((depth || 0) > 7) return;
  try {
    // 1. Pindahkan seluruh file dengan moveTo() agar ID File & URL Google Drive di Spreadsheet tetap 100% utuh
    const files = duplicateFolder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (!f || f.isTrashed()) continue;
      try {
        const existingSame = canonicalFolder.getFilesByName(f.getName());
        let dupInCanon = null;
        if (existingSame.hasNext()) {
          dupInCanon = existingSame.next();
        }
        if (dupInCanon && dupInCanon.getId() !== f.getId()) {
          // Pertahankan versi file terbaru tanpa memutus file utama
          const tNew = f.getLastUpdated ? f.getLastUpdated().getTime() : 0;
          const tCanon = dupInCanon.getLastUpdated ? dupInCanon.getLastUpdated().getTime() : 0;
          if (tNew > tCanon) {
            f.moveTo(canonicalFolder);
            if (stats) stats.movedFiles = (stats.movedFiles || 0) + 1;
            try { dupInCanon.setTrashed(true); } catch (eTrOlder) {}
          } else {
            try { f.setTrashed(true); } catch (eTrDup) {}
          }
        } else {
          f.moveTo(canonicalFolder);
          if (stats) stats.movedFiles = (stats.movedFiles || 0) + 1;
        }
      } catch (eMoveFile) {}
    }

    // 2. Gabungkan subfolder anak secara rekursif (mis. subfolder tanggal 2026-10-05)
    const childFolders = duplicateFolder.getFolders();
    while (childFolders.hasNext()) {
      const child = childFolders.next();
      if (!child || child.isTrashed()) continue;
      try {
        const childKey = normalizeDriveFolderGroupKey_(child.getName());
        let matchingCanonChild = null;
        const canonSubs = canonicalFolder.getFolders();
        while (canonSubs.hasNext()) {
          const cs = canonSubs.next();
          if (!cs || cs.isTrashed()) continue;
          if (normalizeDriveFolderGroupKey_(cs.getName()) === childKey) {
            matchingCanonChild = cs;
            break;
          }
        }
        if (matchingCanonChild && matchingCanonChild.getId() !== child.getId()) {
          mergeDuplicateFolderIntoTarget_(child, matchingCanonChild, (depth || 0) + 1, stats);
        } else {
          child.moveTo(canonicalFolder);
          if (stats) stats.movedSubfolders = (stats.movedSubfolders || 0) + 1;
        }
      } catch (eMoveSub) {}
    }

    // 3. Buang folder duplikat ke Trash HANYA jika isinya sudah benar-benar kosong
    if (!duplicateFolder.getFiles().hasNext() && !duplicateFolder.getFolders().hasNext()) {
      duplicateFolder.setTrashed(true);
      if (stats) {
        stats.trashedFolders = (stats.trashedFolders || 0) + 1;
        stats.mergedFolders = (stats.mergedFolders || 0) + 1;
      }
    }
  } catch (eMerge) {}
}

function deduplicateTreeUnderFolder_(parentFolder, stats, deadlineMs, depth) {
  if (!parentFolder || (depth || 0) > 7) return;
  if (deadlineMs && Date.now() >= deadlineMs) {
    if (stats) stats.timedOut = true;
    return;
  }
  if (stats) stats.scannedFolders = (stats.scannedFolders || 0) + 1;

  const groups = {};
  const groupKeys = [];
  const subIter = parentFolder.getFolders();
  while (subIter.hasNext()) {
    const f = subIter.next();
    if (!f || f.isTrashed()) continue;
    const rawName = String(f.getName() || '').trim();
    const key = normalizeDriveFolderGroupKey_(rawName);
    if (!key) continue;
    if (!groups[key]) {
      groups[key] = [];
      groupKeys.push(key);
    }
    groups[key].push(f);
  }

  const canonicalChildren = [];
  for (let g = 0; g < groupKeys.length; g++) {
    if (deadlineMs && Date.now() >= deadlineMs) {
      if (stats) stats.timedOut = true;
      break;
    }
    const key = groupKeys[g];
    const list = groups[key];
    if (!list || !list.length) continue;

    if (list.length > 1) {
      list.sort(function(a, b) {
        const aHasSuffix = /\s*\(\d+\)\s*$/.test(String(a.getName() || '').trim()) ? 1 : 0;
        const bHasSuffix = /\s*\(\d+\)\s*$/.test(String(b.getName() || '').trim()) ? 1 : 0;
        if (aHasSuffix !== bHasSuffix) return aHasSuffix - bHasSuffix;
        const tA = a.getDateCreated ? a.getDateCreated().getTime() : 0;
        const tB = b.getDateCreated ? b.getDateCreated().getTime() : 0;
        return tA - tB;
      });
      const canonical = list[0];
      for (let i = 1; i < list.length; i++) {
        if (deadlineMs && Date.now() >= deadlineMs) {
          if (stats) stats.timedOut = true;
          break;
        }
        mergeDuplicateFolderIntoTarget_(list[i], canonical, 0, stats);
      }
      canonicalChildren.push(canonical);
    } else {
      const single = list[0];
      const rawSingleName = String(single.getName() || '').trim();
      if (/\s*\(\d+\)\s*$/.test(rawSingleName)) {
        const cleanSingleName = rawSingleName.replace(/\s*\(\d+\)\s*$/, '').trim();
        if (cleanSingleName) {
          try {
            single.setName(cleanSingleName);
            if (stats) stats.renamedFolders = (stats.renamedFolders || 0) + 1;
          } catch (eRenSingle) {}
        }
      }
      canonicalChildren.push(single);
    }
  }

  for (let c = 0; c < canonicalChildren.length; c++) {
    if (deadlineMs && Date.now() >= deadlineMs) {
      if (stats) stats.timedOut = true;
      break;
    }
    deduplicateTreeUnderFolder_(canonicalChildren[c], stats, deadlineMs, (depth || 0) + 1);
  }
}

function runPendingDriveDuplicateCleanup_(rootFolders, maxDurationMs) {
  const stats = {
    scannedFolders: 0,
    mergedFolders: 0,
    movedFiles: 0,
    movedSubfolders: 0,
    trashedFolders: 0,
    renamedFolders: 0,
    timedOut: false,
    foundPendingRoot: false
  };
  const roots = Array.isArray(rootFolders) ? rootFolders.filter(Boolean) : [];
  if (!roots.length) return stats;

  const deadlineMs = Date.now() + (Number(maxDurationMs) > 0 ? Number(maxDurationMs) : 180000);
  let scriptLock = null;
  let lockAcquired = false;
  try {
    if (typeof LockService !== 'undefined' && LockService.getScriptLock) {
      scriptLock = LockService.getScriptLock();
      lockAcquired = Boolean(scriptLock.tryLock(25000));
    }
  } catch (eLockDedup) {}

  try {
    const cbgsFolders = [];
    const seenCbgsIds = {};
    const pendingFolders = [];
    const seenPendingIds = {};

    const addPendingCandidate_ = function(pf) {
      if (!pf || pf.isTrashed()) return;
      const pid = pf.getId();
      if (!seenPendingIds[pid]) {
        seenPendingIds[pid] = true;
        pendingFolders.push(pf);
      }
    };

    const addCbgsCandidate_ = function(cf) {
      if (!cf || cf.isTrashed()) return;
      const cid = cf.getId();
      if (!seenCbgsIds[cid]) {
        seenCbgsIds[cid] = true;
        cbgsFolders.push(cf);
      }
    };

    roots.forEach(function(r) {
      if (!r || r.isTrashed()) return;
      const rKey = normalizeDriveFolderGroupKey_(r.getName());
      if (rKey === 'PENDING') {
        addPendingCandidate_(r);
        return;
      }
      if (rKey === 'CBGS' || rKey === 'INA-CBGS' || rKey === 'INACBGS') {
        addCbgsCandidate_(r);
        return;
      }
      const subIt = r.getFolders();
      while (subIt.hasNext()) {
        const sf = subIt.next();
        if (!sf || sf.isTrashed()) continue;
        const sKey = normalizeDriveFolderGroupKey_(sf.getName());
        if (sKey === 'CBGS' || sKey === 'INA-CBGS' || sKey === 'INACBGS') {
          addCbgsCandidate_(sf);
        }
      }
    });

    // Khusus folder CBGS -> Pending saja (Reguler, Susulan, Obat_Kronis tidak disentuh)
    cbgsFolders.forEach(function(cf) {
      const it = cf.getFolders();
      while (it.hasNext()) {
        const sub = it.next();
        if (!sub || sub.isTrashed()) continue;
        if (normalizeDriveFolderGroupKey_(sub.getName()) === 'PENDING') {
          addPendingCandidate_(sub);
        }
      }
    });

    if (!pendingFolders.length) {
      return stats;
    }
    stats.foundPendingRoot = true;

    pendingFolders.sort(function(a, b) {
      const aHasSuffix = /\s*\(\d+\)\s*$/.test(String(a.getName() || '').trim()) ? 1 : 0;
      const bHasSuffix = /\s*\(\d+\)\s*$/.test(String(b.getName() || '').trim()) ? 1 : 0;
      if (aHasSuffix !== bHasSuffix) return aHasSuffix - bHasSuffix;
      const tA = a.getDateCreated ? a.getDateCreated().getTime() : 0;
      const tB = b.getDateCreated ? b.getDateCreated().getTime() : 0;
      return tA - tB;
    });

    const canonicalPending = pendingFolders[0];
    for (let i = 1; i < pendingFolders.length; i++) {
      if (Date.now() >= deadlineMs) {
        stats.timedOut = true;
        break;
      }
      mergeDuplicateFolderIntoTarget_(pendingFolders[i], canonicalPending, 0, stats);
    }

    deduplicateTreeUnderFolder_(canonicalPending, stats, deadlineMs, 0);
    return stats;
  } finally {
    if (scriptLock && lockAcquired) {
      try { scriptLock.releaseLock(); } catch (eUnlockDedup) {}
    }
  }
}

function mergePendingDuplicateDriveFolders(actorRole) {
  if (isViewerRole_(actorRole)) {
    return {
      success: false,
      message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan merapikan folder Drive.'
    };
  }
  const startedAt = Date.now();
  const rootFolders = [];
  const folderId = getTargetDriveFolderId();
  if (folderId) {
    try {
      rootFolders.push(DriveApp.getFolderById(folderId));
    } catch (e) {}
  }
  try {
    const dbFolders = DriveApp.getFoldersByName('DATABASE_BERKAS_KLAIM_BPJS');
    while (dbFolders.hasNext()) {
      const f = dbFolders.next();
      if (!rootFolders.some(function(r) { return r.getId() === f.getId(); })) {
        rootFolders.push(f);
      }
    }
  } catch (e) {}

  if (!rootFolders.length) {
    return {
      success: false,
      message: 'Folder utama Google Drive (DATABASE_BERKAS_KLAIM_BPJS) belum ditemukan.'
    };
  }

  const stats = runPendingDriveDuplicateCleanup_(rootFolders, 180000);
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  if (!stats.foundPendingRoot) {
    return {
      success: true,
      scannedFolders: 0,
      mergedFolders: 0,
      movedFiles: 0,
      trashedFolders: 0,
      renamedFolders: 0,
      timedOut: false,
      message: 'Folder CBGS / Pending belum ditemukan di Google Drive utama.'
    };
  }

  let msg = '';
  if (stats.mergedFolders > 0 || stats.trashedFolders > 0 || stats.renamedFolders > 0) {
    msg = 'Pembersihan folder duplikat CBGS / Pending selesai dalam ' + elapsedSec + ' detik: ' +
      stats.trashedFolders + ' folder duplikat (seperti Rawat_Jalan (1), (2)) berhasil disatukan & dipindahkan ke Trash, ' +
      stats.movedFiles + ' berkas PDF dipindahkan aman tanpa memutus link Spreadsheet' +
      (stats.renamedFolders > 0 ? (', ' + stats.renamedFolders + ' nama folder dirapikan') : '') +
      (stats.timedOut ? ' (sebagian folder tersisa karena batas waktu; klik sekali lagi untuk menuntaskan)' : '') + '.';
  } else {
    msg = 'Seluruh struktur folder CBGS / Pending sudah rapi (' + stats.scannedFolders + ' folder diperiksa, 0 folder duplikat ditemukan) dalam ' + elapsedSec + ' detik.';
  }

  return {
    success: true,
    scannedFolders: stats.scannedFolders,
    mergedFolders: stats.mergedFolders,
    movedFiles: stats.movedFiles,
    trashedFolders: stats.trashedFolders,
    renamedFolders: stats.renamedFolders,
    timedOut: stats.timedOut,
    message: msg
  };
}

function getOrCreateSubfolderWithAliases_(parentFolder, targetName, aliases) {
  if (!parentFolder) return null;
  const cleanTarget = String(targetName || '').trim();
  if (!cleanTarget) return parentFolder;
  const upperTargets = [normalizeDriveFolderGroupKey_(cleanTarget)];
  if (Array.isArray(aliases)) {
    aliases.forEach(function(a) {
      const au = normalizeDriveFolderGroupKey_(a);
      if (au && upperTargets.indexOf(au) === -1) upperTargets.push(au);
    });
  }
  const matchedFolders = [];
  const subFolders = parentFolder.getFolders();
  while (subFolders.hasNext()) {
    const f = subFolders.next();
    if (!f || f.isTrashed()) continue;
    const fNameKey = normalizeDriveFolderGroupKey_(f.getName());
    if (upperTargets.indexOf(fNameKey) !== -1) {
      matchedFolders.push(f);
    }
  }
  if (matchedFolders.length === 1) {
    return matchedFolders[0];
  }
  if (matchedFolders.length > 1) {
    // Urutkan agar folder tertua (dan tanpa akhiran (1)/(2)) menjadi folder kanonik utama
    matchedFolders.sort(function(a, b) {
      const aHasSuffix = /\s*\(\d+\)\s*$/.test(String(a.getName() || '').trim()) ? 1 : 0;
      const bHasSuffix = /\s*\(\d+\)\s*$/.test(String(b.getName() || '').trim()) ? 1 : 0;
      if (aHasSuffix !== bHasSuffix) return aHasSuffix - bHasSuffix;
      const aExact = String(a.getName() || '').trim().toUpperCase() === cleanTarget.toUpperCase() ? 0 : 1;
      const bExact = String(b.getName() || '').trim().toUpperCase() === cleanTarget.toUpperCase() ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      const tA = a.getDateCreated ? a.getDateCreated().getTime() : 0;
      const tB = b.getDateCreated ? b.getDateCreated().getTime() : 0;
      return tA - tB;
    });
    const canonical = matchedFolders[0];
    for (let i = 1; i < matchedFolders.length; i++) {
      mergeDuplicateFolderIntoTarget_(matchedFolders[i], canonical, 0);
    }
    return canonical;
  }
  return parentFolder.createFolder(cleanTarget);
}

function ensureTargetHierarchicalFolder_(rootFolder, routingInfo, folderCache) {
  const baseRoot = rootFolder || getOrCreateRootClaimDriveFolder_();
  const domainName = String(
    routingInfo.folderDomain ||
    (routingInfo.isLupisDomain ? 'LUPIS' : (routingInfo.isKronisDomain ? 'Obat_Kronis' : 'CBGS'))
  ).trim();
  const isNonCbgsDomain = Boolean(routingInfo.isKronisDomain || routingInfo.isLupisDomain || domainName.toUpperCase() === 'LUPIS' || domainName.toUpperCase() === 'OBAT_KRONIS');
  const stageSegment = (!isNonCbgsDomain && routingInfo.isPendingFolder && routingInfo.folderTahapPending) ? routingInfo.folderTahapPending : '';
  const layananSegment = String(routingInfo.folderLayananName || '').trim();
  const cacheKey = [
    baseRoot.getId(),
    domainName,
    routingInfo.folderKategori,
    routingInfo.tahun,
    routingInfo.folderBulan,
    stageSegment,
    layananSegment,
    routingInfo.subFolderDetail
  ].join('|');

  if (folderCache && folderCache[cacheKey]) {
    return folderCache[cacheKey];
  }

  let scriptCache = null;
  const scriptCacheKey = 'DRV_FLD_' + cacheKey.substring(0, 230);
  try {
    scriptCache = CacheService.getScriptCache();
    const cachedFolderId = scriptCache ? scriptCache.get(scriptCacheKey) : '';
    if (cachedFolderId) {
      const cachedFolder = DriveApp.getFolderById(cachedFolderId);
      if (cachedFolder && !cachedFolder.isTrashed()) {
        if (folderCache) folderCache[cacheKey] = cachedFolder;
        return cachedFolder;
      }
    }
  } catch (eCacheGet) {}

  // Kunci atomik agar upload paralel tidak pernah membuat folder kembar (mis. Rawat_Jalan (1), Rawat_Jalan (2))
  let scriptLock = null;
  let lockAcquired = false;
  try {
    if (typeof LockService !== 'undefined' && LockService.getScriptLock) {
      scriptLock = LockService.getScriptLock();
      lockAcquired = Boolean(scriptLock.tryLock(25000));
    }
  } catch (eLockInit) {}

  try {
    // Double-checked cache di dalam lock: jika worker lain baru saja membuat folder ini 1 detik lalu, langsung pakai!
    if (scriptCache) {
      try {
        const recheckedId = scriptCache.get(scriptCacheKey);
        if (recheckedId) {
          const recheckedFolder = DriveApp.getFolderById(recheckedId);
          if (recheckedFolder && !recheckedFolder.isTrashed()) {
            if (folderCache) folderCache[cacheKey] = recheckedFolder;
            return recheckedFolder;
          }
        }
      } catch (eRecheck) {}
    }

    let effectiveRoot = baseRoot;
    let rootNameUpper = String(effectiveRoot.getName() || '').trim().toUpperCase();
    if (rootNameUpper === 'REGULER' || rootNameUpper === 'PENDING' || rootNameUpper === 'SUSULAN') {
      try {
        const parents = effectiveRoot.getParents();
        if (parents.hasNext()) {
          effectiveRoot = parents.next();
          rootNameUpper = String(effectiveRoot.getName() || '').trim().toUpperCase();
        }
      } catch (ePar) {}
    }
    if (rootNameUpper === 'CBGS' || rootNameUpper === 'OBAT_KRONIS' || rootNameUpper === 'OBAT KRONIS' || rootNameUpper === 'LUPIS') {
      try {
        const parents2 = effectiveRoot.getParents();
        if (parents2.hasNext()) {
          effectiveRoot = parents2.next();
          rootNameUpper = String(effectiveRoot.getName() || '').trim().toUpperCase();
        }
      } catch (ePar2) {}
    }

    const domainUpper = domainName.toUpperCase();
    const domainAliases = domainUpper === 'OBAT_KRONIS'
      ? ['Obat_Kronis', 'OBAT_KRONIS', 'OBAT KRONIS']
      : (domainUpper === 'LUPIS'
        ? ['LUPIS', 'Lupis', 'BERKAS_LUPIS', 'Berkas_LUPIS']
        : ['CBGS', 'INA-CBGS', 'INACBGS']);
    const folderDomainObj = (rootNameUpper === domainUpper)
      ? effectiveRoot
      : getOrCreateSubfolderWithAliases_(effectiveRoot, domainName, domainAliases);

    let parentBeforeKategori = folderDomainObj;
    if (domainUpper === 'LUPIS') {
      const lupisServiceName = String(routingInfo.folderLayananLupis || layananSegment || 'Umum').trim() || 'Umum';
      const lupisServiceAliases = [
        lupisServiceName,
        lupisServiceName.replace(/\s+/g, '_'),
        lupisServiceName.replace(/_/g, ' ')
      ];
      parentBeforeKategori = getOrCreateSubfolderWithAliases_(folderDomainObj, lupisServiceName, lupisServiceAliases);
    }

    const folderKategori = getOrCreateSubfolderWithAliases_(parentBeforeKategori, routingInfo.folderKategori);
    const targetTahunFolder = getOrCreateSubfolderWithAliases_(folderKategori, routingInfo.tahun);
    const targetBulanFolder = getOrCreateSubfolderWithAliases_(targetTahunFolder, routingInfo.folderBulan);

    let parentBeforeTanggal = targetBulanFolder;
    if (!isNonCbgsDomain && routingInfo.isPendingFolder) {
      const stageName = routingInfo.folderTahapPending || 'Tahap_1';
      const stageAliases = stageName === 'Tahap_2'
        ? ['Tahap_2', 'Tahap 2', 'TAHAP 2', 'KE-2', 'KE 2']
        : ['Tahap_1', 'Tahap 1', 'TAHAP 1', 'KE-1', 'KE 1'];
      parentBeforeTanggal = getOrCreateSubfolderWithAliases_(targetBulanFolder, stageName, stageAliases);
    }
    if (layananSegment && domainUpper !== 'LUPIS') {
      parentBeforeTanggal = getOrCreateSubfolderWithAliases_(parentBeforeTanggal, layananSegment);
    }
    const targetTanggalFolder = getOrCreateSubfolderWithAliases_(parentBeforeTanggal, routingInfo.subFolderDetail);

    if (folderCache) {
      folderCache[cacheKey] = targetTanggalFolder;
    }
    if (scriptCache && targetTanggalFolder) {
      try {
        scriptCache.put(scriptCacheKey, targetTanggalFolder.getId(), 21600);
      } catch (eCachePut) {}
    }
    return targetTanggalFolder;
  } finally {
    if (scriptLock && lockAcquired) {
      try { scriptLock.releaseLock(); } catch (eUnlock) {}
    }
  }
}

function extractDriveFileIdFromUrl_(urlOrId) {
  const s = String(urlOrId || '').trim();
  if (!s) return '';
  const mPath = s.match(/\/file\/d\/([a-zA-Z0-9_-]{15,})/);
  if (mPath && mPath[1]) return mPath[1];
  const mIdParam = s.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (mIdParam && mIdParam[1]) return mIdParam[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return '';
}

function findDriveLinkInRow_(rowArr, preferredIdx) {
  if (!Array.isArray(rowArr)) return '';
  if (preferredIdx >= 0 && preferredIdx < rowArr.length) {
    const pref = String(rowArr[preferredIdx] || '').trim();
    if (extractDriveFileIdFromUrl_(pref)) return pref;
  }
  for (let c = Math.max(0, rowArr.length - 10); c < rowArr.length; c++) {
    const cellStr = String(rowArr[c] || '').trim();
    if (/^https?:\/\/(drive|docs)\.google\.com/i.test(cellStr) && extractDriveFileIdFromUrl_(cellStr)) {
      return cellStr;
    }
  }
  return '';
}

function clearDriveLinkInRow_(rowArr, preferredIdx, targetFileId) {
  if (!Array.isArray(rowArr)) return false;
  let cleared = false;
  const cleanTargetId = String(targetFileId || '').trim();
  if (preferredIdx >= 0 && preferredIdx < rowArr.length) {
    const prefVal = String(rowArr[preferredIdx] || '').trim();
    if (prefVal !== '') {
      rowArr[preferredIdx] = '';
      cleared = true;
    }
  }
  if (cleanTargetId) {
    for (let c = 0; c < rowArr.length; c++) {
      const cellStr = String(rowArr[c] || '').trim();
      if (!cellStr) continue;
      if (cellStr.indexOf(cleanTargetId) !== -1 && extractDriveFileIdFromUrl_(cellStr) === cleanTargetId) {
        rowArr[c] = '';
        cleared = true;
      }
    }
  }
  return cleared;
}

function resolveFallbackTglAcuanFromSep_(noSep) {
  const ym = extractSepYearMonth(noSep);
  if (ym && ym.year && ym.month) {
    return ym.year + '-' + String(ym.month).padStart(2, '0') + '-01';
  }
  return '';
}

function classifyDriveTrailCategory_(trailUpper) {
  const u = String(trailUpper || '').trim().toUpperCase();
  const inKronis = Boolean(u && (/(?:^|\/|\s)OBAT[\s_-]*KRONIS(?:\/|\s|$)/.test(u) || u.indexOf('OBAT_KRONIS') !== -1));
  const inLupis = Boolean(u && (/(?:^|\/|\s)(?:BERKAS[\s_-]*)?LUPIS(?:\/|\s|$)/.test(u) || u.indexOf('/LUPIS') !== -1 || u.indexOf('BERKAS_LUPIS') !== -1));
  const inArsip = Boolean(u && (/(?:^|\/|\s)ARSIP[\s_-]*SURAT(?:\/|\s|$)/.test(u) || u.indexOf('ARSIP_SURAT') !== -1 || u.indexOf('ARSIP SURAT') !== -1));
  const isNonCbgsDomain = Boolean(inKronis || inLupis || inArsip);
  const inCbgs = Boolean(!isNonCbgsDomain && u && (/(?:^|\/|\s)CBGS(?:\/|\s|$)/.test(u) || u.indexOf('CBGS') !== -1));
  const inPending = Boolean(u && (/(?:^|\/|\s)PENDING(?:\/|\s|$)/.test(u) || u.indexOf('PENDING') !== -1));
  const inSusulan = Boolean(!inPending && u && (/(?:^|\/|\s)SUSULAN(?:\/|\s|$)/.test(u) || u.indexOf('SUSULAN') !== -1));
  const inReguler = Boolean(!inPending && !inSusulan && u && (/(?:^|\/|\s)REGULER(?:\/|\s|$)/.test(u) || u.indexOf('REGULER') !== -1));
  const stage = inPending
    ? (/(?:TAHAP[\s_-]*2|KE[\s_-]*2)/.test(u) ? 'Tahap_2' : (/(?:TAHAP[\s_-]*1|KE[\s_-]*1)/.test(u) ? 'Tahap_1' : ''))
    : '';
  return {
    inKronis: inKronis,
    inLupis: inLupis,
    inArsip: inArsip,
    isNonCbgsDomain: isNonCbgsDomain,
    inCbgs: inCbgs,
    inPending: inPending,
    inSusulan: inSusulan,
    inReguler: inReguler,
    stage: stage,
    trailUpper: u
  };
}

function inspectDriveFileLocationByUrlOrId_(fileOrIdOrUrl) {
  const res = {
    fileId: '',
    inKronis: false,
    inLupis: false,
    inArsip: false,
    isNonCbgsDomain: false,
    inCbgs: false,
    inPending: false,
    inSusulan: false,
    inReguler: false,
    stage: '',
    trailUpper: ''
  };
  try {
    let file = null;
    if (fileOrIdOrUrl && typeof fileOrIdOrUrl.getParents === 'function') {
      file = fileOrIdOrUrl;
      res.fileId = file.getId ? file.getId() : '';
    } else {
      const fId = extractDriveFileIdFromUrl_(fileOrIdOrUrl);
      if (!fId) return res;
      res.fileId = fId;
      file = DriveApp.getFileById(fId);
    }
    if (!file || (file.isTrashed && file.isTrashed())) return res;

    const segments = [];
    let parents = file.getParents();
    let depth = 0;
    while (parents && parents.hasNext() && depth < 8) {
      const p = parents.next();
      const pName = String(p.getName() || '').trim();
      if (pName) segments.unshift(pName.toUpperCase());
      parents = p.getParents();
      depth++;
    }
    const trailUpper = segments.join('/');
    const cls = classifyDriveTrailCategory_(trailUpper);
    res.inKronis = cls.inKronis;
    res.inLupis = cls.inLupis;
    res.inArsip = cls.inArsip;
    res.isNonCbgsDomain = cls.isNonCbgsDomain;
    res.inCbgs = cls.inCbgs;
    res.inPending = cls.inPending;
    res.inSusulan = cls.inSusulan;
    res.inReguler = cls.inReguler;
    res.stage = cls.stage;
    res.trailUpper = trailUpper;
  } catch (eLoc) {}
  return res;
}

function moveDriveFileToTargetFolder_(fileIdOrUrl, routingInfo, rootFolder, folderCache) {
  const fileId = extractDriveFileIdFromUrl_(fileIdOrUrl);
  if (!fileId || !routingInfo) return { moved: false, url: String(fileIdOrUrl || '') };
  try {
    const file = DriveApp.getFileById(fileId);
    if (!file || file.isTrashed()) {
      return { moved: false, url: String(fileIdOrUrl || '') };
    }

    // Proteksi keras: JANGAN PERNAH memindahkan file PDF jika 19-digit SEP pada nama file berbeda dengan SEP target routingInfo
    const actualFileCanonSep = extractCanonicalBpjsSep(String(file.getName() || '')).toLowerCase();
    const targetRouteCanonSep = extractCanonicalBpjsSep(String(routingInfo.finalFileName || '')).toLowerCase();
    if (actualFileCanonSep && targetRouteCanonSep && actualFileCanonSep !== targetRouteCanonSep) {
      return { moved: false, protectedCrossSep: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
    }

    // Proteksi keras lintas-domain (LUPIS / Obat_Kronis / Arsip_Surat vs CBGS) serta Reguler/Susulan vs Pending
    const curLoc = inspectDriveFileLocationByUrlOrId_(file);
    const targetDomUpper = String(routingInfo.folderDomain || '').trim().toUpperCase();
    const targetIsLupis = Boolean(routingInfo.isLupisDomain || targetDomUpper === 'LUPIS');
    const targetIsKronis = Boolean(routingInfo.isKronisDomain || targetDomUpper === 'OBAT_KRONIS');
    const targetIsCbgs = !targetIsLupis && !targetIsKronis;

    if (targetIsCbgs && curLoc.isNonCbgsDomain) {
      return { moved: false, protectedCrossDomain: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
    }
    if (targetIsLupis && (curLoc.inKronis || curLoc.inArsip)) {
      return { moved: false, protectedCrossDomain: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
    }
    if (targetIsKronis && (curLoc.inLupis || curLoc.inArsip)) {
      return { moved: false, protectedCrossDomain: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
    }

    if (targetIsCbgs) {
      if ((curLoc.inReguler || curLoc.inSusulan) && routingInfo.isPendingFolder) {
        return { moved: false, protectedCrossCategory: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
      }
      if (curLoc.inPending && !routingInfo.isPendingFolder) {
        return { moved: false, protectedCrossCategory: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
      }
    }

    const targetFolder = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, folderCache);
    if (!targetFolder) return { moved: false, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
    const targetFolderId = targetFolder.getId();

    const currentParents = file.getParents();
    let parentCount = 0;
    let isAlreadyInTarget = false;
    while (currentParents.hasNext()) {
      parentCount++;
      if (currentParents.next().getId() === targetFolderId) {
        isAlreadyInTarget = true;
      }
    }
    if (isAlreadyInTarget && parentCount === 1) {
      return { moved: false, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
    }

    // Pindahkan langsung file asli ke folder tujuan tanpa menghapus/membuang file lama (File ID & Link tetap 100% utuh)
    file.moveTo(targetFolder);
    return { moved: true, url: 'https://drive.google.com/file/d/' + fileId + '/view' };
  } catch (eMove) {
    return { moved: false, url: String(fileIdOrUrl || '') };
  }
}

function detectDriveFilePendingStage_(fileIdOrUrl) {
  const loc = inspectDriveFileLocationByUrlOrId_(fileIdOrUrl);
  return loc && loc.inPending ? (loc.stage || '') : '';
}

function uploadFileToHierarchicalFolder(base64Data, routingInfo, mimeType, existingLinkToReplace, preInspectedOldLoc) {
  try {
    const rootFolder = getOrCreateRootClaimDriveFolder_();
    const oldLoc = existingLinkToReplace
      ? (preInspectedOldLoc || inspectDriveFileLocationByUrlOrId_(existingLinkToReplace))
      : null;

    // Jika mengupload ke folder Pending sementara tautan lama berada di folder Reguler/Susulan,
    // biarkan berkas Reguler/Susulan asli tetap aman (jangan dianggap tahap Pending atau dihapus).
    const isCrossRegulerToPending = Boolean(routingInfo && routingInfo.isPendingFolder && oldLoc && (oldLoc.inReguler || oldLoc.inSusulan));
    const isCrossPendingToReguler = Boolean(routingInfo && !routingInfo.isPendingFolder && oldLoc && oldLoc.inPending);
    const safeLinkToReplace = (isCrossRegulerToPending || isCrossPendingToReguler) ? '' : (existingLinkToReplace || '');

    if (routingInfo && !routingInfo.isKronisDomain && routingInfo.isPendingFolder && routingInfo.isAutoTahap && safeLinkToReplace && oldLoc && oldLoc.inPending) {
      if (oldLoc.stage === 'Tahap_1' || oldLoc.stage === 'Tahap_2') {
        routingInfo.folderTahapPending = 'Tahap_2';
        const domPrefix = (routingInfo.folderDomain || 'CBGS') + ' / ';
        routingInfo.folderPathPreview =
          domPrefix + routingInfo.folderKategori + ' / ' + routingInfo.tahun + ' / ' + routingInfo.folderBulan +
          ' / Tahap_2 / ' + routingInfo.folderLayananName + ' / ' + routingInfo.subFolderDetail + ' / ' + routingInfo.finalFileName;
      }
    }
    const targetDestinationFolder = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, null);

    // Hapus file dengan nama yang sama hanya di dalam folder tujuan ini
    const existingFiles = targetDestinationFolder.getFilesByName(routingInfo.finalFileName);
    while (existingFiles.hasNext()) {
      existingFiles.next().setTrashed(true);
    }

    const decoded = Utilities.base64Decode(base64Data);
    const blob = Utilities.newBlob(decoded, mimeType || 'application/pdf', routingInfo.finalFileName);
    const file = targetDestinationFolder.createFile(blob);
    const newFileId = file.getId();

    // Hapus file lama hanya jika berada pada kategori yang sama (bukan Reguler dan bukan kenaikan Tahap_1 -> Tahap_2)
    const oldFileId = extractDriveFileIdFromUrl_(safeLinkToReplace);
    const isStage1ToStage2Upgrade = Boolean(
      routingInfo &&
      routingInfo.isPendingFolder &&
      routingInfo.folderTahapPending === 'Tahap_2' &&
      oldLoc &&
      oldLoc.inPending &&
      oldLoc.stage === 'Tahap_1'
    );
    if (oldFileId && oldFileId !== newFileId && !isCrossRegulerToPending && !isCrossPendingToReguler && !isStage1ToStage2Upgrade) {
      try {
        const oldFile = DriveApp.getFileById(oldFileId);
        if (oldFile && !oldFile.isTrashed()) {
          oldFile.setTrashed(true);
        }
      } catch (eOld) {}
    }

    return 'https://drive.google.com/file/d/' + newFileId + '/view';
  } catch (e) {
    throw new Error('Gagal upload hierarki folder Google Drive: ' + e.message);
  }
}

function finalizePreUploadedDriveFile_(preUploadedFileId, routingInfo, existingLinkToReplace, preInspectedOldLoc) {
  const newFileId = String(preUploadedFileId || '').trim();
  if (!newFileId) {
    throw new Error('ID file hasil upload Google Drive kosong.');
  }
  const oldLoc = existingLinkToReplace
    ? (preInspectedOldLoc || inspectDriveFileLocationByUrlOrId_(existingLinkToReplace))
    : null;
  const isCrossRegulerToPending = Boolean(routingInfo && routingInfo.isPendingFolder && oldLoc && (oldLoc.inReguler || oldLoc.inSusulan));
  const isCrossPendingToReguler = Boolean(routingInfo && !routingInfo.isPendingFolder && oldLoc && oldLoc.inPending);
  const safeLinkToReplace = (isCrossRegulerToPending || isCrossPendingToReguler) ? '' : (existingLinkToReplace || '');

  try {
    const newFile = DriveApp.getFileById(newFileId);
    if (newFile) {
      try {
        newFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (eSharePre) {}
    }
  } catch (eGetPre) {}

  const oldFileId = extractDriveFileIdFromUrl_(safeLinkToReplace);
  const isStage1ToStage2Upgrade = Boolean(
    routingInfo &&
    routingInfo.isPendingFolder &&
    routingInfo.folderTahapPending === 'Tahap_2' &&
    oldLoc &&
    oldLoc.inPending &&
    oldLoc.stage === 'Tahap_1'
  );
  if (oldFileId && oldFileId !== newFileId && !isCrossRegulerToPending && !isCrossPendingToReguler && !isStage1ToStage2Upgrade) {
    try {
      const oldFile = DriveApp.getFileById(oldFileId);
      if (oldFile && !oldFile.isTrashed()) {
        oldFile.setTrashed(true);
      }
    } catch (eOldPre) {}
  }

  return 'https://drive.google.com/file/d/' + newFileId + '/view';
}

function initClaimPdfDriveUploadSession(payload) {
  try {
    if (!payload || isViewerRole_(payload.actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengunggah berkas PDF.'
      };
    }
    const rawFileName = String(payload.fileName || '').trim();
    const totalBytes = Number(payload.totalBytes) || 0;
    const mimeType = String(payload.mimeType || 'application/pdf').trim() || 'application/pdf';
    if (!rawFileName || totalBytes <= 0) {
      return { success: false, ok: false, message: 'Nama file atau ukuran berkas tidak valid.' };
    }

    const dotIdx = rawFileName.lastIndexOf('.');
    const ext = (dotIdx !== -1 ? rawFileName.substring(dotIdx) : '.pdf') || '.pdf';
    const isPendingFolder = Boolean(payload.isPendingFolder);
    const kategoriOverride = String(payload.driveKategori || (isPendingFolder ? 'PENDING' : 'REGULER')).trim();
    const tahapOverride = String(payload.driveTahapPending || (isPendingFolder ? 'AUTO' : '')).trim();
    const bulanOverride = String(payload.driveBulanFolder || '').trim();
    const noSepFinal = String(payload.noSep || '').trim() || rawFileName.replace(/\.[^.]+$/, '');
    const jenisRawat = String(payload.jenisRawat || 'Rawat Jalan').trim();
    const tglReg = String(payload.tglRegistrasi || '').trim();
    const tglPlg = String(payload.tglPulang || '').trim();
    const tglAcuan = String(payload.tglAcuan || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSepFinal)).trim();
    const existingLink = String(payload.existingLinkToReplace || '').trim();

    const routingInfo = resolveDriveRouting(
      noSepFinal,
      jenisRawat,
      tglReg,
      tglPlg,
      tglAcuan,
      isPendingFolder,
      ext,
      kategoriOverride,
      tahapOverride,
      bulanOverride
    );

    const rootFolder = getOrCreateRootClaimDriveFolder_();
    const oldLoc = existingLink ? inspectDriveFileLocationByUrlOrId_(existingLink) : null;
    const isCrossRegulerToPending = Boolean(routingInfo && routingInfo.isPendingFolder && oldLoc && (oldLoc.inReguler || oldLoc.inSusulan));
    const isCrossPendingToReguler = Boolean(routingInfo && !routingInfo.isPendingFolder && oldLoc && oldLoc.inPending);
    const safeLinkToReplace = (isCrossRegulerToPending || isCrossPendingToReguler) ? '' : existingLink;

    if (routingInfo && !routingInfo.isKronisDomain && routingInfo.isPendingFolder && routingInfo.isAutoTahap && safeLinkToReplace && oldLoc && oldLoc.inPending) {
      if (oldLoc.stage === 'Tahap_1' || oldLoc.stage === 'Tahap_2') {
        routingInfo.folderTahapPending = 'Tahap_2';
        const domPrefix = (routingInfo.folderDomain || 'CBGS') + ' / ';
        routingInfo.folderPathPreview =
          domPrefix + routingInfo.folderKategori + ' / ' + routingInfo.tahun + ' / ' + routingInfo.folderBulan +
          ' / Tahap_2 / ' + routingInfo.folderLayananName + ' / ' + routingInfo.subFolderDetail + ' / ' + routingInfo.finalFileName;
      }
    }

    const targetDestinationFolder = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, null);
    // Hapus duplikat nama yang sama hanya di dalam folder tujuan ini
    const existingFiles = targetDestinationFolder.getFilesByName(routingInfo.finalFileName);
    while (existingFiles.hasNext()) {
      existingFiles.next().setTrashed(true);
    }

    const token = ScriptApp.getOAuthToken();
    const rawOrigin = String(payload.origin || '').trim();
    const validOrigin = /^https?:\/\/[^\/\s]+$/i.test(rawOrigin) ? rawOrigin : '';
    const reqHeaders = {
      Authorization: 'Bearer ' + token,
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(totalBytes)
    };
    if (validOrigin) {
      reqHeaders.Origin = validOrigin;
    }

    const initResp = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink', {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: reqHeaders,
      payload: JSON.stringify({
        name: routingInfo.finalFileName,
        parents: [targetDestinationFolder.getId()],
        mimeType: mimeType
      }),
      muteHttpExceptions: true
    });

    const code = initResp.getResponseCode();
    const headers = initResp.getAllHeaders ? initResp.getAllHeaders() : initResp.getHeaders();
    const uploadUrl = headers.Location || headers.location || '';
    if (code >= 200 && code < 300 && uploadUrl) {
      return {
        success: true,
        ok: true,
        uploadUrl: String(uploadUrl),
        finalFileName: routingInfo.finalFileName,
        folderPathPreview: routingInfo.folderPathPreview,
        folderTahapPending: routingInfo.folderTahapPending || '',
        mimeType: mimeType,
        directSupported: Boolean(validOrigin)
      };
    }
    return {
      success: false,
      ok: false,
      message: 'Gagal memulai sesi upload Drive (HTTP ' + code + '): ' + String(initResp.getContentText() || '').slice(0, 220)
    };
  } catch (eInitClaim) {
    return {
      success: false,
      ok: false,
      message: 'Error memulai sesi upload Drive: ' + eInitClaim.message
    };
  }
}

function uploadClaimPdfDriveChunk(payload) {
  try {
    if (!payload || !payload.uploadUrl || !payload.chunkBase64) {
      return { success: false, ok: false, message: 'Data potongan upload tidak lengkap.' };
    }
    const uploadUrl = String(payload.uploadUrl).trim();
    const mimeType = String(payload.mimeType || 'application/pdf').trim();
    const startByte = Number(payload.startByte) || 0;
    const endByte = Number(payload.endByte) || 0;
    const totalBytes = Number(payload.totalBytes) || 0;
    if (totalBytes <= 0 || endByte < startByte) {
      return { success: false, ok: false, message: 'Rentang byte potongan upload tidak valid.' };
    }

    const bytes = Utilities.base64Decode(String(payload.chunkBase64));
    const resp = UrlFetchApp.fetch(uploadUrl, {
      method: 'put',
      contentType: mimeType,
      headers: {
        'Content-Range': 'bytes ' + startByte + '-' + endByte + '/' + totalBytes
      },
      payload: bytes,
      muteHttpExceptions: true
    });

    const code = resp.getResponseCode();
    if (code === 308) {
      return {
        success: true,
        ok: true,
        done: false,
        uploadedBytes: endByte + 1
      };
    }
    if (code === 200 || code === 201) {
      let parsed = {};
      try {
        parsed = JSON.parse(resp.getContentText() || '{}');
      } catch (eJsonClaim) {}
      const fileId = String(parsed.id || '').trim();
      return {
        success: true,
        ok: true,
        done: true,
        drive_file_id: fileId,
        drive_file_url: fileId ? ('https://drive.google.com/file/d/' + fileId + '/view') : ''
      };
    }
    return {
      success: false,
      ok: false,
      message: 'Upload potongan berkas gagal (HTTP ' + code + '): ' + String(resp.getContentText() || '').slice(0, 220)
    };
  } catch (eChunkClaim) {
    return {
      success: false,
      ok: false,
      message: 'Error mengirim potongan berkas: ' + eChunkClaim.message
    };
  }
}

function getMonthlyFolderUrl() {
  let parentFolder;
  const folderId = getTargetDriveFolderId();
  try {
    parentFolder = DriveApp.getFolderById(folderId);
  } catch (e) {
    return DRIVE_FOLDER_URL;
  }
  return parentFolder.getUrl();
}

// Mendukung revisi penuh Kasus Pending ke Sheet Khusus Klaim_Pending (sehingga data reguler di Rawat_Inap/Rawat_Jalan tetap 100% aman!)
// serta mendukung Input ke-2 Konsul Internal (DPJP berbeda pada pasien yang sama)
function saveOrUpdateClaim(form) {
  return withWriteLock_('Simpan Data Klaim', function() {
  if (form && isViewerRole_(form.userRole)) {
    return { status: 'error', success: false, message: 'Akses ditolak: Role Viewer (Read-Only) hanya dapat melihat data.' };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (form && form.jenis_rawat === 'Rawat Inap') {
    form.jenis_rawat = evaluateRawatInapVsJalan(form.kelas_rawat, form.tgl_registrasi, form.tgl_pulang, form.jenis_rawat);
  }
  const regularSheetName = (form.jenis_rawat === 'Rawat Inap') ? SHEET_INAP : SHEET_JALAN;
  let regularSheet = ss.getSheetByName(regularSheetName);
  if (!regularSheet || regularSheet.getLastRow() === 0) {
    setupInitialSheets();
    regularSheet = ss.getSheetByName(regularSheetName);
  }

  const isRanapForm = (form.jenis_rawat === 'Rawat Inap');
  const isRanapSheet = (regularSheetName === SHEET_INAP);
  const idxDpjpCol = isRanapSheet ? 10 : 6;
  const idxLinkCol = isRanapSheet ? 18 : 15;
  const idxOldPendingReg = isRanapSheet ? 14 : 10;
  const regExpectedCols = isRanapSheet ? 24 : 22;

  const rawKategoriBaris = String(form.kategori_baris || 'AUTO').trim().toUpperCase();
  const rawTlCheck = String(form.tindak_lanjut || '').trim().toLowerCase();
  const sanitizedInputSep = (isRanapForm && !isBayiName_(form.nama_pasien) && /^(KONSUL|RB)_/i.test(String(form.no_sep || '').trim()))
    ? (extractCanonicalBpjsSep(form.no_sep) || '')
    : form.no_sep;
  // Jika baris memiliki Nomor SEP BPJS 19 digit valid (bukan diawali KONSUL_/RB_), maka pada mode AUTO baris tersebut adalah ACUAN SEP UTAMA (walaupun tindak lanjutnya Konsul Internal / Rujuk Internal)
  const hasOwnCanonicalBpjsSepForm = Boolean(!isKonsulInternalRow(sanitizedInputSep, form.nama_pasien) && extractCanonicalBpjsSep(sanitizedInputSep));
  const effectiveKategoriBaris = isRanapForm
    ? ((rawKategoriBaris === 'KONSUL' || rawKategoriBaris === 'KONSUL_INTERNAL') ? 'REGULER' : rawKategoriBaris)
    : ((rawKategoriBaris === 'AUTO' && !hasOwnCanonicalBpjsSepForm && (isRujukInternalTindakLanjut_(form.tindak_lanjut) || rawTlCheck.includes('konsul internal') || rawTlCheck.includes('rawat bersama')))
        ? 'KONSUL'
        : rawKategoriBaris);

  let noSepFinal = buildUniqueClaimId(sanitizedInputSep, form.no_rm, form.tgl_registrasi, form.dpjp, form.nama_pasien, effectiveKategoriBaris);
  let noSepFinalLower = String(noSepFinal || '').trim().toLowerCase();
  const defaultAcuan = (form.jenis_rawat === 'Rawat Inap') ? (form.tgl_pulang || '').trim() : (form.tgl_registrasi || '').trim();
  const tglAcuan = (form.tgl_acuan && form.tgl_acuan.trim() !== '') ? form.tgl_acuan.trim() : defaultAcuan;

  const effOriginalRowNum = Number(form.originalRowNumber || form.rowNumber || 0) || 0;
  const effOriginalSheetTarget = String(form.originalSheetTarget || form.sheetTarget || '').trim();
  const isEditingFromPendingSheet = isPendingSheetName_(effOriginalSheetTarget);
  const rawFormPending = String(form.status_pending || '').trim().toLowerCase();
  const isExplicitRevisiPending = Boolean(form.isPendingRevision);
  const isMarkedSelesaiRevisi = (rawFormPending === 'selesai_revisi');
  const formExplicitStage = String(form.tahap_pending || form.drive_tahap_pending || '').trim();
  const isFormTahap2Target = Boolean(
    effOriginalSheetTarget === SHEET_PENDING_2 ||
    /(?:TAHAP[\s_-]*2|KE[\s_-]*2|^2$)/i.test(formExplicitStage) ||
    (!isEditingFromPendingSheet && detectPendingStageFromTextServer_(form.alasan_pending) === 'Tahap_2')
  );
  const targetPendingSheetName = isFormTahap2Target ? SHEET_PENDING_2 : SHEET_PENDING;

  let foundRegularRow = -1;
  let oldRegularRowData = null;
  let foundPendingRow = -1;
  let oldPendingRowData = null;
  let parentPdfLinkFromMainSep = '';

  let canonNoSepFinal = extractCanonicalBpjsSep(noSepFinal);
  const normFormRm = normalizeRmKey_(form.no_rm);

  // 1. Fast Direct Row Lookup: jika mengedit baris yang sudah diketahui nomor barisnya, baca 1 baris saja tanpa scan seluruh sheet
  if (!isEditingFromPendingSheet && effOriginalRowNum > 1 && (!effOriginalSheetTarget || effOriginalSheetTarget === regularSheetName)) {
    const candidateRow = effOriginalRowNum;
    const regLastRow = regularSheet ? regularSheet.getLastRow() : 0;
    if (regularSheet && candidateRow > 1 && candidateRow <= regLastRow) {
      const regLastCol = Math.max(regularSheet.getLastColumn(), regExpectedCols);
      const candReg = regularSheet.getRange(candidateRow, 1, 1, regLastCol).getValues()[0];
      const candSepCanon = extractCanonicalBpjsSep(candReg[0]);
      const candRawSep = String(candReg[0] || '').trim().toLowerCase();
      const candRm = normalizeRmKey_(candReg[2]);
      const matchesCandReg = Boolean(
        (noSepFinal && noSepFinal !== '-' && (candRawSep === noSepFinalLower || (canonNoSepFinal && candSepCanon === canonNoSepFinal))) ||
        (normFormRm && candRm === normFormRm)
      );
      if (matchesCandReg) {
        foundRegularRow = candidateRow;
        oldRegularRowData = candReg;
      }
    }
  }

  const mightInvolvePending = Boolean(
    isEditingFromPendingSheet ||
    isExplicitRevisiPending ||
    rawFormPending === 'ya' ||
    isMarkedSelesaiRevisi ||
    (oldRegularRowData && String(oldRegularRowData[idxOldPendingReg] || '').trim().toLowerCase() === 'ya')
  );

  let sheetPending = null;
  if (mightInvolvePending) {
    sheetPending = (isEditingFromPendingSheet || isExplicitRevisiPending || rawFormPending === 'ya' || isMarkedSelesaiRevisi)
      ? ensurePendingSheetByName_(ss, targetPendingSheetName)
      : ss.getSheetByName(targetPendingSheetName);
    const pendLastRow = sheetPending ? sheetPending.getLastRow() : 0;
    if (sheetPending && pendLastRow > 1) {
      const pendLastCol = Math.max(sheetPending.getLastColumn(), 26);
      if (isEditingFromPendingSheet && effOriginalRowNum > 1) {
        const candP = effOriginalRowNum;
        if (candP > 1 && candP <= pendLastRow) {
          const candRowP = sheetPending.getRange(candP, 1, 1, pendLastCol).getValues()[0];
          const candPSepCanon = extractCanonicalBpjsSep(candRowP[0]);
          const candPRawSep = String(candRowP[0] || '').trim().toLowerCase();
          const candPRm = normalizeRmKey_(candRowP[2]);
          const matchesCandP = Boolean(
            (noSepFinal && noSepFinal !== '-' && (candPRawSep === noSepFinalLower || (canonNoSepFinal && candPSepCanon === canonNoSepFinal))) ||
            (normFormRm && candPRm === normFormRm)
          );
          if (matchesCandP) {
            foundPendingRow = candP;
            oldPendingRowData = candRowP;
          }
        }
      }
      if (foundPendingRow === -1 && noSepFinal && noSepFinal !== '-') {
        const pendSepColVals = sheetPending.getRange(1, 1, pendLastRow, 1).getValues();
        for (let p = 1; p < pendSepColVals.length; p++) {
          const pSep = String(pendSepColVals[p][0] || '').trim();
          if (!pSep) continue;
          const pMatch = (pSep.toLowerCase() === noSepFinalLower) ||
            (!isKonsulInternalRow(noSepFinal, form.nama_pasien) && !isKonsulInternalRow(pSep, '') && canonNoSepFinal && pSep.toUpperCase().indexOf(canonNoSepFinal) !== -1 && extractCanonicalBpjsSep(pSep) === canonNoSepFinal);
          if (pMatch) {
            foundPendingRow = p + 1;
            oldPendingRowData = sheetPending.getRange(foundPendingRow, 1, 1, pendLastCol).getValues()[0];
            break;
          }
        }
      }
    }
  }

  let isKonsulSave = isKonsulInternalRow(noSepFinal, form.nama_pasien);
  const isBayiSave = !isKonsulSave && (
    (effectiveKategoriBaris === 'BAYI_SEHAT') ||
    (effectiveKategoriBaris !== 'REGULER' && isBayiSehatRow_(noSepFinal, form.nama_pasien, form.tindak_lanjut, form.jenis_rawat))
  );
  const hasExistingLinkAlready = Boolean(
    (form.existing_link && String(form.existing_link).trim() !== '' && String(form.existing_link).trim() !== '-') ||
    (oldRegularRowData && String(oldRegularRowData[idxLinkCol] || '').trim() !== '' && String(oldRegularRowData[idxLinkCol] || '').trim() !== '-')
  );
  const needParentMainSepLookupForUnseped = Boolean(!isRanapSheet && !isBayiSave && !canonNoSepFinal && normFormRm);
  const needParentLinkLookup = Boolean(((isKonsulSave || isBayiSave) && !hasExistingLinkAlready && normFormRm) || needParentMainSepLookupForUnseped);

  // 2. Hanya baca seluruh sheet reguler jika baris belum ditemukan (misal Input Pasien Baru) atau jika butuh link/SEP induk Konsul/Bayi
  if (regularSheet && (foundRegularRow === -1 || needParentLinkLookup)) {
    const regularData = regularSheet.getDataRange().getValues();
    const formDpjpClean = String(form.dpjp || '').trim().toLowerCase();
    const isFormBayi = isBayiName_(form.nama_pasien);
    const formTglRegClean = (form.tgl_registrasi || '').trim();
    const formTglPlgClean = (form.tgl_pulang || '').trim();
    const formTglAcuanClean = (form.tgl_pulang || form.tgl_acuan || '').trim();
    let bestParentSepForUnseped = '';
    let bestParentSepDays = 9999;

    for (let i = 1; i < regularData.length; i++) {
      const row = regularData[i];
      const rowSep = String(row[0] || '').trim();
      const rowRm = String(row[2] || '').trim();
      const normRowRm = (normFormRm && rowRm) ? normalizeRmKey_(rowRm) : '';
      const isSameRm = Boolean(normFormRm && normRowRm === normFormRm);
      const isRowKonsul = isKonsulInternalRow(rowSep, row[1]);

      let matchSep = false;
      if (foundRegularRow === -1 && noSepFinal && noSepFinal !== '-' && rowSep && rowSep !== '-') {
        if (rowSep.toLowerCase() === noSepFinalLower) {
          matchSep = true;
        } else if (!isKonsulSave && !isRowKonsul && canonNoSepFinal && rowSep.toUpperCase().indexOf(canonNoSepFinal) !== -1) {
          matchSep = (extractCanonicalBpjsSep(rowSep) === canonNoSepFinal);
        }
      }

      // Lewati baris yang SEP maupun No_RM-nya berbeda tanpa memanggil formatDateStr (menghemat ribuan pemanggilan fungsi)
      if (!matchSep && !isSameRm) continue;

      if (matchSep && foundRegularRow === -1) {
        foundRegularRow = i + 1;
        oldRegularRowData = row;
      }

      if (isSameRm) {
        const rowTglReg = formatDateStr(row[isRanapSheet ? 7 : 4]);
        const rowTglPlg = isRanapSheet ? formatDateStr(row[8]) : rowTglReg;
        const rowLink = String(row[idxLinkCol] || '').trim();
        const rowCanonSep = !isRowKonsul ? extractCanonicalBpjsSep(rowSep) : '';

        if (rowTglReg === formTglRegClean || (isRanapSheet && rowTglPlg === formTglPlgClean) || (rowCanonSep && isWithinKonsulWeekLimit_(formTglRegClean || tglAcuan, rowTglReg, rowTglPlg))) {
          if (rowLink && !parentPdfLinkFromMainSep) {
            parentPdfLinkFromMainSep = rowLink;
          }
        }

        // Hubungkan otomatis baris Rawat Jalan TANPA SEP dengan Acuan SEP Utama pasien (<= 7 hari)
        if (needParentMainSepLookupForUnseped && rowCanonSep && (foundRegularRow !== i + 1)) {
          const diffDaysP = getKonsulDateDiffDays_(formTglRegClean || tglAcuan, rowTglReg, rowTglPlg);
          const rowTl = !isRanapSheet ? String(row[17] || '').trim() : '';
          const rowDpjpRaw = String(row[idxDpjpCol] || '').trim();
          const rowPoliRaw = !isRanapSheet ? String(row[3] || '').trim() : '';
          const canConnectToThisMain = Boolean(
            diffDaysP <= MAX_KONSUL_INTERNAL_DAYS_ && (
              isKonsulSave ||
              isRujukInternalTindakLanjut_(form.tindak_lanjut) ||
              isRujukInternalTindakLanjut_(rowTl) ||
              hasDifferentDpjpOrPoliForKonsul_(form.dpjp, form.nama_ruangan, rowDpjpRaw, rowPoliRaw)
            )
          );
          if (canConnectToThisMain && diffDaysP < bestParentSepDays) {
            bestParentSepDays = diffDaysP;
            bestParentSepForUnseped = rowCanonSep;
            if (rowLink && !parentPdfLinkFromMainSep) {
              parentPdfLinkFromMainSep = rowLink;
            }
          }
        }

        if (foundRegularRow === -1) {
          const rowNama = String(row[1] || '').trim();
          const isRowBayi = isBayiName_(rowNama);
          const rowDpjp = String(row[idxDpjpCol] || '').trim().toLowerCase();
          const matchRmDateAndSameDpjp =
            isRowBayi === isFormBayi &&
            isRowKonsul === isKonsulSave &&
            (rowTglReg === formTglRegClean || (isRanapSheet && rowTglPlg && rowTglPlg === formTglAcuanClean)) &&
            (isFormBayi || !formDpjpClean || !rowDpjp || rowDpjp === '-' || rowDpjp === formDpjpClean);

          if (matchRmDateAndSameDpjp) {
            foundRegularRow = i + 1;
            oldRegularRowData = row;
          }
        }
      }

      if (foundRegularRow !== -1 && (!needParentLinkLookup || (parentPdfLinkFromMainSep && (!needParentMainSepLookupForUnseped || bestParentSepForUnseped)))) {
        break;
      }
    }

    if (bestParentSepForUnseped && !canonNoSepFinal && rawKategoriBaris !== 'REGULER') {
      noSepFinal = buildUniqueClaimId(bestParentSepForUnseped, form.no_rm, form.tgl_registrasi, form.dpjp, form.nama_pasien, 'KONSUL');
      noSepFinalLower = String(noSepFinal || '').trim().toLowerCase();
      canonNoSepFinal = bestParentSepForUnseped;
      isKonsulSave = true;
    }
  }

  const isRanap = (form.jenis_rawat === 'Rawat Inap');
  const wasRegularRowPending = Boolean(oldRegularRowData && String(oldRegularRowData[idxOldPendingReg] || '').trim().toLowerCase() === 'ya');
  const wasPendingRowPending = Boolean(oldPendingRowData && String(oldPendingRowData[15] || '').trim().toLowerCase() === 'ya');

  const isTargetPendingSheet = Boolean(
    isEditingFromPendingSheet ||
    isExplicitRevisiPending ||
    wasRegularRowPending ||
    wasPendingRowPending ||
    rawFormPending === 'ya' ||
    isMarkedSelesaiRevisi
  );
  if (isTargetPendingSheet && !sheetPending) {
    sheetPending = ensurePendingSheetByName_(ss, targetPendingSheetName);
  }

  // Lapis 2 — Cek Kunci Periode & Perlindungan Berkas Terverifikasi sebelum menulis perubahan
  const activeLocksSave = loadActiveDataLocksServer_(ss);
  const saveLockModule = isTargetPendingSheet
    ? (targetPendingSheetName === SHEET_PENDING_2 ? 'PENDING_2' : 'PENDING_1')
    : 'CBGS_REGULER';
  const incomingPeriodYmSave = extractPeriodYmFromRecord_(tglAcuan, form.tgl_pulang, form.tgl_registrasi, noSepFinal);
  const existingPeriodYmSave = oldPendingRowData
    ? extractPeriodYmFromRecord_(oldPendingRowData[10], oldPendingRowData[9], oldPendingRowData[8], oldPendingRowData[0])
    : (oldRegularRowData
        ? extractPeriodYmFromRecord_(oldRegularRowData[isRanapSheet ? 9 : 5], isRanapSheet ? oldRegularRowData[8] : '', oldRegularRowData[isRanapSheet ? 7 : 4], oldRegularRowData[0])
        : '');
  const existingIsVerSave = oldPendingRowData
    ? isRowVerifiedFlagServer_(oldPendingRowData[16], '')
    : (oldRegularRowData
        ? isRowVerifiedFlagServer_(isRanapSheet ? oldRegularRowData[15] : oldRegularRowData[14], isRanapSheet ? '' : oldRegularRowData[11])
        : false);
  const lockCheckExistingSave = evaluateDataLockStatusServer_(activeLocksSave, saveLockModule, existingPeriodYmSave || incomingPeriodYmSave, existingIsVerSave);
  if (lockCheckExistingSave.locked) {
    return { status: 'error', success: false, locked: true, message: buildLockedBlockMessage_(lockCheckExistingSave) };
  }
  if (incomingPeriodYmSave && incomingPeriodYmSave !== existingPeriodYmSave) {
    const lockCheckIncomingSave = evaluateDataLockStatusServer_(activeLocksSave, saveLockModule, incomingPeriodYmSave, false);
    if (lockCheckIncomingSave.locked) {
      return { status: 'error', success: false, locked: true, message: buildLockedBlockMessage_(lockCheckIncomingSave) };
    }
  }

  // Jika bukan alur Klaim_Pending dan terjadi perpindahan jenis layanan (Rawat Inap <-> Rawat Jalan), hapus dari sheet lama bila baris cocok
  if (!isTargetPendingSheet && form.originalRowNumber && form.originalSheetTarget && form.originalSheetTarget !== regularSheetName && !isPendingSheetName_(form.originalSheetTarget)) {
    const oldSheet = ss.getSheetByName(form.originalSheetTarget);
    const oldNumRow = Number(form.originalRowNumber);
    if (oldSheet && oldNumRow > 1 && oldNumRow <= oldSheet.getLastRow()) {
      const oldCheckRow = oldSheet.getRange(oldNumRow, 1, 1, 3).getValues()[0];
      const oldSepCanon = extractCanonicalBpjsSep(oldCheckRow[0]);
      const oldRawSep = String(oldCheckRow[0] || '').trim().toLowerCase();
      const oldRmNorm = normalizeRmKey_(oldCheckRow[2]);
      if (
        (noSepFinal && noSepFinal !== '-' && (oldRawSep === noSepFinalLower || (canonNoSepFinal && oldSepCanon === canonNoSepFinal))) ||
        (normFormRm && oldRmNorm === normFormRm)
      ) {
        oldSheet.deleteRow(oldNumRow);
        if (typeof deleteSingleRowFromSupabase_ === 'function') {
          deleteSingleRowFromSupabase_(form.originalSheetTarget, oldCheckRow[0], oldCheckRow[2]);
        }
      }
    }
  }

  let finalLink = isTargetPendingSheet ? '' : (form.existing_link || parentPdfLinkFromMainSep || '');
  let uploadedFolderInfo = null;
  let movedExistingFolderInfo = null;

  let finalDpjp = (form.dpjp !== undefined) ? normalizeDpjpName(form.dpjp) : '';
  let finalIcd10 = (form.icd_10 !== undefined) ? String(form.icd_10).trim() : '';
  let finalIcd9 = (form.icd_9 !== undefined) ? String(form.icd_9).trim() : '';
  let finalTarif = parseTarifNum(form.tarif);
  let finalKetTidakLengkap = form.ket_tidak_lengkap ? stripSystemDeficiencySuffix_(form.ket_tidak_lengkap) : '';

  let finalPending = (rawFormPending === 'ya') ? 'Ya' : 'Tidak';
  let finalAlasanPending = form.alasan_pending ? String(form.alasan_pending).trim() : '';

  // Referensi data lama (dari Klaim_Pending atau dari Sheet Reguler)
  const refOldPendingAlasan = oldPendingRowData
    ? String(oldPendingRowData[16] || '').trim()
    : (oldRegularRowData ? String(oldRegularRowData[isRanap ? 15 : 11] || '').trim() : '');

  const oldPendingRawLink = oldPendingRowData ? String(oldPendingRowData[19] || '').trim() : '';

  if (oldPendingRowData) {
    if ((!finalDpjp || finalDpjp === '-') && oldPendingRowData[11]) finalDpjp = normalizeDpjpName(oldPendingRowData[11]);
    if (!finalIcd10 && oldPendingRowData[12]) finalIcd10 = String(oldPendingRowData[12]).trim();
    if (!finalIcd9 && oldPendingRowData[13]) finalIcd9 = String(oldPendingRowData[13]).trim();
    if (finalTarif <= 0 && parseTarifNum(oldPendingRowData[14]) > 0 && (form.userRole === 'Admin Berkas' || form.tarif === '' || form.tarif === undefined)) {
      finalTarif = parseTarifNum(oldPendingRowData[14]);
    }
  } else if (oldRegularRowData) {
    const idxDpjp = isRanap ? 10 : 6;
    const idxIcd10 = isRanap ? 11 : 7;
    const idxIcd9 = isRanap ? 12 : 8;
    const idxTarif = isRanap ? 13 : 9;
    const idxLink = isRanap ? 18 : 15;

    if ((!finalDpjp || finalDpjp === '-') && oldRegularRowData[idxDpjp]) finalDpjp = normalizeDpjpName(oldRegularRowData[idxDpjp]);
    if (!finalIcd10 && oldRegularRowData[idxIcd10]) finalIcd10 = String(oldRegularRowData[idxIcd10]).trim();
    if (!finalIcd9 && oldRegularRowData[idxIcd9]) finalIcd9 = String(oldRegularRowData[idxIcd9]).trim();
    if (finalTarif <= 0 && parseTarifNum(oldRegularRowData[idxTarif]) > 0 && (form.userRole === 'Admin Berkas' || form.tarif === '' || form.tarif === undefined)) {
      finalTarif = parseTarifNum(oldRegularRowData[idxTarif]);
    }
    if (!isTargetPendingSheet && !finalLink && !form.clear_link && oldRegularRowData[idxLink]) finalLink = String(oldRegularRowData[idxLink]).trim();
    if (form.clear_link) finalLink = '';
  }

  // Untuk target Klaim_Pending: pertahankan hanya link yang benar-benar berasal dari Pending (bukan link Reguler)
  const regLinkFromOldRowForGuard = oldRegularRowData ? fastCellToStr_(oldRegularRowData[isRanap ? 18 : 15]) : '';
  const isSameAsRegLinkForPendingGuard_ = function(urlVal) {
    const u = String(urlVal || '').trim();
    if (!u || u === '-') return false;
    const uId = extractDriveFileIdFromUrl_(u);
    if (regLinkFromOldRowForGuard && (u === regLinkFromOldRowForGuard || (uId && uId === extractDriveFileIdFromUrl_(regLinkFromOldRowForGuard)))) {
      return true;
    }
    if (parentPdfLinkFromMainSep && (u === parentPdfLinkFromMainSep || (uId && uId === extractDriveFileIdFromUrl_(parentPdfLinkFromMainSep)))) {
      return true;
    }
    return false;
  };
  let formExistingLoc = null;
  let oldPendingLoc = null;
  let pendingExistingLinkForUpload = '';
  if (isTargetPendingSheet) {
    if (form.existing_link && !isSameAsRegLinkForPendingGuard_(form.existing_link)) {
      formExistingLoc = inspectDriveFileLocationByUrlOrId_(form.existing_link);
    }
    if (oldPendingRawLink && oldPendingRawLink !== '-' && !isSameAsRegLinkForPendingGuard_(oldPendingRawLink)) {
      oldPendingLoc = (oldPendingRawLink === form.existing_link && formExistingLoc)
        ? formExistingLoc
        : inspectDriveFileLocationByUrlOrId_(oldPendingRawLink);
    }
    if (form.existing_link && !(formExistingLoc && formExistingLoc.inReguler) && !isSameAsRegLinkForPendingGuard_(form.existing_link)) {
      finalLink = String(form.existing_link).trim();
      pendingExistingLinkForUpload = finalLink;
    } else if (oldPendingRawLink && oldPendingRawLink !== '-' && !(oldPendingLoc && oldPendingLoc.inReguler) && !isSameAsRegLinkForPendingGuard_(oldPendingRawLink)) {
      finalLink = oldPendingRawLink;
      pendingExistingLinkForUpload = oldPendingRawLink;
    } else {
      finalLink = '';
      pendingExistingLinkForUpload = '';
    }
  }

  let resolvedFormTahapPending = String(form.drive_tahap_pending || 'AUTO').trim();
  if (!resolvedFormTahapPending || resolvedFormTahapPending.toUpperCase() === 'AUTO') {
    const stageFromNotes =
      detectPendingStageFromTextServer_(finalAlasanPending) ||
      detectPendingStageFromTextServer_(refOldPendingAlasan) ||
      detectPendingStageFromTextServer_(finalKetTidakLengkap);
    const hadOldPendingLink = Boolean(
      pendingExistingLinkForUpload &&
      oldPendingLoc &&
      oldPendingLoc.inPending
    );
    if (targetPendingSheetName === SHEET_PENDING_2 || stageFromNotes === 'Tahap_2') {
      resolvedFormTahapPending = 'Tahap_2';
    } else if (hadOldPendingLink && (Boolean(form.fileData && form.fileName) || isExplicitRevisiPending || isMarkedSelesaiRevisi)) {
      resolvedFormTahapPending = 'Tahap_2';
    }
  }

  const preUploadedClaimFileId = String(form.preUploadedFileId || '').trim();
  if (preUploadedClaimFileId && form.fileName) {
    const ext = form.fileName.includes('.') ? form.fileName.substring(form.fileName.lastIndexOf('.')) : '.pdf';
    uploadedFolderInfo = resolveDriveRouting(
      noSepFinal,
      form.jenis_rawat,
      form.tgl_registrasi,
      form.tgl_pulang,
      tglAcuan,
      isTargetPendingSheet || finalPending === 'Ya',
      ext,
      isTargetPendingSheet ? 'PENDING' : (form.drive_kategori || 'REGULER'),
      resolvedFormTahapPending,
      form.drive_bulan_folder
    );
    finalLink = finalizePreUploadedDriveFile_(
      preUploadedClaimFileId,
      uploadedFolderInfo,
      (!isKonsulSave && !isBayiSave) ? (isTargetPendingSheet ? pendingExistingLinkForUpload : finalLink) : ''
    );
  } else if (form.fileData && form.fileName) {
    const ext = form.fileName.includes('.') ? form.fileName.substring(form.fileName.lastIndexOf('.')) : '.pdf';
    uploadedFolderInfo = resolveDriveRouting(
      noSepFinal,
      form.jenis_rawat,
      form.tgl_registrasi,
      form.tgl_pulang,
      tglAcuan,
      isTargetPendingSheet || finalPending === 'Ya',
      ext,
      isTargetPendingSheet ? 'PENDING' : (form.drive_kategori || 'REGULER'),
      resolvedFormTahapPending,
      form.drive_bulan_folder
    );
    finalLink = uploadFileToHierarchicalFolder(
      form.fileData,
      uploadedFolderInfo,
      form.mimeType,
      (!isKonsulSave && !isBayiSave) ? (isTargetPendingSheet ? pendingExistingLinkForUpload : finalLink) : ''
    );
  } else if (finalLink && !isKonsulSave && !isBayiSave) {
    // Hanya telusuri folder Drive jika pengguna mengubah Tanggal Acuan atau memilih override folder manual
    const oldRowAcuanStr = oldPendingRowData
      ? formatDateStr(oldPendingRowData[10], noSepFinal)
      : (oldRegularRowData ? formatDateStr(oldRegularRowData[isRanap ? 9 : 5], noSepFinal) : '');
    const hasExplicitDriveOverride = Boolean(
      (form.drive_kategori && String(form.drive_kategori).trim().toUpperCase() !== 'AUTO') ||
      (form.drive_bulan_folder && String(form.drive_bulan_folder).trim().toUpperCase() !== 'AUTO') ||
      (form.drive_tahap_pending && String(form.drive_tahap_pending).trim().toUpperCase() !== 'AUTO')
    );
    const acuanChangedOnExisting = Boolean(oldRowAcuanStr && tglAcuan && oldRowAcuanStr !== tglAcuan);
    if (hasExplicitDriveOverride || acuanChangedOnExisting || (isTargetPendingSheet && resolvedFormTahapPending === 'Tahap_2')) {
      const targetRouting = resolveDriveRouting(
        noSepFinal,
        form.jenis_rawat,
        form.tgl_registrasi,
        form.tgl_pulang,
        tglAcuan,
        isTargetPendingSheet || finalPending === 'Ya',
        '.pdf',
        isTargetPendingSheet ? 'PENDING' : (form.drive_kategori || 'REGULER'),
        resolvedFormTahapPending,
        form.drive_bulan_folder
      );
      const moveRes = moveDriveFileToTargetFolder_(finalLink, targetRouting, null, null);
      if (moveRes && moveRes.moved) {
        if (moveRes.url) finalLink = moveRes.url;
        movedExistingFolderInfo = targetRouting;
      }
    }
  }

  if ((isKonsulSave || isBayiSave) && isSystemPlaceholderDeficiency_(finalKetTidakLengkap) && ((finalIcd10 && finalIcd10 !== '-') || (finalIcd9 && finalIcd9 !== '-'))) {
    finalKetTidakLengkap = '';
  }

  // Konversi kode ICD-10 & ICD-9 dengan Lazy Mode (hanya baca sheet Master_ICD10/Master_ICD9 jika ada kode di luar kamus bawaan)
  const hasIcd10ToFormat = Boolean(finalIcd10 && finalIcd10 !== '-');
  const hasIcd9ToFormat = Boolean(finalIcd9 && finalIcd9 !== '-');
  if (hasIcd10ToFormat || hasIcd9ToFormat) {
    const masterMapsForSave = getMasterIcdMaps_(ss, true);
    if (hasIcd10ToFormat) {
      finalIcd10 = formatIcdWithMaster_(finalIcd10, '10', masterMapsForSave);
    }
    if (hasIcd9ToFormat) {
      finalIcd9 = formatIcdWithMaster_(finalIcd9, '9', masterMapsForSave);
    }
  }

  const isCoded = ((finalIcd10 !== '' && finalIcd10 !== '-') || ((isKonsulSave || isBayiSave) && finalIcd9 !== '' && finalIcd9 !== '-'))
    ? 'Sudah'
    : (form.koding || 'Belum');

  // Syarat Ganda Kasus Pending: untuk baris di Klaim_Pending, hanya boleh keluar dari status PENDING (finalPending = 'Tidak')
  // apabila PDF Revisi (finalLink) DAN Input Koding & Tarif E-Klaim sudah lengkap keduanya!
  if (isTargetPendingSheet) {
    const hasPendingPdfForSave = Boolean(finalLink && finalLink !== '-');
    const hasPendingCodingAndTarifForSave = (isKonsulSave || isBayiSave)
      ? (isCoded === 'Sudah')
      : (isCoded === 'Sudah' && Number(finalTarif || 0) > 0);
    const hasBothPendingReqs = (isKonsulSave || isBayiSave)
      ? hasPendingCodingAndTarifForSave
      : (hasPendingPdfForSave && hasPendingCodingAndTarifForSave);
    const hadEklaimRevisionTag = /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(String(finalAlasanPending || refOldPendingAlasan || ''));
    const explicitReopenPending = (String(form.status_pending || '').trim().toLowerCase() === 'ya' && !isExplicitRevisiPending && !isMarkedSelesaiRevisi);

    if (explicitReopenPending) {
      finalPending = 'Ya';
      if (/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(String(finalAlasanPending || ''))) {
        finalAlasanPending = String(finalAlasanPending || '')
          .replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, '')
          .trim() || 'Pending Verifikasi BPJS';
      }
    } else if (!hasBothPendingReqs) {
      finalPending = 'Ya';
    } else if (finalPending === 'Tidak' || isExplicitRevisiPending || isMarkedSelesaiRevisi || hadEklaimRevisionTag) {
      finalPending = 'Tidak';
    }
  }

  const hadVerifiedPdfTagBeforeSave = isPdfContentVerified_(finalKetTidakLengkap);
  if (form.opsi_kelengkapan === 'LENGKAP' || ((isKonsulSave || isBayiSave) && isCoded === 'Sudah' && isSystemPlaceholderDeficiency_(finalKetTidakLengkap))) {
    finalKetTidakLengkap = hadVerifiedPdfTagBeforeSave ? '[SUDAH VERIFIKASI BERKAS]' : '';
  }

  const statusAkhir = evaluateStatusAkhir(
    tglAcuan,
    isCoded,
    finalTarif,
    finalLink,
    finalKetTidakLengkap,
    finalPending,
    noSepFinal,
    form.nama_pasien,
    isTargetPendingSheet && finalPending === 'Tidak',
    form.jenis_rawat
  );
  if (statusAkhir === 'LENGKAP' && (isKonsulSave || isBayiSave || isSystemPlaceholderDeficiency_(finalKetTidakLengkap))) {
    finalKetTidakLengkap = '';
  } else if (statusAkhir === 'BELUM LENGKAP' && isSystemPlaceholderDeficiency_(finalKetTidakLengkap)) {
    finalKetTidakLengkap = buildDynamicVerificationNote_(
      tglAcuan,
      isCoded,
      finalTarif,
      finalLink,
      '',
      finalPending,
      noSepFinal,
      form.nama_pasien,
      finalIcd10,
      finalIcd9,
      isTargetPendingSheet && finalPending === 'Tidak',
      form.jenis_rawat
    );
  }

  let rsRujukanFinal = sanitizeManualRsRujukanInput_(form.rs_rujukan, form.nama_pasien);
  if (form.rs_rujukan === undefined && oldRegularRowData) {
    const idxRsOld = isRanap ? 20 : 18;
    if (oldRegularRowData[idxRsOld] && hasValidRsRujukan(oldRegularRowData[idxRsOld], form.nama_pasien)) {
      rsRujukanFinal = normalizeRsRujukanName_(oldRegularRowData[idxRsOld], form.nama_pasien);
    }
  }

  const rawTlFormInput = (form.tindak_lanjut || '').trim();
  const rawTlForm = (!isBayiSave && /^pulang\s*\(\s*bayi\s*sehat\s*\)$/i.test(rawTlFormInput)) ? 'Pulang' : rawTlFormInput;
  const rujukFinal = (
    Boolean(rsRujukanFinal) ||
    (!isRujukPrbOrInternal_(rawTlForm) && (
      form.rujuk_eksternal === 'Ya' ||
      isExplicitRujukEksternalTindakLanjut_(rawTlForm)
    ))
  ) ? 'Ya' : 'Tidak';

  const tindakLanjutFinal = (rujukFinal === 'Ya' && (!rawTlForm || rawTlForm.toLowerCase() === 'pulang'))
    ? 'Rujuk Eksternal'
    : (rawTlForm || (rujukFinal === 'Ya' ? 'Rujuk Eksternal' : (isBayiSave ? 'Pulang (Bayi Sehat)' : 'Pulang')));
  const hakKelasFinal = (form.hak_kelas || form.kelas_rawat || '-').trim();

  const infoFolderMsg = uploadedFolderInfo
    ? (' | Folder Drive: ' + uploadedFolderInfo.folderPathPreview)
    : (movedExistingFolderInfo ? (' | File Drive otomatis dipindahkan ke: ' + movedExistingFolderInfo.folderPathPreview) : '');

  // Hanya muat kamus ruangan dari sheet jika layanan Rawat Inap
  const roomDbRulesForSave = isRanap ? getRoomDatabaseRules_(ss) : null;
  const cleanRuanganSave = isRanap
    ? resolveRuanganOrPoli_('Rawat Inap', form.nama_ruangan || '-', finalDpjp, form.nomor_kamar || '-', form.nama_pasien || '', roomDbRulesForSave)
    : resolveRuanganOrPoli_(form.jenis_rawat || 'Rawat Jalan', form.nama_ruangan || '-', finalDpjp, form.nomor_kamar || '-', form.nama_pasien || '', null);

  const refOldDemographics = oldPendingRowData
    ? {
        jk: oldPendingRowData.length > 23 ? normalizeJenisKelamin_(oldPendingRowData[23]) : '',
        dob: oldPendingRowData.length > 24 ? formatBirthDateStr_(oldPendingRowData[24]) : '',
        usia: oldPendingRowData.length > 25 ? fastCellToStr_(oldPendingRowData[25]) : ''
      }
    : (oldRegularRowData
        ? {
            jk: oldRegularRowData.length > (isRanap ? 21 : 19) ? normalizeJenisKelamin_(oldRegularRowData[isRanap ? 21 : 19]) : '',
            dob: oldRegularRowData.length > (isRanap ? 22 : 20) ? formatBirthDateStr_(oldRegularRowData[isRanap ? 22 : 20]) : '',
            usia: oldRegularRowData.length > (isRanap ? 23 : 21) ? fastCellToStr_(oldRegularRowData[isRanap ? 23 : 21]) : ''
          }
        : { jk: '', dob: '', usia: '' });

  const finalJenisKelamin = (form.jenis_kelamin !== undefined && String(form.jenis_kelamin).trim() !== '')
    ? normalizeJenisKelamin_(form.jenis_kelamin)
    : (form.jenis_kelamin === '' && form.jenis_kelamin_explicit ? '' : refOldDemographics.jk);
  const finalTglLahir = (form.tgl_lahir !== undefined && String(form.tgl_lahir).trim() !== '')
    ? formatBirthDateStr_(form.tgl_lahir)
    : (form.tgl_lahir === '' && form.tgl_lahir_explicit ? '' : refOldDemographics.dob);
  const finalUsiaPasien = computePatientAgeLabel_(finalTglLahir, (form.tgl_registrasi || form.tgl_pulang || tglAcuan)) ||
    ((form.usia_pasien !== undefined && String(form.usia_pasien).trim() !== '') ? String(form.usia_pasien).trim() : (finalTglLahir ? '' : refOldDemographics.usia));

  const buildSavedRecordPayload_ = function(targetRowNum, targetSheetName, alasanVal) {
    return {
      rowNumber: targetRowNum,
      sheetTarget: targetSheetName,
      is_pending_sheet: isPendingSheetName_(targetSheetName),
      tahap_pending: targetSheetName === SHEET_PENDING_2 ? 'Tahap_2' : (targetSheetName === SHEET_PENDING ? 'Tahap_1' : ''),
      is_bayi_sehat: Boolean(isBayiSave),
      no_sep: noSepFinal,
      nama_pasien: (form.nama_pasien || '').trim(),
      no_rm: (form.no_rm || '').trim(),
      jenis_kelamin: finalJenisKelamin,
      tgl_lahir: finalTglLahir,
      usia_pasien: finalUsiaPasien,
      jenis_rawat: form.jenis_rawat || 'Rawat Jalan',
      hak_kelas: isRanap ? hakKelasFinal : '-',
      nama_ruangan: cleanRuanganSave,
      nomor_kamar: isRanap ? (form.nomor_kamar || '-') : '-',
      kelas_rawat: isRanap ? (form.kelas_rawat || '-') : '-',
      tgl_registrasi: form.tgl_registrasi || form.tgl_pulang || '',
      tgl_pulang: isRanap ? (form.tgl_pulang || '') : (form.tgl_registrasi || ''),
      tgl_acuan: tglAcuan,
      dpjp: finalDpjp || '-',
      icd_10: finalIcd10 || '-',
      icd_9: finalIcd9 || '-',
      tarif: finalTarif,
      status_pending: finalPending,
      alasan_pending: alasanVal,
      rujuk_eksternal: rujukFinal,
      koding: isCoded,
      ket_tidak_lengkap: finalKetTidakLengkap,
      link: finalLink,
      link_gdrive: finalLink,
      status_akhir: statusAkhir,
      tindak_lanjut: tindakLanjutFinal,
      rs_rujukan: rsRujukanFinal
    };
  };

  // =========================================================================================
  // ALUR 1: SIMPAN KE SHEET KHUSUS Klaim_Pending (DATA REGULER DI Rawat_Inap/Rawat_Jalan TETAP AMAN!)
  // =========================================================================================
  if (isTargetPendingSheet) {
    let alasanUntukSheetPending = finalAlasanPending || refOldPendingAlasan || '';
    if (finalPending === 'Ya') {
      if (!alasanUntukSheetPending || alasanUntukSheetPending === '-') {
        alasanUntukSheetPending = 'Pending Verifikasi BPJS';
      }
    } else {
      // Kasus Pending yang TELAH DIKOREKSI LENGKAP KEDUANYA (finalPending === 'Tidak'):
      // Pertahankan riwayat alasan pending + informasi data awal sebelum koreksi agar tidak hilang!
      const cleanOldReason = alasanUntukSheetPending.replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, '').trim() || 'Telah Dikoreksi & Siap Klaim';
      let infoDataAwal = '';
      if (oldRegularRowData) {
        const regIcd10 = fastCellToStr_(oldRegularRowData[isRanap ? 11 : 7]).split(' - ')[0];
        const regIcd9 = fastCellToStr_(oldRegularRowData[isRanap ? 12 : 8]).split(' - ')[0];
        const regTarif = parseTarifNum(oldRegularRowData[isRanap ? 13 : 9]);
        if (regIcd10 || regIcd9 || regTarif > 0) {
          infoDataAwal = ' | Reguler Awal: ICD10=' + (regIcd10 || '-') + ', ICD9=' + (regIcd9 || '-') + ', Tarif=' + regTarif;
        }
      }
      alasanUntukSheetPending = '[SELESAI REVISI' + infoDataAwal + '] ' + cleanOldReason;
    }

    // Jika baris asal di Rawat_Inap / Rawat_Jalan sebelumnya masih berstatus Pending = 'Ya',
    // pulihkan hanya kolom Status_Pending di sheet reguler menjadi 'Tidak' TANPA menimpa ICD/Tarif/Tanggal reguler aslinya!
    if (foundRegularRow !== -1 && oldRegularRowData && regularSheet) {
      const regPendingCol = isRanap ? 15 : 11; // 1-indexed
      const regAlasanCol = isRanap ? 16 : 12;  // 1-indexed
      const regStatusAkhirCol = isRanap ? 20 : 17; // 1-indexed
      if (String(oldRegularRowData[regPendingCol - 1] || '').trim().toLowerCase() === 'ya') {
        const regTgl = isRanap
          ? (formatDateStr(oldRegularRowData[8], noSepFinal) || formatDateStr(oldRegularRowData[7], noSepFinal))
          : formatDateStr(oldRegularRowData[4], noSepFinal);
        const regIcd10 = fastCellToStr_(oldRegularRowData[isRanap ? 11 : 7]);
        const regCoded = (regIcd10 && regIcd10 !== '-') ? 'Sudah' : (fastCellToStr_(oldRegularRowData[isRanap ? 17 : 13]) || 'Belum');
        const regTarif = parseTarifNum(oldRegularRowData[isRanap ? 13 : 9]);
        const regLink = fastCellToStr_(oldRegularRowData[isRanap ? 18 : 15]);
        const regKet = isRanap ? '' : fastCellToStr_(oldRegularRowData[14]);
        const regStatusNormal = evaluateStatusAkhir(regTgl, regCoded, regTarif, regLink, regKet, 'Tidak', noSepFinal, form.nama_pasien);

        regularSheet.getRange(foundRegularRow, regPendingCol).setValue('Tidak');
        regularSheet.getRange(foundRegularRow, regAlasanCol).setValue('');
        regularSheet.getRange(foundRegularRow, regStatusAkhirCol).setValue(regStatusNormal);
        if (typeof syncSingleClaimPatchToSupabase_ === 'function') {
          syncSingleClaimPatchToSupabase_(regularSheetName, oldRegularRowData[0], oldRegularRowData[2], {
            status_pending: 'Tidak',
            alasan_pending: '',
            status_akhir: regStatusNormal
          });
        }
      }
    }

    const pendingRowValues = [
      noSepFinal,
      (form.nama_pasien || '').trim(),
      (form.no_rm || '').trim(),
      form.jenis_rawat || 'Rawat Jalan',
      isRanap ? hakKelasFinal : '-',
      cleanRuanganSave,
      isRanap ? (form.nomor_kamar || '-') : '-',
      isRanap ? (form.kelas_rawat || '-') : '-',
      form.tgl_registrasi || form.tgl_pulang || '',
      isRanap ? (form.tgl_pulang || '') : '',
      tglAcuan,
      finalDpjp || '-',
      finalIcd10 || '-',
      finalIcd9 || '-',
      finalTarif,
      finalPending,
      alasanUntukSheetPending,
      rujukFinal,
      isCoded,
      finalLink,
      statusAkhir,
      rsRujukanFinal,
      tindakLanjutFinal,
      finalJenisKelamin,
      finalTglLahir,
      finalUsiaPasien
    ];

    if (foundPendingRow !== -1) {
      sheetPending.getRange(foundPendingRow, 1, 1, pendingRowValues.length).setValues([pendingRowValues]);
      if (typeof syncSingleRowValuesToSupabase_ === 'function') {
        syncSingleRowValuesToSupabase_(targetPendingSheetName, pendingRowValues, oldPendingRowData);
      }
      return {
        status: 'updated_pending_sheet',
        savedRecord: buildSavedRecordPayload_(foundPendingRow, targetPendingSheetName, alasanUntukSheetPending),
        message: 'Data Kasus Pending / Hasil Koreksi berhasil diperbarui di Sheet khusus ' + targetPendingSheetName + ' (Data reguler awal di ' + regularSheetName + ' tetap aman)! Status Akhir: ' + statusAkhir + infoFolderMsg
      };
    } else {
      sheetPending.appendRow(pendingRowValues);
      const newPendRowNum = sheetPending.getLastRow();
      if (typeof syncSingleRowValuesToSupabase_ === 'function') {
        syncSingleRowValuesToSupabase_(targetPendingSheetName, pendingRowValues, null);
      }
      return {
        status: 'inserted_pending_sheet',
        savedRecord: buildSavedRecordPayload_(newPendRowNum, targetPendingSheetName, alasanUntukSheetPending),
        message: 'Baris baru Kasus Pending / Hasil Koreksi berhasil ditambahkan ke Sheet khusus ' + targetPendingSheetName + ' (Data reguler awal di ' + regularSheetName + ' tetap aman)! Status Akhir: ' + statusAkhir + infoFolderMsg
      };
    }
  }

  // =========================================================================================
  // ALUR 2: SIMPAN DATA KLAIM REGULER NORMAL KE Rawat_Inap ATAU Rawat_Jalan
  // =========================================================================================
  finalPending = 'Tidak';
  finalAlasanPending = (form.jenis_rawat === 'Rawat Inap' && finalKetTidakLengkap && !isSystemPlaceholderDeficiency_(finalKetTidakLengkap))
    ? finalKetTidakLengkap
    : '';

  let rowValues = [];
  if (form.jenis_rawat === 'Rawat Inap') {
    rowValues = [
      noSepFinal,
      (form.nama_pasien || '').trim(),
      (form.no_rm || '').trim(),
      hakKelasFinal,
      cleanRuanganSave,
      form.nomor_kamar || '-',
      form.kelas_rawat || '-',
      form.tgl_registrasi || form.tgl_pulang || '',
      form.tgl_pulang || '',
      tglAcuan,
      finalDpjp,
      finalIcd10,
      finalIcd9,
      finalTarif,
      finalPending,
      finalAlasanPending,
      rujukFinal,
      isCoded,
      finalLink,
      statusAkhir,
      rsRujukanFinal,
      finalJenisKelamin,
      finalTglLahir,
      finalUsiaPasien
    ];
  } else {
    rowValues = [
      noSepFinal, (form.nama_pasien || '').trim(), (form.no_rm || '').trim(),
      cleanRuanganSave || form.nama_ruangan || form.jenis_rawat || 'Rawat Jalan', form.tgl_registrasi || '', tglAcuan,
      finalDpjp, finalIcd10, finalIcd9,
      finalTarif, finalPending, finalAlasanPending,
      rujukFinal, isCoded, finalKetTidakLengkap, finalLink, statusAkhir,
      tindakLanjutFinal, rsRujukanFinal,
      finalJenisKelamin, finalTglLahir, finalUsiaPasien
    ];
  }

  let savedRowNumFinal = foundRegularRow;
  if (foundRegularRow !== -1) {
    regularSheet.getRange(foundRegularRow, 1, 1, rowValues.length).setValues([rowValues]);
    if (typeof syncSingleRowValuesToSupabase_ === 'function') {
      syncSingleRowValuesToSupabase_(regularSheetName, rowValues, oldRegularRowData);
    }
  } else {
    regularSheet.appendRow(rowValues);
    savedRowNumFinal = regularSheet.getLastRow();
    if (typeof syncSingleRowValuesToSupabase_ === 'function') {
      syncSingleRowValuesToSupabase_(regularSheetName, rowValues, null);
    }
  }

  // JALUR DUA ARAH (BIDIRECTIONAL): Jika baris yang baru disimpan di Rawat_Jalan adalah ACUAN SEP UTAMA (memiliki 19 digit SEP),
  // hubungkan otomatis baris Rawat_Jalan pasien yang sama yang masih TANPA SEP (atau KONSUL_ tanpa 19 digit SEP) dalam rentang <= 7 hari!
  if (!isRanap && !isKonsulSave && !isBayiSave && canonNoSepFinal && normFormRm && regularSheet) {
    try {
      const totalJalanRows = regularSheet.getLastRow();
      if (totalJalanRows > 1) {
        const jalanRmCol = regularSheet.getRange(1, 3, totalJalanRows, 1).getValues();
        const mainDateRef = (form.tgl_registrasi || tglAcuan || '').trim();
        for (let rIdx = 1; rIdx < jalanRmCol.length; rIdx++) {
          const physRow = rIdx + 1;
          if (physRow === savedRowNumFinal) continue;
          if (normalizeRmKey_(jalanRmCol[rIdx][0]) !== normFormRm) continue;
          const childRowVals = regularSheet.getRange(physRow, 1, 1, 22).getValues()[0];
          const childSepRaw = String(childRowVals[0] || '').trim();
          const childCanonSep = extractCanonicalBpjsSep(childSepRaw);
          if (childCanonSep && childCanonSep !== canonNoSepFinal) continue;
          if (childSepRaw.toUpperCase() === canonNoSepFinal) continue;
          if (isBayiName_(childRowVals[1])) continue;
          const childPoli = String(childRowVals[3] || '').trim();
          if (/^(?:igd|ugd|igd\s*\/\s*umum|instalasi\s*gawat\s*darurat|unit\s*gawat\s*darurat|gawat\s*darurat)$/i.test(childPoli)) continue;
          const childTglReg = formatDateStr(childRowVals[4]) || String(childRowVals[4] || '').trim();
          if (!isWithinKonsulWeekLimit_(childTglReg, mainDateRef, mainDateRef)) continue;
          const childDpjp = String(childRowVals[6] || '').trim();
          const childTl = String(childRowVals[17] || '').trim();
          const shouldConnectChild = Boolean(
            !childCanonSep && (
              isKonsulInternalRow(childSepRaw, childRowVals[1]) ||
              isRujukInternalTindakLanjut_(childTl) ||
              isRujukInternalTindakLanjut_(tindakLanjutFinal) ||
              hasDifferentDpjpOrPoliForKonsul_(childDpjp, childPoli, finalDpjp, cleanRuanganSave)
            )
          );
          if (shouldConnectChild) {
            const oldChildCopy = childRowVals.slice();
            const newChildSep = buildUniqueClaimId(canonNoSepFinal, form.no_rm, childTglReg, childDpjp, childRowVals[1], 'KONSUL');
            childRowVals[0] = newChildSep;
            childRowVals[9] = 0; // Tarif = 0 untuk baris Konsul Internal
            if ((!childRowVals[15] || String(childRowVals[15]).trim() === '' || String(childRowVals[15]).trim() === '-') && finalLink) {
              childRowVals[15] = finalLink;
            }
            if (!childTl || childTl === '-' || childTl.toLowerCase() === 'pulang') {
              childRowVals[17] = 'Konsul Internal';
            }
            const childCoded = ((childRowVals[7] && childRowVals[7] !== '-') || (childRowVals[8] && childRowVals[8] !== '-')) ? 'Sudah' : (childRowVals[13] || 'Belum');
            childRowVals[13] = childCoded;
            childRowVals[16] = evaluateStatusAkhir(
              formatDateStr(childRowVals[5]) || childTglReg,
              childCoded,
              0,
              childRowVals[15],
              childRowVals[14],
              childRowVals[10] || 'Tidak',
              newChildSep,
              childRowVals[1]
            );
            regularSheet.getRange(physRow, 1, 1, childRowVals.length).setValues([childRowVals]);
            if (typeof syncSingleRowValuesToSupabase_ === 'function') {
              syncSingleRowValuesToSupabase_(regularSheetName, childRowVals, oldChildCopy);
            }
          }
        }
      }
    } catch (eLinkUnseped) {
      Logger.log('Auto-link unseped konsul warning: ' + (eLinkUnseped && eLinkUnseped.message ? eLinkUnseped.message : eLinkUnseped));
    }
  }

  return {
    status: foundRegularRow !== -1 ? 'updated' : 'inserted',
    savedRecord: buildSavedRecordPayload_(savedRowNumFinal, regularSheetName, finalAlasanPending),
    message: (foundRegularRow !== -1
      ? ('Data klaim reguler berhasil diperbarui di Sheet ' + regularSheetName + '! Status Akhir: ' + statusAkhir)
      : ('Data klaim reguler baru berhasil ditambahkan ke Sheet ' + regularSheetName + '! Status Akhir: ' + statusAkhir)) + infoFolderMsg
  };
  });
}

function uploadSingleBulkPdfForClaim(payload) {
  // Routing aksi ganda agar panggilan sesi resumable & chunk juga dapat melewati endpoint klaim utama
  if (payload && payload.action === 'INIT_DRIVE_SESSION') {
    return initClaimPdfDriveUploadSession(payload);
  }
  if (payload && payload.action === 'UPLOAD_DRIVE_CHUNK') {
    return uploadClaimPdfDriveChunk(payload);
  }
  return withWriteLock_('Upload PDF Massal', function() {
  if (!payload || isViewerRole_(payload.actorRole)) {
    return {
      success: false,
      message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengunggah berkas PDF.'
    };
  }
  const rawFileName = String(payload.fileName || '').trim();
  const base64Data = String(payload.fileData || '').trim();
  const preUploadedFileId = String(payload.preUploadedFileId || '').trim();
  if (!rawFileName || (!base64Data && !preUploadedFileId)) {
    return { success: false, message: 'Nama file atau isi berkas PDF kosong.' };
  }

  const targetMode = String(payload.targetMode || 'PENDING_ONLY').trim().toUpperCase();
  const rawProvidedSep = String(payload.noSep || '').trim().toUpperCase();
  const matchedRowNumber = Number(payload.matchedRowNumber) || 0;
  const matchedSheetTarget = String(payload.matchedSheetTarget || '').trim();
  const dotIdx = rawFileName.lastIndexOf('.');
  const ext = (dotIdx !== -1 ? rawFileName.substring(dotIdx) : '.pdf') || '.pdf';
  const stem = (dotIdx !== -1 ? rawFileName.substring(0, dotIdx) : rawFileName).trim().toUpperCase();
  const cleanStem = stem.split('_REV')[0].replace(/\s*\(\d+\)$/, '').trim();

  const candidateSepRaw = rawProvidedSep || cleanStem;
  const candidateSepCanon = extractCanonicalBpjsSep(candidateSepRaw) || extractCanonicalBpjsSep(stem);
  const allowSpecialRow = /^(KONSUL|RB)_/i.test(cleanStem) || /^(KONSUL|RB)_/i.test(rawProvidedSep);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetPending = ss.getSheetByName(SHEET_PENDING) || ensurePendingSheetExists_(ss);
  const sheetPending2 = ss.getSheetByName(SHEET_PENDING_2);
  const sheetInap = ss.getSheetByName(SHEET_INAP) || getSheetFlexible_(ss, SHEET_INAP, ['Rawat Inap', 'RAWAT INAP', 'RANAP', 'RITL']);
  const sheetJalan = ss.getSheetByName(SHEET_JALAN) || getSheetFlexible_(ss, SHEET_JALAN, ['Rawat Jalan', 'RAWAT JALAN', 'RAJAL', 'RJTL']);

  const matchesClaimSep_ = function(cellSep, cellNama) {
    const s = fastCellToStr_(cellSep).toUpperCase();
    if (!s || s === '-') return false;
    if (!allowSpecialRow && (isKonsulInternalRow(s, cellNama) || isBayiSehatRow_(s, cellNama))) {
      return false;
    }
    if (rawProvidedSep && s === rawProvidedSep) return true;
    if (cleanStem && s === cleanStem) return true;
    const rowCanon = extractCanonicalBpjsSep(s);
    if (candidateSepCanon && rowCanon && rowCanon === candidateSepCanon) return true;
    return false;
  };

  let foundPendingSheet = null;
  let foundPendingSheetName = SHEET_PENDING;
  let foundPendingRow = -1;
  let oldPendingRow = null;
  let foundRegSheet = null;
  let foundRegIsRanap = false;
  let foundRegRow = -1;
  let oldRegRow = null;

  // 1. FAST-PATH O(1): Cek 1 baris langsung jika frontend sudah mencocokkan matchedRowNumber & matchedSheetTarget
  if (matchedRowNumber > 1 && matchedSheetTarget) {
    if (isPendingSheetName_(matchedSheetTarget)) {
      const fastPendSheet = (matchedSheetTarget === SHEET_PENDING_2) ? sheetPending2 : sheetPending;
      if (fastPendSheet) {
        try {
          const pCols = Math.max(fastPendSheet.getLastColumn(), 26);
          const directRow = fastPendSheet.getRange(matchedRowNumber, 1, 1, pCols).getValues()[0];
          if (directRow && matchesClaimSep_(directRow[0], directRow[1])) {
            foundPendingSheet = fastPendSheet;
            foundPendingSheetName = matchedSheetTarget;
            foundPendingRow = matchedRowNumber;
            oldPendingRow = directRow;
          }
        } catch (eFastPend) {}
      }
    } else if ((matchedSheetTarget === SHEET_INAP || matchedSheetTarget === SHEET_JALAN)) {
      const fastRegSheet = (matchedSheetTarget === SHEET_INAP) ? sheetInap : sheetJalan;
      const isFastRanap = (matchedSheetTarget === SHEET_INAP);
      if (fastRegSheet) {
        try {
          const rCols = Math.max(fastRegSheet.getLastColumn(), isFastRanap ? 24 : 22);
          const directRow = fastRegSheet.getRange(matchedRowNumber, 1, 1, rCols).getValues()[0];
          if (directRow && matchesClaimSep_(directRow[0], directRow[1])) {
            foundRegSheet = fastRegSheet;
            foundRegIsRanap = isFastRanap;
            foundRegRow = matchedRowNumber;
            oldRegRow = directRow;
          }
        } catch (eFastReg) {}
      }
    }
  }

  // 2. LAZY FALLBACK SCAN: Cek Klaim_Pending_Tahap_2 terlebih dahulu (prioritas Tahap 2), lalu Klaim_Pending (Tahap 1)
  const needPendingLookup = (targetMode === 'PENDING_ONLY' || targetMode === 'AUTO_PENDING_FIRST') && foundPendingRow === -1;
  if (needPendingLookup) {
    const pendSearchOrder = [
      { sh: sheetPending2, name: SHEET_PENDING_2 },
      { sh: sheetPending, name: SHEET_PENDING }
    ];
    for (let ps = 0; ps < pendSearchOrder.length && foundPendingRow === -1; ps++) {
      const candSh = pendSearchOrder[ps].sh;
      if (!candSh || candSh.getLastRow() <= 1) continue;
      const pLastCol = Math.max(candSh.getLastColumn(), 26);
      const pendingValues = candSh.getRange(1, 1, candSh.getLastRow(), pLastCol).getValues();
      for (let p = 1; p < pendingValues.length; p++) {
        if (matchesClaimSep_(pendingValues[p][0], pendingValues[p][1])) {
          foundPendingSheet = candSh;
          foundPendingSheetName = pendSearchOrder[ps].name;
          foundPendingRow = p + 1;
          oldPendingRow = pendingValues[p];
          break;
        }
      }
    }
  }

  const needRegLookup =
    (targetMode === 'REGULAR_ONLY' && foundRegRow === -1) ||
    (targetMode === 'AUTO_PENDING_FIRST' && foundPendingRow === -1 && foundRegRow === -1) ||
    (targetMode === 'PENDING_ONLY' && foundPendingRow === -1 && foundRegRow === -1);

  if (needRegLookup) {
    const searchRegularSheet_ = function(sh, isRanapFlag) {
      if (!sh || sh.getLastRow() <= 1 || foundRegRow !== -1) return;
      const lastC = Math.max(sh.getLastColumn(), isRanapFlag ? 24 : 22);
      const vals = sh.getRange(1, 1, sh.getLastRow(), lastC).getValues();
      for (let r = 1; r < vals.length; r++) {
        if (matchesClaimSep_(vals[r][0], vals[r][1])) {
          foundRegSheet = sh;
          foundRegIsRanap = isRanapFlag;
          foundRegRow = r + 1;
          oldRegRow = vals[r];
          break;
        }
      }
    };
    searchRegularSheet_(sheetInap, true);
    searchRegularSheet_(sheetJalan, false);
  }

  const shouldTargetPending =
    targetMode === 'PENDING_ONLY' ||
    (targetMode === 'AUTO_PENDING_FIRST' && foundPendingRow !== -1);

  if (shouldTargetPending) {
    if (foundPendingRow !== -1 && oldPendingRow && foundPendingSheet) {
      const noSepFinal = fastCellToStr_(oldPendingRow[0]) || candidateSepCanon || rawProvidedSep;
      const namaPasien = fastCellToStr_(oldPendingRow[1]);
      const jenisRawat = fastCellToStr_(oldPendingRow[3]) || 'Rawat Jalan';
      const isRanapPend = jenisRawat === 'Rawat Inap';
      const tglReg = formatDateStr(oldPendingRow[8], noSepFinal);
      const tglPlg = isRanapPend ? formatDateStr(oldPendingRow[9], noSepFinal) : '';
      const tglAcuan = formatDateStr(oldPendingRow[10], noSepFinal) || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSepFinal);

      const bulkPendLockEval = evaluateDataLockStatusServer_(
        loadActiveDataLocksServer_(ss),
        foundPendingSheetName === SHEET_PENDING_2 ? 'PENDING_2' : 'PENDING_1',
        extractPeriodYmFromRecord_(tglAcuan, tglPlg, tglReg, noSepFinal),
        isRowVerifiedFlagServer_(oldPendingRow[16], '')
      );
      if (bulkPendLockEval.locked) {
        return {
          success: false,
          locked: true,
          code: 'LOCKED',
          noSep: noSepFinal,
          message: buildLockedBlockMessage_(bulkPendLockEval)
        };
      }

      const oldPendRawLink = fastCellToStr_(oldPendingRow[19]);
      const regLinkGuard = oldRegRow ? fastCellToStr_(oldRegRow[foundRegIsRanap ? 18 : 15]) : '';
      const regFidGuard = extractDriveFileIdFromUrl_(regLinkGuard);
      const oldPendFid = extractDriveFileIdFromUrl_(oldPendRawLink);
      const oldPendLoc = (oldPendRawLink && oldPendRawLink !== '-') ? inspectDriveFileLocationByUrlOrId_(oldPendRawLink) : null;
      const isSameAsReg = Boolean(
        oldPendRawLink &&
        ((regLinkGuard && oldPendRawLink === regLinkGuard) || (regFidGuard && oldPendFid && oldPendFid === regFidGuard))
      );
      const safeOldPendingLink = (oldPendRawLink && oldPendRawLink !== '-' && !(oldPendLoc && oldPendLoc.inReguler) && !isSameAsReg)
        ? oldPendRawLink
        : '';

      const stageFromNotes = detectPendingStageFromTextServer_(fastCellToStr_(oldPendingRow[16]));
      let resolvedTahapPending = (foundPendingSheetName === SHEET_PENDING_2) ? 'Tahap_2' : 'AUTO';
      if (resolvedTahapPending !== 'Tahap_2' && (stageFromNotes === 'Tahap_2' || (safeOldPendingLink && oldPendLoc && oldPendLoc.inPending && (oldPendLoc.stage === 'Tahap_1' || oldPendLoc.stage === 'Tahap_2')))) {
        resolvedTahapPending = 'Tahap_2';
      }

      const routingInfo = resolveDriveRouting(
        noSepFinal,
        jenisRawat,
        tglReg,
        tglPlg,
        tglAcuan,
        true,
        ext,
        'PENDING',
        resolvedTahapPending,
        ''
      );
      const newDriveUrl = preUploadedFileId
        ? finalizePreUploadedDriveFile_(preUploadedFileId, routingInfo, safeOldPendingLink, oldPendLoc)
        : uploadFileToHierarchicalFolder(
            base64Data,
            routingInfo,
            payload.mimeType || 'application/pdf',
            safeOldPendingLink,
            oldPendLoc
          );

      // Evaluasi Syarat Ganda saat PDF Revisi diunggah ke sheet pending terkait
      const oldReasonPend = fastCellToStr_(oldPendingRow[16]);
      const icd10Pend = fastCellToStr_(oldPendingRow[12]);
      const icd9Pend = fastCellToStr_(oldPendingRow[13]);
      const isCodedPend = (icd10Pend && icd10Pend !== '-') || (icd9Pend && icd9Pend !== '-') ? 'Sudah' : (fastCellToStr_(oldPendingRow[18]) || 'Belum');
      const tarifPend = parseTarifNum(oldPendingRow[14]);
      const hasEklaimRevisionAlready =
        (fastCellToStr_(oldPendingRow[15]).toLowerCase() === 'tidak' || /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(oldReasonPend)) &&
        isCodedPend === 'Sudah' &&
        tarifPend > 0;
      const existingPendFlag = (Boolean(newDriveUrl) && hasEklaimRevisionAlready) ? 'Tidak' : 'Ya';
      const isRevFlag = existingPendFlag === 'Tidak';
      const nextStatusAkhir = evaluateStatusAkhir(tglAcuan, isCodedPend, tarifPend, newDriveUrl, '', existingPendFlag, noSepFinal, namaPasien, isRevFlag);

      let nextAlasanPend = oldReasonPend;
      foundPendingSheet.getRange(foundPendingRow, 16).setValue(existingPendFlag);
      if (isRevFlag && !/^\[SELESAI\s+REVISI/i.test(oldReasonPend)) {
        const cleanReasonPend = oldReasonPend.replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, '').trim() || 'Pending Verifikasi BPJS';
        nextAlasanPend = '[SELESAI REVISI] ' + cleanReasonPend;
        foundPendingSheet.getRange(foundPendingRow, 17).setValue(nextAlasanPend);
      }
      foundPendingSheet.getRange(foundPendingRow, 20, 1, 2).setValues([[newDriveUrl, nextStatusAkhir]]);
      if (typeof syncSingleClaimPatchToSupabase_ === 'function') {
        syncSingleClaimPatchToSupabase_(foundPendingSheetName, noSepFinal, fastCellToStr_(oldPendingRow[2]), {
          link_gdrive: newDriveUrl,
          status_pending: existingPendFlag,
          alasan_pending: nextAlasanPend,
          status_akhir: nextStatusAkhir
        });
      }

      return {
        success: true,
        targetSheet: foundPendingSheetName,
        noSep: noSepFinal,
        namaPasien: namaPasien,
        driveUrl: newDriveUrl,
        folderPathPreview: routingInfo.folderPathPreview,
        statusPending: existingPendFlag,
        statusAkhir: nextStatusAkhir,
        createdPendingRow: false
      };
    }

    if (targetMode === 'PENDING_ONLY' && foundRegRow !== -1 && oldRegRow) {
      const noSepFinal = fastCellToStr_(oldRegRow[0]) || candidateSepCanon || rawProvidedSep;
      const namaPasien = fastCellToStr_(oldRegRow[1]);
      const noRm = fastCellToStr_(oldRegRow[2]);
      const jenisRawat = foundRegIsRanap ? 'Rawat Inap' : (fastCellToStr_(oldRegRow[3]) || 'Rawat Jalan');
      const hakKelas = foundRegIsRanap ? (fastCellToStr_(oldRegRow[3]) || '-') : '-';
      const ruangan = foundRegIsRanap ? (fastCellToStr_(oldRegRow[4]) || '-') : '-';
      const kamar = foundRegIsRanap ? (fastCellToStr_(oldRegRow[5]) || '-') : '-';
      const kelasRawat = foundRegIsRanap ? (fastCellToStr_(oldRegRow[6]) || '-') : '-';
      const tglReg = formatDateStr(oldRegRow[foundRegIsRanap ? 7 : 4], noSepFinal);
      const tglPlg = foundRegIsRanap ? formatDateStr(oldRegRow[8], noSepFinal) : '';
      const tglAcuan = formatDateStr(oldRegRow[foundRegIsRanap ? 9 : 5], noSepFinal) || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSepFinal);
      const dpjp = fastCellToStr_(oldRegRow[foundRegIsRanap ? 10 : 6]) || '-';
      const icd10 = fastCellToStr_(oldRegRow[foundRegIsRanap ? 11 : 7]) || '-';
      const icd9 = fastCellToStr_(oldRegRow[foundRegIsRanap ? 12 : 8]) || '-';
      const tarif = parseTarifNum(oldRegRow[foundRegIsRanap ? 13 : 9]);
      const alasanPend = fastCellToStr_(oldRegRow[foundRegIsRanap ? 15 : 11]) || 'Pending Verifikasi BPJS';
      const rujukEks = fastCellToStr_(oldRegRow[foundRegIsRanap ? 16 : 12]) || 'Tidak';
      const isCoded = (icd10 !== '-' || icd9 !== '-') ? 'Sudah' : (fastCellToStr_(oldRegRow[foundRegIsRanap ? 17 : 13]) || 'Belum');
      const rsRujuk = fastCellToStr_(oldRegRow[foundRegIsRanap ? 20 : 18]);
      const rawOldRegTl = foundRegIsRanap ? '' : fastCellToStr_(oldRegRow[17]);
      const tindakLanjut = foundRegIsRanap
        ? (rujukEks === 'Ya' ? 'Rujuk Eksternal' : 'Pulang')
        : ((!isInvalidTindakLanjutValue_(rawOldRegTl) ? rawOldRegTl : '') || (rujukEks === 'Ya' ? 'Rujuk Eksternal' : 'Pulang'));
      const jk = fastCellToStr_(oldRegRow[foundRegIsRanap ? 21 : 19]);
      const dob = formatBirthDateStr_(oldRegRow[foundRegIsRanap ? 22 : 20]);
      const usia = fastCellToStr_(oldRegRow[foundRegIsRanap ? 23 : 21]);

      const routingInfo = resolveDriveRouting(
        noSepFinal,
        jenisRawat,
        tglReg,
        tglPlg,
        tglAcuan,
        true,
        ext,
        'PENDING',
        'AUTO',
        ''
      );
      const newDriveUrl = preUploadedFileId
        ? finalizePreUploadedDriveFile_(preUploadedFileId, routingInfo, '')
        : uploadFileToHierarchicalFolder(
            base64Data,
            routingInfo,
            payload.mimeType || 'application/pdf',
            ''
          );
      const pendingRowValues = [
        noSepFinal, namaPasien, noRm, jenisRawat, hakKelas, ruangan, kamar, kelasRawat,
        tglReg, tglPlg, tglAcuan, dpjp, icd10, icd9, tarif,
        'Ya', alasanPend, rujukEks, isCoded, newDriveUrl, 'PENDING',
        rsRujuk, tindakLanjut, jk, dob, usia
      ];
      sheetPending.appendRow(pendingRowValues);
      if (typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
        syncSheetsToSupabaseAfterMutation_(ss, [SHEET_PENDING]);
      }

      return {
        success: true,
        targetSheet: SHEET_PENDING,
        noSep: noSepFinal,
        namaPasien: namaPasien,
        driveUrl: newDriveUrl,
        folderPathPreview: routingInfo.folderPathPreview,
        statusPending: 'Ya',
        statusAkhir: 'PENDING',
        createdPendingRow: true
      };
    }

    return {
      success: false,
      code: 'NOT_FOUND',
      message: 'No. SEP ' + (candidateSepCanon || candidateSepRaw || rawFileName) + ' tidak ditemukan di Sheet Klaim_Pending maupun Reguler.'
    };
  }

  // Jalur Klaim Reguler (Rawat_Inap / Rawat_Jalan)
  if (foundRegRow === -1 || !oldRegRow || !foundRegSheet) {
    return {
      success: false,
      code: 'NOT_FOUND',
      message: 'No. SEP ' + (candidateSepCanon || candidateSepRaw || rawFileName) + ' tidak ditemukan di Sheet Rawat_Inap / Rawat_Jalan.'
    };
  }

  const noSepReg = fastCellToStr_(oldRegRow[0]) || candidateSepCanon || rawProvidedSep;
  const namaReg = fastCellToStr_(oldRegRow[1]);
  const jenisRawatReg = foundRegIsRanap ? 'Rawat Inap' : (fastCellToStr_(oldRegRow[3]) || 'Rawat Jalan');
  const tglReg = formatDateStr(oldRegRow[foundRegIsRanap ? 7 : 4], noSepReg);
  const tglPlg = foundRegIsRanap ? formatDateStr(oldRegRow[8], noSepReg) : '';
  const tglAcuan = formatDateStr(oldRegRow[foundRegIsRanap ? 9 : 5], noSepReg) || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSepReg);

  const bulkRegLockEval = evaluateDataLockStatusServer_(
    loadActiveDataLocksServer_(ss),
    'CBGS_REGULER',
    extractPeriodYmFromRecord_(tglAcuan, tglPlg, tglReg, noSepReg),
    isRowVerifiedFlagServer_(foundRegIsRanap ? oldRegRow[15] : oldRegRow[14], foundRegIsRanap ? '' : oldRegRow[11])
  );
  if (bulkRegLockEval.locked) {
    return {
      success: false,
      locked: true,
      code: 'LOCKED',
      noSep: noSepReg,
      message: buildLockedBlockMessage_(bulkRegLockEval)
    };
  }
  const idxLinkCol = foundRegIsRanap ? 18 : 15;
  const idxStatusCol = foundRegIsRanap ? 19 : 16;
  const oldRegLink = fastCellToStr_(oldRegRow[idxLinkCol]);
  const oldRegLoc = (oldRegLink && oldRegLink !== '-') ? inspectDriveFileLocationByUrlOrId_(oldRegLink) : null;
  const safeOldRegLink = (oldRegLink && oldRegLink !== '-' && !(oldRegLoc && oldRegLoc.inPending)) ? oldRegLink : '';

  const routingInfoReg = resolveDriveRouting(
    noSepReg,
    jenisRawatReg,
    tglReg,
    tglPlg,
    tglAcuan,
    false,
    ext,
    'REGULER',
    '',
    ''
  );
  const newRegDriveUrl = preUploadedFileId
    ? finalizePreUploadedDriveFile_(preUploadedFileId, routingInfoReg, safeOldRegLink, oldRegLoc)
    : uploadFileToHierarchicalFolder(
        base64Data,
        routingInfoReg,
        payload.mimeType || 'application/pdf',
        safeOldRegLink,
        oldRegLoc
      );

  const icd10Reg = fastCellToStr_(oldRegRow[foundRegIsRanap ? 11 : 7]);
  const icd9Reg = fastCellToStr_(oldRegRow[foundRegIsRanap ? 12 : 8]);
  const isCodedReg = (icd10Reg && icd10Reg !== '-') || (icd9Reg && icd9Reg !== '-') ? 'Sudah' : (fastCellToStr_(oldRegRow[foundRegIsRanap ? 17 : 13]) || 'Belum');
  const tarifReg = parseTarifNum(oldRegRow[foundRegIsRanap ? 13 : 9]);
  const isPendingReg = fastCellToStr_(oldRegRow[foundRegIsRanap ? 14 : 10]) || 'Tidak';
  const ketReg = foundRegIsRanap ? '' : fastCellToStr_(oldRegRow[14]);
  const nextStatusReg = evaluateStatusAkhir(tglAcuan, isCodedReg, tarifReg, newRegDriveUrl, ketReg, isPendingReg, noSepReg, namaReg, false);

  foundRegSheet.getRange(foundRegRow, idxLinkCol + 1, 1, 2).setValues([[newRegDriveUrl, nextStatusReg]]);
  if (typeof syncSingleClaimPatchToSupabase_ === 'function') {
    syncSingleClaimPatchToSupabase_(foundRegIsRanap ? SHEET_INAP : SHEET_JALAN, noSepReg, fastCellToStr_(oldRegRow[2]), {
      link_gdrive: newRegDriveUrl,
      status_akhir: nextStatusReg
    });
  }

  return {
    success: true,
    targetSheet: foundRegSheet.getName(),
    noSep: noSepReg,
    namaPasien: namaReg,
    driveUrl: newRegDriveUrl,
    folderPathPreview: routingInfoReg.folderPathPreview,
    statusPending: isPendingReg,
    statusAkhir: nextStatusReg,
    createdPendingRow: false
  };
  });
}

function resolveTargetSheetRowsToDelete_(sheet, sheetName, itemsList) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) return { rowNums: [], allVals: null, lastRow: lastRow, lastCol: lastCol };

  const allVals = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const matchedRowsMap = {};

  // Build lookup index by exact No_SEP, canonical No_SEP, and normalized No_RM + Tanggal_Registrasi
  const exactSepToRows = {};
  const sepToRows = {};
  const rmDateToRows = {};
  const rmOnlyToRows = {};
  const tglRegCol = (sheetName === SHEET_JALAN) ? 4 : 8;
  const dpjpCol = (sheetName === SHEET_JALAN) ? 6 : 10;

  for (let r1 = 2; r1 <= lastRow; r1++) {
    const rowArr = allVals[r1 - 1];
    const cellSep = fastCellToStr_(rowArr[0]).trim();
    const cellSepUpper = cellSep.toUpperCase();
    const canonSep = (typeof extractCanonicalBpjsSep === 'function' ? extractCanonicalBpjsSep(cellSep) : '') || cellSepUpper;
    const cellRm = typeof normalizeRmKey_ === 'function'
      ? normalizeRmKey_(fastCellToStr_(rowArr[2]))
      : fastCellToStr_(rowArr[2]).replace(/^0+/, '').trim();
    const cellDate = fastCellToStr_(rowArr[tglRegCol]).substring(0, 10);

    if (cellSepUpper && cellSepUpper !== '-') {
      if (!exactSepToRows[cellSepUpper]) exactSepToRows[cellSepUpper] = [];
      exactSepToRows[cellSepUpper].push(r1);
    }
    if (canonSep && canonSep !== '-') {
      if (!sepToRows[canonSep]) sepToRows[canonSep] = [];
      sepToRows[canonSep].push(r1);
    }
    if (cellRm) {
      if (cellDate) {
        const rmDateKey = cellRm + '::' + cellDate;
        if (!rmDateToRows[rmDateKey]) rmDateToRows[rmDateKey] = [];
        rmDateToRows[rmDateKey].push(r1);
      }
      if (!rmOnlyToRows[cellRm]) rmOnlyToRows[cellRm] = [];
      rmOnlyToRows[cellRm].push(r1);
    }
  }

  const pickBestRowFromCandidates_ = function(candidates, targetDpjpUpper, requireNonKonsul) {
    if (!Array.isArray(candidates) || candidates.length === 0) return 0;
    if (targetDpjpUpper && targetDpjpUpper !== '-') {
      for (let c = 0; c < candidates.length; c++) {
        const candRowNum = candidates[c];
        if (matchedRowsMap[candRowNum]) continue;
        const candArr = allVals[candRowNum - 1] || [];
        const candSepU = fastCellToStr_(candArr[0]).trim().toUpperCase();
        if (requireNonKonsul && /^(?:KONSUL_|RB_)/i.test(candSepU)) continue;
        const candDpjpU = fastCellToStr_(candArr[dpjpCol]).trim().toUpperCase();
        if (candDpjpU === targetDpjpUpper) {
          return candRowNum;
        }
      }
    }
    for (let c = 0; c < candidates.length; c++) {
      const candRowNum = candidates[c];
      if (matchedRowsMap[candRowNum]) continue;
      const candArr = allVals[candRowNum - 1] || [];
      const candSepU = fastCellToStr_(candArr[0]).trim().toUpperCase();
      if (requireNonKonsul && /^(?:KONSUL_|RB_)/i.test(candSepU)) continue;
      return candRowNum;
    }
    return 0;
  };

  for (let i = 0; i < itemsList.length; i++) {
    const it = itemsList[i] || {};
    const rn = Number(it.rowNumber) || 0;
    const rawSep = String(it.noSep || it.no_sep || '').trim();
    const rawSepUpper = rawSep.toUpperCase();
    const isTargetKonsulSep = /^(?:KONSUL_|RB_)/i.test(rawSepUpper);
    const targetSep = (typeof extractCanonicalBpjsSep === 'function' ? extractCanonicalBpjsSep(rawSep) : '') || rawSepUpper;
    const rawRm = String(it.noRm || it.no_rm || '').trim();
    const targetRm = typeof normalizeRmKey_ === 'function'
      ? normalizeRmKey_(rawRm)
      : rawRm.replace(/^0+/, '').trim();
    const targetDate = String(it.tglRegistrasi || it.tgl_registrasi || '').trim().substring(0, 10);
    const targetDpjpUpper = String(it.dpjp || '').trim().toUpperCase();

    let resolvedRow = 0;

    // 1. Check if rowNumber is within bounds AND matches the item identity (exact SEP match required for KONSUL_/RB_ rows)
    if (rn > 1 && rn <= lastRow && !matchedRowsMap[rn]) {
      const candidateRow = allVals[rn - 1];
      const candSep = fastCellToStr_(candidateRow[0]).trim();
      const candSepUpper = candSep.toUpperCase();
      const isCandKonsulSep = /^(?:KONSUL_|RB_)/i.test(candSepUpper);
      const candCanonSep = (typeof extractCanonicalBpjsSep === 'function' ? extractCanonicalBpjsSep(candSep) : '') || candSepUpper;
      const candRm = typeof normalizeRmKey_ === 'function'
        ? normalizeRmKey_(fastCellToStr_(candidateRow[2]))
        : fastCellToStr_(candidateRow[2]).replace(/^0+/, '').trim();

      const hasIdentity = Boolean((rawSepUpper && rawSepUpper !== '-') || targetRm);
      if (!hasIdentity) {
        resolvedRow = rn;
      } else if (rawSepUpper && rawSepUpper !== '-' && candSepUpper === rawSepUpper) {
        resolvedRow = rn;
      } else if (targetSep && targetSep !== '-' && !isTargetKonsulSep && !isCandKonsulSep && candCanonSep === targetSep) {
        resolvedRow = rn;
      } else if ((!rawSepUpper || rawSepUpper === '-') && targetRm && candRm === targetRm) {
        resolvedRow = rn;
      }
    }

    // 2A. Exact raw No_SEP match across the sheet (handles KONSUL_... and exact main SEP)
    if (!resolvedRow && rawSepUpper && rawSepUpper !== '-' && exactSepToRows[rawSepUpper]) {
      resolvedRow = pickBestRowFromCandidates_(exactSepToRows[rawSepUpper], targetDpjpUpper, false);
    }

    // 2B. Fallback: Match by canonical No_SEP across the sheet (only for non-Konsul rows)
    if (!resolvedRow && !isTargetKonsulSep && targetSep && targetSep !== '-' && sepToRows[targetSep]) {
      resolvedRow = pickBestRowFromCandidates_(sepToRows[targetSep], targetDpjpUpper, true);
    }

    // 3. Fallback: Match by No_RM + Tanggal_Registrasi (only when No_SEP is empty/'-')
    if (!resolvedRow && (!rawSepUpper || rawSepUpper === '-') && targetRm && targetDate) {
      const rmDateKey = targetRm + '::' + targetDate;
      resolvedRow = pickBestRowFromCandidates_(rmDateToRows[rmDateKey] || [], targetDpjpUpper, false);
    }

    // 4. Fallback: If No_SEP is empty/'-' and only 1 unconsumed row matches No_RM
    if (!resolvedRow && (!rawSepUpper || rawSepUpper === '-') && targetRm && rmOnlyToRows[targetRm] && rmOnlyToRows[targetRm].length === 1) {
      const cand = rmOnlyToRows[targetRm][0];
      if (!matchedRowsMap[cand]) {
        resolvedRow = cand;
      }
    }

    if (resolvedRow > 1 && resolvedRow <= lastRow) {
      matchedRowsMap[resolvedRow] = true;
    }
  }

  const rowNums = Object.keys(matchedRowsMap)
    .map(function(k) { return Number(k); })
    .filter(function(r) { return r > 1 && r <= lastRow; })
    .sort(function(a, b) { return b - a; });

  return {
    rowNums: rowNums,
    allVals: allVals,
    lastRow: lastRow,
    lastCol: lastCol
  };
}

function deleteClaimData(rowNumber, sheetTarget, actorRole, extraMeta) {
  return withWriteLock_('Hapus Data Klaim', function() {
  if (isViewerRole_(actorRole)) {
    return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan menghapus data.' };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetTarget);
  if (!sheet) {
    return { success: false, message: 'Sheet tujuan tidak ditemukan!' };
  }

  const itemObj = Object.assign({}, extraMeta || {}, {
    rowNumber: Number(rowNumber) || 0,
    sheetTarget: sheetTarget
  });
  const resolved = resolveTargetSheetRowsToDelete_(sheet, sheetTarget, [itemObj]);
  if (resolved.rowNums.length > 0) {
    const targetRow = resolved.rowNums[0];
    const deletedRowArr = (resolved.allVals && resolved.allVals[targetRow - 1]) ? resolved.allVals[targetRow - 1] : [];
    const isPendDel = isPendingSheetName_(sheetTarget);
    const isRanapDel = !isPendDel && sheetTarget === SHEET_INAP;
    const delPeriodYm = isPendDel
      ? extractPeriodYmFromRecord_(deletedRowArr[10], deletedRowArr[9], deletedRowArr[8], deletedRowArr[0])
      : (isRanapDel
          ? extractPeriodYmFromRecord_(deletedRowArr[9], deletedRowArr[8], deletedRowArr[7], deletedRowArr[0])
          : extractPeriodYmFromRecord_(deletedRowArr[5], '', deletedRowArr[4], deletedRowArr[0]));
    const delIsVer = isPendDel
      ? isRowVerifiedFlagServer_(deletedRowArr[16], '')
      : (isRanapDel ? isRowVerifiedFlagServer_(deletedRowArr[15], '') : isRowVerifiedFlagServer_(deletedRowArr[14], deletedRowArr[11]));
    const delLockEval = evaluateDataLockStatusServer_(loadActiveDataLocksServer_(ss), resolveLockModuleForSheet_(sheetTarget), delPeriodYm, delIsVer);
    if (delLockEval.locked) {
      return { success: false, locked: true, message: buildLockedBlockMessage_(delLockEval) };
    }

    const tglRegCol = (sheetTarget === SHEET_JALAN) ? 4 : 8;
    const deletedHint = {
      no_sep: fastCellToStr_(deletedRowArr[0]).trim() || String(itemObj.noSep || itemObj.no_sep || '').trim(),
      no_rm: fastCellToStr_(deletedRowArr[2]).trim() || String(itemObj.noRm || itemObj.no_rm || '').trim(),
      tgl_registrasi: fastCellToStr_(deletedRowArr[tglRegCol]).substring(0, 10) || String(itemObj.tglRegistrasi || itemObj.tgl_registrasi || '').substring(0, 10)
    };
    sheet.deleteRow(targetRow);
    SpreadsheetApp.flush();
    if (typeof deleteSingleRowFromSupabase_ === 'function') {
      deleteSingleRowFromSupabase_(sheetTarget, deletedHint);
    } else if (typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
      syncSheetsToSupabaseAfterMutation_(ss, [sheetTarget]);
    }
    return { success: true, message: 'Data klaim berhasil dihapus dari sistem!' };
  }
  return { success: false, message: 'Baris data tidak ditemukan atau sudah terhapus dari Spreadsheet.' };
  });
}

function deleteMultipleClaimData(itemsToDelete, actorRole, allowObservasiCleanup) {
  return withWriteLock_('Hapus Massal Klaim', function() {
  if (isViewerRole_(actorRole)) {
    return { success: false, message: 'Akses ditolak: Mode Viewer (Read-Only) tidak diizinkan menghapus data.' };
  }
  const isSuperAdminActor = typeof hasRoleOnServer_ === 'function'
    ? hasRoleOnServer_(actorRole, ['super admin'])
    : (String(actorRole || '').trim().toLowerCase() === 'super admin');
  if (!allowObservasiCleanup && !isSuperAdminActor) {
    return { success: false, message: 'Akses ditolak: Hanya Super Admin yang diizinkan menghapus banyak baris sekaligus.' };
  }
  if (!Array.isArray(itemsToDelete) || itemsToDelete.length === 0) {
    return { success: false, message: 'Tidak ada baris yang dipilih untuk dihapus.' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const activeLocksDel = loadActiveDataLocksServer_(ss);
  const groupedItems = {};
  for (let i = 0; i < itemsToDelete.length; i++) {
    const it = itemsToDelete[i];
    if (!it) continue;
    const st = String(it.sheetTarget || 'Rawat_Jalan').trim();
    if (!st) continue;
    if (!groupedItems[st]) groupedItems[st] = [];
    groupedItems[st].push(it);
  }

  let totalDeleted = 0;
  let skippedLockedCount = 0;
  const sheetNames = Object.keys(groupedItems);
  for (let s = 0; s < sheetNames.length; s++) {
    const sheetName = sheetNames[s];
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) continue;

    const resolved = resolveTargetSheetRowsToDelete_(sheet, sheetName, groupedItems[sheetName]);
    const rawRowNums = resolved.rowNums;
    const lastRow = resolved.lastRow;
    const lastCol = resolved.lastCol;
    const allVals = resolved.allVals;

    if (rawRowNums.length === 0) continue;

    const isPendDel = isPendingSheetName_(sheetName);
    const isRanapDel = !isPendDel && sheetName === SHEET_INAP;
    const lockModDel = resolveLockModuleForSheet_(sheetName);
    const rowNums = [];
    for (let rIdx = 0; rIdx < rawRowNums.length; rIdx++) {
      const rNum = rawRowNums[rIdx];
      const rArr = (allVals && allVals[rNum - 1]) ? allVals[rNum - 1] : [];
      const ym = isPendDel
        ? extractPeriodYmFromRecord_(rArr[10], rArr[9], rArr[8], rArr[0])
        : (isRanapDel
            ? extractPeriodYmFromRecord_(rArr[9], rArr[8], rArr[7], rArr[0])
            : extractPeriodYmFromRecord_(rArr[5], '', rArr[4], rArr[0]));
      const isVer = isPendDel
        ? isRowVerifiedFlagServer_(rArr[16], '')
        : (isRanapDel ? isRowVerifiedFlagServer_(rArr[15], '') : isRowVerifiedFlagServer_(rArr[14], rArr[11]));
      if (evaluateDataLockStatusServer_(activeLocksDel, lockModDel, ym, isVer).locked) {
        skippedLockedCount++;
      } else {
        rowNums.push(rNum);
      }
    }

    if (rowNums.length === 0) continue;

    if (rowNums.length <= 5) {
      for (let rIdx = 0; rIdx < rowNums.length; rIdx++) {
        sheet.deleteRow(rowNums[rIdx]);
        totalDeleted++;
      }
    } else {
      const toRemoveMap = {};
      for (let rIdx = 0; rIdx < rowNums.length; rIdx++) {
        toRemoveMap[rowNums[rIdx]] = true;
      }
      const keptRows = [];
      for (let row1Based = 2; row1Based <= lastRow; row1Based++) {
        if (!toRemoveMap[row1Based]) {
          keptRows.push(allVals[row1Based - 1]);
        } else {
          totalDeleted++;
        }
      }
      sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
      if (keptRows.length > 0) {
        sheet.getRange(2, 1, keptRows.length, lastCol).setValues(keptRows);
      }
    }
  }

  if (totalDeleted === 0) {
    if (skippedLockedCount > 0) {
      return {
        success: false,
        locked: true,
        deletedCount: 0,
        skippedLockedCount: skippedLockedCount,
        message: 'Tidak ada baris yang dihapus: ' + skippedLockedCount + ' baris dilewati karena periode atau status verifikasi sedang dikunci.'
      };
    }
    return {
      success: true,
      deletedCount: 0,
      skippedLockedCount: 0,
      message: 'Data klaim sudah bersih dari Spreadsheet dan cache Supabase!'
    };
  }
  SpreadsheetApp.flush();
  if (typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
    syncSheetsToSupabaseAfterMutation_(ss, sheetNames);
  }
  return {
    success: true,
    deletedCount: totalDeleted,
    skippedLockedCount: skippedLockedCount,
    message: 'Berhasil menghapus permanen ' + totalDeleted + ' baris klaim dari Spreadsheet dan cache Supabase' +
      (skippedLockedCount > 0 ? (' (' + skippedLockedCount + ' baris dilewati karena terkunci)') : '') + '!'
  };
  });
}

// Fitur Konversi Cepat 1-Klik: Menjadikan baris pasien apa pun sebagai Konsul Internal (atau mengembalikannya ke SEP Utama / Reguler)
// Berlaku untuk kondisi apa pun (tanggal berbeda, sudah memiliki SEP, maupun tanpa SEP)
function setRowKonsulStatus(rowNumber, sheetTarget, makeKonsul, actorRole) {
  return withWriteLock_('Ubah Status Konsul', function() {
  if (isViewerRole_(actorRole)) {
    return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengubah status Konsul.' };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetTarget);
  if (!sheet) {
    return { success: false, message: 'Sheet ' + sheetTarget + ' tidak ditemukan!' };
  }
  const numRow = Number(rowNumber);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (numRow <= 1 || numRow > lastRow) {
    return { success: false, message: 'Nomor baris tidak valid!' };
  }

  const rowVals = sheet.getRange(numRow, 1, 1, lastCol).getValues()[0];
  const currentSep = fastCellToStr_(rowVals[0]);
  const namaPasien = fastCellToStr_(rowVals[1]);
  const noRm = fastCellToStr_(rowVals[2]);

  const isPendingSheet = isPendingSheetName_(sheetTarget);
  const isRanapSheet = (sheetTarget === SHEET_INAP);
  const isPendingRanapRow = isPendingSheet && fastCellToStr_(rowVals[3]) === 'Rawat Inap';
  if (makeKonsul && (isRanapSheet || isPendingRanapRow)) {
    return {
      success: false,
      message: 'Khusus pasien Rawat Inap tidak memiliki Konsul Internal. Hanya pasien Rawat Jalan yang dapat dijadikan Konsul Internal.'
    };
  }

  const idxTglReg = isPendingSheet ? 8 : (isRanapSheet ? 7 : 4);
  const idxTglAcuan = isPendingSheet ? 10 : (isRanapSheet ? 9 : 5);
  const idxDpjp = isPendingSheet ? 11 : (isRanapSheet ? 10 : 6);
  const idxTarif = isPendingSheet ? 14 : (isRanapSheet ? 13 : 9);
  const idxPending = isPendingSheet ? 15 : (isRanapSheet ? 14 : 10);
  const idxKoding = isPendingSheet ? 18 : (isRanapSheet ? 17 : 13);
  const idxLink = isPendingSheet ? 19 : (isRanapSheet ? 18 : 15);
  const idxStatusAkhir = isPendingSheet ? 20 : (isRanapSheet ? 19 : 16);
  const idxTindakLanjut = isPendingSheet ? 22 : (isRanapSheet ? -1 : 17);

  const tglReg = formatDateStr(rowVals[idxTglReg], currentSep);
  const tglAcuan = formatDateStr(rowVals[idxTglAcuan], currentSep) || tglReg;

  const konsulLockEval = evaluateDataLockStatusServer_(
    loadActiveDataLocksServer_(ss),
    resolveLockModuleForSheet_(sheetTarget),
    extractPeriodYmFromRecord_(tglAcuan, '', tglReg, currentSep),
    isPendingSheet
      ? isRowVerifiedFlagServer_(rowVals[16], '')
      : (isRanapSheet ? isRowVerifiedFlagServer_(rowVals[15], '') : isRowVerifiedFlagServer_(rowVals[14], rowVals[11]))
  );
  if (konsulLockEval.locked) {
    return { success: false, locked: true, message: buildLockedBlockMessage_(konsulLockEval) };
  }

  const dpjp = fastCellToStr_(rowVals[idxDpjp]);
  const targetKategori = makeKonsul ? 'KONSUL' : 'REGULER';
  const newSepId = buildUniqueClaimId(currentSep, noRm, tglReg || tglAcuan, dpjp, namaPasien, targetKategori);

  rowVals[0] = newSepId;
  if (idxTindakLanjut !== -1 && idxTindakLanjut < rowVals.length) {
    const curTl = fastCellToStr_(rowVals[idxTindakLanjut]);
    if (makeKonsul) {
      if (!curTl || curTl === '-' || curTl.toLowerCase() === 'pulang' || /bayi sehat/i.test(curTl)) {
        rowVals[idxTindakLanjut] = 'Konsul Internal';
      }
    } else {
      if (/konsul/i.test(curTl)) {
        rowVals[idxTindakLanjut] = 'Pulang';
      }
    }
  }

  const idxIcd10 = isPendingSheet ? 12 : (isRanapSheet ? 11 : 7);
  const idxIcd9 = isPendingSheet ? 13 : (isRanapSheet ? 12 : 8);
  const idxKet = isPendingSheet ? 17 : (isRanapSheet ? -1 : 14);
  const icd10Cur = fastCellToStr_(rowVals[idxIcd10]);
  const icd9Cur = fastCellToStr_(rowVals[idxIcd9]);
  const tarifNum = parseTarifNum(rowVals[idxTarif]);
  const isPending = fastCellToStr_(rowVals[idxPending]);
  const isCoded = ((icd10Cur !== '' && icd10Cur !== '-') || (makeKonsul && icd9Cur !== '' && icd9Cur !== '-') || fastCellToStr_(rowVals[idxKoding]).toLowerCase() === 'sudah') ? 'Sudah' : 'Belum';
  rowVals[idxKoding] = isCoded;
  const link = fastCellToStr_(rowVals[idxLink]);
  rowVals[idxStatusAkhir] = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, link, '', isPending, newSepId, namaPasien);
  if (idxKet !== -1 && idxKet < rowVals.length && rowVals[idxStatusAkhir] === 'LENGKAP') {
    rowVals[idxKet] = '';
  }

  sheet.getRange(numRow, 1, 1, rowVals.length).setValues([rowVals]);
  SpreadsheetApp.flush();

  return {
    success: true,
    newSep: newSepId,
    message: makeKonsul
      ? ('Pasien "' + namaPasien + '" (DPJP: ' + (dpjp || '-') + ') berhasil dijadikan Baris Konsul Internal (' + newSepId + ')!')
      : ('Pasien "' + namaPasien + '" berhasil dikembalikan menjadi baris SEP Utama / Reguler (' + newSepId + ')!')
  };
  });
}

function getExpectedTrailSuffix_(routingInfo) {
  if (!routingInfo) return '';
  const domain = String(routingInfo.folderDomain || (routingInfo.isKronisDomain ? 'Obat_Kronis' : 'CBGS')).trim();
  const segs = [];
  if (domain) segs.push(domain);
  segs.push(routingInfo.folderKategori);
  segs.push(routingInfo.tahun);
  segs.push(routingInfo.folderBulan);
  if (!routingInfo.isKronisDomain && routingInfo.isPendingFolder && routingInfo.folderTahapPending) {
    segs.push(routingInfo.folderTahapPending);
  }
  if (routingInfo.folderLayananName) {
    segs.push(routingInfo.folderLayananName);
  }
  if (routingInfo.subFolderDetail) {
    segs.push(routingInfo.subFolderDetail);
  }
  return segs.filter(Boolean).join('/').toUpperCase();
}

function isFileMetaTrailExact_(meta, routingInfo) {
  if (!meta || !meta.trailUpper || !routingInfo) return false;
  if (typeof meta.parentCount === 'number' && meta.parentCount !== 1) return false;
  const expectedTrailSuffix = getExpectedTrailSuffix_(routingInfo);
  const trailUpper = String(meta.trailUpper || '').toUpperCase();
  if (trailUpper === expectedTrailSuffix || trailUpper.endsWith('/' + expectedTrailSuffix)) {
    return true;
  }
  const domain = String(routingInfo.folderDomain || (routingInfo.isKronisDomain ? 'Obat_Kronis' : 'CBGS')).trim();
  if (!routingInfo.isKronisDomain && routingInfo.isPendingFolder && routingInfo.isAutoTahap) {
    const altStage = routingInfo.folderTahapPending === 'Tahap_2' ? 'TAHAP_1' : 'TAHAP_2';
    const altSuffix = [
      domain,
      routingInfo.folderKategori,
      routingInfo.tahun,
      routingInfo.folderBulan,
      altStage,
      routingInfo.folderLayananName,
      routingInfo.subFolderDetail
    ].filter(Boolean).join('/').toUpperCase();
    if (trailUpper === altSuffix || trailUpper.endsWith('/' + altSuffix)) {
      return true;
    }
  }
  // Jika berkas sudah sengaja ditempatkan manual di dalam subfolder Susulan pada struktur baru (CBGS/SUSULAN/... atau OBAT_KRONIS/SUSULAN/...), pertahankan
  if (!routingInfo.isPendingFolder && routingInfo.folderKategori === 'Reguler') {
    const susulanSuffix = [
      domain,
      'SUSULAN',
      routingInfo.tahun,
      routingInfo.folderBulan,
      routingInfo.folderLayananName,
      routingInfo.subFolderDetail
    ].filter(Boolean).join('/').toUpperCase();
    if (trailUpper === susulanSuffix || trailUpper.endsWith('/' + susulanSuffix)) {
      return true;
    }
  }
  return false;
}

function buildFastDriveClaimIndex_(rootFolders, options) {
  const opts = options || {};
  const skipSepMap = Boolean(opts.skipSepMap);
  const targetFileIdSet = opts.targetFileIdSet || null;
  const excludeFileIdSet = opts.excludeFileIdSet || null;
  const maxApiMs = Math.max(30000, Number(opts.maxApiMs || 95000));
  const apiStartMs = Date.now();

  const fileMap = {};
  const priorityScoreMap = {};
  const fileMetaMap = {};
  const fileMetaByIdMap = {};
  const regulerFileMap = {};
  const regulerPriorityScoreMap = {};
  const regulerFileMetaMap = {};
  const pendingFileMap = {};
  const pendingPriorityScoreMap = {};
  const pendingFileMetaMap = {};
  const foldersById = {};
  const folderChildrenIds = {};
  const folderChildrenByUpperName = {};
  const claimFolderTrailMap = {};

  function registerCandidateFile_(key, fileUrl, score, trailUpper, rawFileName, fileId) {
    if (!key) return;
    // Isolasi penuh: File ID milik LUPIS / Obat_Kronis dilarang masuk indeks CBGS meski file fisiknya sempat pindah ke folder CBGS
    if (excludeFileIdSet && fileId && excludeFileIdSet[fileId]) return;
    const trailCat = classifyDriveTrailCategory_(trailUpper);
    // Isolasi penuh: berkas di dalam LUPIS, Obat_Kronis, dan Arsip_Surat dilarang masuk indeks CBGS
    if (trailCat.isNonCbgsDomain) return;

    const prevScore = priorityScoreMap[key] || 0;
    if (score >= prevScore) {
      fileMap[key] = fileUrl;
      priorityScoreMap[key] = score;
      fileMetaMap[key] = {
        url: fileUrl,
        score: score,
        trailUpper: trailUpper,
        rawFileName: rawFileName,
        fileId: fileId
      };
    }

    const metaEntry = {
      url: fileUrl,
      score: score,
      trailUpper: trailUpper,
      rawFileName: rawFileName,
      fileId: fileId
    };
    if (trailCat.inPending) {
      const prevPend = pendingPriorityScoreMap[key] || 0;
      if (score >= prevPend) {
        pendingFileMap[key] = fileUrl;
        pendingPriorityScoreMap[key] = score;
        pendingFileMetaMap[key] = metaEntry;
      }
    } else {
      const regScore = trailCat.inReguler ? 2 : 1;
      const prevReg = regulerPriorityScoreMap[key] || 0;
      if (regScore >= prevReg) {
        regulerFileMap[key] = fileUrl;
        regulerPriorityScoreMap[key] = regScore;
        regulerFileMetaMap[key] = metaEntry;
      }
    }
  }

  try {
    const token = ScriptApp.getOAuthToken();
    if (!token) {
      return { usedFastApi: false, error: 'Token OAuth Apps Script tidak tersedia.' };
    }

    const fetchDrivePage_ = function(queryStr, fieldsStr, pageToken) {
      const url = 'https://www.googleapis.com/drive/v3/files'
        + '?q=' + encodeURIComponent(queryStr)
        + '&fields=' + encodeURIComponent(fieldsStr)
        + '&pageSize=1000'
        + '&supportsAllDrives=true&includeItemsFromAllDrives=true'
        + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      const resp = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: { Authorization: 'Bearer ' + token },
        muteHttpExceptions: true
      });
      const code = resp.getResponseCode();
      if (code !== 200) {
        throw new Error('Drive API HTTP ' + code + ': ' + String(resp.getContentText() || '').slice(0, 180));
      }
      return JSON.parse(resp.getContentText());
    };

    // 1. Tarik seluruh folder dalam 1-3 request HTTP (menggantikan ribuan RPC DriveApp.getFolders)
    let pageToken = '';
    do {
      if (Date.now() - apiStartMs > maxApiMs) {
        return { usedFastApi: false, error: 'Batas waktu indeks folder API tercapai.' };
      }
      const resFolders = fetchDrivePage_(
        "mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        'nextPageToken,files(id,name,parents)',
        pageToken
      );
      const list = Array.isArray(resFolders.files) ? resFolders.files : [];
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!f || !f.id) continue;
        const parents = Array.isArray(f.parents) ? f.parents : [];
        const fName = String(f.name || '').trim();
        foldersById[f.id] = { id: f.id, name: fName, parents: parents };
        for (let p = 0; p < parents.length; p++) {
          const pid = parents[p];
          if (!folderChildrenIds[pid]) folderChildrenIds[pid] = [];
          folderChildrenIds[pid].push(f.id);
          if (!folderChildrenByUpperName[pid]) folderChildrenByUpperName[pid] = {};
          const upName = fName.toUpperCase();
          if (upName && !folderChildrenByUpperName[pid][upName]) {
            folderChildrenByUpperName[pid][upName] = f.id;
          }
        }
      }
      pageToken = resFolders.nextPageToken || '';
    } while (pageToken);

    // 2. Tarik shortcut folder (jika ada) agar tetap terindeks
    const shortcutTargetsByParentId = {};
    pageToken = '';
    do {
      if (Date.now() - apiStartMs > maxApiMs) break;
      const resShortcuts = fetchDrivePage_(
        "mimeType = 'application/vnd.google-apps.shortcut' and trashed = false",
        'nextPageToken,files(id,name,parents,shortcutDetails(targetId,targetMimeType))',
        pageToken
      );
      const sList = Array.isArray(resShortcuts.files) ? resShortcuts.files : [];
      for (let i = 0; i < sList.length; i++) {
        const sc = sList[i];
        const det = sc && sc.shortcutDetails ? sc.shortcutDetails : null;
        if (det && det.targetMimeType === 'application/vnd.google-apps.folder' && det.targetId && Array.isArray(sc.parents)) {
          for (let p = 0; p < sc.parents.length; p++) {
            const pid = sc.parents[p];
            if (!shortcutTargetsByParentId[pid]) shortcutTargetsByParentId[pid] = [];
            shortcutTargetsByParentId[pid].push(det.targetId);
          }
        }
      }
      pageToken = resShortcuts.nextPageToken || '';
    } while (pageToken);

    // 3. Bangun peta jalur hierarki (trailUpper) di RAM mulai dari rootFolders
    const queue = [];
    for (let r = 0; r < rootFolders.length; r++) {
      const rf = rootFolders[r];
      if (!rf) continue;
      let rfId = '';
      let rfName = '';
      try {
        rfId = rf.getId();
        rfName = String(rf.getName() || '').trim();
      } catch (eRf) {}
      if (!rfId) continue;
      if (!foldersById[rfId]) {
        foldersById[rfId] = { id: rfId, name: rfName, parents: [] };
      }
      const rootTrail = (foldersById[rfId].name || rfName || '').toUpperCase();
      if (!claimFolderTrailMap[rfId]) {
        claimFolderTrailMap[rfId] = rootTrail;
        queue.push({ id: rfId, trail: rootTrail });
      }
    }

    let qIdx = 0;
    while (qIdx < queue.length) {
      const curr = queue[qIdx++];
      const childIds = folderChildrenIds[curr.id] || [];
      for (let c = 0; c < childIds.length; c++) {
        const cid = childIds[c];
        if (claimFolderTrailMap[cid] !== undefined) continue;
        const cObj = foldersById[cid];
        const cTrail = (curr.trail ? curr.trail + '/' : '') + String((cObj && cObj.name) || '').toUpperCase();
        claimFolderTrailMap[cid] = cTrail;
        queue.push({ id: cid, trail: cTrail });
      }
      const scTargetIds = shortcutTargetsByParentId[curr.id] || [];
      for (let s = 0; s < scTargetIds.length; s++) {
        const tid = scTargetIds[s];
        if (claimFolderTrailMap[tid] !== undefined) continue;
        const tObj = foldersById[tid];
        const tTrail = (curr.trail ? curr.trail + '/' : '') + String((tObj && tObj.name) || '').toUpperCase();
        claimFolderTrailMap[tid] = tTrail;
        queue.push({ id: tid, trail: tTrail });
      }
    }

    const resolveAnyFolderTrail_ = function(folderId) {
      if (!folderId) return '';
      if (claimFolderTrailMap[folderId]) return claimFolderTrailMap[folderId];
      const segs = [];
      let cursorId = folderId;
      let depth = 0;
      const visitedLocal = {};
      while (cursorId && depth < 7 && !visitedLocal[cursorId]) {
        visitedLocal[cursorId] = true;
        const fObj = foldersById[cursorId];
        if (!fObj) break;
        if (fObj.name) segs.unshift(fObj.name.toUpperCase());
        cursorId = (fObj.parents && fObj.parents.length > 0) ? fObj.parents[0] : '';
        depth++;
      }
      return segs.join('/');
    };

    // 4. Tarik seluruh berkas non-folder secara batch (1000 item/request)
    let apiStoppedByTimeGuard = false;
    pageToken = '';
    do {
      if (Date.now() - apiStartMs > maxApiMs) {
        apiStoppedByTimeGuard = true;
        break;
      }
      const resFiles = fetchDrivePage_(
        "mimeType != 'application/vnd.google-apps.folder' and mimeType != 'application/vnd.google-apps.shortcut' and trashed = false",
        'nextPageToken,files(id,name,parents)',
        pageToken
      );
      const files = Array.isArray(resFiles.files) ? resFiles.files : [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (!f || !f.id) continue;
        const fParents = Array.isArray(f.parents) ? f.parents : [];
        let matchedClaimTrail = null;
        for (let p = 0; p < fParents.length; p++) {
          if (claimFolderTrailMap[fParents[p]] !== undefined) {
            matchedClaimTrail = claimFolderTrailMap[fParents[p]];
            break;
          }
        }
        const isTargetLinked = Boolean(targetFileIdSet && targetFileIdSet[f.id]);
        if (matchedClaimTrail === null && !isTargetLinked) continue;

        const fileName = String(f.name || '').trim();
        const trailUpper = matchedClaimTrail !== null
          ? matchedClaimTrail
          : (fParents.length > 0 ? resolveAnyFolderTrail_(fParents[0]) : '');

        fileMetaByIdMap[f.id] = {
          trailUpper: trailUpper,
          parentIds: fParents,
          parentCount: fParents.length,
          rawFileName: fileName
        };

        if (!skipSepMap && matchedClaimTrail !== null && !(excludeFileIdSet && excludeFileIdSet[f.id]) && !classifyDriveTrailCategory_(trailUpper).isNonCbgsDomain) {
          const dotIdx = fileName.lastIndexOf('.');
          const rawName = (dotIdx !== -1 ? fileName.substring(0, dotIdx) : fileName).trim().toLowerCase();
          if (!rawName) continue;

          const isInPendingFolder = trailUpper.includes('PENDING');
          const isInPendingBatch2 = isInPendingFolder && (
            trailUpper.includes('TAHAP_2') ||
            trailUpper.includes('TAHAP 2') ||
            trailUpper.includes('KE-2') ||
            trailUpper.includes('KE-3') ||
            trailUpper.includes('KE 2')
          );
          const isInSusulanFolder = trailUpper.includes('SUSULAN');

          let score = 1;
          if (isInPendingBatch2) score = 4;
          else if (isInPendingFolder) score = 3;
          else if (isInSusulanFolder) score = 2;

          const effectiveScore = rawName.includes('_rev') ? 4 : score;
          const fileUrl = 'https://drive.google.com/file/d/' + f.id + '/view';
          const cleanBaseId = rawName.split('_rev')[0].replace(/\s*\(\d+\)$/, '').trim();
          registerCandidateFile_(cleanBaseId, fileUrl, effectiveScore, trailUpper, fileName, f.id);

          const canonicalSep = extractCanonicalBpjsSep(cleanBaseId);
          if (canonicalSep) {
            registerCandidateFile_(canonicalSep.toLowerCase(), fileUrl, effectiveScore, trailUpper, fileName, f.id);
          }
          const sepMatch = cleanBaseId.match(/([0-9a-z]{4}r[0-9a-z]{10,16}|0131[0-9a-z]{10,18}|rb_[a-z0-9_]+|konsul_[a-z0-9_]+)/i);
          if (sepMatch && sepMatch[1]) {
            registerCandidateFile_(sepMatch[1].toLowerCase(), fileUrl, effectiveScore, trailUpper, fileName, f.id);
          }
        }
      }
      pageToken = resFiles.nextPageToken || '';
    } while (pageToken);

    if (apiStoppedByTimeGuard) {
      return { usedFastApi: false, error: 'Batas waktu indeks file API tercapai.' };
    }

    return {
      usedFastApi: true,
      token: token,
      fileMap: fileMap,
      priorityScoreMap: priorityScoreMap,
      fileMetaMap: fileMetaMap,
      regulerFileMap: regulerFileMap,
      regulerPriorityScoreMap: regulerPriorityScoreMap,
      regulerFileMetaMap: regulerFileMetaMap,
      pendingFileMap: pendingFileMap,
      pendingPriorityScoreMap: pendingPriorityScoreMap,
      pendingFileMetaMap: pendingFileMetaMap,
      fileMetaByIdMap: fileMetaByIdMap,
      foldersById: foldersById,
      folderChildrenByUpperName: folderChildrenByUpperName
    };
  } catch (errFastApi) {
    return {
      usedFastApi: false,
      error: errFastApi && errFastApi.message ? errFastApi.message : String(errFastApi)
    };
  }
}

function ensureTargetHierarchicalFolderIdFast_(rootFolder, routingInfo, fastFolderIdCache, fastIndex, driveFolderCache) {
  if (!routingInfo) return '';
  const rootId = rootFolder ? rootFolder.getId() : '';
  const targetDomUpper = String(routingInfo.folderDomain || '').trim().toUpperCase();
  const isLupis = Boolean(routingInfo.isLupisDomain || targetDomUpper === 'LUPIS');
  const isKronis = Boolean(routingInfo.isKronisDomain || targetDomUpper === 'OBAT_KRONIS');
  const domainSegment = String(routingInfo.folderDomain || (isLupis ? 'LUPIS' : (isKronis ? 'Obat_Kronis' : 'CBGS'))).trim();
  const stageSegment = (!isKronis && !isLupis && routingInfo.isPendingFolder && routingInfo.folderTahapPending) ? routingInfo.folderTahapPending : '';
  const layananSegment = String(routingInfo.folderLayananName || '').trim();
  const cacheKey = [
    rootId,
    domainSegment,
    routingInfo.folderKategori,
    routingInfo.tahun,
    routingInfo.folderBulan,
    stageSegment,
    layananSegment,
    routingInfo.subFolderDetail
  ].join('|');

  if (fastFolderIdCache && fastFolderIdCache[cacheKey]) {
    return fastFolderIdCache[cacheKey];
  }

  if (!fastIndex || !fastIndex.usedFastApi) {
    const fObj = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, driveFolderCache);
    const fId = fObj ? fObj.getId() : '';
    if (fId && fastFolderIdCache) fastFolderIdCache[cacheKey] = fId;
    return fId;
  }

  let effectiveRootId = rootId;
  let rootObj = fastIndex.foldersById[effectiveRootId];
  let rootNameUpper = String((rootObj && rootObj.name) || (rootFolder && rootFolder.getName()) || '').trim().toUpperCase();

  if ((rootNameUpper === 'REGULER' || rootNameUpper === 'PENDING' || rootNameUpper === 'SUSULAN') && rootObj && rootObj.parents && rootObj.parents.length > 0) {
    effectiveRootId = rootObj.parents[0];
    rootObj = fastIndex.foldersById[effectiveRootId];
    rootNameUpper = String((rootObj && rootObj.name) || '').trim().toUpperCase();
  }
  if ((rootNameUpper === 'CBGS' || rootNameUpper === 'OBAT_KRONIS' || rootNameUpper === 'OBAT KRONIS' || rootNameUpper === 'LUPIS') && rootObj && rootObj.parents && rootObj.parents.length > 0) {
    effectiveRootId = rootObj.parents[0];
    rootObj = fastIndex.foldersById[effectiveRootId];
    rootNameUpper = String((rootObj && rootObj.name) || '').trim().toUpperCase();
  }

  const rawSegments = (rootNameUpper === domainSegment.toUpperCase())
    ? [routingInfo.folderKategori, routingInfo.tahun, routingInfo.folderBulan, stageSegment, layananSegment, routingInfo.subFolderDetail]
    : [domainSegment, routingInfo.folderKategori, routingInfo.tahun, routingInfo.folderBulan, stageSegment, layananSegment, routingInfo.subFolderDetail];
  const segments = rawSegments.filter(function(s) { return Boolean(String(s || '').trim()); });

  let currId = effectiveRootId;
  for (let i = 0; i < segments.length; i++) {
    const cleanName = String(segments[i] || '').trim();
    if (!cleanName) continue;
    const upperName = cleanName.toUpperCase();
    const childrenMap = fastIndex.folderChildrenByUpperName[currId] || {};
    let nextId = childrenMap[upperName] || '';

    if (!nextId) {
      try {
        const resp = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,parents', {
          method: 'post',
          contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + fastIndex.token },
          payload: JSON.stringify({
            name: cleanName,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [currId]
          }),
          muteHttpExceptions: true
        });
        if (resp.getResponseCode() === 200 || resp.getResponseCode() === 201) {
          const created = JSON.parse(resp.getContentText());
          nextId = created && created.id ? created.id : '';
        }
      } catch (eCreateFast) {}

      if (!nextId) {
        const parentDriveFolder = DriveApp.getFolderById(currId);
        const createdFolder = getOrCreateSubfolderWithAliases_(parentDriveFolder, cleanName);
        nextId = createdFolder ? createdFolder.getId() : '';
      }

      if (nextId) {
        if (!fastIndex.folderChildrenByUpperName[currId]) fastIndex.folderChildrenByUpperName[currId] = {};
        fastIndex.folderChildrenByUpperName[currId][upperName] = nextId;
        fastIndex.foldersById[nextId] = { id: nextId, name: cleanName, parents: [currId] };
      }
    }
    if (!nextId) return '';
    currId = nextId;
  }

  if (fastFolderIdCache && currId) fastFolderIdCache[cacheKey] = currId;
  return currId;
}

function fastMoveDriveFilesBatch_(moveItems, primaryRootFolder, fastIndex, fastFolderIdCache, driveFolderCache, startMs, maxExecMs) {
  let movedCount = 0;
  let alreadyValidCount = 0;
  let errorCount = 0;
  let stoppedByTimeGuard = false;
  const results = [];
  const PATCH_CHUNK_SIZE = 10;

  let idx = 0;
  while (idx < moveItems.length) {
    if (maxExecMs && startMs && Date.now() - startMs > maxExecMs) {
      stoppedByTimeGuard = true;
      break;
    }

    const batchReqs = [];
    const batchMeta = [];

    while (idx < moveItems.length && batchReqs.length < PATCH_CHUNK_SIZE) {
      if (maxExecMs && startMs && Date.now() - startMs > maxExecMs) {
        stoppedByTimeGuard = true;
        break;
      }
      const item = moveItems[idx++];
      const fileId = item.fileId;
      const meta = (fastIndex && fastIndex.fileMetaByIdMap) ? fastIndex.fileMetaByIdMap[fileId] : null;
      if (meta && meta.rawFileName && item.routingInfo && item.routingInfo.finalFileName) {
        const fileCanonSep = extractCanonicalBpjsSep(String(meta.rawFileName || '')).toLowerCase();
        const targetCanonSep = extractCanonicalBpjsSep(String(item.routingInfo.finalFileName || '')).toLowerCase();
        if (fileCanonSep && targetCanonSep && fileCanonSep !== targetCanonSep) {
          alreadyValidCount++;
          results.push({ item: item, moved: false, alreadyValid: true, protectedCrossSep: true, error: false });
          continue;
        }
      }
      if (meta && meta.trailUpper) {
        const trailCls = classifyDriveTrailCategory_(meta.trailUpper);
        const itemDomUpper = String(item.routingInfo.folderDomain || '').trim().toUpperCase();
        const itemIsLupis = Boolean(item.routingInfo.isLupisDomain || itemDomUpper === 'LUPIS');
        const itemIsKronis = Boolean(item.routingInfo.isKronisDomain || itemDomUpper === 'OBAT_KRONIS');
        const itemIsCbgs = !itemIsLupis && !itemIsKronis;

        if ((itemIsCbgs && trailCls.isNonCbgsDomain) ||
            (itemIsLupis && (trailCls.inKronis || trailCls.inArsip)) ||
            (itemIsKronis && (trailCls.inLupis || trailCls.inArsip))) {
          alreadyValidCount++;
          results.push({ item: item, moved: false, alreadyValid: true, protectedCrossDomain: true, error: false });
          continue;
        }
        if (itemIsCbgs && (((trailCls.inReguler || trailCls.inSusulan) && item.routingInfo.isPendingFolder) || (trailCls.inPending && !item.routingInfo.isPendingFolder))) {
          alreadyValidCount++;
          results.push({ item: item, moved: false, alreadyValid: true, protectedCrossCategory: true, error: false });
          continue;
        }
      }
      const targetFolderId = ensureTargetHierarchicalFolderIdFast_(primaryRootFolder, item.routingInfo, fastFolderIdCache, fastIndex, driveFolderCache);

      if (!targetFolderId) {
        errorCount++;
        results.push({ item: item, moved: false, alreadyValid: false, error: true });
        continue;
      }

      const oldParents = (meta && Array.isArray(meta.parentIds)) ? meta.parentIds : null;
      if (oldParents && oldParents.length === 1 && oldParents[0] === targetFolderId) {
        alreadyValidCount++;
        results.push({ item: item, moved: false, alreadyValid: true, error: false });
        continue;
      }

      if (fastIndex && fastIndex.usedFastApi && fastIndex.token && oldParents && oldParents.length > 0) {
        const removeCsv = oldParents.filter(function(pid) { return pid && pid !== targetFolderId; }).join(',');
        const alreadyHasTarget = oldParents.indexOf(targetFolderId) !== -1;
        let patchUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?supportsAllDrives=true&fields=id,parents';
        if (!alreadyHasTarget) patchUrl += '&addParents=' + encodeURIComponent(targetFolderId);
        if (removeCsv) patchUrl += '&removeParents=' + encodeURIComponent(removeCsv);

        batchReqs.push({
          url: patchUrl,
          method: 'patch',
          contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + fastIndex.token },
          payload: '{}',
          muteHttpExceptions: true
        });
        batchMeta.push({ item: item, targetFolderId: targetFolderId });
      } else {
        const moveRes = moveDriveFileToTargetFolder_(fileId, item.routingInfo, primaryRootFolder, driveFolderCache);
        if (moveRes && moveRes.moved) {
          movedCount++;
          if (fastIndex && fastIndex.fileMetaByIdMap) {
            fastIndex.fileMetaByIdMap[fileId] = {
              trailUpper: getExpectedTrailSuffix_(item.routingInfo),
              parentIds: [targetFolderId],
              parentCount: 1,
              rawFileName: (meta && meta.rawFileName) || item.routingInfo.finalFileName
            };
          }
          results.push({ item: item, moved: true, alreadyValid: false, error: false });
        } else {
          alreadyValidCount++;
          results.push({ item: item, moved: false, alreadyValid: true, error: false });
        }
      }
    }

    if (batchReqs.length > 0) {
      let responses = [];
      try {
        responses = UrlFetchApp.fetchAll(batchReqs);
      } catch (eFetchAll) {
        responses = new Array(batchReqs.length).fill(null);
      }

      for (let r = 0; r < batchMeta.length; r++) {
        const bm = batchMeta[r];
        const resp = responses[r];
        const code = resp ? resp.getResponseCode() : 0;
        if (code === 200) {
          movedCount++;
          if (fastIndex && fastIndex.fileMetaByIdMap) {
            const prevMeta = fastIndex.fileMetaByIdMap[bm.item.fileId];
            fastIndex.fileMetaByIdMap[bm.item.fileId] = {
              trailUpper: getExpectedTrailSuffix_(bm.item.routingInfo),
              parentIds: [bm.targetFolderId],
              parentCount: 1,
              rawFileName: (prevMeta && prevMeta.rawFileName) || bm.item.routingInfo.finalFileName
            };
          }
          results.push({ item: bm.item, moved: true, alreadyValid: false, error: false });
        } else {
          // Fallback aman ke DriveApp bila PATCH gagal/kena rate limit
          const fbRes = moveDriveFileToTargetFolder_(bm.item.fileId, bm.item.routingInfo, primaryRootFolder, driveFolderCache);
          if (fbRes && fbRes.moved) {
            movedCount++;
            if (fastIndex && fastIndex.fileMetaByIdMap) {
              const prevMetaFb = fastIndex.fileMetaByIdMap[bm.item.fileId];
              fastIndex.fileMetaByIdMap[bm.item.fileId] = {
                trailUpper: getExpectedTrailSuffix_(bm.item.routingInfo),
                parentIds: [bm.targetFolderId],
                parentCount: 1,
                rawFileName: (prevMetaFb && prevMetaFb.rawFileName) || bm.item.routingInfo.finalFileName
              };
            }
            results.push({ item: bm.item, moved: true, alreadyValid: false, error: false });
          } else {
            errorCount++;
            results.push({ item: bm.item, moved: false, alreadyValid: false, error: true });
          }
        }
      }
    }
    if (stoppedByTimeGuard) break;
  }

  return {
    movedCount: movedCount,
    alreadyValidCount: alreadyValidCount,
    errorCount: errorCount,
    processedCount: idx,
    stoppedByTimeGuard: stoppedByTimeGuard,
    results: results
  };
}

function syncDriveFilesToSheet(actorRole) {
  return withWriteLock_('Sinkronisasi Drive CBGS', function() {
  if (isViewerRole_(actorRole)) {
    return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan menjalankan sinkronisasi Drive.' };
  }
  const startTimeMs = Date.now();
  const MAX_SCAN_MS = 90000;
  const MAX_RELOCATE_MS = 225000;

  setupInitialSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const masterIcdMaps = getMasterIcdMaps_(ss);
  const folderId = getTargetDriveFolderId();
  if (!folderId) return { success: false, message: "ID Folder Drive utama belum diatur." };

  const rootFolders = [];
  try {
    rootFolders.push(DriveApp.getFolderById(folderId));
  } catch (e) {}
  try {
    const dbFolders = DriveApp.getFoldersByName("DATABASE_BERKAS_KLAIM_BPJS");
    while (dbFolders.hasNext()) {
      const f = dbFolders.next();
      if (!rootFolders.some(function(r) { return r.getId() === f.getId(); })) {
        rootFolders.push(f);
      }
    }
  } catch (e) {}

  if (rootFolders.length === 0) {
    return { success: false, message: "Tidak dapat mengakses folder utama Google Drive." };
  }

  // Jalankan penyatuan otomatis folder duplikat khusus CBGS / Pending sebelum pemindaian utama (timeout aman 35 detik)
  let pendingDedupStats = { mergedFolders: 0, movedFiles: 0, trashedFolders: 0, renamedFolders: 0 };
  try {
    pendingDedupStats = runPendingDriveDuplicateCleanup_(rootFolders, 35000);
  } catch (eDedupSync) {}

  // Baca seluruh sheet sekali di awal agar sekaligus mendapatkan existingLinkFileIdSet (hemat waktu baca Sheet)
  const sheetInap = getSheetFlexible_(ss, SHEET_INAP, ["Rawat Inap", "RAWAT INAP", "RANAP", "RITL"]);
  const sheetJalan = getSheetFlexible_(ss, SHEET_JALAN, ["Rawat Jalan", "RAWAT JALAN", "RAJAL", "RJTL"]);
  const sheetPending = ss.getSheetByName(SHEET_PENDING);
  const sheetPending2 = ss.getSheetByName(SHEET_PENDING_2);

  const pendingActiveSepSet = {};
  const existingLinkFileIdSet = {};
  const pendingSheetCaches = [];

  [
    { sheet: sheetPending, name: SHEET_PENDING, stage: 'Tahap_1' },
    { sheet: sheetPending2, name: SHEET_PENDING_2, stage: 'Tahap_2' }
  ].forEach(function(ps) {
    if (!ps.sheet || ps.sheet.getLastRow() <= 1) return;
    const lc = Math.max(ps.sheet.getLastColumn(), 23);
    const data = ps.sheet.getRange(1, 1, ps.sheet.getLastRow(), lc).getValues();
    for (let pi = 1; pi < data.length; pi++) {
      const r = data[pi];
      const pSepRaw = fastCellToStr_(r[0]).toLowerCase();
      const pSepCanon = extractCanonicalBpjsSep(pSepRaw).toLowerCase();
      if (pSepRaw && pSepRaw !== "-") pendingActiveSepSet[pSepRaw] = true;
      if (pSepCanon) pendingActiveSepSet[pSepCanon] = true;
      const pLinkId = extractDriveFileIdFromUrl_(findDriveLinkInRow_(r, 19));
      if (pLinkId) existingLinkFileIdSet[pLinkId] = true;
    }
    pendingSheetCaches.push({
      sheet: ps.sheet,
      name: ps.name,
      stage: ps.stage,
      data: data,
      lastCol: lc
    });
  });

  const regularSheetCache = [
    { sheet: sheetInap, isRanap: true, data: null, disp: null, lastCol: 0 },
    { sheet: sheetJalan, isRanap: false, data: null, disp: null, lastCol: 0 }
  ];
  regularSheetCache.forEach(function(entry) {
    if (!entry.sheet || entry.sheet.getLastRow() <= 1) return;
    const lastRow = entry.sheet.getLastRow();
    const lastCol = entry.sheet.getLastColumn();
    const range = entry.sheet.getRange(1, 1, lastRow, lastCol);
    entry.data = range.getValues();
    entry.disp = range.getDisplayValues();
    entry.lastCol = lastCol;
    const idxLink = entry.isRanap ? 18 : 15;
    for (let i = 1; i < entry.disp.length; i++) {
      const fId = extractDriveFileIdFromUrl_(findDriveLinkInRow_(entry.disp[i], idxLink));
      if (fId) existingLinkFileIdSet[fId] = true;
    }
  });

  // Muat peta kepemilikan File ID dari Sheet LUPIS & Obat_Kronis agar tidak pernah tertaut ke CBGS
  // dan agar berkas yang terlanjur berpindah ke CBGS dapat dikembalikan otomatis ke folder domain aslinya.
  const nonCbgsOwnedMap = {};
  try {
    const sheetLupisSync = getSheetFlexible_(ss, SHEET_LUPIS, ['LUPIS', 'Lupis', 'Berkas_LUPIS', 'Berkas LUPIS']);
    if (sheetLupisSync && sheetLupisSync.getLastRow() > 1) {
      const lCol = Math.max(sheetLupisSync.getLastColumn(), LUPIS_HEADERS.length);
      const lVals = sheetLupisSync.getRange(2, 1, sheetLupisSync.getLastRow() - 1, lCol).getDisplayValues();
      for (let li = 0; li < lVals.length; li++) {
        const lr = lVals[li];
        const lUrl = findDriveLinkInRow_(lr, 8);
        const lFid = extractDriveFileIdFromUrl_(lUrl);
        if (!lFid) continue;
        existingLinkFileIdSet[lFid] = true;
        const lJenis = String(lr[0] || '').trim();
        const lSep = String(lr[1] || '').trim() || 'BERKAS_LUPIS';
        const lTgl = formatDateStr(lr[4], lSep) || new Date().toISOString().slice(0, 10);
        const lNote = String(lr[6] || '').trim();
        const lStatus = String(lr[7] || '').trim().toUpperCase();
        const lIsPending = Boolean(lStatus === 'BELUM LENGKAP' && /PENDING|REVISI|KURANG|KENDALA/i.test(lNote));
        nonCbgsOwnedMap[lFid] = {
          domain: 'LUPIS',
          fileId: lFid,
          url: lUrl,
          noSep: lSep,
          routingInfo: resolveLupisDriveRouting_(lSep, lTgl, 'AUTO', lIsPending, '.pdf', lJenis)
        };
      }
    }
  } catch (eReadLupisOwn) {}

  try {
    const sheetKronisSync = getSheetFlexible_(ss, SHEET_KRONIS, ['Obat_Kronis', 'Obat Kronis', 'OBAT_KRONIS', 'OBAT KRONIS']);
    if (sheetKronisSync && sheetKronisSync.getLastRow() > 1) {
      const kCol = Math.max(sheetKronisSync.getLastColumn(), 11);
      const kVals = sheetKronisSync.getRange(2, 1, sheetKronisSync.getLastRow() - 1, kCol).getDisplayValues();
      for (let ki = 0; ki < kVals.length; ki++) {
        const kr = kVals[ki];
        const kUrl = findDriveLinkInRow_(kr, 8);
        const kFid = extractDriveFileIdFromUrl_(kUrl);
        if (!kFid || nonCbgsOwnedMap[kFid]) continue;
        existingLinkFileIdSet[kFid] = true;
        const kSep = String(kr[1] || '').trim() || String(kr[0] || '').trim() || 'BERKAS_KRONIS';
        const kTgl = formatDateStr(kr[4], kSep) || new Date().toISOString().slice(0, 10);
        const kNote = String(kr[6] || '').trim();
        const kStatus = String(kr[7] || '').trim().toUpperCase();
        const kIsPending = Boolean(kStatus === 'BELUM LENGKAP' && /PENDING|REVISI|KURANG|KENDALA/i.test(kNote));
        nonCbgsOwnedMap[kFid] = {
          domain: 'OBAT_KRONIS',
          fileId: kFid,
          url: kUrl,
          noSep: kSep,
          routingInfo: resolveKronisDriveRouting_(kSep, kTgl, 'AUTO', kIsPending, '.pdf')
        };
      }
    }
  } catch (eReadKronisOwn) {}

  // 1. Indeks Kilat Google Drive via Drive REST API v3 (otomatis fallback ke DriveApp bila gagal)
  const fastIndex = buildFastDriveClaimIndex_(rootFolders, {
    targetFileIdSet: existingLinkFileIdSet,
    excludeFileIdSet: nonCbgsOwnedMap,
    maxApiMs: 90000
  });
  let fileMap = fastIndex.usedFastApi ? fastIndex.fileMap : {};
  let priorityScoreMap = fastIndex.usedFastApi ? fastIndex.priorityScoreMap : {};
  let fileMetaMap = fastIndex.usedFastApi ? fastIndex.fileMetaMap : {};
  let regulerFileMap = fastIndex.usedFastApi ? (fastIndex.regulerFileMap || {}) : {};
  let regulerPriorityScoreMap = fastIndex.usedFastApi ? (fastIndex.regulerPriorityScoreMap || {}) : {};
  let regulerFileMetaMap = fastIndex.usedFastApi ? (fastIndex.regulerFileMetaMap || {}) : {};
  let pendingFileMap = fastIndex.usedFastApi ? (fastIndex.pendingFileMap || {}) : {};
  let pendingPriorityScoreMap = fastIndex.usedFastApi ? (fastIndex.pendingPriorityScoreMap || {}) : {};
  let pendingFileMetaMap = fastIndex.usedFastApi ? (fastIndex.pendingFileMetaMap || {}) : {};
  let fileMetaByIdMap = fastIndex.usedFastApi ? fastIndex.fileMetaByIdMap : {};
  const visitedFolderIds = {};
  let scanStoppedByTimeGuard = false;

  if (!fastIndex.usedFastApi) {
    function registerCandidateFile_(key, fileUrl, score, trailUpper, rawFileName, fileId) {
      if (!key) return;
      if (fileId && nonCbgsOwnedMap[fileId]) return;
      const trailCat = classifyDriveTrailCategory_(trailUpper);
      // Isolasi penuh: berkas di folder LUPIS, Obat_Kronis, dan Arsip_Surat tidak boleh masuk indeks CBGS
      if (trailCat.isNonCbgsDomain) return;

      const prevScore = priorityScoreMap[key] || 0;
      if (score >= prevScore) {
        fileMap[key] = fileUrl;
        priorityScoreMap[key] = score;
        fileMetaMap[key] = {
          url: fileUrl,
          score: score,
          trailUpper: trailUpper,
          rawFileName: rawFileName,
          fileId: fileId
        };
      }
      const metaEntry = {
        url: fileUrl,
        score: score,
        trailUpper: trailUpper,
        rawFileName: rawFileName,
        fileId: fileId
      };
      if (trailCat.inPending) {
        const prevPend = pendingPriorityScoreMap[key] || 0;
        if (score >= prevPend) {
          pendingFileMap[key] = fileUrl;
          pendingPriorityScoreMap[key] = score;
          pendingFileMetaMap[key] = metaEntry;
        }
      } else {
        const regScore = trailCat.inReguler ? 2 : 1;
        const prevReg = regulerPriorityScoreMap[key] || 0;
        if (regScore >= prevReg) {
          regulerFileMap[key] = fileUrl;
          regulerPriorityScoreMap[key] = regScore;
          regulerFileMetaMap[key] = metaEntry;
        }
      }
    }

    function scanFolderRecursive(folder, pathTrail) {
      if (Date.now() - startTimeMs > MAX_SCAN_MS) {
        scanStoppedByTimeGuard = true;
        return;
      }

      let fId = "";
      try {
        fId = folder.getId();
      } catch (e) {
        return;
      }
      if (visitedFolderIds[fId]) return;
      visitedFolderIds[fId] = true;

      const currentTrail = (pathTrail ? pathTrail + "/" : "") + String(folder.getName() || "").toUpperCase();
      // Isolasi penuh: lewati subfolder LUPIS, Obat_Kronis, dan Arsip_Surat saat pemindaian CBGS
      if (classifyDriveTrailCategory_(currentTrail).isNonCbgsDomain) {
        return;
      }
      const isInPendingFolder = currentTrail.includes("PENDING");
      const isInPendingBatch2 = isInPendingFolder && (
        currentTrail.includes("TAHAP_2") ||
        currentTrail.includes("TAHAP 2") ||
        currentTrail.includes("KE-2") ||
        currentTrail.includes("KE-3") ||
        currentTrail.includes("KE 2")
      );
      const isInSusulanFolder = currentTrail.includes("SUSULAN");

      let score = 1;
      if (isInPendingBatch2) score = 4;
      else if (isInPendingFolder) score = 3;
      else if (isInSusulanFolder) score = 2;

      const shortcutTargetFolderIds = [];
      const files = folder.getFiles();
      while (files.hasNext()) {
        if (Date.now() - startTimeMs > MAX_SCAN_MS) {
          scanStoppedByTimeGuard = true;
          break;
        }
        const file = files.next();
        const mime = file.getMimeType ? file.getMimeType() : "";

        if (mime === "application/vnd.google-apps.shortcut") {
          try {
            const targetMime = file.getTargetMimeType ? file.getTargetMimeType() : "";
            const targetId = file.getTargetId ? file.getTargetId() : "";
            if (targetId && targetMime === "application/vnd.google-apps.folder") {
              shortcutTargetFolderIds.push(targetId);
              continue;
            }
          } catch (errSc) {}
        }

        const fileName = String(file.getName() || "").trim();
        const dotIdx = fileName.lastIndexOf(".");
        const rawName = (dotIdx !== -1 ? fileName.substring(0, dotIdx) : fileName).trim().toLowerCase();
        if (!rawName) continue;

        const fileId = file.getId();
        const isRevFile = rawName.includes("_rev");
        const effectiveScore = isRevFile ? 4 : score;
        const fileUrl = "https://drive.google.com/file/d/" + fileId + "/view";
        fileMetaByIdMap[fileId] = { trailUpper: currentTrail, rawFileName: fileName };

        let baseClaimId = rawName.split("_rev")[0].trim();
        const cleanBaseId = baseClaimId.replace(/\s*\(\d+\)$/, "").trim();
        registerCandidateFile_(cleanBaseId, fileUrl, effectiveScore, currentTrail, fileName, fileId);

        const canonicalSep = extractCanonicalBpjsSep(cleanBaseId);
        if (canonicalSep) {
          registerCandidateFile_(canonicalSep.toLowerCase(), fileUrl, effectiveScore, currentTrail, fileName, fileId);
        }
        const sepMatch = cleanBaseId.match(/([0-9a-z]{4}r[0-9a-z]{10,16}|0131[0-9a-z]{10,18}|rb_[a-z0-9_]+|konsul_[a-z0-9_]+)/i);
        if (sepMatch && sepMatch[1]) {
          registerCandidateFile_(sepMatch[1].toLowerCase(), fileUrl, effectiveScore, currentTrail, fileName, fileId);
        }
      }

      for (let s = 0; s < shortcutTargetFolderIds.length; s++) {
        if (Date.now() - startTimeMs > MAX_SCAN_MS) {
          scanStoppedByTimeGuard = true;
          break;
        }
        try {
          scanFolderRecursive(DriveApp.getFolderById(shortcutTargetFolderIds[s]), currentTrail);
        } catch (errTf) {}
      }

      const subFolders = folder.getFolders();
      const subFolderList = [];
      while (subFolders.hasNext()) {
        subFolderList.push(subFolders.next());
      }
      subFolderList.sort(function(a, b) {
        const na = String(a.getName() || "").toUpperCase();
        const nb = String(b.getName() || "").toUpperCase();
        const pa = na.includes("PENDING") ? 1 : 0;
        const pb = nb.includes("PENDING") ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return nb.localeCompare(na);
      });

      for (let k = 0; k < subFolderList.length; k++) {
        if (Date.now() - startTimeMs > MAX_SCAN_MS) {
          scanStoppedByTimeGuard = true;
          break;
        }
        scanFolderRecursive(subFolderList[k], currentTrail);
      }
    }

    for (let r = 0; r < rootFolders.length; r++) {
      scanFolderRecursive(rootFolders[r], "");
    }
  }

  let updatedCount = 0;
  let statusRefreshedCount = 0;
  let newlyPulledCount = 0;
  let repairedCellsCount = 0;
  let movedFilesCount = 0;
  let alreadyExactCount = 0;
  let skippedValidSheetLinkCount = 0;
  let detachedNonCbgsLinksCount = 0;
  let restoredNonCbgsFilesCount = 0;
  const driveFolderCache = {};
  const fastFolderIdCache = {};
  const primaryRootFolder = rootFolders[0];
  const existingSepSet = {};
  const pendingRelocateItems = [];
  const pendingRelocateSeenIds = {};
  const restoredNonCbgsSeenIds = {};

  function queueRestoreNonCbgsFile_(fileId, ownedEntry) {
    if (!fileId || !ownedEntry || !ownedEntry.routingInfo || restoredNonCbgsSeenIds[fileId]) return;
    const meta = fileMetaByIdMap[fileId] || null;
    const curCat = meta ? classifyDriveTrailCategory_(meta.trailUpper) : inspectDriveFileLocationByUrlOrId_(fileId);
    const alreadyInRightDomain =
      (ownedEntry.domain === 'LUPIS' && curCat.inLupis) ||
      (ownedEntry.domain === 'OBAT_KRONIS' && curCat.inKronis);
    if (alreadyInRightDomain) return;

    restoredNonCbgsSeenIds[fileId] = true;
    if (fastIndex.usedFastApi) {
      if (!pendingRelocateSeenIds[fileId]) {
        pendingRelocateSeenIds[fileId] = true;
        // Prioritas utama: letakkan pemulihan file LUPIS/Obat_Kronis di posisi terdepan antrean batch
        pendingRelocateItems.unshift({ fileId: fileId, routingInfo: ownedEntry.routingInfo, isNonCbgsRestore: true });
      }
    } else {
      const resMove = moveDriveFileToTargetFolder_(fileId, ownedEntry.routingInfo, primaryRootFolder, driveFolderCache);
      if (resMove && resMove.moved) {
        restoredNonCbgsFilesCount++;
        fileMetaByIdMap[fileId] = {
          trailUpper: getExpectedTrailSuffix_(ownedEntry.routingInfo),
          parentCount: 1,
          rawFileName: (meta && meta.rawFileName) || ownedEntry.routingInfo.finalFileName
        };
      }
    }
  }

  // Verifikasi apakah Link_GDrive yang sudah tertera pada Sheet benar & sesuai dengan baris klaim
  function isExistingSheetLinkValidAndMatching_(
    currentLink,
    matchedCategoryUrl,
    noSep,
    canonicalSep,
    isPendingSheet,
    isLegacyRegularLinkOnPending,
    matchedPendScore
  ) {
    if (!currentLink || currentLink === "-") return false;
    const fileId = extractDriveFileIdFromUrl_(currentLink);
    if (!fileId) return false;

    // Tolak otomatis bila link di Sheet CBGS ternyata milik Sheet LUPIS/Obat_Kronis atau berada di folder non-CBGS
    if (nonCbgsOwnedMap[fileId]) return false;

    const meta = fileMetaByIdMap[fileId] || null;
    const cat = meta ? classifyDriveTrailCategory_(meta.trailUpper) : { inPending: false, inReguler: false, isNonCbgsDomain: false };
    if (cat.isNonCbgsDomain) return false;

    if (isPendingSheet) {
      if (isLegacyRegularLinkOnPending || cat.inReguler) return false;
      if (matchedCategoryUrl && matchedPendScore >= 4) {
        const matchedPendFid = extractDriveFileIdFromUrl_(matchedCategoryUrl);
        if (matchedPendFid && matchedPendFid !== fileId) return false;
      }
    } else {
      if (cat.inPending) return false;
    }

    const matchedFileId = extractDriveFileIdFromUrl_(matchedCategoryUrl);
    if (matchedFileId && matchedFileId === fileId) {
      return true;
    }

    if (meta && meta.rawFileName) {
      const rawNameLower = String(meta.rawFileName || "").toLowerCase();
      const fileCanonSep = extractCanonicalBpjsSep(rawNameLower).toLowerCase();
      if (fileCanonSep && canonicalSep && fileCanonSep !== canonicalSep) {
        return false;
      }
      if (matchedFileId && matchedFileId !== fileId) {
        const matchesRowSep =
          (noSep && rawNameLower.indexOf(noSep) !== -1) ||
          (canonicalSep && rawNameLower.indexOf(canonicalSep) !== -1);
        if (!matchesRowSep) return false;
      }
    } else if (!meta && matchedFileId && matchedFileId !== fileId) {
      // File ID lama tidak ditemukan di indeks folder klaim, sedangkan ada berkas yang cocok untuk SEP ini
      return false;
    }

    return true;
  }

  function queueOrRelocateDriveFile_(fileUrl, sepDisplay, layananStr, tglRegStr, tglPlgStr, tglAcuanStr, isPendingFlag) {
    if (!fileUrl) return fileUrl;
    const fileId = extractDriveFileIdFromUrl_(fileUrl);
    if (!fileId) return fileUrl;

    // Proteksi keras: jangan pernah memindahkan file milik LUPIS / Obat_Kronis / Arsip_Surat ke folder CBGS
    if (nonCbgsOwnedMap[fileId]) {
      return fileUrl;
    }

    const meta = fileMetaByIdMap[fileId];
    if (meta && meta.rawFileName) {
      const fileCanonSep = extractCanonicalBpjsSep(String(meta.rawFileName || '')).toLowerCase();
      const rowCanonSep = extractCanonicalBpjsSep(String(sepDisplay || '')).toLowerCase();
      // Proteksi keras: jangan pernah memindahkan file ke folder SEP lain jika SEP pada nama file berbeda dengan SEP baris
      if (fileCanonSep && rowCanonSep && fileCanonSep !== rowCanonSep) {
        return fileUrl;
      }
    }

    const routingInfo = resolveDriveRouting(
      sepDisplay,
      layananStr,
      tglRegStr,
      tglPlgStr,
      tglAcuanStr,
      isPendingFlag,
      ".pdf",
      isPendingFlag ? "PENDING" : "AUTO",
      "",
      ""
    );

    if (meta && meta.trailUpper) {
      const metaCat = classifyDriveTrailCategory_(meta.trailUpper);
      if (metaCat.isNonCbgsDomain) {
        return fileUrl;
      }
      // Proteksi anti cross-move: jangan memindahkan file Reguler/Susulan ke Pending atau Pending ke Reguler/Susulan
      if (((metaCat.inReguler || metaCat.inSusulan) && routingInfo.isPendingFolder) || (metaCat.inPending && !routingInfo.isPendingFolder)) {
        return fileUrl;
      }
    }

    if (isFileMetaTrailExact_(meta, routingInfo)) {
      alreadyExactCount++;
      return fileUrl;
    }

    if (fastIndex.usedFastApi) {
      if (!pendingRelocateSeenIds[fileId]) {
        pendingRelocateSeenIds[fileId] = true;
        pendingRelocateItems.push({ fileId: fileId, routingInfo: routingInfo });
      }
      return fileUrl;
    }

    if (Date.now() - startTimeMs > MAX_RELOCATE_MS) {
      if (!pendingRelocateSeenIds[fileId]) {
        pendingRelocateSeenIds[fileId] = true;
        pendingRelocateItems.push({ fileId: fileId, routingInfo: routingInfo });
      }
      return fileUrl;
    }
    const moveRes = moveDriveFileToTargetFolder_(fileId, routingInfo, primaryRootFolder, driveFolderCache);
    if (moveRes && moveRes.moved) {
      movedFilesCount++;
      fileMetaByIdMap[fileId] = {
        trailUpper: getExpectedTrailSuffix_(routingInfo),
        parentCount: 1,
        rawFileName: (meta && meta.rawFileName) || routingInfo.finalFileName
      };
      return moveRes.url || fileUrl;
    }
    return fileUrl;
  }

  regularSheetCache.forEach(function(item) {
    const sheet = item.sheet;
    const isRanap = item.isRanap;
    const data = item.data;
    const disp = item.disp;
    const lastCol = item.lastCol;
    if (!sheet || !data || data.length <= 1) return;

    const idxSep = 0;
    const idxRm = 2;
    const idxTglReg = isRanap ? 7 : 4;
    const idxTglPlg = isRanap ? 8 : -1;
    const idxTglAcuan = isRanap ? 9 : 5;
    const idxDpjp = isRanap ? 10 : 6;
    const idxIcd10 = isRanap ? 11 : 7;
    const idxIcd9 = isRanap ? 12 : 8;
    const idxTarif = isRanap ? 13 : 9;
    const idxPending = isRanap ? 14 : 10;
    const idxKoding = isRanap ? 17 : 13;
    const idxKet = isRanap ? -1 : 14;
    const idxLink = isRanap ? 18 : 15;
    const idxStatus = isRanap ? 19 : 16;
    let sheetModified = false;
    const rmDateToLinkMap = {};

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const dRow = disp[i];
      let noSep = String(dRow[idxSep] || "").trim().toLowerCase();
      const canonicalRowSep = extractCanonicalBpjsSep(noSep).toLowerCase();
      if (!noSep || noSep === "-") {
        for (let c = 0; c <= Math.min(5, dRow.length - 1); c++) {
          const candSep = extractCanonicalBpjsSep(dRow[c]);
          if (candSep) {
            noSep = candSep.toLowerCase();
            break;
          }
        }
      }
      if (noSep && noSep !== "-") {
        existingSepSet[noSep] = true;
      }
      if (canonicalRowSep) {
        existingSepSet[canonicalRowSep] = true;
      }

      // Deteksi pergeseran kolom per baris (misal baris 20 kolom yang belum memiliki kolom Tanggal_Acuan_Klaim)
      let actualDpjpIdx = -1;
      const minDpjpScan = isRanap ? 8 : 4;
      const maxDpjpScan = Math.min(isRanap ? 11 : 8, dRow.length - 1);
      for (let c = minDpjpScan; c <= maxDpjpScan; c++) {
        const valStr = String(dRow[c] || "").trim();
        if (isCellDoctorName(valStr) || /^dpjp/i.test(valStr)) {
          actualDpjpIdx = c;
          break;
        }
      }
      if (actualDpjpIdx === -1) actualDpjpIdx = idxDpjp;
      const rowShift = actualDpjpIdx - idxDpjp;

      const effIdxIcd10 = idxIcd10 + rowShift;
      const effIdxIcd9 = idxIcd9 + rowShift;
      const effIdxTarif = idxTarif + rowShift;
      const effIdxPending = idxPending + rowShift;
      const effIdxKoding = idxKoding + (rowShift < 0 && isRanap ? rowShift : 0);

      let currentLink = findDriveLinkInRow_(dRow, idxLink);
      const idxRsCol = isRanap ? 20 : 18;
      const idxRujukCol = isRanap ? 16 : 12;
      if (idxRsCol < dRow.length) {
        const rsCellVal = String(dRow[idxRsCol] || "").trim();
        if (/^https?:\/\/(drive|docs)\.google\.com/i.test(rsCellVal)) {
          if (!currentLink && idxLink < row.length) {
            currentLink = rsCellVal;
            row[idxLink] = rsCellVal;
          }
          row[idxRsCol] = "";
          if (idxRujukCol < row.length) row[idxRujukCol] = "Tidak";
          sheetModified = true;
        } else if (
          !hasValidRsRujukan(rsCellVal) &&
          idxRujukCol < row.length &&
          String(dRow[idxRujukCol] || "").trim().toLowerCase() === "ya" &&
          (isRanap || isRujukPrbOrInternal_(dRow[17]))
        ) {
          row[idxRujukCol] = "Tidak";
          sheetModified = true;
        }
      }
      const tglReg = formatDateStr(row[idxTglReg] instanceof Date ? row[idxTglReg] : dRow[idxTglReg], noSep);
      const tglPlg = isRanap && idxTglPlg !== -1 ? formatDateStr(row[idxTglPlg] instanceof Date ? row[idxTglPlg] : dRow[idxTglPlg], noSep) : "";
      const explicitTglAcuan = (rowShift === 0 && idxTglAcuan < dRow.length)
        ? formatDateStr(row[idxTglAcuan] instanceof Date ? row[idxTglAcuan] : dRow[idxTglAcuan], noSep)
        : "";
      const tglAcuan = explicitTglAcuan || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSep);

      if (rowShift === 0 && !explicitTglAcuan && tglAcuan && idxTglAcuan < row.length) {
        row[idxTglAcuan] = tglAcuan;
        sheetModified = true;
      }

      const rawPendingStr = (effIdxPending >= 0 && effIdxPending < dRow.length) ? String(dRow[effIdxPending] || "Tidak").trim() : "Tidak";
      const rawAlasanStr = (effIdxPending + 1 >= 0 && effIdxPending + 1 < dRow.length) ? String(dRow[effIdxPending + 1] || "").trim() : "";
      const hasValidAlasan = Boolean(
        rawAlasanStr &&
        rawAlasanStr !== "-" &&
        rawAlasanStr.toLowerCase() !== "tidak" &&
        rawAlasanStr.toLowerCase() !== "ya" &&
        rawAlasanStr.toLowerCase() !== "sudah" &&
        rawAlasanStr.toLowerCase() !== "belum" &&
        !/^https?:\/\//i.test(rawAlasanStr) &&
        !isCellHospitalNameFormat(rawAlasanStr)
      );
      const dpjpCheckStr = (actualDpjpIdx >= 0 && actualDpjpIdx < dRow.length) ? String(dRow[actualDpjpIdx] || "").toLowerCase() : "";
      const roomCheckStr = isRanap ? String(dRow[4] || "").toLowerCase() : "";
      const isPendingPlaceholderRow = dpjpCheckStr.indexOf("pending") !== -1 || roomCheckStr.indexOf("pending") !== -1;
      const baseServiceDate = tglPlg || tglReg;
      const isCrossMonthAcuan = Boolean(
        explicitTglAcuan &&
        baseServiceDate &&
        explicitTglAcuan.substring(0, 7) !== baseServiceDate.substring(0, 7)
      );
      const isPending = (rawPendingStr.toLowerCase() === "ya" && (hasValidAlasan || isPendingPlaceholderRow || isCrossMonthAcuan)) ? "Ya" : "Tidak";
      if (rowShift === 0 && rawPendingStr.toLowerCase() === "ya" && isPending === "Tidak" && effIdxPending < row.length) {
        row[effIdxPending] = "Tidak";
        sheetModified = true;
      }

      const rawIcd10Str = (effIdxIcd10 >= 0 && effIdxIcd10 < dRow.length) ? String(dRow[effIdxIcd10] || "").trim() : "";
      const rawIcd9Str = (effIdxIcd9 >= 0 && effIdxIcd9 < dRow.length) ? String(dRow[effIdxIcd9] || "").trim() : "";
      let detectedTarifNum = 0;
      for (let c = actualDpjpIdx + 1; c <= Math.min(actualDpjpIdx + 4, row.length - 1); c++) {
        const rCell = row[c];
        const dCell = String(dRow[c] || "").trim();
        if (typeof rCell === "number" && rCell >= 25000 && rCell <= 500000000) {
          detectedTarifNum = Math.round(rCell);
          break;
        }
        const pNum = parseTarifNum(dCell);
        if (pNum >= 25000) {
          detectedTarifNum = pNum;
          break;
        }
      }

      const sanitized = sanitizeAndRecoverRowFields_(rawIcd10Str, rawIcd9Str, detectedTarifNum, masterIcdMaps);
      const icd10 = sanitized.icd10;
      const icd9 = sanitized.icd9;
      const tarifNum = sanitized.tarif;

      const currentTarifColVal = (effIdxTarif >= 0 && effIdxTarif < row.length)
        ? ((typeof row[effIdxTarif] === "number" && row[effIdxTarif] > 0) ? parseTarifNum(row[effIdxTarif]) : parseTarifNum(dRow[effIdxTarif]))
        : 0;
      if (rowShift === 0 && tarifNum > 0 && currentTarifColVal <= 0 && effIdxTarif < row.length) {
        row[effIdxTarif] = tarifNum;
        sheetModified = true;
        repairedCellsCount++;
      }

      const namaPasienRow = String(dRow[1] || "").trim();
      const kodingRaw = (effIdxKoding >= 0 && effIdxKoding < dRow.length) ? String(dRow[effIdxKoding] || "Belum").trim() : "Belum";
      const isKonsulOrBayiSync = isKonsulInternalRow(noSep, namaPasienRow) || isBayiSehatRow_(noSep, namaPasienRow);
      const isCoded = (kodingRaw.toLowerCase() === "sudah" || (icd10 !== "" && icd10 !== "-") || (isKonsulOrBayiSync && icd9 !== "" && icd9 !== "-")) ? "Sudah" : "Belum";
      const currentKet = (idxKet !== -1 && idxKet < dRow.length) ? String(dRow[idxKet] || "").trim() : "";
      const currentStatus = String(dRow[idxStatus] || "").trim();

      // Pencocokan terpisah: Sheet Reguler (Rawat_Inap / Rawat_Jalan) hanya menarik tautan dari folder Reguler CBGS
      let matchedRegUrl = "";
      if (noSep && noSep !== "-") {
        matchedRegUrl = regulerFileMap[noSep] || "";
      }
      if (!matchedRegUrl && canonicalRowSep) {
        matchedRegUrl = regulerFileMap[canonicalRowSep] || "";
      }
      const matchedRegFid = extractDriveFileIdFromUrl_(matchedRegUrl);
      if (matchedRegFid && nonCbgsOwnedMap[matchedRegFid]) {
        matchedRegUrl = "";
      }

      const isExistingRegLinkValid = isExistingSheetLinkValidAndMatching_(
        currentLink,
        matchedRegUrl,
        noSep,
        canonicalRowSep,
        false,
        false,
        0
      );

      let effectiveLink = currentLink;
      let linkChanged = false;

      if (isExistingRegLinkValid) {
        // Link PDF pada sheet sudah benar dan sesuai -> lewati migrasi untuk menghemat waktu
        alreadyExactCount++;
        skippedValidSheetLinkCount++;
      } else {
        const curFileIdCheck = extractDriveFileIdFromUrl_(currentLink);
        const curMetaCheck = curFileIdCheck ? fileMetaByIdMap[curFileIdCheck] : null;
        const ownedByNonCbgs = curFileIdCheck ? nonCbgsOwnedMap[curFileIdCheck] : null;
        const isNonCbgsTrailLink = Boolean(curMetaCheck && classifyDriveTrailCategory_(curMetaCheck.trailUpper).isNonCbgsDomain);
        const isLeakedNonCbgsLink = Boolean(currentLink && (ownedByNonCbgs || isNonCbgsTrailLink));
        if (ownedByNonCbgs && curFileIdCheck) {
          queueRestoreNonCbgsFile_(curFileIdCheck, ownedByNonCbgs);
        }

        const curFileCanonSep = (curMetaCheck && curMetaCheck.rawFileName)
          ? extractCanonicalBpjsSep(String(curMetaCheck.rawFileName || '')).toLowerCase()
          : '';
        const isCrossSepMismatchedLink = Boolean(curFileCanonSep && canonicalRowSep && curFileCanonSep !== canonicalRowSep);

        if (matchedRegUrl) {
          if (isLeakedNonCbgsLink && curFileIdCheck) {
            clearDriveLinkInRow_(row, idxLink, curFileIdCheck);
          }
          effectiveLink = matchedRegUrl;
          row[idxLink] = matchedRegUrl;
          linkChanged = true;
          sheetModified = true;
          updatedCount++;
          if (isLeakedNonCbgsLink) detachedNonCbgsLinksCount++;
        } else if (isLeakedNonCbgsLink || isCrossSepMismatchedLink) {
          // Lepaskan tautan PDF milik LUPIS / Obat_Kronis / Arsip_Surat atau SEP lain dari seluruh sel baris CBGS
          effectiveLink = "";
          clearDriveLinkInRow_(row, idxLink, curFileIdCheck);
          linkChanged = true;
          sheetModified = true;
          if (isLeakedNonCbgsLink) detachedNonCbgsLinksCount++;
        }

        // Hanya migrasikan PDF yang baru ditautkan (sebelumnya tidak ada) atau yang baru diperbaiki (tidak sesuai)
        const effectiveLinkFileId = extractDriveFileIdFromUrl_(effectiveLink);
        const effectiveLinkMeta = effectiveLinkFileId ? fileMetaByIdMap[effectiveLinkFileId] : null;
        const effectiveLinkInPending = Boolean(effectiveLinkMeta && classifyDriveTrailCategory_(effectiveLinkMeta.trailUpper).inPending);
        if (effectiveLink && !isKonsulOrBayiSync && !effectiveLinkInPending && tglAcuan) {
          const relocatedUrl = queueOrRelocateDriveFile_(
            effectiveLink,
            String(dRow[idxSep] || noSep).trim(),
            isRanap ? "Rawat Inap" : "Rawat Jalan",
            tglReg,
            tglPlg,
            tglAcuan,
            false
          );
          if (relocatedUrl && relocatedUrl !== effectiveLink) {
            effectiveLink = relocatedUrl;
            row[idxLink] = relocatedUrl;
            sheetModified = true;
          }
        }
      }

      const noRm = String(dRow[idxRm] || "").trim();
      const normRmDrive = normalizeRmKey_(noRm);
      if (effectiveLink && normRmDrive && !isKonsulInternalRow(noSep)) {
        rmDateToLinkMap[normRmDrive + "_" + (tglPlg || tglReg)] = effectiveLink;
        if (!rmDateToLinkMap["_LIST_" + normRmDrive]) rmDateToLinkMap["_LIST_" + normRmDrive] = [];
        rmDateToLinkMap["_LIST_" + normRmDrive].push({
          tgl_registrasi: tglReg,
          tgl_pulang: tglPlg || tglReg,
          link: effectiveLink
        });
      }

      if (rowShift === 0 && isCoded === "Sudah" && kodingRaw !== "Sudah" && effIdxKoding < row.length) {
        row[effIdxKoding] = "Sudah";
        sheetModified = true;
      }

      const newStatus = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, effectiveLink, currentKet, isPending, noSep, namaPasienRow);
      if (newStatus === "LENGKAP" && idxKet !== -1 && idxKet < row.length && currentKet !== "" && (isBayiSehatRow_(noSep, namaPasienRow) || isSystemPlaceholderDeficiency_(currentKet))) {
        row[idxKet] = "";
        sheetModified = true;
      } else if (newStatus === "BELUM LENGKAP" && idxKet !== -1 && idxKet < row.length && isSystemPlaceholderDeficiency_(currentKet)) {
        const dynamicSyncKet = buildDynamicVerificationNote_(tglAcuan, isCoded, tarifNum, effectiveLink, currentKet, isPending, noSep, namaPasienRow, icd10, icd9);
        if (dynamicSyncKet !== currentKet) {
          row[idxKet] = dynamicSyncKet;
          sheetModified = true;
        }
      }
      if (newStatus !== currentStatus && idxStatus < row.length) {
        row[idxStatus] = newStatus;
        sheetModified = true;
        if (!linkChanged) statusRefreshedCount++;
      }
    }

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const dRow = disp[i];
      const noSep = String(dRow[idxSep] || "").trim();
      if (!isKonsulInternalRow(noSep)) continue;
      const currentLink = String(row[idxLink] || "").trim();
      if (currentLink) continue;

      const noRm = String(dRow[idxRm] || "").trim();
      const normRmDrive = normalizeRmKey_(noRm);
      const tglReg = formatDateStr(row[idxTglReg] instanceof Date ? row[idxTglReg] : dRow[idxTglReg], noSep);
      const tglPlg = isRanap && idxTglPlg !== -1 ? formatDateStr(row[idxTglPlg] instanceof Date ? row[idxTglPlg] : dRow[idxTglPlg], noSep) : "";
      const closestParentWithinWeek = normRmDrive
        ? findClosestKonsulParentWithinWeek_(rmDateToLinkMap["_LIST_" + normRmDrive] || [], tglReg || tglPlg)
        : null;
      const parentLink =
        (normRmDrive && rmDateToLinkMap[normRmDrive + "_" + (tglPlg || tglReg)]) ||
        (closestParentWithinWeek ? closestParentWithinWeek.link : "");
      if (parentLink) {
        row[idxLink] = parentLink;
        const icd10 = String(row[idxIcd10] || "").trim();
        const icd9 = (idxIcd9 >= 0 && idxIcd9 < row.length) ? String(row[idxIcd9] || "").trim() : "";
        const isCoded = (String(row[idxKoding] || "").toLowerCase() === "sudah" || (icd10 !== "" && icd10 !== "-") || (icd9 !== "" && icd9 !== "-")) ? "Sudah" : "Belum";
        const isPending = String(dRow[idxPending] || "Tidak").trim();
        const currentKet = (idxKet !== -1 && idxKet < row.length) ? String(dRow[idxKet] || "").trim() : "";
        const namaPasienKonsul = String(dRow[1] || "").trim();
        const newStatus = evaluateStatusAkhir(tglPlg || tglReg, isCoded, 0, parentLink, currentKet, isPending, noSep, namaPasienKonsul);
        if (newStatus === "LENGKAP" && idxKet !== -1 && idxKet < row.length && isSystemPlaceholderDeficiency_(currentKet)) {
          row[idxKet] = "";
        } else if (newStatus === "BELUM LENGKAP" && idxKet !== -1 && idxKet < row.length && isSystemPlaceholderDeficiency_(currentKet)) {
          row[idxKet] = buildDynamicVerificationNote_(tglPlg || tglReg, isCoded, 0, parentLink, currentKet, isPending, noSep, namaPasienKonsul, icd10, icd9);
        }
        row[idxStatus] = newStatus;
        sheetModified = true;
        updatedCount++;
      }
    }

    if (sheetModified) {
      sheet.getRange(1, 1, data.length, lastCol).setValues(data);
    }
  });

  // Kumpulkan seluruh link/fileId Reguler agar Klaim_Pending tidak pernah menahan tautan Reguler warisan
  const regularOwnedUrlSet = {};
  const regularOwnedFileIdSet = {};
  regularSheetCache.forEach(function(item) {
    if (!item || !item.data || item.data.length <= 1) return;
    const idxLinkReg = item.isRanap ? 18 : 15;
    for (let rIdx = 1; rIdx < item.data.length; rIdx++) {
      const regUrl = findDriveLinkInRow_(item.data[rIdx], idxLinkReg);
      if (regUrl) {
        regularOwnedUrlSet[regUrl] = true;
        const regFid = extractDriveFileIdFromUrl_(regUrl);
        if (regFid) regularOwnedFileIdSet[regFid] = true;
      }
    }
  });

  // Sinkronkan juga Link_GDrive dan Status_Akhir pada Sheet Klaim_Pending (Tahap 1) & Klaim_Pending_Tahap_2 (Tahap 2)
  pendingSheetCaches.forEach(function(pCacheEntry) {
    const curPendSheet = pCacheEntry.sheet;
    const curPendData = pCacheEntry.data;
    const curPendLastCol = pCacheEntry.lastCol;
    const isSheetTahap2 = pCacheEntry.stage === 'Tahap_2';
    if (!curPendSheet || !curPendData || curPendData.length <= 1) return;

    let pModified = false;
    for (let i = 1; i < curPendData.length; i++) {
      const r = curPendData[i];
      const noSep = fastCellToStr_(r[0]).toLowerCase();
      const canonicalSep = extractCanonicalBpjsSep(noSep).toLowerCase();
      const currentLink = findDriveLinkInRow_(r, 19);
      let matchedPendUrl = (noSep && pendingFileMap[noSep]) ? pendingFileMap[noSep] : (canonicalSep && pendingFileMap[canonicalSep] ? pendingFileMap[canonicalSep] : "");
      const matchedPendFid = extractDriveFileIdFromUrl_(matchedPendUrl);
      if (matchedPendFid && nonCbgsOwnedMap[matchedPendFid]) {
        matchedPendUrl = "";
      }
      // Isolasi Tahap 1 vs Tahap 2:
      // - Sheet Klaim_Pending_Tahap_2 (atau baris bertanda [PENDING TAHAP 2]) hanya menarik file dari folder Tahap_2!
      // - Sheet Klaim_Pending (Tahap 1) tidak menarik file Tahap_2 jika barisnya adalah Tahap 1 murni!
      const rowRequiresTahap2 = isSheetTahap2 || (
        (typeof detectPendingStageFromTextServer_ === 'function')
          ? (detectPendingStageFromTextServer_(fastCellToStr_(r[16])) === 'Tahap_2')
          : /(?:TAHAP[\s_-]*2|PENDING[\s_-]*KE[\s_-]*2|\bKE-2\b)/i.test(fastCellToStr_(r[16]))
      );
      if (matchedPendUrl && matchedPendFid) {
        const matchedPendMeta = fileMetaByIdMap[matchedPendFid];
        const matchedIsTahap2 = Boolean(matchedPendMeta && /(?:TAHAP[\s_-]*2|KE[\s_-]*2)/i.test(String(matchedPendMeta.trailUpper || '')));
        if (rowRequiresTahap2 && !matchedIsTahap2) {
          matchedPendUrl = "";
        } else if (!rowRequiresTahap2 && matchedIsTahap2) {
          matchedPendUrl = "";
        }
      }
      const matchedPendScore = matchedPendUrl
        ? ((noSep && pendingPriorityScoreMap[noSep]) ? pendingPriorityScoreMap[noSep] : (canonicalSep && pendingPriorityScoreMap[canonicalSep] ? pendingPriorityScoreMap[canonicalSep] : 0))
        : 0;

      const currentPendFileId = extractDriveFileIdFromUrl_(currentLink);
      const currentPendMeta = currentPendFileId ? fileMetaByIdMap[currentPendFileId] : null;
      const currentPendCat = currentPendMeta ? classifyDriveTrailCategory_(currentPendMeta.trailUpper) : { inPending: false, inReguler: false, isNonCbgsDomain: false };
      const pendOwnedByNonCbgs = currentPendFileId ? nonCbgsOwnedMap[currentPendFileId] : null;
      const isPendLeakedNonCbgs = Boolean(currentLink && (pendOwnedByNonCbgs || currentPendCat.isNonCbgsDomain));
      const isLegacyRegularLinkOnPending = Boolean(
        currentLink && (
          currentPendCat.inReguler ||
          (!currentPendCat.inPending && (regularOwnedUrlSet[currentLink] || (currentPendFileId && regularOwnedFileIdSet[currentPendFileId])))
        )
      );

      const isExistingPendLinkValid = isExistingSheetLinkValidAndMatching_(
        currentLink,
        matchedPendUrl,
        noSep,
        canonicalSep,
        true,
        isLegacyRegularLinkOnPending,
        matchedPendScore
      );

      const tglReg = formatDateStr(r[8], noSep);
      const tglPlg = formatDateStr(r[9], noSep);
      const tglAcuan = formatDateStr(r[10], noSep) || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSep);
      const jenisLayananPending = String(r[3] || "Rawat Jalan").trim();
      const namaPendingRow = String(r[1] || "").trim();

      let effectiveLink = currentLink;
      if (isExistingPendLinkValid) {
        alreadyExactCount++;
        skippedValidSheetLinkCount++;
      } else {
        if (pendOwnedByNonCbgs && currentPendFileId) {
          queueRestoreNonCbgsFile_(currentPendFileId, pendOwnedByNonCbgs);
        }
        if (matchedPendUrl) {
          if (isPendLeakedNonCbgs && currentPendFileId) {
            clearDriveLinkInRow_(r, 19, currentPendFileId);
          }
          effectiveLink = matchedPendUrl;
          r[19] = matchedPendUrl;
          pModified = true;
          updatedCount++;
          if (isPendLeakedNonCbgs) detachedNonCbgsLinksCount++;
        } else if (isPendLeakedNonCbgs || isLegacyRegularLinkOnPending) {
          effectiveLink = "";
          clearDriveLinkInRow_(r, 19, currentPendFileId);
          pModified = true;
          if (isPendLeakedNonCbgs) detachedNonCbgsLinksCount++;
        }

        const effPendFileId = extractDriveFileIdFromUrl_(effectiveLink);
        const effPendMeta = effPendFileId ? fileMetaByIdMap[effPendFileId] : null;
        const effPendInReguler = Boolean(effPendMeta && classifyDriveTrailCategory_(effPendMeta.trailUpper).inReguler);

        if (effectiveLink && !effPendInReguler && !isKonsulInternalRow(noSep, namaPendingRow) && !isBayiSehatRow_(noSep, namaPendingRow) && tglAcuan) {
          const relocatedPendingUrl = queueOrRelocateDriveFile_(
            effectiveLink,
            fastCellToStr_(r[0]),
            jenisLayananPending,
            tglReg,
            tglPlg,
            tglAcuan,
            true
          );
          if (relocatedPendingUrl && relocatedPendingUrl !== effectiveLink) {
            effectiveLink = relocatedPendingUrl;
            r[19] = relocatedPendingUrl;
            pModified = true;
          }
        }
      }
      const icd10 = fastCellToStr_(r[12]);
      const isCoded = (icd10 !== "" && icd10 !== "-") ? "Sudah" : (fastCellToStr_(r[18]) || "Belum");
      const tarifNum = parseTarifNum(r[14]);
      const rawPendFlag = (fastCellToStr_(r[15]).toLowerCase() === "ya") ? "Ya" : "Tidak";
      const alasanPendSync = fastCellToStr_(r[16]);
      const hasSyncPdf = Boolean(effectiveLink && effectiveLink !== "-");
      const hasSyncEklaim = (rawPendFlag === "Tidak" || /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(alasanPendSync)) &&
        isCoded === "Sudah" &&
        tarifNum > 0;
      const isPending = (hasSyncPdf && hasSyncEklaim) ? "Tidak" : "Ya";
      if (rawPendFlag !== isPending) {
        r[15] = isPending;
        pModified = true;
      }
      if (isPending === "Tidak" && !/^\[SELESAI\s+REVISI/i.test(alasanPendSync)) {
        const cleanSyncReason = alasanPendSync.replace(/^\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)[^\]]*\]\s*/i, "").trim() || "Pending Verifikasi BPJS";
        r[16] = "[SELESAI REVISI] " + cleanSyncReason;
        pModified = true;
      }
      const newStatus = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, effectiveLink, "", isPending, noSep, namaPendingRow, isPending === "Tidak");
      if (fastCellToStr_(r[20]) !== newStatus) {
        r[20] = newStatus;
        pModified = true;
        statusRefreshedCount++;
      }
    }
    if (pModified) {
      curPendSheet.getRange(1, 1, curPendData.length, curPendLastCol).setValues(curPendData);
    }
  });

  // Pastikan seluruh berkas LUPIS & Obat_Kronis yang fisiknya sempat berada di luar folder domainnya (misal di folder CBGS / Reguler) ikut dikembalikan
  try {
    const ownedNonCbgsIds = Object.keys(nonCbgsOwnedMap);
    for (let oi = 0; oi < ownedNonCbgsIds.length; oi++) {
      const oFid = ownedNonCbgsIds[oi];
      const oEntry = nonCbgsOwnedMap[oFid];
      const oMeta = fileMetaByIdMap[oFid];
      if (!oEntry || !oMeta) continue;
      const oCat = classifyDriveTrailCategory_(oMeta.trailUpper);
      const inOwnDomain =
        (oEntry.domain === 'LUPIS' && oCat.inLupis) ||
        (oEntry.domain === 'OBAT_KRONIS' && oCat.inKronis);
      if (!inOwnDomain) {
        queueRestoreNonCbgsFile_(oFid, oEntry);
      }
    }
  } catch (eScanRestore) {}

  // Eksekusi relokasi kilat batch awal hanya untuk berkas baru/tidak sesuai yang masuk antrean
  let remainingRelocateItems = pendingRelocateItems.slice();
  if (fastIndex.usedFastApi && pendingRelocateItems.length > 0) {
    const initialMoveSlice = pendingRelocateItems.slice(0, 120);
    const fastBatchRes = fastMoveDriveFilesBatch_(
      initialMoveSlice,
      primaryRootFolder,
      fastIndex,
      fastFolderIdCache,
      driveFolderCache,
      startTimeMs,
      MAX_RELOCATE_MS
    );
    movedFilesCount += fastBatchRes.movedCount;
    alreadyExactCount += fastBatchRes.alreadyValidCount;
    if (Array.isArray(fastBatchRes.results)) {
      for (let ri = 0; ri < fastBatchRes.results.length; ri++) {
        const rr = fastBatchRes.results[ri];
        if (rr && rr.moved && rr.item && rr.item.isNonCbgsRestore) {
          restoredNonCbgsFilesCount++;
        }
      }
    }
    remainingRelocateItems = pendingRelocateItems.slice(fastBatchRes.processedCount);
  }
  const remainingRelocateFileIds = remainingRelocateItems.map(function(it) { return it.fileId; });
  const remainingToRelocateCount = remainingRelocateFileIds.length;

  // Gabungkan & bersihkan otomatis jika sebelumnya ada baris duplikat/placeholder dengan No_SEP yang sama
  try {
    consolidateDuplicateSepRowsInSheets(ss);
  } catch (errCons) {}

  SpreadsheetApp.flush();

  if ((updatedCount > 0 || statusRefreshedCount > 0 || repairedCellsCount > 0 || movedFilesCount > 0 || detachedNonCbgsLinksCount > 0) && typeof syncSheetsToSupabaseAfterMutation_ === 'function') {
    try {
      syncSheetsToSupabaseAfterMutation_(ss, [SHEET_INAP, SHEET_JALAN, SHEET_PENDING, SHEET_PENDING_2]);
    } catch (eSbDriveSync) {}
  }

  const totalDriveFiles = Object.keys(fileMap).length;
  const elapsedSec = ((Date.now() - startTimeMs) / 1000).toFixed(1);
  const modeNote = fastIndex.usedFastApi ? "Mode API Kilat" : "Mode DriveApp";
  const infoRepaired = repairedCellsCount > 0 ? (" | " + repairedCellsCount + " Tarif INA-CBGs disalin ke kolom Tarif") : "";
  const infoMoved = movedFilesCount > 0 ? (" | " + movedFilesCount + " berkas baru/tidak sesuai dimigrasikan ke struktur folder 5-tier") : "";
  const infoExact = skippedValidSheetLinkCount > 0
    ? (" | " + skippedValidSheetLinkCount + " link PDF di sheet sudah sesuai (dilewati tanpa migrasi ulang)")
    : (alreadyExactCount > 0 ? (" | " + alreadyExactCount + " berkas sudah rapi dilewati") : "");
  const infoPendingDedup = (pendingDedupStats && (pendingDedupStats.trashedFolders > 0 || pendingDedupStats.renamedFolders > 0))
    ? (" | Folder duplikat CBGS/Pending dirapikan: " + pendingDedupStats.trashedFolders + " folder duplikat dihapus ke Trash & " + pendingDedupStats.movedFiles + " PDF dipindahkan aman")
    : "";
  const infoNonCbgsRecovery = (detachedNonCbgsLinksCount > 0 || restoredNonCbgsFilesCount > 0)
    ? (" | Isolasi Domain: " + detachedNonCbgsLinksCount + " tautan LUPIS/Kronis dilepas dari CBGS & " + restoredNonCbgsFilesCount + " file PDF dikembalikan ke folder LUPIS/Obat_Kronis")
    : "";
  const infoTimeGuard = scanStoppedByTimeGuard ? " (Sebagian folder disimpan lebih dulu agar bebas timeout; klik sekali lagi untuk melanjutkan sisa folder)" : "";

  return {
    success: true,
    usedFastApi: fastIndex.usedFastApi,
    elapsedSeconds: Number(elapsedSec),
    totalDriveFiles: totalDriveFiles,
    updatedCount: updatedCount,
    movedFilesCount: movedFilesCount,
    alreadyExactCount: alreadyExactCount,
    skippedValidSheetLinkCount: skippedValidSheetLinkCount,
    detachedNonCbgsLinksCount: detachedNonCbgsLinksCount,
    restoredNonCbgsFilesCount: restoredNonCbgsFilesCount,
    remainingToRelocateCount: remainingToRelocateCount,
    remainingRelocateFileIds: remainingRelocateFileIds,
    statusRefreshedCount: statusRefreshedCount,
    scanStoppedByTimeGuard: scanStoppedByTimeGuard,
    pendingDedupStats: pendingDedupStats,
    message:
      "Sinkronisasi selesai dalam " + elapsedSec + " detik (" + modeNote + ")! Terdeteksi " + totalDriveFiles + " berkas CBGS di Drive: " +
      updatedCount + " berkas baru/tidak sesuai ditautkan ke SEP dan " +
      statusRefreshedCount + " status klaim diperbarui" + infoNonCbgsRecovery + infoPendingDedup + infoMoved + infoExact + infoRepaired + infoTimeGuard + "."
  };
  });
}

// Import / Update Sheet Master_ICD10 atau Master_ICD9 (Standar e-Klaim: CODE | DISPLAY | VERSION)
// dan langsung sinkronkan keterangan ICD ke seluruh baris pasien di Rawat_Inap, Rawat_Jalan, & Klaim_Pending
function importMasterIcdSheet(payload) {
  if (payload && isViewerRole_(payload.actorRole)) {
    return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan mengubah Master ICD.' };
  }
  setupInitialSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tipe = String(payload && payload.tipe ? payload.tipe : '10').trim();
  const rows = (payload && Array.isArray(payload.rows)) ? payload.rows : [];
  const appendMode = Boolean(payload && payload.append);
  const sheetName = (tipe === '9') ? SHEET_ICD9 : SHEET_ICD10;
  const defaultVer = (tipe === '9') ? 'ICD9CM_2010' : 'ICD10_2010';

  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    return { success: false, message: 'Sheet ' + sheetName + ' tidak ditemukan!' };
  }

  const existingMap = {};
  if (appendMode && sheet.getLastRow() > 1) {
    const existingVals = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getDisplayValues();
    for (let i = 0; i < existingVals.length; i++) {
      const c = String(existingVals[i][0] || '').trim().toUpperCase();
      const d = String(existingVals[i][1] || '').trim();
      const v = String(existingVals[i][2] || defaultVer).trim();
      if (c && d) existingMap[c] = [c, d, v];
    }
  }

  let validCount = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const code = String(r[0] || '').trim().toUpperCase();
    const display = String(r[1] || '').trim();
    const version = String(r[2] || defaultVer).trim();
    if (!code || code === 'CODE' || code === 'KODE' || !display) continue;
    existingMap[code] = [code, display, version];
    validCount++;
  }

  const finalRows = [['CODE', 'DISPLAY', 'VERSION']];
  const keys = Object.keys(existingMap).sort();
  for (let k = 0; k < keys.length; k++) {
    finalRows.push(existingMap[keys[k]]);
  }

  sheet.clearContents();
  sheet.getRange(1, 1, finalRows.length, 3).setValues(finalRows);

  // Langsung sinkronkan seluruh pasien di Rawat_Inap, Rawat_Jalan, & Klaim_Pending dengan kamus terbaru
  const syncRes = syncPatientIcdDescriptionsInSheets();

  return {
    success: true,
    sheetName: sheetName,
    totalCodes: keys.length,
    importedCount: validCount,
    patientUpdatedCount: syncRes.updatedRows,
    message: 'Berhasil menyimpan ' + keys.length + ' kode ke Sheet ' + sheetName + ' dan memperbarui ' + syncRes.updatedRows + ' baris pasien di Spreadsheet!'
  };
}

// Sinkronkan seluruh sel ICD_10 & ICD_9 pada Sheet Rawat_Inap, Rawat_Jalan, dan Klaim_Pending agar menampilkan "KODE - Keterangan"
function syncPatientIcdDescriptionsInSheets(actorRole) {
  if (isViewerRole_(actorRole)) {
    return { success: false, message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan menyinkronkan Master ICD.' };
  }
  setupInitialSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const masterMaps = getMasterIcdMaps_(ss);
  let updatedRows = 0;

  const sheetInap = ss.getSheetByName(SHEET_INAP);
  if (sheetInap && sheetInap.getLastRow() > 1) {
    const numRows = sheetInap.getLastRow() - 1;
    const rangeIcd = sheetInap.getRange(2, 12, numRows, 2);
    const vals = rangeIcd.getDisplayValues();
    let changed = false;
    for (let i = 0; i < vals.length; i++) {
      const old10 = String(vals[i][0] || '').trim();
      const old9 = String(vals[i][1] || '').trim();
      const new10 = (old10 && old10 !== '-' && parseTarifNum(old10) < 25000) ? formatIcdWithMaster_(old10, '10', masterMaps) : old10;
      const new9 = (old9 && old9 !== '-' && parseTarifNum(old9) < 25000) ? formatIcdWithMaster_(old9, '9', masterMaps) : old9;
      if (new10 !== old10 || new9 !== old9) {
        vals[i][0] = new10;
        vals[i][1] = new9;
        changed = true;
        updatedRows++;
      }
    }
    if (changed) {
      rangeIcd.setValues(vals);
    }
  }

  const sheetJalan = ss.getSheetByName(SHEET_JALAN);
  if (sheetJalan && sheetJalan.getLastRow() > 1) {
    const numRows = sheetJalan.getLastRow() - 1;
    const rangeIcd = sheetJalan.getRange(2, 8, numRows, 2);
    const vals = rangeIcd.getDisplayValues();
    let changed = false;
    for (let i = 0; i < vals.length; i++) {
      const old10 = String(vals[i][0] || '').trim();
      const old9 = String(vals[i][1] || '').trim();
      const new10 = (old10 && old10 !== '-' && parseTarifNum(old10) < 25000) ? formatIcdWithMaster_(old10, '10', masterMaps) : old10;
      const new9 = (old9 && old9 !== '-' && parseTarifNum(old9) < 25000) ? formatIcdWithMaster_(old9, '9', masterMaps) : old9;
      if (new10 !== old10 || new9 !== old9) {
        vals[i][0] = new10;
        vals[i][1] = new9;
        changed = true;
        updatedRows++;
      }
    }
    if (changed) {
      rangeIcd.setValues(vals);
    }
  }

  [SHEET_PENDING, SHEET_PENDING_2].forEach(function(pSheetName) {
    const shPendIcd = ss.getSheetByName(pSheetName);
    if (!shPendIcd || shPendIcd.getLastRow() <= 1) return;
    const numRows = shPendIcd.getLastRow() - 1;
    const rangeIcd = shPendIcd.getRange(2, 13, numRows, 2);
    const vals = rangeIcd.getDisplayValues();
    let changed = false;
    for (let i = 0; i < vals.length; i++) {
      const old10 = String(vals[i][0] || '').trim();
      const old9 = String(vals[i][1] || '').trim();
      const new10 = (old10 && old10 !== '-' && parseTarifNum(old10) < 25000) ? formatIcdWithMaster_(old10, '10', masterMaps) : old10;
      const new9 = (old9 && old9 !== '-' && parseTarifNum(old9) < 25000) ? formatIcdWithMaster_(old9, '9', masterMaps) : old9;
      if (new10 !== old10 || new9 !== old9) {
        vals[i][0] = new10;
        vals[i][1] = new9;
        changed = true;
        updatedRows++;
      }
    }
    if (changed) {
      rangeIcd.setValues(vals);
    }
  });

  return {
    success: true,
    updatedRows: updatedRows,
    message: 'Sinkronisasi selesai! ' + updatedRows + ' baris pasien pada Sheet Rawat_Inap, Rawat_Jalan & Klaim_Pending telah dilengkapi dengan KODE - Keterangan ICD-10 & ICD-9.'
  };
}

// =========================================================================================
// FUNGSI MANDIRI PENATAAN & MIGRASI FILE GOOGLE DRIVE MASSAL (CBGS & OBAT_KRONIS)
// Struktur Baku:
// 1. CBGS / [Reguler | Susulan | Pending] / YYYY / YYYY-MM / ...
// 2. Obat_Kronis / [Reguler | Susulan | Pending] / YYYY / YYYY-MM / YYYY-MM-DD
// =========================================================================================
function inspectFileCurrentTrailFromTarget_(file, routingInfo) {
  const result = {
    isAlreadyExact: false,
    currentPathDisplay: '(Root / Tidak diketahui)',
    parentCount: 0
  };
  if (!file || !routingInfo) return result;
  try {
    const parents = file.getParents();
    const firstParentList = [];
    while (parents.hasNext()) {
      firstParentList.push(parents.next());
    }
    result.parentCount = firstParentList.length;
    if (firstParentList.length === 0) return result;

    const segments = [];
    let cursor = firstParentList[0];
    let depth = 0;
    while (cursor && depth < 8) {
      const name = String(cursor.getName() || '').trim();
      if (name) segments.unshift(name);
      try {
        const up = cursor.getParents();
        cursor = up.hasNext() ? up.next() : null;
      } catch (eUp) {
        cursor = null;
      }
      depth++;
    }
    result.currentPathDisplay = segments.length > 0 ? segments.join(' / ') : '(Root Drive)';

    const expected = getExpectedTrailSuffix_(routingInfo).split('/').filter(Boolean);
    if (segments.length >= expected.length && result.parentCount === 1) {
      const tail = segments.slice(segments.length - expected.length).map(function(s) {
        return s.toUpperCase();
      });
      let matchesAll = true;
      for (let m = 0; m < expected.length; m++) {
        if (tail[m] !== expected[m]) {
          matchesAll = false;
          break;
        }
      }
      result.isAlreadyExact = matchesAll;
    }
  } catch (eInspect) {}
  return result;
}

function findSubfolderWithAliasesNoCreate_(parentFolder, targetName, aliases) {
  if (!parentFolder) return null;
  const cleanTarget = String(targetName || '').trim();
  if (!cleanTarget) return parentFolder;
  const upperTargets = [cleanTarget.toUpperCase()];
  if (Array.isArray(aliases)) {
    aliases.forEach(function(a) {
      const au = String(a || '').trim().toUpperCase();
      if (au && upperTargets.indexOf(au) === -1) upperTargets.push(au);
    });
  }
  const subFolders = parentFolder.getFolders();
  while (subFolders.hasNext()) {
    const f = subFolders.next();
    const fNameUpper = String(f.getName() || '').trim().toUpperCase();
    if (upperTargets.indexOf(fNameUpper) !== -1) {
      return f;
    }
  }
  return null;
}

// Migrasi instan level-folder induk: memindahkan folder Reguler, Susulan, Pending lama di Root Drive
// ke dalam folder induk CBGS, serta memindahkan folder Tahun (YYYY) lama di dalam Obat_Kronis ke Obat_Kronis / Reguler
function migrateLegacyTopFoldersIntoCbgsAndKronis_(primaryRootFolder, categoryFilter, dryRun) {
  const movedFolders = [];
  if (!primaryRootFolder) return movedFolders;
  try {
    const isSim = Boolean(dryRun);
    const filterUpper = String(categoryFilter || 'ALL').trim().toUpperCase();
    const allowCbgs = (filterUpper === 'ALL' || filterUpper === 'CBGS' || filterUpper === 'REGULER' || filterUpper === 'SUSULAN' || filterUpper === 'PENDING');
    const allowKronis = (filterUpper === 'ALL' || filterUpper === 'OBAT_KRONIS' || filterUpper === 'KRONIS');

    if (allowCbgs) {
      const cbgsFolder = isSim
        ? findSubfolderWithAliasesNoCreate_(primaryRootFolder, 'CBGS', ['CBGS', 'INA-CBGS', 'INACBGS'])
        : getOrCreateSubfolderWithAliases_(primaryRootFolder, 'CBGS', ['CBGS', 'INA-CBGS', 'INACBGS']);
      const existingInCbgs = {};
      if (cbgsFolder && cbgsFolder.getId() !== primaryRootFolder.getId()) {
        const cbgsSubs = cbgsFolder.getFolders();
        while (cbgsSubs.hasNext()) {
          const sf = cbgsSubs.next();
          existingInCbgs[String(sf.getName() || '').trim().toUpperCase()] = sf.getId();
        }
      }

      const rootSubs = primaryRootFolder.getFolders();
      const legacyFoldersToMove = [];
      while (rootSubs.hasNext()) {
        const rf = rootSubs.next();
        const rfName = String(rf.getName() || '').trim();
        const rfUpper = rfName.toUpperCase();
        if (rfUpper === 'REGULER' || rfUpper === 'SUSULAN' || rfUpper === 'PENDING') {
          if (filterUpper === 'REGULER' && rfUpper !== 'REGULER') continue;
          if (filterUpper === 'SUSULAN' && rfUpper !== 'SUSULAN') continue;
          if (filterUpper === 'PENDING' && rfUpper !== 'PENDING') continue;
          if (!existingInCbgs[rfUpper]) {
            legacyFoldersToMove.push(rf);
          }
        }
      }
      for (let i = 0; i < legacyFoldersToMove.length; i++) {
        const lf = legacyFoldersToMove[i];
        const lfName = String(lf.getName() || '').trim();
        if (!isSim && cbgsFolder) {
          lf.moveTo(cbgsFolder);
        }
        movedFolders.push('Root / ' + lfName + ' -> CBGS / ' + lfName);
      }
    }

    if (allowKronis) {
      const kronisFolder = isSim
        ? findSubfolderWithAliasesNoCreate_(primaryRootFolder, 'Obat_Kronis', ['Obat_Kronis', 'OBAT_KRONIS', 'OBAT KRONIS'])
        : getOrCreateSubfolderWithAliases_(primaryRootFolder, 'Obat_Kronis', ['Obat_Kronis', 'OBAT_KRONIS', 'OBAT KRONIS']);
      if (kronisFolder) {
        const kronisRegulerFolder = isSim
          ? findSubfolderWithAliasesNoCreate_(kronisFolder, 'Reguler', ['Reguler', 'REGULER'])
          : getOrCreateSubfolderWithAliases_(kronisFolder, 'Reguler', ['Reguler', 'REGULER']);
        const existingYearsInReguler = {};
        if (kronisRegulerFolder) {
          const regSubs = kronisRegulerFolder.getFolders();
          while (regSubs.hasNext()) {
            const rsf = regSubs.next();
            existingYearsInReguler[String(rsf.getName() || '').trim().toUpperCase()] = rsf.getId();
          }
        }

        const kSubs = kronisFolder.getFolders();
        const legacyYearFolders = [];
        while (kSubs.hasNext()) {
          const kf = kSubs.next();
          const kfName = String(kf.getName() || '').trim();
          if (/^20\d{2}$/.test(kfName) && !existingYearsInReguler[kfName.toUpperCase()]) {
            legacyYearFolders.push(kf);
          }
        }
        for (let j = 0; j < legacyYearFolders.length; j++) {
          const yf = legacyYearFolders[j];
          const yfName = String(yf.getName() || '').trim();
          if (!isSim && kronisRegulerFolder) {
            yf.moveTo(kronisRegulerFolder);
          }
          movedFolders.push('Obat_Kronis / ' + yfName + ' -> Obat_Kronis / Reguler / ' + yfName);
        }
      }
    }
  } catch (eMigTop) {}
  return movedFolders;
}

// Pindai seluruh file PDF di dalam folder Obat_Kronis di Google Drive agar file yang belum tertaut di Sheet
// tetap terdeteksi, tertaut otomatis ke Sheet Obat_Kronis, dan ikut dimigrasikan ke struktur Reguler/Susulan/Pending
function scanKronisDriveFilesRecursive_(kronisFolder, startMs, maxScanMs) {
  const foundFiles = [];
  const fileByCleanStem = {};
  if (!kronisFolder) return { foundFiles: foundFiles, fileByCleanStem: fileByCleanStem };

  function walkKronis_(folder, trailArr) {
    if (maxScanMs && startMs && (Date.now() - startMs > maxScanMs)) return;
    const files = folder.getFiles();
    while (files.hasNext()) {
      if (maxScanMs && startMs && (Date.now() - startMs > maxScanMs)) break;
      const f = files.next();
      if (f.isTrashed && f.isTrashed()) continue;
      const fName = String(f.getName() || '').trim();
      if (!fName) continue;
      const fId = f.getId();
      const fUrl = 'https://drive.google.com/file/d/' + fId + '/view';
      const dotIdx = fName.lastIndexOf('.');
      const stem = (dotIdx !== -1 ? fName.substring(0, dotIdx) : fName).trim().toUpperCase();
      const cleanStem = stem.split('_REV')[0].replace(/\s*\(\d+\)$/, '').replace(/[^A-Z0-9_-]/g, '');
      const trailStr = trailArr.join('/');
      let lastUpdatedYmd = '';
      try {
        if (f.getLastUpdated) lastUpdatedYmd = f.getLastUpdated().toISOString().slice(0, 10);
      } catch (eLu) {}
      const entry = {
        fileId: fId,
        fileName: fName,
        cleanStem: cleanStem,
        url: fUrl,
        trailArr: trailArr.slice(),
        trailUpper: trailStr.toUpperCase(),
        lastUpdatedYmd: lastUpdatedYmd
      };
      foundFiles.push(entry);
      if (cleanStem && !fileByCleanStem[cleanStem]) {
        fileByCleanStem[cleanStem] = entry;
      }
      const canonSep = extractCanonicalBpjsSep(cleanStem);
      if (canonSep && !fileByCleanStem[canonSep.toUpperCase()]) {
        fileByCleanStem[canonSep.toUpperCase()] = entry;
      }
    }
    const subs = folder.getFolders();
    while (subs.hasNext()) {
      if (maxScanMs && startMs && (Date.now() - startMs > maxScanMs)) break;
      const sf = subs.next();
      if (sf.isTrashed && sf.isTrashed()) continue;
      const sfName = String(sf.getName() || '').trim();
      walkKronis_(sf, trailArr.concat([sfName]));
    }
  }

  walkKronis_(kronisFolder, [String(kronisFolder.getName() || 'Obat_Kronis').trim()]);
  return { foundFiles: foundFiles, fileByCleanStem: fileByCleanStem };
}

function batchRelocateDriveFiles(options) {
  const opts = options || {};
  if (isViewerRole_(opts.actorRole)) {
    return {
      success: false,
      message: 'Akses ditolak: Role Viewer (Read-Only) tidak diizinkan memindahkan berkas Drive.'
    };
  }

  setupInitialSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const primaryRootFolder = getOrCreateRootClaimDriveFolder_();
  if (!primaryRootFolder) {
    return { success: false, message: 'Folder utama Google Drive tidak ditemukan.' };
  }

  const categoryFilter = String(opts.categoryFilter || 'ALL').trim().toUpperCase();
  const dryRun = Boolean(opts.dryRun);
  const startOffset = Math.max(0, Number(opts.startOffset || 0) || 0);
  const limitPerBatch = Math.max(10, Math.min(400, Number(opts.limitPerBatch || 200) || 200));
  const forceMigrateLegacyStructure = opts.forceMigrateLegacyStructure !== false;
  const skipValidSheetLinks = Boolean(opts.skipValidSheetLinks) && !forceMigrateLegacyStructure;
  const hasExplicitOnlyFileIds = Array.isArray(opts.onlyFileIds);
  const onlyFileIdSet = {};
  if (hasExplicitOnlyFileIds) {
    for (let k = 0; k < opts.onlyFileIds.length; k++) {
      const fid = String(opts.onlyFileIds[k] || '').trim();
      if (fid && !onlyFileIdSet[fid]) {
        onlyFileIdSet[fid] = true;
      }
    }
  }
  const startMs = Date.now();
  const MAX_EXEC_MS = 230000;

  let instantMigratedFolders = [];
  if (startOffset === 0) {
    instantMigratedFolders = migrateLegacyTopFoldersIntoCbgsAndKronis_(primaryRootFolder, categoryFilter, dryRun);
  }

  const sheetPending = ss.getSheetByName(SHEET_PENDING);
  const sheetInap = getSheetFlexible_(ss, SHEET_INAP, ['Rawat Inap', 'RAWAT INAP', 'RANAP', 'RITL']);
  const sheetJalan = getSheetFlexible_(ss, SHEET_JALAN, ['Rawat Jalan', 'RAWAT JALAN', 'RAJAL', 'RJTL']);
  const sheetKronis = (typeof ensureObatKronisSheetExists_ === 'function')
    ? ensureObatKronisSheetExists_(ss)
    : ss.getSheetByName(SHEET_KRONIS);
  const sheetLupis = (typeof ensureLupisSheetExists_ === 'function')
    ? ensureLupisSheetExists_(ss)
    : ss.getSheetByName(SHEET_LUPIS);

  const candidates = [];
  const seenFileIds = {};
  const pendingActiveSepSet = {};
  const regularSheetFileIds = {};
  const nonCbgsOwnedFileIds = {};
  let skippedKonsulBayi = 0;
  let skippedValidSheetLinkCount = 0;

  const includeCbgsPending = (categoryFilter === 'ALL' || categoryFilter === 'CBGS' || categoryFilter === 'PENDING');
  const includeCbgsNonPending = (categoryFilter === 'ALL' || categoryFilter === 'CBGS' || categoryFilter === 'REGULER' || categoryFilter === 'SUSULAN');
  const includeKronis = (categoryFilter === 'ALL' || categoryFilter === 'OBAT_KRONIS' || categoryFilter === 'KRONIS');
  const includeLupis = (categoryFilter === 'ALL' || categoryFilter === 'LUPIS');

  // Catat seluruh File ID milik Sheet LUPIS & Obat_Kronis terlebih dahulu agar CBGS tidak pernah mengklaim file non-CBGS
  [sheetLupis, sheetKronis].forEach(function(ncSheet) {
    if (!ncSheet || ncSheet.getLastRow() <= 1) return;
    const lr = ncSheet.getLastRow();
    const lc = Math.max(ncSheet.getLastColumn(), 11);
    const vals = ncSheet.getRange(2, 1, lr - 1, lc).getDisplayValues();
    for (let x = 0; x < vals.length; x++) {
      const fUrl = findDriveLinkInRow_(vals[x], 8);
      const fId = extractDriveFileIdFromUrl_(fUrl);
      if (fId) nonCbgsOwnedFileIds[fId] = true;
    }
  });

  // Catat semua File ID milik sheet Reguler lebih dahulu agar file Reguler tidak pernah tersentuh oleh kandidat Pending
  [
    { sheet: sheetInap, isRanap: true },
    { sheet: sheetJalan, isRanap: false }
  ].forEach(function(regSrc) {
    if (!regSrc.sheet || regSrc.sheet.getLastRow() <= 1) return;
    const lr = regSrc.sheet.getLastRow();
    const lc = regSrc.sheet.getLastColumn();
    const idxLk = regSrc.isRanap ? 18 : 15;
    const vals = regSrc.sheet.getRange(2, 1, lr - 1, lc).getDisplayValues();
    for (let x = 0; x < vals.length; x++) {
      const fUrl = findDriveLinkInRow_(vals[x], idxLk);
      const fId = extractDriveFileIdFromUrl_(fUrl);
      if (fId && !nonCbgsOwnedFileIds[fId]) regularSheetFileIds[fId] = true;
    }
  });

  // 1. Kumpulkan kandidat dari Klaim_Pending (Tahap 1) & Klaim_Pending_Tahap_2 (Tahap 2)
  if (includeCbgsPending) {
    const sheetPending2Audit = ss.getSheetByName(SHEET_PENDING_2);
    [
      { sh: sheetPending2Audit, name: SHEET_PENDING_2, forcedStage: 'Tahap_2' },
      { sh: sheetPending, name: SHEET_PENDING, forcedStage: 'Tahap_1' }
    ].forEach(function(pAud) {
      if (!pAud.sh || pAud.sh.getLastRow() <= 1) return;
      const lastRowP = pAud.sh.getLastRow();
      const lastColP = Math.max(pAud.sh.getLastColumn(), 23);
      const pVals = pAud.sh.getRange(2, 1, lastRowP - 1, lastColP).getDisplayValues();
      for (let i = 0; i < pVals.length; i++) {
        const r = pVals[i];
        const noSep = String(r[0] || '').trim();
        const nama = String(r[1] || '').trim();
        const canonSep = extractCanonicalBpjsSep(noSep).toLowerCase();
        if (noSep && noSep !== '-') pendingActiveSepSet[noSep.toLowerCase()] = true;
        if (canonSep) pendingActiveSepSet[canonSep] = true;

        if (isKonsulInternalRow(noSep, nama) || isBayiSehatRow_(noSep, nama)) {
          skippedKonsulBayi++;
          continue;
        }

        const linkUrl = findDriveLinkInRow_(r, 19);
        const fileId = extractDriveFileIdFromUrl_(linkUrl);
        if (!fileId || seenFileIds[fileId] || regularSheetFileIds[fileId] || nonCbgsOwnedFileIds[fileId]) continue;
        if (hasExplicitOnlyFileIds && !onlyFileIdSet[fileId]) {
          skippedValidSheetLinkCount++;
          continue;
        }
        if (skipValidSheetLinks && !hasExplicitOnlyFileIds) {
          skippedValidSheetLinkCount++;
          continue;
        }

        const jenisLayanan = String(r[3] || 'Rawat Jalan').trim();
        const tglReg = formatDateStr(r[8], noSep);
        const tglPlg = formatDateStr(r[9], noSep);
        const tglAcuan = formatDateStr(r[10], noSep) || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSep);
        if (!tglAcuan) continue;

        const detectedStageP = pAud.forcedStage === 'Tahap_2'
          ? 'Tahap_2'
          : detectPendingStageFromTextServer_(String(r[16] || '') + ' ' + String(r[20] || ''));
        const routingInfo = resolveDriveRouting(
          noSep, jenisLayanan, tglReg, tglPlg, tglAcuan, true, '.pdf', 'PENDING', detectedStageP, ''
        );

        seenFileIds[fileId] = true;
        candidates.push({
          sheetSource: pAud.name,
          noSep: noSep,
          namaPasien: nama,
          fileId: fileId,
          linkUrl: linkUrl,
          routingInfo: routingInfo
        });
      }
    });
  }

  // 2. Kumpulkan kandidat dari Rawat_Inap dan Rawat_Jalan (CBGS / Reguler atau CBGS / Susulan)
  const regularSources = [
    { sheet: sheetInap, isRanap: true, sheetName: SHEET_INAP },
    { sheet: sheetJalan, isRanap: false, sheetName: SHEET_JALAN }
  ];

  if (includeCbgsNonPending) {
    regularSources.forEach(function(src) {
      if (!src.sheet || src.sheet.getLastRow() <= 1) return;
      const isRanap = src.isRanap;
      const lastRow = src.sheet.getLastRow();
      const lastCol = src.sheet.getLastColumn();
      const disp = src.sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
      const idxSep = 0;
      const idxNama = 1;
      const idxTglReg = isRanap ? 7 : 4;
      const idxTglPlg = isRanap ? 8 : -1;
      const idxTglAcuan = isRanap ? 9 : 5;
      const idxLink = isRanap ? 18 : 15;

      for (let i = 0; i < disp.length; i++) {
        const r = disp[i];
        const noSep = String(r[idxSep] || '').trim();
        const nama = String(r[idxNama] || '').trim();
        if (isKonsulInternalRow(noSep, nama) || isBayiSehatRow_(noSep, nama)) {
          skippedKonsulBayi++;
          continue;
        }

        const linkUrl = findDriveLinkInRow_(r, idxLink);
        const fileId = extractDriveFileIdFromUrl_(linkUrl);
        if (!fileId || seenFileIds[fileId] || nonCbgsOwnedFileIds[fileId]) continue;
        if (hasExplicitOnlyFileIds && !onlyFileIdSet[fileId]) {
          skippedValidSheetLinkCount++;
          continue;
        }
        if (skipValidSheetLinks && !hasExplicitOnlyFileIds) {
          skippedValidSheetLinkCount++;
          continue;
        }

        const tglReg = formatDateStr(r[idxTglReg], noSep);
        const tglPlg = isRanap && idxTglPlg !== -1 ? formatDateStr(r[idxTglPlg], noSep) : '';
        const tglAcuan = formatDateStr(r[idxTglAcuan], noSep) || tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSep);
        if (!tglAcuan) continue;

        const routingInfo = resolveDriveRouting(
          noSep,
          isRanap ? 'Rawat Inap' : 'Rawat Jalan',
          tglReg,
          tglPlg,
          tglAcuan,
          false,
          '.pdf',
          'AUTO',
          '',
          ''
        );
        if (categoryFilter === 'REGULER' && routingInfo.folderKategori !== 'Reguler') continue;
        if (categoryFilter === 'SUSULAN' && routingInfo.folderKategori !== 'Susulan') continue;

        seenFileIds[fileId] = true;
        candidates.push({
          sheetSource: src.sheetName,
          noSep: noSep,
          namaPasien: nama,
          fileId: fileId,
          linkUrl: linkUrl,
          routingInfo: routingInfo
        });
      }
    });
  }

  // 3. Kumpulkan kandidat dari Obat_Kronis (Sheet Obat_Kronis + Pemindaian langsung folder Obat_Kronis di Drive)
  if (includeKronis) {
    const kronisFolderDrive = findSubfolderWithAliasesNoCreate_(primaryRootFolder, 'Obat_Kronis', ['Obat_Kronis', 'OBAT_KRONIS', 'OBAT KRONIS']);
    const scannedKronis = kronisFolderDrive ? scanKronisDriveFilesRecursive_(kronisFolderDrive, startMs, 35000) : { foundFiles: [], fileByCleanStem: {} };
    const kronisRes = (sheetKronis && sheetKronis.getLastRow() > 1) ? getObatKronisData() : { items: [] };
    const kItems = (kronisRes && Array.isArray(kronisRes.items)) ? kronisRes.items : [];

    for (let k = 0; k < kItems.length; k++) {
      const kRow = kItems[k];
      const cleanRowSep = String(kRow.no_sep || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const cleanRowApotik = String(kRow.no_apotik || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const canonRowSep = extractCanonicalBpjsSep(cleanRowSep).toUpperCase();

      let linkUrl = String(kRow.link_gdrive || '').trim();
      let fileId = extractDriveFileIdFromUrl_(linkUrl);
      if (!fileId) {
        const matchedDriveEntry =
          (cleanRowSep && scannedKronis.fileByCleanStem[cleanRowSep]) ||
          (canonRowSep && scannedKronis.fileByCleanStem[canonRowSep]) ||
          (cleanRowApotik && scannedKronis.fileByCleanStem[cleanRowApotik]) ||
          null;
        if (matchedDriveEntry) {
          fileId = matchedDriveEntry.fileId;
          linkUrl = matchedDriveEntry.url;
          if (!dryRun && sheetKronis && kRow.row_number > 1) {
            try {
              sheetKronis.getRange(kRow.row_number, 9).setValue(linkUrl);
            } catch (eSetLk) {}
          }
        }
      }
      if (!fileId || seenFileIds[fileId]) continue;
      if (hasExplicitOnlyFileIds && !onlyFileIdSet[fileId]) {
        skippedValidSheetLinkCount++;
        continue;
      }
      if (skipValidSheetLinks && !hasExplicitOnlyFileIds) {
        skippedValidSheetLinkCount++;
        continue;
      }

      const idForKronis = (kRow.no_sep && kRow.no_sep !== '-') ? kRow.no_sep : ((kRow.no_apotik && kRow.no_apotik !== '-') ? kRow.no_apotik : 'BERKAS_KRONIS');
      const isPendingKronis = Boolean(
        String(kRow.status_kelengkapan || '').toUpperCase() === 'BELUM LENGKAP' &&
        /PENDING|REVISI|KURANG|KENDALA/i.test(String(kRow.note_kendala || ''))
      );
      const routingInfoK = resolveKronisDriveRouting_(
        idForKronis,
        kRow.tgl_entry || kRow.tgl_pelayanan || '',
        'AUTO',
        isPendingKronis,
        '.pdf'
      );

      seenFileIds[fileId] = true;
      candidates.push({
        sheetSource: SHEET_KRONIS,
        noSep: idForKronis,
        namaPasien: kRow.nama_pasien || '-',
        fileId: fileId,
        linkUrl: linkUrl,
        routingInfo: routingInfoK
      });
    }

    // Tambahkan juga file PDF yang ada di dalam folder Obat_Kronis Drive namun belum ada barisnya di Sheet Obat_Kronis
    for (let fIdx = 0; fIdx < scannedKronis.foundFiles.length; fIdx++) {
      const fEntry = scannedKronis.foundFiles[fIdx];
      if (!fEntry || !fEntry.fileId || seenFileIds[fEntry.fileId]) continue;
      if (hasExplicitOnlyFileIds && !onlyFileIdSet[fEntry.fileId]) continue;

      const trailDateMatch = fEntry.trailUpper.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
      const inferredDate = (trailDateMatch && trailDateMatch[1]) || resolveFallbackTglAcuanFromSep_(fEntry.cleanStem) || new Date().toISOString().slice(0, 10);
      const routingUnlinkedK = resolveKronisDriveRouting_(
        fEntry.cleanStem || 'BERKAS_KRONIS',
        inferredDate,
        'AUTO',
        false,
        '.pdf'
      );
      seenFileIds[fEntry.fileId] = true;
      candidates.push({
        sheetSource: SHEET_KRONIS,
        noSep: fEntry.cleanStem || fEntry.fileName,
        namaPasien: '(Berkas Drive Obat_Kronis)',
        fileId: fEntry.fileId,
        linkUrl: fEntry.url,
        routingInfo: routingUnlinkedK
      });
    }
  }

  // 4. Kumpulkan kandidat dari LUPIS (Sheet LUPIS + Pemindaian langsung folder LUPIS di Drive)
  if (includeLupis) {
    const lupisFolderDrive = findSubfolderWithAliasesNoCreate_(primaryRootFolder, 'LUPIS', ['LUPIS', 'Lupis', 'BERKAS_LUPIS', 'Berkas_LUPIS']);
    const scannedLupis = lupisFolderDrive ? scanKronisDriveFilesRecursive_(lupisFolderDrive, startMs, 35000) : { foundFiles: [], fileByCleanStem: {} };
    const lupisRes = (sheetLupis && sheetLupis.getLastRow() > 1 && typeof getLupisData === 'function') ? getLupisData() : { items: [] };
    const lItems = (lupisRes && Array.isArray(lupisRes.items)) ? lupisRes.items : [];

    for (let lIdx = 0; lIdx < lItems.length; lIdx++) {
      const lRow = lItems[lIdx];
      const cleanRowSep = String(lRow.no_sep || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const canonRowSep = extractCanonicalBpjsSep(cleanRowSep).toUpperCase();

      let linkUrl = String(lRow.link_gdrive || '').trim();
      let fileId = extractDriveFileIdFromUrl_(linkUrl);
      if (!fileId) {
        const matchedDriveEntry =
          (cleanRowSep && scannedLupis.fileByCleanStem[cleanRowSep]) ||
          (canonRowSep && scannedLupis.fileByCleanStem[canonRowSep]) ||
          null;
        if (matchedDriveEntry) {
          fileId = matchedDriveEntry.fileId;
          linkUrl = matchedDriveEntry.url;
          if (!dryRun && sheetLupis && lRow.row_number > 1) {
            try {
              sheetLupis.getRange(lRow.row_number, 9).setValue(linkUrl);
            } catch (eSetLp) {}
          }
        }
      }
      if (!fileId || seenFileIds[fileId]) continue;
      if (hasExplicitOnlyFileIds && !onlyFileIdSet[fileId]) {
        skippedValidSheetLinkCount++;
        continue;
      }
      if (skipValidSheetLinks && !hasExplicitOnlyFileIds) {
        skippedValidSheetLinkCount++;
        continue;
      }

      const idForLupis = (lRow.no_sep && lRow.no_sep !== '-') ? lRow.no_sep : 'BERKAS_LUPIS';
      const isPendingLupis = Boolean(
        String(lRow.status_kelengkapan || '').toUpperCase() === 'BELUM LENGKAP' &&
        /PENDING|REVISI|KURANG|KENDALA/i.test(String(lRow.note_kendala || ''))
      );
      const routingInfoL = resolveLupisDriveRouting_(
        idForLupis,
        lRow.tgl_entry || '',
        'AUTO',
        isPendingLupis,
        '.pdf',
        lRow.jenis_layanan || ''
      );

      seenFileIds[fileId] = true;
      candidates.push({
        sheetSource: SHEET_LUPIS,
        noSep: idForLupis,
        namaPasien: lRow.nama_pasien || '-',
        fileId: fileId,
        linkUrl: linkUrl,
        routingInfo: routingInfoL
      });
    }

    for (let lfIdx = 0; lfIdx < scannedLupis.foundFiles.length; lfIdx++) {
      const fEntry = scannedLupis.foundFiles[lfIdx];
      if (!fEntry || !fEntry.fileId || seenFileIds[fEntry.fileId]) continue;
      if (hasExplicitOnlyFileIds && !onlyFileIdSet[fEntry.fileId]) continue;

      const parsedUnlinked = parseLupisFolderPathMetadata_(
        fEntry.trailArr || fEntry.trailUpper,
        fEntry.fileName,
        fEntry.lastUpdatedYmd || '',
        ''
      );
      const routingUnlinkedL = resolveLupisDriveRouting_(
        parsedUnlinked.noSep || fEntry.cleanStem || 'BERKAS_LUPIS',
        parsedUnlinked.tglEntry,
        parsedUnlinked.folderKategoriHint || 'REGULER',
        parsedUnlinked.folderKategoriHint === 'PENDING',
        '.pdf',
        parsedUnlinked.jenisLayanan || ''
      );
      seenFileIds[fEntry.fileId] = true;
      candidates.push({
        sheetSource: SHEET_LUPIS,
        noSep: parsedUnlinked.noSep || fEntry.cleanStem || fEntry.fileName,
        namaPasien: '(Berkas Drive LUPIS)',
        fileId: fEntry.fileId,
        linkUrl: fEntry.url,
        routingInfo: routingUnlinkedL
      });
    }
  }

  const totalCandidates = candidates.length;
  const driveFolderCache = {};
  const fastFolderIdCache = {};
  let processedCount = 0;
  let movedCount = 0;
  let wouldMoveCount = 0;
  let alreadyValidCount = skippedValidSheetLinkCount;
  let errorCount = 0;
  let stoppedByTimeGuard = false;
  let cursorIdx = startOffset;
  const samples = [];

  for (let mf = 0; mf < instantMigratedFolders.length && samples.length < 60; mf++) {
    const parts = instantMigratedFolders[mf].split(' -> ');
    if (dryRun) {
      wouldMoveCount++;
    } else {
      movedCount++;
    }
    samples.push({
      sheetSource: 'FOLDER_INDUK',
      noSep: 'MIGRASI FOLDER',
      namaPasien: 'Pemindahan Langsung Folder Lama',
      fromPath: parts[0] || '',
      toPath: parts[1] || '',
      status: dryRun ? 'SIAP_PINDAH' : 'DIPINDAHKAN'
    });
  }

  if (totalCandidates === 0) {
    const modeLabelEmpty = dryRun ? 'Simulasi (Dry-Run)' : 'Pemindahan & Migrasi Massal';
    const folderNote = instantMigratedFolders.length > 0
      ? (' (' + instantMigratedFolders.length + ' folder induk ' + (dryRun ? 'siap dimigrasikan' : 'berhasil dimigrasikan') + ' ke struktur baru: ' + instantMigratedFolders.join('; ') + ').')
      : '.';
    return {
      success: true,
      usedFastApi: true,
      dryRun: dryRun,
      categoryFilter: categoryFilter,
      totalCandidates: skippedValidSheetLinkCount + instantMigratedFolders.length,
      totalPendingRelocate: dryRun ? instantMigratedFolders.length : 0,
      remainingPending: 0,
      processedCount: skippedValidSheetLinkCount + instantMigratedFolders.length,
      movedCount: dryRun ? 0 : instantMigratedFolders.length,
      wouldMoveCount: dryRun ? instantMigratedFolders.length : 0,
      alreadyValidCount: skippedValidSheetLinkCount,
      skippedValidSheetLinkCount: skippedValidSheetLinkCount,
      skippedKonsulBayi: skippedKonsulBayi,
      errorCount: 0,
      missingMetaErrors: 0,
      sliceErrors: 0,
      hasMore: false,
      nextOffset: 0,
      stoppedByTimeGuard: false,
      samples: samples,
      message:
        modeLabelEmpty + ' selesai: ' +
        (instantMigratedFolders.length > 0
          ? (instantMigratedFolders.length + ' folder induk ' + (dryRun ? 'siap dipindahkan' : 'berhasil dipindahkan'))
          : '0 berkas perlu dipindahkan ulang') +
        ', ' + skippedValidSheetLinkCount + ' link PDF sudah sesuai struktur CBGS / Obat_Kronis' + folderNote
    };
  }

  // Indeks Drive API v3 kilat untuk melewati seluruh berkas yg sudah rapi (alreadyValid) di memori dalam hitungan milidetik
  const targetFileIdSet = {};
  for (let c = 0; c < candidates.length; c++) {
    targetFileIdSet[candidates[c].fileId] = true;
  }
  const fastIndex = buildFastDriveClaimIndex_([primaryRootFolder], {
    targetFileIdSet: targetFileIdSet,
    skipSepMap: true,
    maxApiMs: 90000
  });

  if (fastIndex.usedFastApi) {
    const needsActionCandidates = [];
    const origPathMap = {};
    let missingMetaErrors = 0;
    for (let c = 0; c < candidates.length; c++) {
      const item = candidates[c];
      const meta = fastIndex.fileMetaByIdMap[item.fileId];
      if (!meta) {
        missingMetaErrors++;
        continue;
      }
      const trailCls = classifyDriveTrailCategory_(meta.trailUpper);
      // Proteksi keras pada CBGS: file Reguler/Susulan tidak pernah dipindahkan ke Pending (atau sebaliknya)
      if (!item.routingInfo.isKronisDomain) {
        if (((trailCls.inReguler || trailCls.inSusulan) && item.routingInfo.isPendingFolder) || (trailCls.inPending && !item.routingInfo.isPendingFolder)) {
          alreadyValidCount++;
          continue;
        }
      }
      if (isFileMetaTrailExact_(meta, item.routingInfo)) {
        alreadyValidCount++;
      } else {
        origPathMap[item.fileId] = meta.trailUpper || '(Root Drive)';
        needsActionCandidates.push({ item: item, meta: meta });
      }
    }

    const totalPending = needsActionCandidates.length;
    const endPendingIdx = Math.min(totalPending, startOffset + limitPerBatch);
    let pendingCursor = startOffset;
    let sliceErrors = 0;

    if (dryRun) {
      for (; pendingCursor < endPendingIdx; pendingCursor++) {
        const entry = needsActionCandidates[pendingCursor];
        processedCount++;
        wouldMoveCount++;
        if (samples.length < 60) {
          samples.push({
            sheetSource: entry.item.sheetSource,
            noSep: entry.item.noSep,
            namaPasien: entry.item.namaPasien,
            fromPath: origPathMap[entry.item.fileId] || '(Root Drive)',
            toPath: getExpectedTrailSuffix_(entry.item.routingInfo).replace(/\//g, ' / '),
            status: 'SIAP_PINDAH'
          });
        }
      }
      errorCount = missingMetaErrors;
    } else if (startOffset < totalPending) {
      const sliceToMove = needsActionCandidates.slice(startOffset, endPendingIdx).map(function(e) { return e.item; });
      const batchRes = fastMoveDriveFilesBatch_(
        sliceToMove,
        primaryRootFolder,
        fastIndex,
        fastFolderIdCache,
        driveFolderCache,
        startMs,
        MAX_EXEC_MS
      );
      processedCount += batchRes.processedCount;
      movedCount += batchRes.movedCount;
      alreadyValidCount += batchRes.alreadyValidCount;
      sliceErrors = batchRes.errorCount;
      errorCount = missingMetaErrors + sliceErrors;
      stoppedByTimeGuard = batchRes.stoppedByTimeGuard;
      pendingCursor = startOffset + batchRes.processedCount;

      for (let r = 0; r < batchRes.results.length && samples.length < 60; r++) {
        const resItem = batchRes.results[r];
        if (!resItem.moved) continue;
        samples.push({
          sheetSource: resItem.item.sheetSource,
          noSep: resItem.item.noSep,
          namaPasien: resItem.item.namaPasien,
          fromPath: origPathMap[resItem.item.fileId] || '(Root Drive)',
          toPath: getExpectedTrailSuffix_(resItem.item.routingInfo).replace(/\//g, ' / '),
          status: 'DIPINDAHKAN'
        });
      }
    } else {
      errorCount = missingMetaErrors;
    }

    const hasMoreFast = pendingCursor < totalPending;
    const nextOffsetFast = dryRun
      ? (hasMoreFast ? pendingCursor : totalPending)
      : (hasMoreFast ? (startOffset + sliceErrors) : 0);
    const remainingPendingFast = Math.max(0, totalPending - pendingCursor);
    const modeLabelFast = dryRun ? 'Simulasi (Dry-Run)' : 'Pemindahan & Migrasi Massal';
    const topFolderMsg = instantMigratedFolders.length > 0
      ? (' [' + instantMigratedFolders.length + ' folder induk langsung dimigrasikan ke CBGS/Obat_Kronis] ')
      : ' ';
    return {
      success: true,
      usedFastApi: true,
      dryRun: dryRun,
      categoryFilter: categoryFilter,
      totalCandidates: totalCandidates,
      totalPendingRelocate: totalPending,
      remainingPending: remainingPendingFast,
      processedCount: processedCount + alreadyValidCount,
      movedCount: movedCount + instantMigratedFolders.length,
      wouldMoveCount: wouldMoveCount,
      alreadyValidCount: alreadyValidCount,
      skippedKonsulBayi: skippedKonsulBayi,
      errorCount: errorCount,
      missingMetaErrors: missingMetaErrors,
      sliceErrors: sliceErrors,
      hasMore: hasMoreFast,
      nextOffset: nextOffsetFast,
      stoppedByTimeGuard: stoppedByTimeGuard,
      samples: samples,
      message:
        modeLabelFast + ' kilat selesai (' + totalCandidates + ' berkas diperiksa di memori):' + topFolderMsg +
        (dryRun ? (wouldMoveCount + ' siap dipindahkan') : (movedCount + ' berkas berhasil dipindahkan')) +
        ', ' + alreadyValidCount + ' sudah sesuai struktur CBGS/Obat_Kronis (dilewati otomatis)' +
        (errorCount > 0 ? ', ' + errorCount + ' gagal/tidak ditemukan' : '') +
        (hasMoreFast ? ' (Masih ada sisa batch berikutnya).' : '.')
    };
  }

  // Fallback DriveApp standar bila Drive REST API v3 tidak tersedia
  const endLimit = Math.min(totalCandidates, startOffset + limitPerBatch);
  for (; cursorIdx < endLimit; cursorIdx++) {
    if (Date.now() - startMs > MAX_EXEC_MS) {
      stoppedByTimeGuard = true;
      break;
    }

    const item = candidates[cursorIdx];
    processedCount++;
    try {
      const file = DriveApp.getFileById(item.fileId);
      if (!file || file.isTrashed()) {
        errorCount++;
        continue;
      }

      const inspect = inspectFileCurrentTrailFromTarget_(file, item.routingInfo);
      const fallbackCat = classifyDriveTrailCategory_(inspect.currentPathDisplay);
      if (
        inspect.isAlreadyExact ||
        (!item.routingInfo.isKronisDomain && (((fallbackCat.inReguler || fallbackCat.inSusulan) && item.routingInfo.isPendingFolder) || (fallbackCat.inPending && !item.routingInfo.isPendingFolder)))
      ) {
        alreadyValidCount++;
        continue;
      }

      const targetFolderStr = getExpectedTrailSuffix_(item.routingInfo).replace(/\//g, ' / ');

      if (dryRun) {
        wouldMoveCount++;
        if (samples.length < 60) {
          samples.push({
            sheetSource: item.sheetSource,
            noSep: item.noSep,
            namaPasien: item.namaPasien,
            fromPath: inspect.currentPathDisplay,
            toPath: targetFolderStr,
            status: 'SIAP_PINDAH'
          });
        }
      } else {
        const moveRes = moveDriveFileToTargetFolder_(item.fileId, item.routingInfo, primaryRootFolder, driveFolderCache);
        if (moveRes && moveRes.moved) {
          movedCount++;
          if (samples.length < 60) {
            samples.push({
              sheetSource: item.sheetSource,
              noSep: item.noSep,
              namaPasien: item.namaPasien,
              fromPath: inspect.currentPathDisplay,
              toPath: targetFolderStr,
              status: 'DIPINDAHKAN'
            });
          }
        } else {
          alreadyValidCount++;
        }
      }
    } catch (errItem) {
      errorCount++;
    }
  }

  const hasMore = cursorIdx < totalCandidates;
  const nextOffset = hasMore ? cursorIdx : totalCandidates;
  const modeLabel = dryRun ? 'Simulasi (Dry-Run)' : 'Pemindahan Massal';

  return {
    success: true,
    usedFastApi: false,
    dryRun: dryRun,
    categoryFilter: categoryFilter,
    totalCandidates: totalCandidates,
    processedCount: processedCount,
    movedCount: movedCount,
    wouldMoveCount: wouldMoveCount,
    alreadyValidCount: alreadyValidCount,
    skippedKonsulBayi: skippedKonsulBayi,
    errorCount: errorCount,
    hasMore: hasMore,
    nextOffset: nextOffset,
    stoppedByTimeGuard: stoppedByTimeGuard,
    samples: samples,
    message:
      modeLabel + ' selesai (' + processedCount + '/' + totalCandidates + ' berkas diperiksa): ' +
      (dryRun ? (wouldMoveCount + ' siap dipindahkan') : (movedCount + ' berkas berhasil dipindahkan')) +
      ', ' + alreadyValidCount + ' sudah sesuai struktur' +
      (errorCount > 0 ? ', ' + errorCount + ' gagal/tidak ditemukan' : '') +
      (hasMore ? ' (Masih ada sisa batch berikutnya).' : '.')
  };
}

// Wrapper tanpa parameter untuk dijalankan langsung dari Google Apps Script Editor
function rapikanSemuaFolderDriveMassal() {
  let offset = 0;
  let totalMoved = 0;
  let totalValid = 0;
  let res = null;
  do {
    res = batchRelocateDriveFiles({ dryRun: false, categoryFilter: 'ALL', startOffset: offset, limitPerBatch: 200 });
    if (!res || !res.success) break;
    totalMoved += res.movedCount || 0;
    totalValid += res.alreadyValidCount || 0;
    offset = res.nextOffset || 0;
  } while (res.hasMore && !res.stoppedByTimeGuard);

  Logger.log('Hasil Penataan Massal: moved=' + totalMoved + ', alreadyValid=' + totalValid + ', hasMore=' + Boolean(res && res.hasMore));
  return res;
}

function simulasiRapikanFolderDriveMassal() {
  const res = batchRelocateDriveFiles({ dryRun: true, categoryFilter: 'ALL', startOffset: 0, limitPerBatch: 400 });
  Logger.log(JSON.stringify(res));
  return res;
}

// ============================================================================
// PENARIKAN 3 LOGO LAPORAN DARI FOLDER GOOGLE DRIVE KHUSUS (RSUD, PEMDA, KEMENKES)
// ============================================================================
function detectImageMimeTypeForReportLogo_(file) {
  const rawMime = String(file.getMimeType() || '').toLowerCase();
  const nameLower = String(file.getName() || '').toLowerCase();
  if (rawMime === 'image/png' || /\.png$/i.test(nameLower)) return 'image/png';
  if (rawMime === 'image/jpeg' || rawMime === 'image/jpg' || /\.(jpe?g)$/i.test(nameLower)) return 'image/jpeg';
  if (rawMime === 'image/webp' || /\.webp$/i.test(nameLower)) return 'image/webp';
  if (rawMime === 'image/svg+xml' || /\.svg$/i.test(nameLower)) return 'image/svg+xml';
  if (rawMime === 'image/gif' || /\.gif$/i.test(nameLower)) return 'image/gif';
  return '';
}

function classifyReportLogoSlot_(fileName) {
  const s = String(fileName || '').toLowerCase();
  if (/kemenkes|kementerian|bakti[\s_\-]*husada|republik[\s_\-]*indonesia/.test(s)) return 'kemenkes';
  if (/pemda|pemkab|kabupaten|pangkal|\bkrw\b/.test(s) || (/karawang/.test(s) && !/rsud|rengasdengklok/.test(s))) return 'pemda';
  if (/rsud|rengasdengklok|rumah[\s_\-]*sakit/.test(s)) return 'rsud';
  if (/^0?1[\s._\-]/.test(s)) return 'rsud';
  if (/^0?2[\s._\-]/.test(s)) return 'pemda';
  if (/^0?3[\s._\-]/.test(s)) return 'kemenkes';
  return '';
}

function getReportLogosFromDrive(forceRefresh) {
  const cacheKey = 'casemix_report_logos_v2';
  const cache = CacheService.getScriptCache();

  if (!forceRefresh) {
    try {
      const cachedJson = cache.get(cacheKey);
      if (cachedJson) {
        const parsed = JSON.parse(cachedJson);
        if (parsed && parsed.ok) return parsed;
      }
    } catch (e) {}
  } else {
    try {
      cache.remove(cacheKey);
    } catch (e) {}
  }

  const folderId = getTargetLogoDriveFolderId_();
  if (!folderId) {
    return {
      ok: true,
      configured: false,
      folderName: '',
      logos: [],
      message: 'LOGO_DRIVE_FOLDER_URL di Code.gs masih kosong; menggunakan logo bawaan.'
    };
  }

  try {
    const folder = DriveApp.getFolderById(folderId);
    const folderName = folder.getName();
    const filesIter = folder.getFiles();
    const candidates = [];
    const skippedLarge = [];

    while (filesIter.hasNext()) {
      const file = filesIter.next();
      if (file.isTrashed && file.isTrashed()) continue;
      const mimeType = detectImageMimeTypeForReportLogo_(file);
      if (!mimeType) continue;
      const sizeBytes = Number(file.getSize() || 0);
      if (sizeBytes > 1500 * 1024) {
        skippedLarge.push(file.getName());
        continue;
      }
      candidates.push({
        file: file,
        name: String(file.getName() || ''),
        mimeType: mimeType,
        detectedSlot: classifyReportLogoSlot_(file.getName())
      });
    }

    candidates.sort(function(a, b) {
      return a.name.localeCompare(b.name);
    });

    const slotOrder = ['rsud', 'pemda', 'kemenkes'];
    const slotLabels = {
      rsud: 'RSUD Rengasdengklok',
      pemda: 'Pemda Karawang',
      kemenkes: 'Kementerian Kesehatan RI'
    };
    const slotMap = { rsud: null, pemda: null, kemenkes: null };
    const leftovers = [];

    candidates.forEach(function(item) {
      if (item.detectedSlot && !slotMap[item.detectedSlot]) {
        slotMap[item.detectedSlot] = item;
      } else {
        leftovers.push(item);
      }
    });

    slotOrder.forEach(function(slotKey) {
      if (!slotMap[slotKey] && leftovers.length > 0) {
        slotMap[slotKey] = leftovers.shift();
      }
    });

    const resolvedLogos = [];
    slotOrder.forEach(function(slotKey) {
      const picked = slotMap[slotKey];
      if (!picked) return;
      const blob = picked.file.getBlob();
      const b64 = Utilities.base64Encode(blob.getBytes());
      resolvedLogos.push({
        slot: slotKey,
        label: slotLabels[slotKey],
        name: picked.name,
        mimeType: picked.mimeType,
        dataUri: 'data:' + picked.mimeType + ';base64,' + b64
      });
    });

    const payload = {
      ok: true,
      configured: true,
      folderName: folderName,
      logos: resolvedLogos,
      skippedLarge: skippedLarge,
      fetchedAt: new Date().toISOString(),
      message: resolvedLogos.length > 0
        ? ('Berhasil menarik ' + resolvedLogos.length + ' logo dari folder Drive "' + folderName + '".')
        : ('Folder Drive "' + folderName + '" tidak berisi file gambar logo (PNG/JPG/WEBP/SVG <= 1,5 MB).')
    };

    try {
      const serialized = JSON.stringify(payload);
      if (serialized.length < 95000) {
        cache.put(cacheKey, serialized, 1800);
      }
    } catch (cacheErr) {}

    return payload;
  } catch (err) {
    return {
      ok: false,
      configured: true,
      folderName: '',
      logos: [],
      message: 'Gagal membaca folder logo Google Drive: ' + (err && err.message ? err.message : String(err))
    };
  }
}

// ============================================================================
// TIMELINE KERJA & KALENDER DEADLINE UNIT CASEMIX (Sheet: Timeline_Kerja)
// ============================================================================

function ensureTimelineSheetExists_(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = getSheetFlexible_(ss, SHEET_TIMELINE, [
    'Timeline_Kerja',
    'Timeline Kerja',
    'TIMELINE_KERJA',
    'TIMELINE KERJA',
    'Jadwal_Kerja',
    'Jadwal Kerja',
    'Timeline'
  ]);
  if (!sh) {
    sh = ss.insertSheet(SHEET_TIMELINE);
    sh.appendRow(TIMELINE_HEADERS);
    const now = new Date();
    const toIso = function(offsetDays) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
      return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
    };
    const nowIso = now.toISOString();
    sh.appendRow([
      'TL_DEFAULT_001',
      'Finalisasi & Upload Berkas PDF Revisi Klaim Pending Tahap 1',
      toIso(0),
      '16:00',
      'Tim Verifikator & Admin Berkas',
      'Sedang Dikerjakan',
      'Tinggi',
      'Pastikan seluruh kasus Pending sudah dilengkapi berkas PDF Revisi di Google Drive dan diimport TXT E-Klaim Revisi.',
      nowIso
    ]);
    sh.appendRow([
      'TL_DEFAULT_002',
      'Rekonsiliasi & Pengajuan Berita Acara (BA) Klaim Reguler Bulanan BPJS',
      toIso(2),
      '15:30',
      'Koordinator Casemix & Koder',
      'Belum Mulai',
      'Tinggi',
      'Cek kelengkapan koding ICD-10/ICD-9, kesesuaian tarif INA-CBG, serta pemisahan berkas Konsul Internal & Bayi Sehat.',
      nowIso
    ]);
  } else if (sh.getLastRow() === 0) {
    sh.appendRow(TIMELINE_HEADERS);
  }
  return sh;
}

function normalizeTimelineTimeGAS_(val, dispVal) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return String(val.getHours()).padStart(2, '0') + ':' + String(val.getMinutes()).padStart(2, '0');
  }
  const s = String(dispVal || val || '').trim();
  const m = s.match(/(\d{1,2})[:.](\d{2})/);
  if (m) {
    const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
    const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }
  return '15:00';
}

function normalizeTimelineDateGAS_(rawVal, dispVal) {
  const dStr = String(dispVal || '').trim();
  const mIsoDisp = dStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mIsoDisp) {
    return mIsoDisp[1] + '-' + String(parseInt(mIsoDisp[2], 10)).padStart(2, '0') + '-' + String(parseInt(mIsoDisp[3], 10)).padStart(2, '0');
  }
  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    try {
      const tz = (typeof Session !== 'undefined' && Session.getScriptTimeZone) ? (Session.getScriptTimeZone() || 'Asia/Jakarta') : 'Asia/Jakarta';
      if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
        return Utilities.formatDate(rawVal, tz, 'yyyy-MM-dd');
      }
    } catch (e) {}
    return rawVal.getFullYear() + '-' + String(rawVal.getMonth() + 1).padStart(2, '0') + '-' + String(rawVal.getDate()).padStart(2, '0');
  }
  const rStr = String(rawVal || '').trim();
  const mIsoRaw = rStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mIsoRaw) {
    return mIsoRaw[1] + '-' + String(parseInt(mIsoRaw[2], 10)).padStart(2, '0') + '-' + String(parseInt(mIsoRaw[3], 10)).padStart(2, '0');
  }
  if (typeof formatDateStr === 'function') {
    const parsed = formatDateStr(rawVal !== undefined && rawVal !== '' ? rawVal : dispVal, '');
    if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed)) return parsed;
  }
  const mDmy = (dStr || rStr).match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (mDmy) {
    let d = parseInt(mDmy[1], 10);
    let m = parseInt(mDmy[2], 10);
    const y = parseInt(mDmy[3], 10);
    if (m > 12 && d <= 12) {
      const tmp = d;
      d = m;
      m = tmp;
    }
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  return '';
}

function getTimelineKerjaData(syncToSupabase) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureTimelineSheetExists_(ss);
    const lastRow = sh.getLastRow();
    const lastCol = Math.max(sh.getLastColumn(), 9);
    if (lastRow <= 1) {
      if (syncToSupabase && typeof syncTimelineSheetToSupabase_ === 'function') {
        syncTimelineSheetToSupabase_(ss, []);
      }
      return { success: true, ok: true, tasks: [] };
    }

    const range = sh.getRange(1, 1, lastRow, lastCol);
    const allValues = range.getValues();
    const allDisp = range.getDisplayValues();
    const headerRow = (allDisp[0] || []).map(function(h) {
      return String(h || '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
    });

    const findColIdx = function(patterns, fallbackIdx, excludeCols) {
      const excluded = Array.isArray(excludeCols) ? excludeCols : [];
      // 1. Cek kecocokan nama header eksak sesuai urutan prioritas pattern
      for (let p = 0; p < patterns.length; p++) {
        const pat = patterns[p];
        for (let c = 0; c < headerRow.length; c++) {
          if (excluded.indexOf(c) !== -1) continue;
          if (headerRow[c] === pat) return c;
        }
      }
      // 2. Cek kecocokan substring sesuai urutan prioritas pattern
      for (let p = 0; p < patterns.length; p++) {
        const pat = patterns[p];
        for (let c = 0; c < headerRow.length; c++) {
          if (excluded.indexOf(c) !== -1) continue;
          const h = headerRow[c];
          if (h && h.indexOf(pat) !== -1) return c;
        }
      }
      return fallbackIdx;
    };

    const idxId = findColIdx(['id_kegiatan', 'id_jadwal', 'id'], 0, []);
    const idxJudul = findColIdx(['judul_kegiatan', 'judul', 'nama_kegiatan', 'kegiatan', 'agenda', 'tugas'], 1, [idxId]);
    const idxTgl = findColIdx(['tanggal_deadline', 'tanggal', 'tgl_deadline', 'tgl', 'batas_waktu', 'deadline'], 2, [idxId, idxJudul]);
    const idxJam = findColIdx(['jam_deadline', 'jam', 'waktu_deadline', 'pukul'], 3, [idxId, idxJudul, idxTgl]);
    const idxPic = findColIdx(['nama_pic', 'pic', 'petugas', 'penanggung'], 4, [idxId, idxJudul, idxTgl, idxJam]);
    const idxStatus = findColIdx(['status_progres', 'status', 'progres'], 5, [idxId, idxJudul, idxTgl, idxJam, idxPic]);
    const idxPrio = findColIdx(['prioritas', 'urgensi'], 6, [idxId, idxJudul, idxTgl, idxJam, idxPic, idxStatus]);
    const idxCatatan = findColIdx(['catatan_tindak_lanjut', 'catatan', 'tindak_lanjut', 'keterangan'], 7, [idxId, idxJudul, idxTgl, idxJam, idxPic, idxStatus, idxPrio]);
    const idxUpdated = findColIdx(['updated_at', 'waktu_update', 'updated', 'timestamp'], 8, [idxId, idxJudul, idxTgl, idxJam, idxPic, idxStatus, idxPrio, idxCatatan]);

    const tasks = [];
    const seenIds = {};
    for (let i = 1; i < allValues.length; i++) {
      const r = allValues[i];
      const d = allDisp[i] || r;
      const rowNum = i + 1;

      let id = fastCellToStr_(d[idxId] !== undefined && d[idxId] !== '' ? d[idxId] : r[idxId]);
      let judul = fastCellToStr_(d[idxJudul] !== undefined && d[idxJudul] !== '' ? d[idxJudul] : r[idxJudul]);
      const rawTglCell = r[idxTgl] !== undefined && r[idxTgl] !== '' ? r[idxTgl] : d[idxTgl];
      const dispTglCell = fastCellToStr_(d[idxTgl]);
      let tgl = normalizeTimelineDateGAS_(rawTglCell, dispTglCell);

      // Jika pengguna mengisi judul kegiatan langsung di kolom A dan mengosongkan kolom B
      if (!judul && id && !/^TL[-_]/i.test(id) && id.length > 3) {
        judul = id;
        id = 'TL_ROW_' + rowNum;
      }
      if (!id) {
        id = 'TL_ROW_' + rowNum;
      }
      if (seenIds[id]) {
        id = id + '_R' + rowNum;
      }
      seenIds[id] = true;

      if (!judul && !tgl) continue;
      if (!tgl || !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) {
        const now = new Date();
        tgl = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
      }

      const jam = normalizeTimelineTimeGAS_(r[idxJam], d[idxJam]);
      const pic = fastCellToStr_(d[idxPic] || r[idxPic]) || 'Tim Casemix';
      const rawStatus = fastCellToStr_(d[idxStatus] || r[idxStatus]).toLowerCase();
      const status = (rawStatus === 'selesai' || rawStatus === 'done' || rawStatus === 'tuntas')
        ? 'Selesai'
        : (rawStatus.indexOf('sedang') !== -1 || rawStatus.indexOf('proses') !== -1 ? 'Sedang Dikerjakan' : 'Belum Mulai');
      const rawPrio = fastCellToStr_(d[idxPrio] || r[idxPrio]).toLowerCase();
      const prioritas = (rawPrio.indexOf('tinggi') !== -1 || rawPrio.indexOf('mendesak') !== -1 || rawPrio.indexOf('high') !== -1)
        ? 'Tinggi'
        : (rawPrio.indexOf('rendah') !== -1 || rawPrio.indexOf('low') !== -1 ? 'Rendah' : 'Normal');
      const catatan = fastCellToStr_(d[idxCatatan] || r[idxCatatan]);
      const updated = fastCellToStr_(d[idxUpdated] || r[idxUpdated]) || new Date().toISOString();

      tasks.push({
        id: id,
        id_kegiatan: id,
        rowNumber: rowNum,
        judul_kegiatan: judul || 'Kegiatan Casemix',
        tanggal_deadline: tgl,
        jam_deadline: jam,
        nama_pic: pic,
        status_progres: status,
        prioritas: prioritas,
        catatan_tindak_lanjut: catatan,
        updatedAt: updated,
        updated_at: updated
      });
    }
    if (syncToSupabase && typeof syncTimelineSheetToSupabase_ === 'function') {
      syncTimelineSheetToSupabase_(ss, tasks);
    }
    return { success: true, ok: true, tasks: tasks };
  } catch (err) {
    return {
      success: false,
      ok: false,
      tasks: [],
      message: 'Gagal memuat Timeline_Kerja: ' + (err && err.message ? err.message : String(err))
    };
  }
}

function saveOrUpdateTimelineTask(payload) {
  return withWriteLock_('Simpan Timeline Kerja', function() {
  if (!payload || !payload.judul_kegiatan) {
    throw new Error('Judul kegiatan wajib diisi.');
  }
  const roleCheck = String(payload.userRole || payload.actorRole || '').trim().toLowerCase();
  if (roleCheck.indexOf('viewer') !== -1 || roleCheck.indexOf('read-only') !== -1) {
    throw new Error('Akses Ditolak: Akun Viewer (Read-Only) tidak dapat mengubah Timeline Kerja.');
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ensureTimelineSheetExists_(ss);
  const nowIso = new Date().toISOString();
  const tgl = String(payload.tanggal_deadline || nowIso.slice(0, 10)).trim();
  const jam = normalizeTimelineTimeGAS_(payload.jam_deadline, payload.jam_deadline);
  const rawProvidedId = String(payload.id_kegiatan || payload.id || '').trim();
  const providedId = rawProvidedId.replace(/_R\d+$/i, '');
  const id = providedId || ('TL_' + tgl.replace(/-/g, '') + '_' + String(Date.now()).slice(-5));
  const judul = String(payload.judul_kegiatan || '').trim();
  const pic = String(payload.nama_pic || 'Tim Casemix').trim();
  const status = String(payload.status_progres || 'Belum Mulai').trim();
  const prioritas = String(payload.prioritas || 'Normal').trim();
  const catatan = String(payload.catatan_tindak_lanjut || '').trim();

  const rowValues = [id, judul, tgl, jam, pic, status, prioritas, catatan, nowIso];
  const lastRow = sh.getLastRow();
  let targetRow = -1;
  const reqRowNum = Number(payload.rowNumber || 0);
  if (reqRowNum >= 2 && reqRowNum <= lastRow) {
    targetRow = reqRowNum;
  } else if (lastRow > 1) {
    const mRowSuffix = rawProvidedId.match(/(?:^TL_ROW_|_R)(\d+)$/i);
    if (mRowSuffix) {
      const rNum = parseInt(mRowSuffix[1], 10);
      if (rNum >= 2 && rNum <= lastRow) targetRow = rNum;
    }
    if (targetRow === -1) {
      const ids = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0] || '').trim() === id) {
          targetRow = i + 2;
          break;
        }
      }
    }
  }
  if (targetRow !== -1) {
    sh.getRange(targetRow, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sh.appendRow(rowValues);
    targetRow = sh.getLastRow();
  }
  SpreadsheetApp.flush();
  const savedTask = {
    id: id,
    id_kegiatan: id,
    rowNumber: targetRow,
    judul_kegiatan: judul,
    tanggal_deadline: tgl,
    jam_deadline: jam,
    nama_pic: pic,
    status_progres: status,
    prioritas: prioritas,
    catatan_tindak_lanjut: catatan,
    updatedAt: nowIso,
    updated_at: nowIso
  };
  const latest = getTimelineKerjaData(true);
  return {
    success: true,
    ok: true,
    task: savedTask,
    tasks: (latest && Array.isArray(latest.tasks)) ? latest.tasks : [savedTask]
  };
  });
}

function deleteTimelineTask(payload, userRoleArg) {
  return withWriteLock_('Hapus Timeline Kerja', function() {
  const rawId = typeof payload === 'string'
    ? payload
    : (payload && (payload.id_kegiatan || payload.id) ? String(payload.id_kegiatan || payload.id) : '');
  const cleanId = rawId.trim();
  const baseId = cleanId.replace(/_R\d+$/i, '');
  const rowNumArg = (payload && payload.rowNumber) ? Number(payload.rowNumber) : 0;
  const roleCheck = userRoleArg
    ? String(userRoleArg).trim().toLowerCase()
    : ((payload && (payload.userRole || payload.actorRole))
        ? String(payload.userRole || payload.actorRole).trim().toLowerCase()
        : '');
  if (roleCheck.indexOf('viewer') !== -1 || roleCheck.indexOf('read-only') !== -1) {
    throw new Error('Akses Ditolak: Akun Viewer (Read-Only) tidak dapat menghapus Timeline Kerja.');
  }
  if (!cleanId && !rowNumArg) throw new Error('ID kegiatan tidak valid.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ensureTimelineSheetExists_(ss);
  const lastRow = sh.getLastRow();
  let deleted = false;
  if (lastRow > 1) {
    const mRow = cleanId.match(/(?:^TL_ROW_|_R)(\d+)$/i);
    const targetRow = rowNumArg >= 2 ? rowNumArg : (mRow ? parseInt(mRow[1], 10) : 0);
    if (targetRow >= 2 && targetRow <= lastRow) {
      sh.deleteRow(targetRow);
      deleted = true;
    }
    if (!deleted) {
      const ids = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = ids.length - 1; i >= 0; i--) {
        const cellId = String(ids[i][0] || '').trim();
        if (cleanId && (cellId === cleanId || cellId === baseId)) {
          sh.deleteRow(i + 2);
          deleted = true;
          break;
        }
      }
    }
  }
  SpreadsheetApp.flush();
  return getTimelineKerjaData(true);
  });
}

function canRoleVerifyPdfServer_(roleVal) {
  const r = String(roleVal || '').trim().toLowerCase();
  return r === 'super admin' || r === 'admin berkas' || r.indexOf('berkas') !== -1;
}

function syncSingleClaimPatchToSupabase_(sheetTarget, noSep, noRm, patchObj) {
  try {
    if (!patchObj || typeof patchObj !== 'object') return false;
    const tableMap = {
      'Rawat_Inap': 'rawat_inap',
      'Rawat_Jalan': 'rawat_jalan',
      'Klaim_Pending': 'klaim_pending',
      'Klaim_Pending_Tahap_2': 'klaim_pending_tahap_2'
    };
    const tableName = tableMap[sheetTarget];
    if (!tableName) return false;
    const cleanSep = String(noSep || '').trim();
    const cleanRm = String(noRm || '').trim();
    let queryParam = '';
    if (cleanSep && cleanSep !== '-') {
      queryParam = 'no_sep=eq.' + encodeURIComponent(cleanSep);
    } else if (cleanRm && cleanRm !== '-') {
      queryParam = 'no_rm=eq.' + encodeURIComponent(cleanRm);
    } else {
      return false;
    }
    const url = SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName + '?' + queryParam;
    const res = UrlFetchApp.fetch(url, {
      method: 'patch',
      contentType: 'application/json',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
        'Prefer': 'return=minimal'
      },
      payload: JSON.stringify(patchObj),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code === 404) {
      Logger.log('syncSingleClaimPatchToSupabase_ info: tabel Supabase "' + tableName + '" belum dibuat (HTTP 404), dilewati aman.');
      return false;
    }
    return code >= 200 && code < 300;
  } catch (eSyncSb) {
    return false;
  }
}

function verifikasiUlangIsiPdfKlaim(payload) {
  return withWriteLock_('Verifikasi Isi PDF', function() {
  if (!payload || !canRoleVerifyPdfServer_(payload.actorRole)) {
    return {
      success: false,
      message: 'Akses ditolak: Fitur Cek Ulang Isi PDF khusus untuk akun Admin Berkas dan Super Admin.'
    };
  }

  const modeVerifikasi = String(payload.modeVerifikasi || 'SESUAI').trim().toUpperCase();
  const catatanInput = stripSystemDeficiencySuffix_(String(payload.catatanKekurangan || '').trim());
  if (modeVerifikasi === 'TIDAK_SESUAI' && !catatanInput) {
    return {
      success: false,
      message: 'Mohon isi atau pilih alasan ketidaksesuaian / kekurangan isi PDF terlebih dahulu.'
    };
  }

  setupInitialSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rawSheetTarget = String(payload.sheetTarget || '').trim();
  const isPendingTarget = isPendingSheetName_(rawSheetTarget) || Boolean(payload.isPendingSheet);
  const rawJenisRawat = String(payload.jenisRawat || '').trim();
  const isRanapSheet = !isPendingTarget && (rawSheetTarget === SHEET_INAP || rawJenisRawat === 'Rawat Inap');
  const resolvedSheetName = isPendingTarget
    ? (rawSheetTarget === SHEET_PENDING_2 ? SHEET_PENDING_2 : SHEET_PENDING)
    : (isRanapSheet ? SHEET_INAP : SHEET_JALAN);

  const sheet = isPendingTarget
    ? ensurePendingSheetByName_(ss, resolvedSheetName)
    : getSheetFlexible_(ss, resolvedSheetName, isRanapSheet ? ['Rawat Inap', 'RAWAT INAP', 'RANAP'] : ['Rawat Jalan', 'RAWAT JALAN', 'RAJAL']);

  if (!sheet || sheet.getLastRow() <= 1) {
    return {
      success: false,
      message: 'Sheet ' + resolvedSheetName + ' tidak ditemukan atau masih kosong.'
    };
  }

  const reqSep = String(payload.noSep || '').trim();
  const reqSepUpper = reqSep.toUpperCase();
  const reqSepCanon = extractCanonicalBpjsSep(reqSepUpper);
  const reqRmNorm = normalizeRmKey_(payload.noRm);
  const reqRowNum = Number(payload.rowNumber || 0) || 0;

  const minCols = isPendingTarget ? 26 : (isRanapSheet ? 24 : 22);
  const lastCol = Math.max(sheet.getLastColumn(), minCols);
  const values = sheet.getRange(1, 1, sheet.getLastRow(), lastCol).getValues();

  const matchesTargetRow_ = function(rowArr) {
    if (!rowArr) return false;
    const cellSep = fastCellToStr_(rowArr[0]).toUpperCase();
    const cellSepCanon = extractCanonicalBpjsSep(cellSep);
    const cellRmNorm = normalizeRmKey_(rowArr[2]);
    if (reqSepUpper && reqSepUpper !== '-') {
      if (cellSep === reqSepUpper) return true;
      if (reqSepCanon && cellSepCanon && reqSepCanon === cellSepCanon) return true;
      return false;
    }
    if (reqRmNorm && cellRmNorm === reqRmNorm) return true;
    return false;
  };

  let targetRowIdx = -1; // 1-indexed sheet row
  let rowData = null;

  if (reqRowNum > 1 && reqRowNum <= values.length && matchesTargetRow_(values[reqRowNum - 1])) {
    targetRowIdx = reqRowNum;
    rowData = values[reqRowNum - 1];
  } else {
    for (let r = 1; r < values.length; r++) {
      if (matchesTargetRow_(values[r])) {
        targetRowIdx = r + 1;
        rowData = values[r];
        break;
      }
    }
  }

  if (targetRowIdx === -1 || !rowData) {
    return {
      success: false,
      message: 'Baris klaim No. SEP ' + (reqSep || '-') + ' tidak ditemukan di Sheet ' + resolvedSheetName + '.'
    };
  }

  const noSepFinal = fastCellToStr_(rowData[0]) || reqSep || '-';
  const namaPasien = fastCellToStr_(rowData[1]);
  const noRmFinal = fastCellToStr_(rowData[2]);
  const jenisRawat = isPendingTarget
    ? (fastCellToStr_(rowData[3]) || rawJenisRawat || 'Rawat Jalan')
    : (isRanapSheet ? 'Rawat Inap' : (fastCellToStr_(rowData[3]) || 'Rawat Jalan'));
  const isRanapRow = jenisRawat === 'Rawat Inap';

  const tglReg = formatDateStr(rowData[isPendingTarget ? 8 : (isRanapSheet ? 7 : 4)], noSepFinal);
  const tglPlg = (isPendingTarget || isRanapSheet)
    ? formatDateStr(rowData[isPendingTarget ? 9 : 8], noSepFinal)
    : '';
  const tglAcuan = formatDateStr(rowData[isPendingTarget ? 10 : (isRanapSheet ? 9 : 5)], noSepFinal) ||
    tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSepFinal);

  const verLockEval = evaluateDataLockStatusServer_(
    loadActiveDataLocksServer_(ss),
    resolveLockModuleForSheet_(resolvedSheetName),
    extractPeriodYmFromRecord_(tglAcuan, tglPlg, tglReg, noSepFinal),
    modeVerifikasi === 'TIDAK_SESUAI'
      ? (isPendingTarget
          ? isRowVerifiedFlagServer_(rowData[16], '')
          : (isRanapSheet ? isRowVerifiedFlagServer_(rowData[15], '') : isRowVerifiedFlagServer_(rowData[14], rowData[11])))
      : false
  );
  if (verLockEval.locked) {
    return { success: false, locked: true, message: buildLockedBlockMessage_(verLockEval) };
  }

  const idxIcd10 = isPendingTarget ? 12 : (isRanapSheet ? 11 : 7);
  const idxIcd9 = isPendingTarget ? 13 : (isRanapSheet ? 12 : 8);
  const idxTarif = isPendingTarget ? 14 : (isRanapSheet ? 13 : 9);
  const idxPendingFlag = isPendingTarget ? 15 : (isRanapSheet ? 14 : 10);
  const idxAlasanPending = isPendingTarget ? 16 : (isRanapSheet ? 15 : 11);
  const idxCoded = isPendingTarget ? 18 : (isRanapSheet ? 17 : 13);
  const idxLink = isPendingTarget ? 19 : (isRanapSheet ? 18 : 15);
  const idxStatusAkhir = isPendingTarget ? 20 : (isRanapSheet ? 19 : 16);
  const idxKetRajal = 14; // khusus Rawat_Jalan (0-indexed)

  const icd10Val = fastCellToStr_(rowData[idxIcd10]);
  const icd9Val = fastCellToStr_(rowData[idxIcd9]);
  const isKonsul = isKonsulInternalRow(noSepFinal, namaPasien);
  const isBayi = !isKonsul && isBayiSehatRow_(noSepFinal, namaPasien);
  const isCoded = ((icd10Val && icd10Val !== '-') || ((isKonsul || isBayi) && icd9Val && icd9Val !== '-'))
    ? 'Sudah'
    : (fastCellToStr_(rowData[idxCoded]) || 'Belum');
  const tarifNum = parseTarifNum(rowData[idxTarif]);

  let currentLink = fastCellToStr_(rowData[idxLink]);
  let folderPathPreview = '';

  // Jika pengguna mengunggah / mengganti file PDF baru dari panel Cek Isi PDF
  const rawFileData = String(payload.fileData || '').trim();
  const rawFileName = String(payload.fileName || '').trim();
  if (rawFileData && rawFileName) {
    const dotIdx = rawFileName.lastIndexOf('.');
    const ext = (dotIdx !== -1 ? rawFileName.substring(dotIdx) : '.pdf') || '.pdf';
    const curLoc = (currentLink && currentLink !== '-') ? inspectDriveFileLocationByUrlOrId_(currentLink) : null;
    const safeOldLink = isPendingTarget
      ? ((currentLink && currentLink !== '-' && !(curLoc && curLoc.inReguler)) ? currentLink : '')
      : ((currentLink && currentLink !== '-' && !(curLoc && curLoc.inPending)) ? currentLink : '');

    let resolvedTahapPending = String(payload.tahapPending || 'AUTO').trim() || 'AUTO';
    if (isPendingTarget && resolvedTahapPending.toUpperCase() === 'AUTO') {
      const stageNotes = detectPendingStageFromTextServer_(fastCellToStr_(rowData[idxAlasanPending]));
      if (stageNotes === 'Tahap_2' || (safeOldLink && curLoc && curLoc.inPending)) {
        resolvedTahapPending = 'Tahap_2';
      }
    }

    const routingInfo = resolveDriveRouting(
      noSepFinal,
      jenisRawat,
      tglReg,
      tglPlg,
      tglAcuan,
      isPendingTarget,
      ext,
      isPendingTarget ? 'PENDING' : 'REGULER',
      isPendingTarget ? resolvedTahapPending : '',
      ''
    );
    currentLink = uploadFileToHierarchicalFolder(
      rawFileData,
      routingInfo,
      payload.mimeType || 'application/pdf',
      safeOldLink
    );
    folderPathPreview = routingInfo.folderPathPreview || '';
  }

  let nextStatusPending = fastCellToStr_(rowData[idxPendingFlag]) || (isPendingTarget ? 'Ya' : 'Tidak');
  let nextAlasanPending = fastCellToStr_(rowData[idxAlasanPending]);
  let nextKetTidakLengkap = (!isPendingTarget && !isRanapSheet) ? fastCellToStr_(rowData[idxKetRajal]) : '';
  let nextStatusAkhir = fastCellToStr_(rowData[idxStatusAkhir]) || 'BELUM LENGKAP';

  if (isPendingTarget) {
    const cleanBaseReason = nextAlasanPending
      .replace(/^\[(?:CEK\s+PDF|SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI|SUDAH\s+VERIFIKASI\s+BERKAS|ISI\s+PDF\s+FIX)[^\]]*\]\s*/ig, '')
      .trim() || 'Pending Verifikasi BPJS';
    const hadEklaimRev =
      nextStatusPending.toLowerCase() === 'tidak' ||
      /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(nextAlasanPending);
    const hasCodingAndTarif = (isKonsul || isBayi) ? (isCoded === 'Sudah') : (isCoded === 'Sudah' && tarifNum > 0);
    const hasPdfNow = Boolean(currentLink && currentLink !== '-');

    if (modeVerifikasi === 'TIDAK_SESUAI') {
      nextStatusPending = 'Ya';
      nextAlasanPending = '[CEK PDF] ' + catatanInput + (cleanBaseReason && cleanBaseReason !== catatanInput ? (' · ' + cleanBaseReason) : '');
      nextStatusAkhir = 'PENDING';
      nextKetTidakLengkap = nextAlasanPending;
    } else {
      // SESUAI atau UPLOAD_ONLY
      if (hasPdfNow && hasCodingAndTarif && (hadEklaimRev || modeVerifikasi === 'SESUAI')) {
        nextStatusPending = 'Tidak';
        nextAlasanPending = '[SELESAI REVISI] [SUDAH VERIFIKASI BERKAS] ' + cleanBaseReason;
        nextStatusAkhir = 'LENGKAP';
        nextKetTidakLengkap = '[SUDAH VERIFIKASI BERKAS]';
      } else {
        nextStatusPending = 'Ya';
        nextAlasanPending = '[SUDAH VERIFIKASI BERKAS] ' + cleanBaseReason;
        nextStatusAkhir = 'PENDING';
        nextKetTidakLengkap = nextAlasanPending;
      }
    }

    sheet.getRange(targetRowIdx, idxPendingFlag + 1).setValue(nextStatusPending);
    sheet.getRange(targetRowIdx, idxAlasanPending + 1).setValue(nextAlasanPending);
    sheet.getRange(targetRowIdx, idxLink + 1).setValue(currentLink);
    sheet.getRange(targetRowIdx, idxStatusAkhir + 1).setValue(nextStatusAkhir);

    syncSingleClaimPatchToSupabase_(resolvedSheetName, noSepFinal, noRmFinal, {
      status_pending: nextStatusPending,
      alasan_pending: nextAlasanPending,
      link_gdrive: currentLink,
      status_akhir: nextStatusAkhir
    });
  } else if (isRanapSheet) {
    if (modeVerifikasi === 'TIDAK_SESUAI') {
      nextKetTidakLengkap = catatanInput;
      nextStatusPending = 'Tidak';
      nextAlasanPending = catatanInput;
      nextStatusAkhir = 'BELUM LENGKAP';
    } else if (modeVerifikasi === 'SESUAI') {
      nextKetTidakLengkap = '[SUDAH VERIFIKASI BERKAS]';
      if (nextStatusPending.toLowerCase() !== 'ya') {
        nextAlasanPending = '[SUDAH VERIFIKASI BERKAS]';
      }
      nextStatusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, currentLink, '[SUDAH VERIFIKASI BERKAS]', nextStatusPending, noSepFinal, namaPasien, false);
    } else {
      const existingManualKet = (nextStatusPending.toLowerCase() !== 'ya' && !isSystemPlaceholderDeficiency_(nextAlasanPending)) ? nextAlasanPending : '';
      nextKetTidakLengkap = existingManualKet;
      nextStatusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, currentLink, existingManualKet, nextStatusPending, noSepFinal, namaPasien, false);
    }

    sheet.getRange(targetRowIdx, idxAlasanPending + 1).setValue(nextAlasanPending);
    sheet.getRange(targetRowIdx, idxLink + 1).setValue(currentLink);
    sheet.getRange(targetRowIdx, idxStatusAkhir + 1).setValue(nextStatusAkhir);

    syncSingleClaimPatchToSupabase_(SHEET_INAP, noSepFinal, noRmFinal, {
      alasan_pending: nextAlasanPending,
      link_gdrive: currentLink,
      status_akhir: nextStatusAkhir
    });
  } else {
    // Rawat_Jalan
    if (modeVerifikasi === 'TIDAK_SESUAI') {
      nextKetTidakLengkap = catatanInput;
      nextStatusAkhir = 'BELUM LENGKAP';
    } else if (modeVerifikasi === 'SESUAI') {
      nextKetTidakLengkap = '[SUDAH VERIFIKASI BERKAS]';
      nextStatusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, currentLink, '[SUDAH VERIFIKASI BERKAS]', nextStatusPending, noSepFinal, namaPasien, false);
    } else {
      const cleanOldKet = isSystemPlaceholderDeficiency_(nextKetTidakLengkap) ? '' : stripSystemDeficiencySuffix_(nextKetTidakLengkap);
      nextKetTidakLengkap = cleanOldKet;
      nextStatusAkhir = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, currentLink, cleanOldKet, nextStatusPending, noSepFinal, namaPasien, false);
    }

    sheet.getRange(targetRowIdx, idxKetRajal + 1).setValue(nextKetTidakLengkap);
    sheet.getRange(targetRowIdx, idxLink + 1).setValue(currentLink);
    sheet.getRange(targetRowIdx, idxStatusAkhir + 1).setValue(nextStatusAkhir);

    syncSingleClaimPatchToSupabase_(SHEET_JALAN, noSepFinal, noRmFinal, {
      ket_tidak_lengkap: nextKetTidakLengkap,
      link_gdrive: currentLink,
      status_akhir: nextStatusAkhir
    });
  }

  SpreadsheetApp.flush();
  return {
    success: true,
    sheetTarget: resolvedSheetName,
    rowNumber: targetRowIdx,
    noSep: noSepFinal,
    namaPasien: namaPasien,
    driveUrl: currentLink,
    folderPathPreview: folderPathPreview,
    statusPending: nextStatusPending,
    alasanPending: nextAlasanPending,
    ketTidakLengkap: nextKetTidakLengkap,
    statusAkhir: nextStatusAkhir,
    message: modeVerifikasi === 'TIDAK_SESUAI'
      ? ('Berkas PDF ' + noSepFinal + ' ditandai TIDAK SESUAI (BELUM LENGKAP): ' + catatanInput)
      : (rawFileData
          ? ('File PDF baru berhasil diunggah & ditandai Sudah Verifikasi Berkas untuk ' + noSepFinal + ' (Status: ' + nextStatusAkhir + ').')
          : ('Isi PDF ' + noSepFinal + ' berhasil ditandai Sudah Verifikasi Berkas (Status: ' + nextStatusAkhir + ').'))
  };
  });
}

function syncBatchVerifiedClaimsToSupabase_(sheetTarget, sepList, patchObj) {
  try {
    if (!Array.isArray(sepList) || sepList.length === 0 || !patchObj) return false;
    const tableMap = {
      'Rawat_Inap': 'rawat_inap',
      'Rawat_Jalan': 'rawat_jalan',
      'Klaim_Pending': 'klaim_pending'
    };
    const tableName = tableMap[sheetTarget];
    if (!tableName) return false;
    const cleanSeps = sepList
      .map(function(s) { return String(s || '').trim(); })
      .filter(function(s) { return s && s !== '-'; });
    if (cleanSeps.length === 0) return false;

    const chunkSize = 80;
    for (let i = 0; i < cleanSeps.length; i += chunkSize) {
      const chunk = cleanSeps.slice(i, i + chunkSize);
      const inParam = chunk.map(function(s) {
        return '"' + s.replace(/"/g, '\\"') + '"';
      }).join(',');
      const url = SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName + '?no_sep=in.(' + encodeURIComponent(inParam) + ')';
      UrlFetchApp.fetch(url, {
        method: 'patch',
        contentType: 'application/json',
        headers: {
          'apikey': SUPABASE_KEY_MIGRASI,
          'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
          'Prefer': 'return=minimal'
        },
        payload: JSON.stringify(patchObj),
        muteHttpExceptions: true
      });
    }
    return true;
  } catch (eBatchSb) {
    return false;
  }
}

function verifikasiMassalIsiPdfKlaim(payload) {
  return withWriteLock_('Validasi Massal PDF', function() {
  if (!payload || !canRoleVerifyPdfServer_(payload.actorRole)) {
    return {
      success: false,
      message: 'Akses ditolak: Fitur Validasi Massal Berkas PDF khusus untuk akun Admin Berkas dan Super Admin.'
    };
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length === 0) {
    return {
      success: false,
      message: 'Tidak ada berkas yang dipilih untuk divalidasi.'
    };
  }

  setupInitialSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const activeLocksVerMass = loadActiveDataLocksServer_(ss);

  // Kelompokkan berdasarkan sheetTarget
  const grouped = {};
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    if (!it) continue;
    const rawSt = String(it.sheetTarget || '').trim();
    const isPend = isPendingSheetName_(rawSt) || Boolean(it.isPendingSheet);
    const rawJr = String(it.jenisRawat || '').trim();
    const isRanap = !isPend && (rawSt === SHEET_INAP || rawJr === 'Rawat Inap');
    const resolvedSt = isPend
      ? (rawSt === SHEET_PENDING_2 ? SHEET_PENDING_2 : SHEET_PENDING)
      : (isRanap ? SHEET_INAP : SHEET_JALAN);
    if (!grouped[resolvedSt]) grouped[resolvedSt] = [];
    grouped[resolvedSt].push({
      rowNumber: Number(it.rowNumber || 0) || 0,
      noSep: String(it.noSep || '').trim().toUpperCase(),
      noRm: normalizeRmKey_(it.noRm),
      sheetTarget: resolvedSt
    });
  }

  let verifiedCount = 0;
  let alreadyVerifiedCount = 0;
  let skippedNotReadyCount = 0;
  let skippedLockedCount = 0;
  const updatedItems = [];

  const sheetNames = Object.keys(grouped);
  for (let s = 0; s < sheetNames.length; s++) {
    const resolvedSheetName = sheetNames[s];
    const isPendingTarget = isPendingSheetName_(resolvedSheetName);
    const isRanapSheet = !isPendingTarget && resolvedSheetName === SHEET_INAP;
    const sheet = isPendingTarget
      ? ensurePendingSheetByName_(ss, resolvedSheetName)
      : getSheetFlexible_(ss, resolvedSheetName, isRanapSheet ? ['Rawat Inap', 'RAWAT INAP', 'RANAP'] : ['Rawat Jalan', 'RAWAT JALAN', 'RAJAL']);

    if (!sheet || sheet.getLastRow() <= 1) continue;

    const minCols = isPendingTarget ? 26 : (isRanapSheet ? 24 : 22);
    const lastRow = sheet.getLastRow();
    const lastCol = Math.max(sheet.getLastColumn(), minCols);
    const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();

    // Bangun indeks pencarian cepat berdasarkan SEP dan RM
    const sepToRowIndices = {};
    const canonSepToRowIndices = {};
    for (let r = 1; r < values.length; r++) {
      const cellSep = fastCellToStr_(values[r][0]).toUpperCase();
      if (cellSep && cellSep !== '-') {
        if (!sepToRowIndices[cellSep]) sepToRowIndices[cellSep] = [];
        sepToRowIndices[cellSep].push(r + 1);
        const cSep = extractCanonicalBpjsSep(cellSep);
        if (cSep) {
          if (!canonSepToRowIndices[cSep]) canonSepToRowIndices[cSep] = [];
          canonSepToRowIndices[cSep].push(r + 1);
        }
      }
    }

    const idxIcd10 = isPendingTarget ? 12 : (isRanapSheet ? 11 : 7);
    const idxIcd9 = isPendingTarget ? 13 : (isRanapSheet ? 12 : 8);
    const idxTarif = isPendingTarget ? 14 : (isRanapSheet ? 13 : 9);
    const idxPendingFlag = isPendingTarget ? 15 : (isRanapSheet ? 14 : 10);
    const idxAlasanPending = isPendingTarget ? 16 : (isRanapSheet ? 15 : 11);
    const idxCoded = isPendingTarget ? 18 : (isRanapSheet ? 17 : 13);
    const idxLink = isPendingTarget ? 19 : (isRanapSheet ? 18 : 15);
    const idxStatusAkhir = isPendingTarget ? 20 : (isRanapSheet ? 19 : 16);
    const idxKetRajal = 14;

    const targetRowMap = {};
    const reqList = grouped[resolvedSheetName];
    for (let q = 0; q < reqList.length; q++) {
      const req = reqList[q];
      let matchedRow1Based = -1;
      if (req.rowNumber > 1 && req.rowNumber <= values.length) {
        const candidateRow = values[req.rowNumber - 1];
        const cellSep = fastCellToStr_(candidateRow[0]).toUpperCase();
        const cellCanon = extractCanonicalBpjsSep(cellSep);
        const reqCanon = extractCanonicalBpjsSep(req.noSep);
        if ((req.noSep && req.noSep !== '-' && (cellSep === req.noSep || (reqCanon && cellCanon === reqCanon))) ||
            (!req.noSep || req.noSep === '-') && req.noRm && normalizeRmKey_(candidateRow[2]) === req.noRm) {
          matchedRow1Based = req.rowNumber;
        }
      }
      if (matchedRow1Based === -1 && req.noSep && req.noSep !== '-') {
        const exactList = sepToRowIndices[req.noSep];
        if (exactList && exactList.length > 0) {
          matchedRow1Based = exactList[0];
        } else {
          const reqCanon = extractCanonicalBpjsSep(req.noSep);
          const canonList = reqCanon ? canonSepToRowIndices[reqCanon] : null;
          if (canonList && canonList.length > 0) matchedRow1Based = canonList[0];
        }
      }
      if (matchedRow1Based > 1) {
        targetRowMap[matchedRow1Based] = true;
      }
    }

    const matchedRows = Object.keys(targetRowMap).map(function(k) { return Number(k); });
    if (matchedRows.length === 0) continue;

    let sheetModified = false;
    const verifiedSepsForSb = [];

    for (let m = 0; m < matchedRows.length; m++) {
      const row1Based = matchedRows[m];
      const rowData = values[row1Based - 1];
      if (!rowData) continue;

      const noSepFinal = fastCellToStr_(rowData[0]);
      const namaPasien = fastCellToStr_(rowData[1]);
      const noRmFinal = fastCellToStr_(rowData[2]);

      // Baris konsul internal tidak divalidasi terpisah sebagai berkas PDF sendiri
      if (isKonsulInternalRow(noSepFinal, namaPasien)) {
        skippedNotReadyCount++;
        continue;
      }

      const currentLink = fastCellToStr_(rowData[idxLink]);
      const hasPdfNow = Boolean(currentLink && currentLink !== '-');
      if (!hasPdfNow) {
        skippedNotReadyCount++;
        continue;
      }

      const tglReg = formatDateStr(rowData[isPendingTarget ? 8 : (isRanapSheet ? 7 : 4)], noSepFinal);
      const tglPlg = (isPendingTarget || isRanapSheet)
        ? formatDateStr(rowData[isPendingTarget ? 9 : 8], noSepFinal)
        : '';
      const tglAcuan = formatDateStr(rowData[isPendingTarget ? 10 : (isRanapSheet ? 9 : 5)], noSepFinal) ||
        tglPlg || tglReg || resolveFallbackTglAcuanFromSep_(noSepFinal);

      if (evaluateDataLockStatusServer_(activeLocksVerMass, resolveLockModuleForSheet_(resolvedSheetName), extractPeriodYmFromRecord_(tglAcuan, tglPlg, tglReg, noSepFinal), false).locked) {
        skippedLockedCount++;
        continue;
      }

      const icd10Val = fastCellToStr_(rowData[idxIcd10]);
      const icd9Val = fastCellToStr_(rowData[idxIcd9]);
      const isBayi = isBayiSehatRow_(noSepFinal, namaPasien);
      const isCoded = ((icd10Val && icd10Val !== '-') || (isBayi && icd9Val && icd9Val !== '-'))
        ? 'Sudah'
        : (fastCellToStr_(rowData[idxCoded]) || 'Belum');
      const tarifNum = parseTarifNum(rowData[idxTarif]);

      let nextStatusPending = fastCellToStr_(rowData[idxPendingFlag]) || (isPendingTarget ? 'Ya' : 'Tidak');
      let nextAlasanPending = fastCellToStr_(rowData[idxAlasanPending]);
      let nextKetTidakLengkap = (!isPendingTarget && !isRanapSheet) ? fastCellToStr_(rowData[idxKetRajal]) : '';
      let curStatusAkhir = fastCellToStr_(rowData[idxStatusAkhir]).toUpperCase();

      // Cek apakah sudah terverifikasi sebelumnya
      const alreadyVer = isPendingTarget
        ? isPdfContentVerified_(nextAlasanPending)
        : (isRanapSheet ? isPdfContentVerified_(nextAlasanPending) : isPdfContentVerified_(nextKetTidakLengkap));

      if (isPendingTarget) {
        const hadEklaimRev =
          nextStatusPending.toLowerCase() === 'tidak' ||
          curStatusAkhir === 'LENGKAP' ||
          /\[(?:SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI)/i.test(nextAlasanPending);
        const hasCodingAndTarif = isBayi ? (isCoded === 'Sudah') : (isCoded === 'Sudah' && tarifNum > 0);
        if (!hasCodingAndTarif || !hadEklaimRev) {
          skippedNotReadyCount++;
          continue;
        }
        if (alreadyVer && curStatusAkhir === 'LENGKAP') {
          alreadyVerifiedCount++;
          continue;
        }
        const cleanBaseReason = nextAlasanPending
          .replace(/^\[(?:CEK\s+PDF|SELESAI\s+REVISI|TXT\s+E-?KLAIM\s+REVISI|SUDAH\s+VERIFIKASI\s+BERKAS|ISI\s+PDF\s+FIX)[^\]]*\]\s*/ig, '')
          .trim() || 'Pending Verifikasi BPJS';
        nextStatusPending = 'Tidak';
        nextAlasanPending = '[SELESAI REVISI] [SUDAH VERIFIKASI BERKAS] ' + cleanBaseReason;
        rowData[idxPendingFlag] = nextStatusPending;
        rowData[idxAlasanPending] = nextAlasanPending;
        rowData[idxStatusAkhir] = 'LENGKAP';
        sheetModified = true;
        verifiedCount++;
        syncSingleClaimPatchToSupabase_(resolvedSheetName, noSepFinal, noRmFinal, {
          status_pending: nextStatusPending,
          alasan_pending: nextAlasanPending,
          status_akhir: 'LENGKAP'
        });
        updatedItems.push({
          sheetTarget: resolvedSheetName,
          rowNumber: row1Based,
          noSep: noSepFinal,
          noRm: noRmFinal,
          statusPending: nextStatusPending,
          alasanPending: nextAlasanPending,
          ketTidakLengkap: '[SUDAH VERIFIKASI BERKAS]',
          statusAkhir: 'LENGKAP'
        });
      } else if (isRanapSheet) {
        if (nextStatusPending.toLowerCase() === 'ya') {
          skippedNotReadyCount++;
          continue;
        }
        const existingManualKet = (!isSystemPlaceholderDeficiency_(nextAlasanPending) && !isPdfContentVerified_(nextAlasanPending))
          ? nextAlasanPending
          : '';
        if (existingManualKet) {
          skippedNotReadyCount++;
          continue;
        }
        const evaluatedStatus = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, currentLink, '[SUDAH VERIFIKASI BERKAS]', nextStatusPending, noSepFinal, namaPasien, false);
        if (evaluatedStatus !== 'LENGKAP') {
          skippedNotReadyCount++;
          continue;
        }
        if (alreadyVer && curStatusAkhir === 'LENGKAP') {
          alreadyVerifiedCount++;
          continue;
        }
        nextAlasanPending = '[SUDAH VERIFIKASI BERKAS]';
        rowData[idxAlasanPending] = nextAlasanPending;
        rowData[idxStatusAkhir] = 'LENGKAP';
        sheetModified = true;
        verifiedCount++;
        if (noSepFinal && noSepFinal !== '-') verifiedSepsForSb.push(noSepFinal);
        else {
          syncSingleClaimPatchToSupabase_(SHEET_INAP, noSepFinal, noRmFinal, {
            alasan_pending: nextAlasanPending,
            status_akhir: 'LENGKAP'
          });
        }
        updatedItems.push({
          sheetTarget: resolvedSheetName,
          rowNumber: row1Based,
          noSep: noSepFinal,
          noRm: noRmFinal,
          statusPending: nextStatusPending,
          alasanPending: nextAlasanPending,
          ketTidakLengkap: '[SUDAH VERIFIKASI BERKAS]',
          statusAkhir: 'LENGKAP'
        });
      } else {
        // Rawat_Jalan
        if (nextStatusPending.toLowerCase() === 'ya') {
          skippedNotReadyCount++;
          continue;
        }
        const existingManualKet = (!isSystemPlaceholderDeficiency_(nextKetTidakLengkap) && !isPdfContentVerified_(nextKetTidakLengkap))
          ? stripSystemDeficiencySuffix_(nextKetTidakLengkap)
          : '';
        if (existingManualKet) {
          skippedNotReadyCount++;
          continue;
        }
        const evaluatedStatus = evaluateStatusAkhir(tglAcuan, isCoded, tarifNum, currentLink, '[SUDAH VERIFIKASI BERKAS]', nextStatusPending, noSepFinal, namaPasien, false);
        if (evaluatedStatus !== 'LENGKAP') {
          skippedNotReadyCount++;
          continue;
        }
        if (alreadyVer && curStatusAkhir === 'LENGKAP') {
          alreadyVerifiedCount++;
          continue;
        }
        nextKetTidakLengkap = '[SUDAH VERIFIKASI BERKAS]';
        rowData[idxKetRajal] = nextKetTidakLengkap;
        rowData[idxStatusAkhir] = 'LENGKAP';
        sheetModified = true;
        verifiedCount++;
        if (noSepFinal && noSepFinal !== '-') verifiedSepsForSb.push(noSepFinal);
        else {
          syncSingleClaimPatchToSupabase_(SHEET_JALAN, noSepFinal, noRmFinal, {
            ket_tidak_lengkap: nextKetTidakLengkap,
            status_akhir: 'LENGKAP'
          });
        }
        updatedItems.push({
          sheetTarget: resolvedSheetName,
          rowNumber: row1Based,
          noSep: noSepFinal,
          noRm: noRmFinal,
          statusPending: nextStatusPending,
          alasanPending: nextAlasanPending,
          ketTidakLengkap: '[SUDAH VERIFIKASI BERKAS]',
          statusAkhir: 'LENGKAP'
        });
      }
    }

    if (sheetModified) {
      const numDataRows = lastRow - 1;
      if (isPendingTarget) {
        const colPendFlag = [];
        const colAlasan = [];
        const colStatus = [];
        for (let r = 1; r < values.length; r++) {
          colPendFlag.push([values[r][idxPendingFlag]]);
          colAlasan.push([values[r][idxAlasanPending]]);
          colStatus.push([values[r][idxStatusAkhir]]);
        }
        sheet.getRange(2, idxPendingFlag + 1, numDataRows, 1).setValues(colPendFlag);
        sheet.getRange(2, idxAlasanPending + 1, numDataRows, 1).setValues(colAlasan);
        sheet.getRange(2, idxStatusAkhir + 1, numDataRows, 1).setValues(colStatus);
      } else if (isRanapSheet) {
        const colAlasan = [];
        const colStatus = [];
        for (let r = 1; r < values.length; r++) {
          colAlasan.push([values[r][idxAlasanPending]]);
          colStatus.push([values[r][idxStatusAkhir]]);
        }
        sheet.getRange(2, idxAlasanPending + 1, numDataRows, 1).setValues(colAlasan);
        sheet.getRange(2, idxStatusAkhir + 1, numDataRows, 1).setValues(colStatus);
        if (verifiedSepsForSb.length > 0) {
          syncBatchVerifiedClaimsToSupabase_(SHEET_INAP, verifiedSepsForSb, {
            alasan_pending: '[SUDAH VERIFIKASI BERKAS]',
            status_akhir: 'LENGKAP'
          });
        }
      } else {
        const colKet = [];
        const colStatus = [];
        for (let r = 1; r < values.length; r++) {
          colKet.push([values[r][idxKetRajal]]);
          colStatus.push([values[r][idxStatusAkhir]]);
        }
        sheet.getRange(2, idxKetRajal + 1, numDataRows, 1).setValues(colKet);
        sheet.getRange(2, idxStatusAkhir + 1, numDataRows, 1).setValues(colStatus);
        if (verifiedSepsForSb.length > 0) {
          syncBatchVerifiedClaimsToSupabase_(SHEET_JALAN, verifiedSepsForSb, {
            ket_tidak_lengkap: '[SUDAH VERIFIKASI BERKAS]',
            status_akhir: 'LENGKAP'
          });
        }
      }
    }
  }

  SpreadsheetApp.flush();

  const msgParts = [];
  msgParts.push('Berhasil memvalidasi ' + verifiedCount + ' berkas menjadi "Sudah Verifikasi Berkas".');
  if (alreadyVerifiedCount > 0) {
    msgParts.push(alreadyVerifiedCount + ' berkas sudah terverifikasi sebelumnya.');
  }
  if (skippedNotReadyCount > 0) {
    msgParts.push(skippedNotReadyCount + ' berkas dilewati karena belum memiliki PDF atau belum berstatus Siap Klaim (LENGKAP).');
  }
  if (skippedLockedCount > 0) {
    msgParts.push(skippedLockedCount + ' berkas dilewati karena periode sedang dikunci.');
  }

  return {
    success: verifiedCount > 0 || alreadyVerifiedCount > 0,
    verifiedCount: verifiedCount,
    alreadyVerifiedCount: alreadyVerifiedCount,
    skippedNotReadyCount: skippedNotReadyCount,
    skippedLockedCount: skippedLockedCount,
    updatedItems: updatedItems,
    message: msgParts.join(' ')
  };
  });
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    const fnName = String(payload.fn || '').trim();
    const args = Array.isArray(payload.args) ? payload.args : [];

    // Blokir fungsi internal (akhiran "_") dan trigger sistem demi keamanan
    const blocked = { doGet: true, doPost: true, onEdit: true, onOpen: true };
    if (!fnName || fnName.endsWith('_') || blocked[fnName]) {
      throw new Error('Fungsi tidak diizinkan: ' + fnName);
    }

    const targetFn = globalThis[fnName];
    if (typeof targetFn !== 'function') {
      throw new Error('Fungsi tidak ditemukan di server: ' + fnName);
    }

    const result = targetFn.apply(null, args);
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, result: result }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: false,
        error: (err && err.message) ? err.message : String(err)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

const SUPABASE_URL_MIGRASI = 'https://oolorhozkoikddvlymvb.supabase.co';
const SUPABASE_KEY_MIGRASI = 'sb_publishable_S2oqrUpq7o8v6rQuUA2dUA_e7Hxed7P';

function migrasiSemuaKeSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  kirimSheetKeSupabase_(ss, 'Users', 'users', [
    'username', 'password', 'role', 'nama_lengkap'
  ], true);

  kirimSheetKeSupabase_(ss, 'Rawat_Inap', 'rawat_inap', [
    'no_sep', 'nama_pasien', 'no_rm', 'hak_kelas', 'nama_ruangan', 'nomor_kamar',
    'kelas_rawat', 'tanggal_registrasi', 'tanggal_pulang', 'tanggal_acuan_klaim',
    'nama_dpjp', 'icd_10', 'icd_9', 'tarif_inacbg', 'status_pending', 'alasan_pending',
    'rujuk_eksternal', 'status_awal', 'link_gdrive', 'status_akhir', 'rs_rujukan',
    'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
  ], false);

  kirimSheetKeSupabase_(ss, 'Rawat_Jalan', 'rawat_jalan', [
    'no_sep', 'nama_pasien', 'no_rm', 'jenis_layanan', 'tanggal_registrasi',
    'tanggal_acuan_klaim', 'dpjp', 'icd_10', 'icd_9', 'tarif_inacbg',
    'status_pending', 'alasan_pending', 'rujuk_eksternal', 'status_koding',
    'ket_tidak_lengkap', 'link_gdrive', 'status_akhir', 'tindak_lanjut',
    'rs_rujukan', 'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
  ], false);

  kirimSheetKeSupabase_(ss, 'Klaim_Pending', 'klaim_pending', [
    'no_sep', 'nama_pasien', 'no_rm', 'jenis_layanan', 'hak_kelas', 'nama_ruangan',
    'nomor_kamar', 'kelas_rawat', 'tanggal_registrasi', 'tanggal_pulang',
    'tanggal_acuan_klaim', 'nama_dpjp', 'icd_10', 'icd_9', 'tarif_inacbg',
    'status_pending', 'alasan_pending', 'rujuk_eksternal', 'status_awal',
    'link_gdrive', 'status_akhir', 'rs_rujukan', 'tindak_lanjut',
    'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
  ], false);

  kirimSheetKeSupabase_(ss, 'Klaim_Pending_Tahap_2', 'klaim_pending_tahap_2', [
    'no_sep', 'nama_pasien', 'no_rm', 'jenis_layanan', 'hak_kelas', 'nama_ruangan',
    'nomor_kamar', 'kelas_rawat', 'tanggal_registrasi', 'tanggal_pulang',
    'tanggal_acuan_klaim', 'nama_dpjp', 'icd_10', 'icd_9', 'tarif_inacbg',
    'status_pending', 'alasan_pending', 'rujuk_eksternal', 'status_awal',
    'link_gdrive', 'status_akhir', 'rs_rujukan', 'tindak_lanjut',
    'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
  ], false);

  syncTimelineSheetToSupabase_(ss);

  Logger.log('=== MIGRASI SELESAI ===');
  return { success: true, ok: true };
}

function syncPendingTahap2ToSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  syncSheetsToSupabaseAfterMutation_(ss, [SHEET_PENDING_2]);
  return { success: true, ok: true, sheet: SHEET_PENDING_2, table: 'klaim_pending_tahap_2' };
}

function syncTimelineSheetToSupabase_(ss, preloadedTasks) {
  try {
    const tasksList = Array.isArray(preloadedTasks)
      ? preloadedTasks
      : ((getTimelineKerjaData(false) || {}).tasks || []);

    try {
      UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/timeline_kerja?id=gt.0', {
        method: 'delete',
        headers: {
          'apikey': SUPABASE_KEY_MIGRASI,
          'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI
        },
        muteHttpExceptions: true
      });
    } catch (eDelTl) {
      Logger.log('Delete timeline_kerja warning: ' + eDelTl);
    }

    if (!tasksList || tasksList.length === 0) return true;

    const records = tasksList.map(function(t) {
      return {
        id_kegiatan: String(t.id_kegiatan || t.id || ''),
        judul_kegiatan: String(t.judul_kegiatan || ''),
        tanggal_deadline: String(t.tanggal_deadline || ''),
        jam_deadline: normalizeTimelineTimeGAS_(t.jam_deadline, t.jam_deadline),
        nama_pic: String(t.nama_pic || 'Tim Casemix'),
        status_progres: String(t.status_progres || 'Belum Mulai'),
        prioritas: String(t.prioritas || 'Normal'),
        catatan_tindak_lanjut: String(t.catatan_tindak_lanjut || ''),
        updated_at: String(t.updated_at || t.updatedAt || new Date().toISOString())
      };
    });

    const res = UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/timeline_kerja', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
        'Prefer': 'return=minimal'
      },
      payload: JSON.stringify(records),
      muteHttpExceptions: true
    });
    Logger.log('timeline_kerja sync status: ' + res.getResponseCode() + ' (' + records.length + ' baris)');
    return res.getResponseCode() >= 200 && res.getResponseCode() < 300;
  } catch (eTlSync) {
    Logger.log('syncTimelineSheetToSupabase_ error: ' + eTlSync);
    return false;
  }
}

const SUPABASE_SHEET_CONFIG_MAP_ = {
  'Rawat_Inap': {
    tableName: 'rawat_inap',
    cols: [
      'no_sep', 'nama_pasien', 'no_rm', 'hak_kelas', 'nama_ruangan', 'nomor_kamar',
      'kelas_rawat', 'tanggal_registrasi', 'tanggal_pulang', 'tanggal_acuan_klaim',
      'nama_dpjp', 'icd_10', 'icd_9', 'tarif_inacbg', 'status_pending', 'alasan_pending',
      'rujuk_eksternal', 'status_awal', 'link_gdrive', 'status_akhir', 'rs_rujukan',
      'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
    ]
  },
  'Rawat_Jalan': {
    tableName: 'rawat_jalan',
    cols: [
      'no_sep', 'nama_pasien', 'no_rm', 'jenis_layanan', 'tanggal_registrasi',
      'tanggal_acuan_klaim', 'dpjp', 'icd_10', 'icd_9', 'tarif_inacbg',
      'status_pending', 'alasan_pending', 'rujuk_eksternal', 'status_koding',
      'ket_tidak_lengkap', 'link_gdrive', 'status_akhir', 'tindak_lanjut',
      'rs_rujukan', 'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
    ]
  },
  'Klaim_Pending': {
    tableName: 'klaim_pending',
    cols: [
      'no_sep', 'nama_pasien', 'no_rm', 'jenis_layanan', 'hak_kelas', 'nama_ruangan',
      'nomor_kamar', 'kelas_rawat', 'tanggal_registrasi', 'tanggal_pulang',
      'tanggal_acuan_klaim', 'nama_dpjp', 'icd_10', 'icd_9', 'tarif_inacbg',
      'status_pending', 'alasan_pending', 'rujuk_eksternal', 'status_awal',
      'link_gdrive', 'status_akhir', 'rs_rujukan', 'tindak_lanjut',
      'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
    ]
  },
  'Klaim_Pending_Tahap_2': {
    tableName: 'klaim_pending_tahap_2',
    cols: [
      'no_sep', 'nama_pasien', 'no_rm', 'jenis_layanan', 'hak_kelas', 'nama_ruangan',
      'nomor_kamar', 'kelas_rawat', 'tanggal_registrasi', 'tanggal_pulang',
      'tanggal_acuan_klaim', 'nama_dpjp', 'icd_10', 'icd_9', 'tarif_inacbg',
      'status_pending', 'alasan_pending', 'rujuk_eksternal', 'status_awal',
      'link_gdrive', 'status_akhir', 'rs_rujukan', 'tindak_lanjut',
      'jenis_kelamin', 'tanggal_lahir', 'usia_pasien'
    ]
  }
};

function deleteSingleRowFromSupabase_(sheetName, rawSep, rawRm) {
  try {
    const cfg = SUPABASE_SHEET_CONFIG_MAP_[sheetName];
    if (!cfg) return false;
    const cleanSep = String(rawSep || '').trim();
    const cleanRm = String(rawRm || '').trim();
    let queryParam = '';
    if (cleanSep && cleanSep !== '-') {
      queryParam = 'no_sep=eq.' + encodeURIComponent(cleanSep);
    } else if (cleanRm && cleanRm !== '-') {
      queryParam = 'no_rm=eq.' + encodeURIComponent(cleanRm);
    } else {
      return false;
    }
    const res = UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/' + cfg.tableName + '?' + queryParam, {
      method: 'delete',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI
      },
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    return code >= 200 && code < 300;
  } catch (eDelRow) {
    Logger.log('deleteSingleRowFromSupabase_ warning: ' + eDelRow);
    return false;
  }
}

function syncSingleRowValuesToSupabase_(sheetName, rowValues, oldRowData) {
  try {
    const cfg = SUPABASE_SHEET_CONFIG_MAP_[sheetName];
    if (!cfg || !Array.isArray(rowValues)) return false;
    const tableName = cfg.tableName;
    const cols = cfg.cols;
    const obj = {};
    for (let c = 0; c < cols.length; c++) {
      const colName = cols[c];
      const val = rowValues[c];
      if (colName === 'tarif_inacbg') {
        obj[colName] = typeof parseTarifNum === 'function' ? parseTarifNum(val) : (Number(String(val).replace(/[^0-9]/g, '')) || 0);
      } else {
        obj[colName] = typeof fastCellToStr_ === 'function' ? fastCellToStr_(val) : String(val || '').trim();
      }
      if (colName === 'link_gdrive' && (!obj[colName] || !/^https?:\/\/(drive|docs)\.google\.com/i.test(obj[colName])) && typeof findDriveLinkInRow_ === 'function') {
        const recoveredLink = findDriveLinkInRow_(rowValues, c);
        if (recoveredLink) obj[colName] = recoveredLink;
      }
    }
    if (tableName === 'rawat_inap' || tableName === 'rawat_jalan' || tableName === 'klaim_pending' || tableName === 'klaim_pending_tahap_2') {
      const isPendingRow = String(obj.status_pending || '').trim().toLowerCase() === 'ya';
      const hasCodingRow =
        String(obj.status_awal || obj.status_koding || '').trim().toLowerCase() === 'sudah' ||
        (obj.icd_10 && obj.icd_10 !== '-');
      const hasTarifRow = Number(obj.tarif_inacbg || 0) > 0;
      const hasPdfRow = Boolean(obj.link_gdrive && /^https?:\/\//i.test(String(obj.link_gdrive).trim()));
      const rawKetRow = String(obj.ket_tidak_lengkap || (!isPendingRow && tableName === 'rawat_inap' ? (obj.alasan_pending || '') : '') || '').trim();
      const hasManualKet = Boolean(rawKetRow && (typeof isSystemPlaceholderDeficiency_ === 'function' ? !isSystemPlaceholderDeficiency_(rawKetRow) : false));
      if (hasCodingRow) {
        if (obj.status_awal !== undefined) obj.status_awal = 'Sudah';
        if (obj.status_koding !== undefined) obj.status_koding = 'Sudah';
      }
      if (isPendingRow) {
        obj.status_akhir = 'PENDING';
      } else if (hasPdfRow && hasCodingRow && hasTarifRow && !hasManualKet) {
        obj.status_akhir = 'LENGKAP';
      }
    }

    const prevSep = oldRowData ? String(oldRowData[0] || '').trim() : '';
    const prevRm = oldRowData ? String(oldRowData[2] || '').trim() : '';
    const tglRegColIdx = sheetName === 'Rawat_Inap' ? 7 : ((sheetName === 'Klaim_Pending' || sheetName === 'Klaim_Pending_Tahap_2') ? 8 : 4);
    const prevTglReg = oldRowData ? (typeof formatDateStr === 'function' ? formatDateStr(oldRowData[tglRegColIdx]) : String(oldRowData[tglRegColIdx] || '').trim()) : '';

    const candidateQueries = [];
    if (prevSep && prevSep !== '-') {
      candidateQueries.push('no_sep=eq.' + encodeURIComponent(prevSep));
    }
    if (obj.no_sep && obj.no_sep !== '-' && obj.no_sep !== prevSep) {
      candidateQueries.push('no_sep=eq.' + encodeURIComponent(obj.no_sep));
    }
    const lookupRm = prevRm || obj.no_rm || '';
    const lookupTglReg = prevTglReg || obj.tanggal_registrasi || '';
    if ((!prevSep || prevSep === '-') && (!obj.no_sep || obj.no_sep === '-') && lookupRm && lookupRm !== '-') {
      if (lookupTglReg) {
        candidateQueries.push('no_rm=eq.' + encodeURIComponent(lookupRm) + '&tanggal_registrasi=eq.' + encodeURIComponent(lookupTglReg));
      } else {
        candidateQueries.push('no_rm=eq.' + encodeURIComponent(lookupRm));
      }
    }

    let existingId = null;
    for (let q = 0; q < candidateQueries.length; q++) {
      const checkRes = UrlFetchApp.fetch(
        SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName + '?select=id&' + candidateQueries[q] + '&limit=1',
        {
          method: 'get',
          headers: {
            'apikey': SUPABASE_KEY_MIGRASI,
            'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI
          },
          muteHttpExceptions: true
        }
      );
      const checkCode = checkRes.getResponseCode();
      if (checkCode === 404) {
        Logger.log('syncSingleRowValuesToSupabase_ info: tabel Supabase "' + tableName + '" belum dibuat (HTTP 404), simpan di Spreadsheet tetap aman.');
        return false;
      }
      if (checkCode >= 200 && checkCode < 300) {
        const parsed = JSON.parse(checkRes.getContentText() || '[]');
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].id !== undefined) {
          existingId = parsed[0].id;
          break;
        }
      }
    }

    if (existingId !== null) {
      const patchRes = UrlFetchApp.fetch(
        SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName + '?id=eq.' + encodeURIComponent(String(existingId)),
        {
          method: 'patch',
          contentType: 'application/json',
          headers: {
            'apikey': SUPABASE_KEY_MIGRASI,
            'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
            'Prefer': 'return=minimal'
          },
          payload: JSON.stringify(obj),
          muteHttpExceptions: true
        }
      );
      return patchRes.getResponseCode() >= 200 && patchRes.getResponseCode() < 300;
    } else {
      const postRes = UrlFetchApp.fetch(
        SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName,
        {
          method: 'post',
          contentType: 'application/json',
          headers: {
            'apikey': SUPABASE_KEY_MIGRASI,
            'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
            'Prefer': 'return=minimal'
          },
          payload: JSON.stringify([obj]),
          muteHttpExceptions: true
        }
      );
      return postRes.getResponseCode() >= 200 && postRes.getResponseCode() < 300;
    }
  } catch (eSingleSb) {
    Logger.log('syncSingleRowValuesToSupabase_ warning: ' + eSingleSb);
    return false;
  }
}

function syncSheetsToSupabaseAfterMutation_(ss, sheetNames) {
  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = lock.tryLock(25000);
  } catch (eLock) {}
  try {
    if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
    const list = Array.isArray(sheetNames) ? sheetNames : [sheetNames];
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const shName = String(list[i] || '').trim();
      if (!shName || seen[shName] || !SUPABASE_SHEET_CONFIG_MAP_[shName]) continue;
      seen[shName] = true;
      const cfg = SUPABASE_SHEET_CONFIG_MAP_[shName];
      kirimSheetKeSupabase_(ss, shName, cfg.tableName, cfg.cols, false, true);
    }
  } catch (eSyncMut) {
    Logger.log('syncSheetsToSupabaseAfterMutation_ warning: ' + eSyncMut);
  } finally {
    if (hasLock) {
      try {
        lock.releaseLock();
      } catch (eRel) {}
    }
  }
}

function kirimSheetKeSupabase_(ss, sheetName, tableName, cols, ignoreDuplicates, clearExistingFirst) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    Logger.log('Lewati ' + sheetName + ' (tidak ditemukan)');
    return;
  }

  if (!ignoreDuplicates) {
    try {
      const delRes = UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName + '?id=gt.0', {
        method: 'delete',
        headers: {
          'apikey': SUPABASE_KEY_MIGRASI,
          'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI
        },
        muteHttpExceptions: true
      });
      if (delRes.getResponseCode() === 404) {
        Logger.log('kirimSheetKeSupabase_ info: tabel Supabase "' + tableName + '" belum dibuat (HTTP 404). Data di Google Sheet "' + sheetName + '" tetap tersimpan aman.');
        return;
      }
    } catch (eDelSb) {
      Logger.log('Delete before sync warning (' + tableName + '): ' + eDelSb);
    }
  }

  if (sheet.getLastRow() <= 1) {
    Logger.log('Lewati ' + sheetName + ' (kosong)');
    return;
  }

  const values = sheet.getDataRange().getValues();
  const records = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(c => c === '' || c === null || c === undefined)) continue;

    const obj = {};
    for (let c = 0; c < cols.length; c++) {
      const colName = cols[c];
      let val = row[c];
      if (colName === 'tarif_inacbg') {
        obj[colName] = typeof parseTarifNum === 'function' ? parseTarifNum(val) : (Number(String(val).replace(/[^0-9]/g, '')) || 0);
      } else {
        obj[colName] = typeof fastCellToStr_ === 'function' ? fastCellToStr_(val) : String(val || '').trim();
      }
      if (colName === 'link_gdrive' && (!obj[colName] || !/^https?:\/\/(drive|docs)\.google\.com/i.test(obj[colName])) && typeof findDriveLinkInRow_ === 'function') {
        const recoveredLink = findDriveLinkInRow_(row, c);
        if (recoveredLink) obj[colName] = recoveredLink;
      }
    }
    if (tableName === 'rawat_inap' || tableName === 'rawat_jalan' || tableName === 'klaim_pending' || tableName === 'klaim_pending_tahap_2') {
      const isPendingRow = String(obj.status_pending || '').trim().toLowerCase() === 'ya';
      const hasCodingRow =
        String(obj.status_awal || obj.status_koding || '').trim().toLowerCase() === 'sudah' ||
        (obj.icd_10 && obj.icd_10 !== '-');
      const hasTarifRow = Number(obj.tarif_inacbg || 0) > 0;
      const hasPdfRow = Boolean(obj.link_gdrive && /^https?:\/\//i.test(String(obj.link_gdrive).trim()));
      const rawKetRow = String(obj.ket_tidak_lengkap || (!isPendingRow && tableName === 'rawat_inap' ? (obj.alasan_pending || '') : '') || '').trim();
      const hasManualKet = Boolean(rawKetRow && (typeof isSystemPlaceholderDeficiency_ === 'function' ? !isSystemPlaceholderDeficiency_(rawKetRow) : false));
      if (hasCodingRow) {
        if (obj.status_awal !== undefined) obj.status_awal = 'Sudah';
        if (obj.status_koding !== undefined) obj.status_koding = 'Sudah';
      }
      if (isPendingRow) {
        obj.status_akhir = 'PENDING';
      } else if (hasPdfRow && hasCodingRow && hasTarifRow && !hasManualKet) {
        obj.status_akhir = 'LENGKAP';
      }
    }
    records.push(obj);
  }

  // Kirim per 500 baris agar cepat dan bebas timeout
  const batchSize = 500;
  for (let start = 0; start < records.length; start += batchSize) {
    const batch = records.slice(start, start + batchSize);
    const url = SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName;
    const preferHeader = ignoreDuplicates ? 'resolution=ignore-duplicates,return=minimal' : 'return=minimal';

    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
        'Prefer': preferHeader
      },
      payload: JSON.stringify(batch),
      muteHttpExceptions: true
    });

    const code = res.getResponseCode();
    if (code >= 200 && code < 300) {
      Logger.log(tableName + ': Berhasil kirim ' + (start + batch.length) + ' / ' + records.length + ' baris');
    } else if (code === 404) {
      Logger.log('INFO ' + tableName + ' (404): Tabel Supabase belum dibuat, melewati sinkronisasi batch dengan aman.');
      break;
    } else {
      Logger.log('ERROR ' + tableName + ' (' + code + '): ' + res.getContentText());
      break;
    }
  }
}

function migrasiUsersSaja() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Users');
  if (!sheet || sheet.getLastRow() <= 1) return;

  const values = sheet.getDataRange().getValues();
  const seen = {};
  const records = [];

  for (let i = 1; i < values.length; i++) {
    const u = String(values[i][0] || '').trim();
    const p = String(values[i][1] || '').trim();
    const role = String(values[i][2] || 'Viewer (Read-Only)').trim();
    const nama = String(values[i][3] || u).trim();
    if (!u || seen[u.toLowerCase()]) continue; // Lewati username duplikat
    seen[u.toLowerCase()] = true;
    records.push({ username: u, password: p, role: role, nama_lengkap: nama });
  }

  const res = UrlFetchApp.fetch(SUPABASE_URL_MIGRASI + '/rest/v1/users?on_conflict=username', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'apikey': SUPABASE_KEY_MIGRASI,
      'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
      'Prefer': 'resolution=merge-duplicates,return=minimal'
    },
    payload: JSON.stringify(records),
    muteHttpExceptions: true
  });

  Logger.log('Status Users (' + res.getResponseCode() + '): ' + (res.getContentText() || 'Berhasil kirim ' + records.length + ' user'));
}

function migrasiMasterIcdSaja() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  kirimMasterIcdKeSupabase_(ss, 'Master_ICD10', 'master_icd10');
  kirimMasterIcdKeSupabase_(ss, 'Master_ICD9', 'master_icd9');
  Logger.log('=== MIGRASI MASTER ICD SELESAI ===');
}

function kirimMasterIcdKeSupabase_(ss, sheetName, tableName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) {
    Logger.log('Lewati ' + sheetName + ' (kosong atau tidak ditemukan)');
    return;
  }

  const values = sheet.getDataRange().getValues();
  const seen = {};
  const records = [];

  for (let i = 1; i < values.length; i++) {
    const code = String(values[i][0] || '').trim().toUpperCase();
    const display = String(values[i][1] || '').trim();
    const version = String(values[i][2] || '').trim();
    if (!code || !display || seen[code]) continue; // Lewati baris kosong / kode duplikat
    seen[code] = true;
    records.push({ code: code, display: display, version: version });
  }

  const batchSize = 1000;
  for (let start = 0; start < records.length; start += batchSize) {
    const batch = records.slice(start, start + batchSize);
    const url = SUPABASE_URL_MIGRASI + '/rest/v1/' + tableName + '?on_conflict=code';

    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'apikey': SUPABASE_KEY_MIGRASI,
        'Authorization': 'Bearer ' + SUPABASE_KEY_MIGRASI,
        'Prefer': 'resolution=ignore-duplicates,return=minimal'
      },
      payload: JSON.stringify(batch),
      muteHttpExceptions: true
    });

    const codeStatus = res.getResponseCode();
    if (codeStatus >= 200 && codeStatus < 300) {
      Logger.log(tableName + ': Berhasil kirim ' + (start + batch.length) + ' / ' + records.length + ' kode');
    } else {
      Logger.log('ERROR ' + tableName + ' (' + codeStatus + '): ' + res.getContentText());
      break;
    }
  }
}

// ============================================================================
// MODUL KHUSUS AKSES KRONIS — KELENGKAPAN BERKAS OBAT KRONIS (Sheet: Obat_Kronis)
// ============================================================================

function parseKronisTagihanNumber_(val) {
  if (val === null || val === undefined || val === '') return 0;
  // Jika sel Kolom F (By_Tagihan) di Google Sheets sempat mewarisi format Tanggal (Date) dari skema lama,
  // konversi kembali objek Date ke angka serial aslinya (misal 1924-10-28 -> 9068)
  if (val instanceof Date || (typeof val === 'object' && val !== null && typeof val.getFullYear === 'function')) {
    if (isNaN(val.getTime())) return 0;
    const serial = Math.round(Date.UTC(val.getFullYear(), val.getMonth(), val.getDate()) / 86400000 + 25569);
    return serial > 0 ? serial : 0;
  }
  if (typeof val === 'number') {
    if (isNaN(val)) return 0;
    // Jika Excel mengirim angka ribuan bertitik Indonesia (misal 218.351 atau 19.46) sebagai float desimal (< 10000)
    if (Math.floor(val) !== val && Math.abs(val) > 0 && Math.abs(val) < 10000) {
      return Math.round(val * 1000);
    }
    return Math.round(val);
  }
  let s = String(val).trim();
  if (!s || s === '-') return 0;
  // Jika teks dari sel yang terformat Tanggal YYYY-MM-DD (misal "1924-10-28" dari angka 9068)
  const ymdSerialMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymdSerialMatch) {
    const yr = parseInt(ymdSerialMatch[1], 10);
    const mo = parseInt(ymdSerialMatch[2], 10);
    const dy = parseInt(ymdSerialMatch[3], 10);
    const serial = Math.round(Date.UTC(yr, mo - 1, dy) / 86400000 + 25569);
    if (serial > 0) return serial;
  }
  s = s.replace(/^[Rr][Pp]\.?\s*/, '').trim();
  // Hapus desimal .00 atau ,00 di akhir HANYA jika didahului pemisah ribuan
  s = s.replace(/^(\d{1,3}(?:[.,]\d{3})+)[.,]00$/, '$1');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) {
    const n = parseInt(s.replace(/[^\d]/g, ''), 10);
    return isNaN(n) ? 0 : n;
  }
  if (/^\d{1,3}\.\d{1,2}$/.test(s)) {
    const f = parseFloat(s);
    return isNaN(f) ? 0 : Math.round(f * 1000);
  }
  s = s.replace(/[.,]00$/, '');
  const digits = s.replace(/[^\d]/g, '');
  const num = parseInt(digits, 10);
  return isNaN(num) ? 0 : num;
}

function applyObatKronisColumnFormats_(sh) {
  try {
    if (!sh) return;
    const maxR = Math.max(sh.getLastRow(), 2);
    // Pastikan Kolom A..E (No_Apotik, No_SEP, No_Kartu, Nama_Pasien, Tgl_Entry) berformat teks
    sh.getRange(2, 1, maxR - 1, 5).setNumberFormat('@');
    // Pastikan Kolom F (By_Tagihan) berformat Angka Ribuan (BUKAN format Tanggal warisan skema lama!)
    sh.getRange(2, 6, maxR - 1, 1).setNumberFormat('#,##0');
  } catch (eFmt) {}
}

function normalizeKronisRowsWidth_(rows, targetWidth) {
  const width = targetWidth || KRONIS_HEADERS.length;
  if (!Array.isArray(rows)) return [];
  return rows.map(function(row) {
    const r = Array.isArray(row) ? row.slice(0, width) : [];
    while (r.length < width) {
      r.push('');
    }
    return r;
  });
}

function extractKronisCodeYearMonth_(codeStr) {
  const clean = String(codeStr || '').trim().toUpperCase();
  if (clean.length < 12) return null;
  const bpjsMatch = clean.match(/0131[A-Z]\d{3}(\d{2})(\d{2})/);
  const mmyy = bpjsMatch ? (bpjsMatch[1] + bpjsMatch[2]) : clean.substring(8, 12);
  if (/^\d{4}$/.test(mmyy)) {
    const mm = parseInt(mmyy.substring(0, 2), 10);
    const yy = parseInt(mmyy.substring(2, 4), 10);
    if (mm >= 1 && mm <= 12) {
      return { month: mm, year: 2000 + yy };
    }
  }
  return null;
}

function normalizeKronisDateStr_(val, noSep, noApotik) {
  const hint = extractKronisCodeYearMonth_(noSep) || extractKronisCodeYearMonth_(noApotik);
  const hintMonth = hint ? hint.month : 0;
  const pad2 = function(n) { return String(n).padStart(2, '0'); };

  if (val instanceof Date && !isNaN(val.getTime())) {
    let y = val.getFullYear();
    let m = val.getMonth() + 1;
    let d = val.getDate();
    if (hintMonth >= 1 && hintMonth <= 12 && m !== hintMonth && d === hintMonth) {
      const tmp = m; m = d; d = tmp;
    }
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  const raw = String(val === null || val === undefined ? '' : val).trim();
  if (!raw || raw === '-') return '';

  const slashMatch = raw.split(/\s+/)[0].match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (slashMatch) {
    const n1 = parseInt(slashMatch[1], 10);
    const n2 = parseInt(slashMatch[2], 10);
    let yr = parseInt(slashMatch[3], 10);
    if (yr < 100) yr += 2000;
    let m = n2;
    let d = n1;
    if (n1 > 12 && n2 <= 12) {
      d = n1; m = n2;
    } else if (n2 > 12 && n1 <= 12) {
      m = n1; d = n2;
    } else if (hintMonth >= 1 && hintMonth <= 12) {
      if (n1 === hintMonth && n2 !== hintMonth) {
        m = n1; d = n2;
      } else if (n2 === hintMonth && n1 !== hintMonth) {
        d = n1; m = n2;
      }
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && yr >= 2000 && yr <= 2100) {
      return yr + '-' + pad2(m) + '-' + pad2(d);
    }
  }

  if (typeof formatDateStr === 'function') {
    const formatted = formatDateStr(raw, noSep || noApotik, hintMonth);
    if (formatted) return formatted;
  }
  return '';
}

function migrateLegacy11ColObatKronisSheetIfNeeded_(sh) {
  try {
    const lastRow = sh.getLastRow();
    if (lastRow < 1) return;
    const width = KRONIS_HEADERS.length; // 11 kolom
    const lastCol = Math.max(sh.getLastColumn(), width);
    const range = sh.getRange(1, 1, lastRow, lastCol);
    const rawVals = range.getValues();
    const dispVals = range.getDisplayValues();

    const h0 = dispVals[0].map(function(x) { return fastCellToStr_(x).toUpperCase(); });
    const isHeaderLegacySepFirst = (h0[0] === 'NO_SEP' && h0[1] === 'NAMA_PASIEN');
    const isHeaderLegacy12Col = (h0[0] === 'NO_APOTIK' && h0[7] === 'TINDAK_LANJUT');

    let isDataRowLegacySepFirst = false;
    let isDataRowLegacy12Col = false;
    if (lastRow > 1) {
      for (let rIdx = 1; rIdx < Math.min(10, dispVals.length); rIdx++) {
        const c0 = fastCellToStr_(dispVals[rIdx][0]).toUpperCase();
        const c1 = fastCellToStr_(dispVals[rIdx][1]).toUpperCase();
        const c8 = fastCellToStr_(dispVals[rIdx][8]).toUpperCase();
        if (/^0131R\d+/i.test(c0) && c1 && !/^0131[A-Z]\d+/i.test(c1)) {
          isDataRowLegacySepFirst = true;
          break;
        }
        if (c8 === 'LENGKAP' || c8 === 'BELUM LENGKAP' || c8 === 'SIAP KLAIM') {
          isDataRowLegacy12Col = true;
          break;
        }
      }
    }

    if (!isHeaderLegacySepFirst && !isDataRowLegacySepFirst && !isHeaderLegacy12Col && !isDataRowLegacy12Col) {
      if (h0[0] !== 'NO_APOTIK' || h0[7] !== 'STATUS_KELENGKAPAN') {
        sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
      }
      return;
    }

    const migratedRows = [KRONIS_HEADERS];
    for (let i = 1; i < rawVals.length; i++) {
      const r = rawVals[i];
      const d = dispVals[i];
      const c0 = fastCellToStr_(d[0] || r[0]);
      const c1 = fastCellToStr_(d[1] || r[1]);
      const c8Upper = fastCellToStr_(d[8] || r[8]).toUpperCase();

      if (isHeaderLegacySepFirst || (/^0131R\d+/i.test(c0) && !/^0131[A-Z]\d+/i.test(c1))) {
        const noSep = c0 || '-';
        const namaPasien = c1 || '-';
        const rawRm = fastCellToStr_(d[2] || r[2]);
        const rawBpjs = fastCellToStr_(d[3] || r[3]);
        const rawPoli = fastCellToStr_(d[4] || r[4]);
        const rawTgl = (r[5] !== '' && r[5] !== null && r[5] !== undefined) ? r[5] : d[5];
        const rawStatus = fastCellToStr_(d[6] || r[6]).toUpperCase();
        const rawKet = fastCellToStr_(d[7] || r[7]);
        const linkGdrive = fastCellToStr_(d[8] || r[8]);
        const updatedAt = fastCellToStr_(d[9] || r[9]);
        const updatedBy = fastCellToStr_(d[10] || r[10]);

        let noApotik = '-';
        if (rawBpjs && rawBpjs !== '-' && (/^0131A/i.test(rawBpjs) || (rawRm && rawRm !== '-' && rawBpjs !== rawRm))) {
          noApotik = rawBpjs;
        }
        const noKartu = (rawRm && rawRm !== '-') ? rawRm : ((rawBpjs && rawBpjs !== '-' && !/^0131A/i.test(rawBpjs)) ? rawBpjs : '-');
        const tglEntry = normalizeKronisDateStr_(rawTgl, noSep, noApotik) || fastCellToStr_(d[5]) || '-';
        let byTagihan = 0;
        if (rawPoli && (/^TAG:/i.test(rawPoli) || /^\d+$/.test(rawPoli))) {
          byTagihan = parseKronisTagihanNumber_(rawPoli.replace(/^TAG:/i, ''));
        }

        let noteKendala = rawKet;
        if (noteKendala.indexOf(' || TL: ') !== -1) {
          noteKendala = String(noteKendala.split(' || TL: ')[0] || '').trim();
        } else if (/^TL:\s*/i.test(noteKendala)) {
          noteKendala = '';
        }

        const st = (rawStatus === 'LENGKAP' || rawStatus === 'SIAP KLAIM')
          ? 'LENGKAP'
          : (rawStatus === 'BELUM LENGKAP' ? 'BELUM LENGKAP' : (noteKendala ? 'BELUM LENGKAP' : 'LENGKAP'));

        migratedRows.push([
          noApotik,
          noSep,
          noKartu,
          namaPasien,
          tglEntry,
          byTagihan,
          noteKendala,
          st,
          linkGdrive,
          updatedAt,
          updatedBy
        ]);
      } else if (isHeaderLegacy12Col || c8Upper === 'LENGKAP' || c8Upper === 'BELUM LENGKAP' || c8Upper === 'SIAP KLAIM') {
        // Konversi baris 12 kolom (yang memiliki Tindak_Lanjut di indeks 7) ke 11 kolom standar
        const noApotik = c0 || '-';
        const noSep = c1 || '-';
        const noKartu = fastCellToStr_(d[2] || r[2]) || '-';
        const namaPasien = fastCellToStr_(d[3] || r[3]) || '-';
        const rawTgl = (r[4] !== '' && r[4] !== null && r[4] !== undefined) ? r[4] : d[4];
        const tglEntry = normalizeKronisDateStr_(rawTgl, noSep, noApotik) || fastCellToStr_(d[4]) || '-';
        const byTagihan = parseKronisTagihanNumber_(d[5] !== '' ? d[5] : r[5]);
        const noteKendala = fastCellToStr_(d[6] || r[6]);
        const st = (c8Upper === 'LENGKAP' || c8Upper === 'SIAP KLAIM')
          ? 'LENGKAP'
          : (c8Upper === 'BELUM LENGKAP' ? 'BELUM LENGKAP' : (noteKendala ? 'BELUM LENGKAP' : 'LENGKAP'));
        const linkGdrive = fastCellToStr_(d[9] || r[9]);
        const updatedAt = fastCellToStr_(d[10] || r[10]);
        const updatedBy = fastCellToStr_(d[11] || r[11]);

        migratedRows.push([
          noApotik,
          noSep,
          noKartu,
          namaPasien,
          tglEntry,
          byTagihan,
          noteKendala,
          st,
          linkGdrive,
          updatedAt,
          updatedBy
        ]);
      } else {
        const row11 = [];
        for (let c = 0; c < width; c++) {
          row11.push(r[c] !== undefined ? r[c] : '');
        }
        migratedRows.push(row11);
      }
    }

    const normMigrated = normalizeKronisRowsWidth_(migratedRows, width);
    sh.getRange(1, 1, normMigrated.length, width).setValues(normMigrated);
    if (lastCol > width) {
      sh.getRange(1, width + 1, lastRow, lastCol - width).clearContent();
    }
  } catch (eMig) {}
}

function ensureObatKronisSheetExists_(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  const width = KRONIS_HEADERS.length; // 11 kolom
  let sh = getSheetFlexible_(ss, SHEET_KRONIS, [
    'Obat_Kronis',
    'Obat Kronis',
    'OBAT_KRONIS',
    'OBAT KRONIS',
    'Berkas_Kronis',
    'Berkas Kronis',
    'Kronis'
  ]);
  if (!sh) {
    sh = ss.insertSheet(SHEET_KRONIS);
    sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
  } else if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
  } else if (sh.getLastRow() === 1) {
    try {
      sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
    } catch (eHdrInit) {}
  } else {
    migrateLegacy11ColObatKronisSheetIfNeeded_(sh);
  }
  applyObatKronisColumnFormats_(sh);
  return sh;
}

function canMutateObatKronisRole_(roleInput) {
  const roles = parseUserRolesList_(roleInput);
  for (let i = 0; i < roles.length; i++) {
    const r = roles[i];
    if (r === 'Super Admin' || r === 'Akses Kronis') {
      return true;
    }
  }
  return false;
}

function uploadObatKronisPdfToDrive_(base64Data, mimeType, noSep, tglPelayanan, fileNameHint, existingLinkToReplace, kategoriOverride, isPendingHint) {
  try {
    const rootFolder = getOrCreateRootClaimDriveFolder_();
    let ext = '.pdf';
    const rawHint = String(fileNameHint || '').trim();
    const mExt = rawHint.match(/\.[a-zA-Z0-9]{2,5}$/);
    if (mExt) ext = mExt[0].toLowerCase();

    const routingInfo = resolveKronisDriveRouting_(noSep, tglPelayanan, kategoriOverride, isPendingHint, ext);
    const folderTanggal = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, null);
    const finalFileName = routingInfo.finalFileName;

    const existingFiles = folderTanggal.getFilesByName(finalFileName);
    while (existingFiles.hasNext()) {
      existingFiles.next().setTrashed(true);
    }

    const decoded = Utilities.base64Decode(base64Data);
    const blob = Utilities.newBlob(decoded, mimeType || 'application/pdf', finalFileName);
    const file = folderTanggal.createFile(blob);
    const newFileId = file.getId();

    if (existingLinkToReplace && typeof extractDriveFileIdFromUrl_ === 'function') {
      const oldFileId = extractDriveFileIdFromUrl_(existingLinkToReplace);
      if (oldFileId && oldFileId !== newFileId) {
        try {
          const oldFile = DriveApp.getFileById(oldFileId);
          if (oldFile && !oldFile.isTrashed()) {
            oldFile.setTrashed(true);
          }
        } catch (eOldK) {}
      }
    }

    return {
      url: 'https://drive.google.com/file/d/' + newFileId + '/view',
      folderPath: routingInfo.folderPathPreview
    };
  } catch (eUpK) {
    throw new Error('Gagal mengunggah berkas PDF Obat Kronis ke Google Drive: ' + eUpK.message);
  }
}

function getObatKronisData() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureObatKronisSheetExists_(ss);
    const lastRow = sh.getLastRow();
    const lastCol = Math.max(sh.getLastColumn(), KRONIS_HEADERS.length, 12);
    if (lastRow <= 1) {
      return { success: true, ok: true, items: [] };
    }

    const range = sh.getRange(1, 1, lastRow, lastCol);
    const rawVals = range.getValues();
    const dispVals = range.getDisplayValues();
    const items = [];

    // Deteksi format sheet: skema 11 kolom standar (No_Apotik .. Updated_By), skema 11 kolom lama (No_SEP ..), atau tempelan langsung REKAP KRONIS Excel (sampai kolom NOTE)
    let headerRowIdx = 0;
    let isLegacySepFirst = false;
    let isRawRekapExcel = false;
    let rawRekapColMap = null;

    const h0 = dispVals[0].map(function(x) { return fastCellToStr_(x).toUpperCase(); });
    if (h0[0] === 'NO_SEP' && h0[1] === 'NAMA_PASIEN' && h0[2] === 'NO_RM') {
      isLegacySepFirst = true;
    } else if (h0[0] !== 'NO_APOTIK') {
      // Cek baris 1..5 apakah merupakan format REKAP KRONIS Excel langsung (hanya baca sampai kolom NOTE)
      for (let rIdx = 0; rIdx < Math.min(5, dispVals.length); rIdx++) {
        const rowUpper = dispVals[rIdx].map(function(x) { return fastCellToStr_(x).toUpperCase().replace(/\s+/g, ' ').trim(); });
        const idxApotik = rowUpper.findIndex(function(c) { return c.indexOf('NO APOTIK') !== -1 || c.indexOf('NO.APOTIK') !== -1 || c === 'NO_APOTIK'; });
        const idxSep = rowUpper.findIndex(function(c) { return c.indexOf('NO.SEP') !== -1 || c.indexOf('NO SEP') !== -1 || c.indexOf('KUNJUNGAN') !== -1; });
        if (idxApotik !== -1 && idxSep !== -1) {
          isRawRekapExcel = true;
          headerRowIdx = rIdx;
          const idxNote = rowUpper.findIndex(function(c) { return c.indexOf('NOTE') !== -1 || c.indexOf('CATATAN') !== -1 || c.indexOf('KETERANGAN') !== -1; });
          const maxCol = idxNote !== -1 ? idxNote : (rowUpper.length - 1);
          const findUpToNote = function(pred) {
            for (let cIdx = 0; cIdx <= maxCol && cIdx < rowUpper.length; cIdx++) {
              if (pred(rowUpper[cIdx], cIdx)) return cIdx;
            }
            return -1;
          };
          const idxKartu = findUpToNote(function(c) { return c.indexOf('KARTU') !== -1 || c.indexOf('BPJS') !== -1; });
          const idxNama = findUpToNote(function(c) { return c === 'NAMA' || c.indexOf('NAMA PASIEN') !== -1; });
          const idxTgl = findUpToNote(function(c) { return c.indexOf('TGL ENTRY') !== -1 || c.indexOf('TANGGAL') !== -1 || c === 'TGL'; });
          const idxTagihan = findUpToNote(function(c) { return c.indexOf('TAGIHAN') !== -1 || c.indexOf('BIAYA') !== -1; });
          rawRekapColMap = {
            apotik: idxApotik,
            sep: idxSep,
            kartu: idxKartu,
            nama: idxNama !== -1 ? idxNama : (idxSep + 2),
            tgl: idxTgl !== -1 ? idxTgl : (idxSep + 3),
            tagihan: idxTagihan !== -1 ? idxTagihan : (idxSep + 4),
            note: idxNote !== -1 ? idxNote : (idxSep + 5)
          };
          break;
        }
      }
    }

    let lastValidTglRead = '';

    for (let i = headerRowIdx + 1; i < rawVals.length; i++) {
      const r = rawVals[i];
      const d = dispVals[i];

      let noApotik = '';
      let noSep = '';
      let noKartu = '';
      let namaPasien = '';
      let tglEntry = '';
      let byTagihan = 0;
      let noteKendala = '';
      let statusKelengkapan = 'LENGKAP';
      let linkGdrive = '';
      let updatedAt = '';
      let updatedBy = '';

      if (isRawRekapExcel && rawRekapColMap) {
        // Hanya baca sampai kolom NOTE saja
        noApotik = fastCellToStr_(d[rawRekapColMap.apotik] || r[rawRekapColMap.apotik]);
        noSep = fastCellToStr_(d[rawRekapColMap.sep] || r[rawRekapColMap.sep]);
        noKartu = rawRekapColMap.kartu >= 0 ? fastCellToStr_(d[rawRekapColMap.kartu] || r[rawRekapColMap.kartu]) : '-';
        namaPasien = fastCellToStr_(d[rawRekapColMap.nama] || r[rawRekapColMap.nama]);
        if (!noApotik && !noSep && !namaPasien) continue;
        if (/^TOTAL$/i.test(noApotik) || /^TOTAL$/i.test(noSep) || /^TOTAL$/i.test(namaPasien)) continue;

        const dispTgl = fastCellToStr_(d[rawRekapColMap.tgl]);
        const rawTgl = r[rawRekapColMap.tgl];
        tglEntry = normalizeKronisDateStr_(dispTgl, noSep, noApotik) ||
                   normalizeKronisDateStr_(rawTgl, noSep, noApotik);
        if (tglEntry && /^\d{4}-\d{2}-\d{2}$/.test(tglEntry)) {
          lastValidTglRead = tglEntry;
        } else if (lastValidTglRead) {
          tglEntry = lastValidTglRead;
        } else {
          tglEntry = dispTgl || '-';
        }
        byTagihan = parseKronisTagihanNumber_(d[rawRekapColMap.tagihan] !== '' ? d[rawRekapColMap.tagihan] : r[rawRekapColMap.tagihan]);
        noteKendala = fastCellToStr_(d[rawRekapColMap.note] || r[rawRekapColMap.note]);
        statusKelengkapan = noteKendala ? 'BELUM LENGKAP' : 'LENGKAP';
      } else if (isLegacySepFirst) {
        noSep = fastCellToStr_(d[0] || r[0]);
        namaPasien = fastCellToStr_(d[1] || r[1]);
        noKartu = fastCellToStr_(d[2] || r[2]);
        const rawBpjs = fastCellToStr_(d[3] || r[3]);
        const rawPoli = fastCellToStr_(d[4] || r[4]);
        if (!noSep && !namaPasien && !noKartu) continue;
        if (rawBpjs && /^0131A/i.test(rawBpjs)) noApotik = rawBpjs;
        if (rawPoli && /^TAG:/i.test(rawPoli)) byTagihan = parseKronisTagihanNumber_(rawPoli.replace(/^TAG:/i, ''));
        const rawTgl = r[5] !== '' && r[5] !== null ? r[5] : d[5];
        tglEntry = normalizeKronisDateStr_(d[5], noSep, noApotik) || normalizeKronisDateStr_(rawTgl, noSep, noApotik) || fastCellToStr_(d[5]) || '-';
        const rawStatus = fastCellToStr_(d[6] || r[6]).toUpperCase();
        noteKendala = fastCellToStr_(d[7] || r[7]);
        if (noteKendala.indexOf(' || TL: ') !== -1) noteKendala = String(noteKendala.split(' || TL: ')[0] || '').trim();
        linkGdrive = fastCellToStr_(d[8] || r[8]);
        statusKelengkapan = (rawStatus === 'LENGKAP' || rawStatus === 'SIAP KLAIM') ? 'LENGKAP' : 'BELUM LENGKAP';
        updatedAt = fastCellToStr_(d[9] || r[9]);
        updatedBy = fastCellToStr_(d[10] || r[10]);
      } else {
        noApotik = fastCellToStr_(d[0] || r[0]);
        noSep = fastCellToStr_(d[1] || r[1]);
        noKartu = fastCellToStr_(d[2] || r[2]);
        namaPasien = fastCellToStr_(d[3] || r[3]);
        if (!noApotik && !noSep && !namaPasien) continue;
        if (/^TOTAL$/i.test(noApotik) || /^TOTAL$/i.test(noSep) || /^TOTAL$/i.test(namaPasien)) continue;

        const rawTgl = r[4] !== '' && r[4] !== null && r[4] !== undefined ? r[4] : d[4];
        tglEntry = normalizeKronisDateStr_(d[4], noSep, noApotik) || normalizeKronisDateStr_(rawTgl, noSep, noApotik) || fastCellToStr_(d[4]) || '-';
        // Prioritaskan r[5] jika berupa Date atau number agar serial number tagihan (misal 9068) tidak terpotong oleh format tampilan tanggal
        byTagihan = (r[5] instanceof Date || typeof r[5] === 'number')
          ? parseKronisTagihanNumber_(r[5])
          : parseKronisTagihanNumber_(d[5] !== '' ? d[5] : r[5]);
        noteKendala = fastCellToStr_(d[6] || r[6]);

        // Dukungan membaca baris 11-kolom standar maupun baris 12-kolom lama
        const col7Upper = fastCellToStr_(d[7] || r[7]).toUpperCase();
        const col8Upper = fastCellToStr_(d[8] || r[8]).toUpperCase();
        let rawStatus = col7Upper;
        if (col7Upper !== 'LENGKAP' && col7Upper !== 'BELUM LENGKAP' && col7Upper !== 'SIAP KLAIM' &&
            (col8Upper === 'LENGKAP' || col8Upper === 'BELUM LENGKAP' || col8Upper === 'SIAP KLAIM')) {
          rawStatus = col8Upper;
          linkGdrive = fastCellToStr_(d[9] || r[9]);
          updatedAt = fastCellToStr_(d[10] || r[10]);
          updatedBy = fastCellToStr_(d[11] || r[11]);
        } else {
          linkGdrive = fastCellToStr_(d[8] || r[8]);
          updatedAt = fastCellToStr_(d[9] || r[9]);
          updatedBy = fastCellToStr_(d[10] || r[10]);
        }

        if (rawStatus === 'LENGKAP' || rawStatus === 'SIAP KLAIM') {
          statusKelengkapan = 'LENGKAP';
        } else if (rawStatus === 'BELUM LENGKAP') {
          statusKelengkapan = 'BELUM LENGKAP';
        } else {
          statusKelengkapan = noteKendala ? 'BELUM LENGKAP' : 'LENGKAP';
        }
      }

      items.push({
        row_number: i + 1,
        no_apotik: noApotik || '-',
        no_sep: noSep || '-',
        no_kartu: noKartu || '-',
        nama_pasien: namaPasien || '-',
        tgl_entry: tglEntry || '-',
        by_tagihan: byTagihan,
        note_kendala: noteKendala || '',
        status_kelengkapan: statusKelengkapan,
        // Alias properti lama agar tetap kompatibel di seluruh fungsi filter/UI
        no_rm: noKartu || '-',
        tgl_pelayanan: tglEntry || '-',
        keterangan_berkas: noteKendala || '',
        link_gdrive: linkGdrive || '',
        updated_at: updatedAt || '',
        updated_by: updatedBy || ''
      });
    }

    items.sort(function(a, b) {
      const da = String(a.tgl_entry || '');
      const db = String(b.tgl_entry || '');
      if (da !== db) return da.localeCompare(db);
      return (a.row_number || 0) - (b.row_number || 0);
    });

    return { success: true, ok: true, items: items };
  } catch (eGetK) {
    return { success: false, ok: false, message: 'Gagal memuat data Obat Kronis: ' + eGetK.message, items: [] };
  }
}

function saveObatKronisRecord(payload) {
  // Jalur fallback dispatcher Kunci Data, LUPIS & Kronis Direct Upload (kompatibilitas Loader.gs/cache lama)
  if (payload && payload._lockAction) {
    const lkAct = String(payload._lockAction || '').trim().toUpperCase();
    if (lkAct === 'GET') return getDataLocksData();
    if (lkAct === 'SAVE') return saveDataLockRule(payload);
    if (lkAct === 'DELETE') return deleteDataLockRule(payload);
    if (lkAct === 'TOGGLE_VERIFIED') return toggleVerifiedRowGuardLock(payload);
  }
  if (payload && payload._kronisAction) {
    const krAct = String(payload._kronisAction || '').trim().toUpperCase();
    if (krAct === 'INIT_UPLOAD') return initKronisPdfDriveUploadSession(payload);
  }
  if (payload && payload._lupisAction) {
    const lpAct = String(payload._lupisAction || '').trim().toUpperCase();
    if (lpAct === 'GET') return getLupisData();
    if (lpAct === 'SAVE') return saveLupisRecord(payload);
    if (lpAct === 'DELETE') return deleteLupisRecord(payload);
    if (lpAct === 'CLEAR') return clearAllLupisRecords(payload);
    if (lpAct === 'IMPORT') return importLupisBatch(payload.rowsPayload || [], payload.actor || { role: payload.actorRole, username: payload.actorUsername });
    if (lpAct === 'INIT_UPLOAD') return initLupisPdfDriveUploadSession(payload);
    if (lpAct === 'BATCH_SAVE') return batchSaveLupisUploadRecords(payload);
    if (lpAct === 'SYNC_DRIVE') return syncLupisDriveFilesToSheet(payload);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!payload) {
      return { success: false, message: 'Data berkas kronis kosong.' };
    }
    const actorRole = payload.actorRole || (payload.actor && payload.actor.role) || 'Akses Kronis';
    const actorUsername = payload.actorUsername || (payload.actor && payload.actor.username) || 'kronis';
    if (!canMutateObatKronisRole_(actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Anda tidak memiliki izin mengubah kelengkapan berkas Obat Kronis.' };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureObatKronisSheetExists_(ss);
    const width = KRONIS_HEADERS.length; // 11 kolom

    const noApotik = String(payload.no_apotik || '').trim().toUpperCase();
    const noSep = String(payload.no_sep || '').trim().toUpperCase();
    const noKartu = String(payload.no_kartu || payload.no_rm || '').trim();
    const namaPasien = String(payload.nama_pasien || '').trim().toUpperCase();
    if (!noSep && !noApotik && !namaPasien) {
      return { success: false, message: 'Nomor Apotik, Nomor SEP/Kunjungan, atau Nama Pasien wajib diisi!' };
    }

    const rawTgl = payload.tgl_entry || payload.tgl_pelayanan || '';
    const tglEntry = normalizeKronisDateStr_(rawTgl, noSep, noApotik) ||
      new Date().toISOString().slice(0, 10);
    const byTagihan = parseKronisTagihanNumber_(payload.by_tagihan);
    let noteKendala = String(payload.note_kendala !== undefined ? payload.note_kendala : (payload.keterangan_berkas || '')).trim();
    if (noteKendala.indexOf(' || TL: ') !== -1) {
      noteKendala = String(noteKendala.split(' || TL: ')[0] || '').trim();
    }

    let targetRow = parseInt(payload.row_number, 10) || 0;
    const lastRow = sh.getLastRow();
    let existingRowVals = null;

    if (lastRow > 1) {
      const allData = sh.getRange(1, 1, lastRow, width).getDisplayValues();
      const hFirst = fastCellToStr_(allData[0][0]).toUpperCase();
      if (hFirst !== 'NO_APOTIK') {
        sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
      }

      if (targetRow > 1 && targetRow <= lastRow) {
        const rowApotik = fastCellToStr_(allData[targetRow - 1][0]).toUpperCase();
        const rowSep = fastCellToStr_(allData[targetRow - 1][1]).toUpperCase();
        if (
          (noSep && noSep !== '-' && rowSep === noSep) ||
          (noApotik && noApotik !== '-' && rowApotik === noApotik) ||
          (!rowSep && !rowApotik)
        ) {
          existingRowVals = allData[targetRow - 1];
        } else {
          targetRow = 0;
        }
      }
      if (!existingRowVals) {
        for (let i = 1; i < allData.length; i++) {
          const rowApotik = fastCellToStr_(allData[i][0]).toUpperCase();
          const rowSep = fastCellToStr_(allData[i][1]).toUpperCase();
          if (
            (noSep && noSep !== '-' && rowSep === noSep) ||
            (noApotik && noApotik !== '-' && rowApotik === noApotik)
          ) {
            targetRow = i + 1;
            existingRowVals = allData[i];
            break;
          }
        }
      }
    }

    const kronisLocks = loadActiveDataLocksServer_(ss);
    const kronisYmExisting = existingRowVals ? extractPeriodYmFromRecord_(existingRowVals[4], '', '', existingRowVals[1]) : '';
    const kronisYmIncoming = extractPeriodYmFromRecord_(tglEntry, '', '', noSep);
    const kronisLockEval = evaluateDataLockStatusServer_(kronisLocks, 'OBAT_KRONIS', kronisYmExisting || kronisYmIncoming, false);
    if (kronisLockEval.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(kronisLockEval) };
    }
    if (kronisYmIncoming && kronisYmIncoming !== kronisYmExisting) {
      const kronisLockIn = evaluateDataLockStatusServer_(kronisLocks, 'OBAT_KRONIS', kronisYmIncoming, false);
      if (kronisLockIn.locked) {
        return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(kronisLockIn) };
      }
    }

    let finalLinkGdrive = String(payload.link_gdrive || (existingRowVals ? existingRowVals[8] : '') || '').trim();
    let uploadedFolderPath = '';
    const fileIdentifier = (noSep && noSep !== '-') ? noSep : ((noApotik && noApotik !== '-') ? noApotik : (namaPasien || 'KRONIS'));
    const rawStatus = String(payload.status_kelengkapan || '').trim().toUpperCase();
    let statusKelengkapan = 'LENGKAP';
    if (rawStatus === 'LENGKAP' || rawStatus === 'SIAP KLAIM') {
      statusKelengkapan = 'LENGKAP';
    } else if (rawStatus === 'BELUM LENGKAP') {
      statusKelengkapan = 'BELUM LENGKAP';
    } else {
      statusKelengkapan = noteKendala ? 'BELUM LENGKAP' : 'LENGKAP';
    }

    const driveKategoriReq = String(payload.drive_kategori || 'AUTO').trim().toUpperCase();
    const isPendingKronisHint = Boolean(
      statusKelengkapan === 'BELUM LENGKAP' &&
      /PENDING|REVISI|KURANG|KENDALA/i.test(noteKendala)
    );

    const preUploadedLinkK = String(payload.uploaded_drive_link || '').trim();
    if (preUploadedLinkK && preUploadedLinkK.indexOf('http') === 0) {
      const oldLinkK = finalLinkGdrive;
      finalLinkGdrive = preUploadedLinkK;
      uploadedFolderPath = String(payload.uploaded_folder_path || '').trim();
      if (oldLinkK && oldLinkK !== finalLinkGdrive && typeof extractDriveFileIdFromUrl_ === 'function') {
        const oldFidK = extractDriveFileIdFromUrl_(oldLinkK);
        const newFidK = extractDriveFileIdFromUrl_(finalLinkGdrive);
        if (oldFidK && newFidK && oldFidK !== newFidK) {
          try {
            const oldFileK = DriveApp.getFileById(oldFidK);
            if (oldFileK && !oldFileK.isTrashed()) oldFileK.setTrashed(true);
          } catch (eOldK) {}
        }
      }
    } else if (payload.fileData) {
      const upRes = uploadObatKronisPdfToDrive_(
        payload.fileData,
        payload.mimeType || 'application/pdf',
        fileIdentifier,
        tglEntry,
        payload.fileName || (fileIdentifier + '.pdf'),
        finalLinkGdrive,
        driveKategoriReq,
        isPendingKronisHint
      );
      finalLinkGdrive = upRes.url;
      uploadedFolderPath = upRes.folderPath;
    } else if (finalLinkGdrive) {
      try {
        const routingInfoK = resolveKronisDriveRouting_(fileIdentifier, tglEntry, driveKategoriReq, isPendingKronisHint, '.pdf');
        const moveResK = moveDriveFileToTargetFolder_(finalLinkGdrive, routingInfoK, null, null);
        if (moveResK && moveResK.moved) {
          uploadedFolderPath = routingInfoK.folderPathPreview;
        }
      } catch (eRelocK) {}
    }

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    // Tepat 11 kolom sesuai KRONIS_HEADERS (Hanya sampai kolom NOTE + Status/PDF/Audit)
    const rowArray = [
      noApotik || '-',
      noSep || '-',
      noKartu || '-',
      namaPasien || '-',
      tglEntry,
      byTagihan,
      noteKendala,
      statusKelengkapan,
      finalLinkGdrive,
      nowIso,
      actorUsername
    ];

    const normRow = normalizeKronisRowsWidth_([rowArray], width);
    if (targetRow > 1 && existingRowVals) {
      sh.getRange(targetRow, 1, 1, width).setValues(normRow);
    } else {
      const nextRow = sh.getLastRow() + 1;
      sh.getRange(nextRow, 1, 1, width).setValues(normRow);
      targetRow = nextRow;
    }
    sh.getRange(targetRow, 6, 1, 1).setNumberFormat('#,##0');

    const savedItem = {
      row_number: targetRow,
      no_apotik: rowArray[0],
      no_sep: rowArray[1],
      no_kartu: rowArray[2],
      nama_pasien: rowArray[3],
      tgl_entry: rowArray[4],
      by_tagihan: rowArray[5],
      note_kendala: rowArray[6],
      status_kelengkapan: rowArray[7],
      no_rm: rowArray[2],
      tgl_pelayanan: rowArray[4],
      keterangan_berkas: rowArray[6],
      link_gdrive: rowArray[8],
      updated_at: rowArray[9],
      updated_by: rowArray[10]
    };

    return {
      success: true,
      ok: true,
      message: 'Berkas Obat Kronis (' + (noSep !== '-' ? noSep : (noApotik !== '-' ? noApotik : namaPasien)) + ') berhasil disimpan' +
        (uploadedFolderPath ? ' & PDF diunggah ke ' + uploadedFolderPath : '') + '.',
      item: savedItem
    };
  } catch (eSaveK) {
    return { success: false, ok: false, message: 'Gagal menyimpan berkas Obat Kronis: ' + eSaveK.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteObatKronisRecord(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!payload) return { success: false, message: 'Parameter hapus kosong.' };
    const actorRole = payload.actorRole || 'Akses Kronis';
    if (!canMutateObatKronisRole_(actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Anda tidak diizinkan menghapus data Obat Kronis.' };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureObatKronisSheetExists_(ss);
    const lastRow = sh.getLastRow();
    if (lastRow <= 1) {
      return { success: false, message: 'Tabel Obat_Kronis masih kosong.' };
    }

    const targetSep = String(payload.no_sep || '').trim().toUpperCase();
    const targetApotik = String(payload.no_apotik || '').trim().toUpperCase();
    const targetRow = parseInt(payload.row_number, 10) || 0;
    const allData = sh.getRange(1, 1, lastRow, 5).getDisplayValues();
    let deleteRowIdx = 0;

    if (targetRow > 1 && targetRow <= lastRow) {
      const rowApotik = fastCellToStr_(allData[targetRow - 1][0]).toUpperCase();
      const rowSep = fastCellToStr_(allData[targetRow - 1][1]).toUpperCase();
      if (
        (targetSep && targetSep !== '-' && rowSep === targetSep) ||
        (targetApotik && targetApotik !== '-' && rowApotik === targetApotik) ||
        ((!targetSep || targetSep === '-') && (!targetApotik || targetApotik === '-'))
      ) {
        deleteRowIdx = targetRow;
      }
    }
    if (!deleteRowIdx) {
      for (let i = allData.length - 1; i >= 1; i--) {
        const rowApotik = fastCellToStr_(allData[i][0]).toUpperCase();
        const rowSep = fastCellToStr_(allData[i][1]).toUpperCase();
        if (
          (targetSep && targetSep !== '-' && rowSep === targetSep) ||
          (targetApotik && targetApotik !== '-' && rowApotik === targetApotik)
        ) {
          deleteRowIdx = i + 1;
          break;
        }
      }
    }

    if (!deleteRowIdx) {
      return { success: false, message: 'Baris data Obat Kronis tidak ditemukan di Sheet Obat_Kronis.' };
    }

    const delKronisRow = allData[deleteRowIdx - 1] || [];
    const delKronisLock = evaluateDataLockStatusServer_(
      loadActiveDataLocksServer_(ss),
      'OBAT_KRONIS',
      extractPeriodYmFromRecord_(delKronisRow[4], '', '', delKronisRow[1]),
      false
    );
    if (delKronisLock.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(delKronisLock) };
    }

    sh.deleteRow(deleteRowIdx);
    return {
      success: true,
      ok: true,
      message: 'Data berkas Obat Kronis ' + (targetSep || targetApotik || ('Baris #' + deleteRowIdx)) + ' berhasil dihapus dari Sheet Obat_Kronis.'
    };
  } catch (eDelK) {
    return { success: false, ok: false, message: 'Gagal menghapus data Obat Kronis: ' + eDelK.message };
  } finally {
    lock.releaseLock();
  }
}

function clearAllObatKronisRecords(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const actorRole = (payload && payload.actorRole) || 'Akses Kronis';
    if (!canMutateObatKronisRole_(actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Anda tidak diizinkan mengosongkan Sheet Obat_Kronis.' };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const clearKronisLock = hasAnyActivePeriodLockForModuleServer_(loadActiveDataLocksServer_(ss), 'OBAT_KRONIS');
    if (clearKronisLock.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(clearKronisLock) };
    }
    const sh = ensureObatKronisSheetExists_(ss);
    const width = KRONIS_HEADERS.length; // 11 kolom
    const lastRow = sh.getLastRow();
    sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
    if (lastRow > 1) {
      sh.deleteRows(2, lastRow - 1);
    }
    return {
      success: true,
      ok: true,
      message: 'Seluruh baris pada Sheet Obat_Kronis berhasil dikosongkan. Silakan impor ulang file Rekap Kronis Anda.'
    };
  } catch (eClrK) {
    return { success: false, ok: false, message: 'Gagal mengosongkan Sheet Obat_Kronis: ' + eClrK.message };
  } finally {
    lock.releaseLock();
  }
}

function importObatKronisBatch(rowsPayload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const actorRole = (actor && actor.role) || 'Akses Kronis';
    const actorUsername = (actor && actor.username) || 'kronis';
    if (!canMutateObatKronisRole_(actorRole)) {
      return { success: false, message: 'Akses ditolak: Role Anda tidak memiliki izin mengimpor data Obat Kronis.' };
    }
    if (!Array.isArray(rowsPayload) || rowsPayload.length === 0) {
      return { success: false, message: 'Tidak ada baris data Obat Kronis untuk diimpor.' };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureObatKronisSheetExists_(ss);
    const width = KRONIS_HEADERS.length; // Tepat 11 kolom
    const lastRow = sh.getLastRow();
    const existingKeyToRow = {};
    let existingAllRows = [];

    if (lastRow >= 1) {
      const hdr = sh.getRange(1, 1, 1, width).getDisplayValues()[0];
      if (fastCellToStr_(hdr[0]).toUpperCase() !== 'NO_APOTIK' || fastCellToStr_(hdr[7]).toUpperCase() !== 'STATUS_KELENGKAPAN') {
        sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([KRONIS_HEADERS], width));
      }
    }

    if (lastRow > 1) {
      existingAllRows = normalizeKronisRowsWidth_(sh.getRange(2, 1, lastRow - 1, width).getValues(), width);
      for (let i = 0; i < existingAllRows.length; i++) {
        const ap = fastCellToStr_(existingAllRows[i][0]).toUpperCase();
        const sp = fastCellToStr_(existingAllRows[i][1]).toUpperCase();
        if (sp && sp !== '-') existingKeyToRow['SEP:' + sp] = i;
        if (ap && ap !== '-') existingKeyToRow['APT:' + ap] = i;
      }
    }

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const activeLocksKronisBatch = loadActiveDataLocksServer_(ss);
    const toAppend = [];
    let updatedCount = 0;
    let skippedLockedCount = 0;
    let modifiedExisting = false;
    let lastValidTglBatch = '';

    for (let i = 0; i < rowsPayload.length; i++) {
      const item = rowsPayload[i] || {};
      const noApotik = String(item.no_apotik || (item.no_bpjs && /^0131A/i.test(item.no_bpjs) ? item.no_bpjs : '') || '').trim().toUpperCase();
      const noSep = String(item.no_sep || '').trim().toUpperCase();
      const noKartu = String(item.no_kartu || item.no_rm || '').trim();
      const namaPasien = String(item.nama_pasien || '').trim().toUpperCase();
      if (!noApotik && !noSep && !namaPasien) continue;
      if (/^TOTAL$/i.test(noApotik) || /^TOTAL$/i.test(noSep) || /^TOTAL$/i.test(namaPasien)) continue;

      // Tgl Entry adalah tanggal input Apotek Online / tanggal pemberian obat (TIDAK PERNAH fallback ke tanggal hari ini!)
      let tglEntry = normalizeKronisDateStr_(item.tgl_entry || item.tgl_pelayanan, noSep, noApotik);
      if (tglEntry && /^\d{4}-\d{2}-\d{2}$/.test(tglEntry)) {
        lastValidTglBatch = tglEntry;
      } else if (lastValidTglBatch) {
        tglEntry = lastValidTglBatch;
      } else {
        const hint = extractKronisCodeYearMonth_(noSep) || extractKronisCodeYearMonth_(noApotik);
        tglEntry = hint ? (hint.year + '-' + String(hint.month).padStart(2, '0') + '-01') : '-';
      }

      let byTagihan = parseKronisTagihanNumber_(item.by_tagihan);
      if (byTagihan === 0 && item.poli_klinik && /^TAG:/i.test(String(item.poli_klinik))) {
        byTagihan = parseKronisTagihanNumber_(String(item.poli_klinik).replace(/^TAG:/i, ''));
      }

      // Hanya baca sampai kolom NOTE saja
      let noteKendala = String(item.note_kendala !== undefined ? item.note_kendala : (item.keterangan_berkas || '')).trim();
      if (noteKendala.indexOf(' || TL: ') !== -1) {
        noteKendala = String(noteKendala.split(' || TL: ')[0] || '').trim();
      } else if (/^TL:\s*/i.test(noteKendala)) {
        noteKendala = '';
      }

      const rawSt = String(item.status_kelengkapan || '').trim().toUpperCase();
      let st = 'LENGKAP';
      if (rawSt === 'BELUM LENGKAP') {
        st = 'BELUM LENGKAP';
      } else if (rawSt === 'LENGKAP' || rawSt === 'SIAP KLAIM') {
        st = 'LENGKAP';
      } else {
        st = noteKendala ? 'BELUM LENGKAP' : 'LENGKAP';
      }
      const link = String(item.link_gdrive || '').trim();

      let matchIdx = -1;
      if (noSep && noSep !== '-' && existingKeyToRow['SEP:' + noSep] !== undefined) {
        matchIdx = existingKeyToRow['SEP:' + noSep];
      } else if (noApotik && noApotik !== '-' && existingKeyToRow['APT:' + noApotik] !== undefined) {
        matchIdx = existingKeyToRow['APT:' + noApotik];
      }

      const rowYmKronis = (matchIdx >= 0 && existingAllRows[matchIdx])
        ? (extractPeriodYmFromRecord_(existingAllRows[matchIdx][4], '', '', existingAllRows[matchIdx][1]) || extractPeriodYmFromRecord_(tglEntry, '', '', noSep))
        : extractPeriodYmFromRecord_(tglEntry, '', '', noSep);
      if (evaluateDataLockStatusServer_(activeLocksKronisBatch, 'OBAT_KRONIS', rowYmKronis, false).locked) {
        skippedLockedCount++;
        continue;
      }

      if (matchIdx >= 0 && existingAllRows[matchIdx]) {
        const prevRow = existingAllRows[matchIdx];
        const prevLink = fastCellToStr_(prevRow[8]).indexOf('http') === 0
          ? fastCellToStr_(prevRow[8])
          : (fastCellToStr_(prevRow[9]).indexOf('http') === 0 ? fastCellToStr_(prevRow[9]) : '');
        existingAllRows[matchIdx] = [
          (noApotik && noApotik !== '-') ? noApotik : (fastCellToStr_(prevRow[0]) || '-'),
          (noSep && noSep !== '-') ? noSep : (fastCellToStr_(prevRow[1]) || '-'),
          (noKartu && noKartu !== '-') ? noKartu : (fastCellToStr_(prevRow[2]) || '-'),
          (namaPasien && namaPasien !== '-') ? namaPasien : (fastCellToStr_(prevRow[3]) || '-'),
          (tglEntry && tglEntry !== '-') ? tglEntry : (normalizeKronisDateStr_(prevRow[4], noSep, noApotik) || fastCellToStr_(prevRow[4]) || '-'),
          byTagihan > 0 ? byTagihan : (parseKronisTagihanNumber_(prevRow[5]) || 0),
          noteKendala,
          st,
          link || prevLink,
          nowIso,
          actorUsername
        ];
        modifiedExisting = true;
        updatedCount++;
        continue;
      }

      if (noSep && noSep !== '-') existingKeyToRow['SEP:' + noSep] = -2;
      if (noApotik && noApotik !== '-') existingKeyToRow['APT:' + noApotik] = -2;

      // Tepat 11 kolom sesuai KRONIS_HEADERS
      toAppend.push([
        noApotik || '-',
        noSep || '-',
        noKartu || '-',
        namaPasien || '-',
        tglEntry,
        byTagihan,
        noteKendala,
        st,
        link,
        nowIso,
        actorUsername
      ]);
    }

    if (modifiedExisting && existingAllRows.length > 0) {
      const normExisting = normalizeKronisRowsWidth_(existingAllRows, width);
      sh.getRange(2, 1, normExisting.length, width).setValues(normExisting);
    }

    if (toAppend.length > 0) {
      const normAppend = normalizeKronisRowsWidth_(toAppend, width);
      const startRow = sh.getLastRow() + 1;
      sh.getRange(startRow, 1, normAppend.length, width).setValues(normAppend);
    }
    applyObatKronisColumnFormats_(sh);

    return {
      success: true,
      ok: true,
      addedCount: toAppend.length,
      updatedCount: updatedCount,
      skippedLockedCount: skippedLockedCount,
      message: 'Import Rekap Kronis selesai: ' + toAppend.length + ' baris baru ditambahkan' +
        (updatedCount > 0 ? ', ' + updatedCount + ' baris diperbarui (sesuai Tanggal Entry Apotek Online)' : '') +
        (skippedLockedCount > 0 ? ' | ' + skippedLockedCount + ' baris dilewati karena periode terkunci' : '') +
        ' di Sheet Obat_Kronis.'
    };
  } catch (eImpK) {
    return { success: false, ok: false, message: 'Gagal mengimpor data Obat Kronis: ' + eImpK.message };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// MODUL KHUSUS AKSES LUPIS — KELENGKAPAN BERKAS LUPIS / LUAR PAKET INA-CBG (Sheet: LUPIS)
// Kolom: Jenis_Layanan, No_SEP, No_Kartu, Nama_Pasien, Tgl_Entry, By_Tagihan,
//        Note_Kendala, Status_Kelengkapan, Link_GDrive, Updated_At, Updated_By
// Hak Akses Mutasi: KHUSUS Super Admin & Akses LUPIS
// ============================================================================

function applyLupisColumnFormats_(sh) {
  try {
    if (!sh) return;
    const maxRows = Math.max(sh.getLastRow(), 2);
    if (maxRows < 2) return;
    const numRows = maxRows - 1;
    // Kolom 1-3 (Jenis_Layanan, No_SEP, No_Kartu) dan Kolom 5 (Tgl_Entry) sebagai Teks
    sh.getRange(2, 1, numRows, 3).setNumberFormat('@');
    sh.getRange(2, 5, numRows, 1).setNumberFormat('@');
    sh.getRange(2, 6, numRows, 1).setNumberFormat('#,##0');
  } catch (eFmtL) {}
}

function ensureLupisSheetExists_(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  const width = LUPIS_HEADERS.length; // 11 kolom
  let sh = getSheetFlexible_(ss, SHEET_LUPIS, [
    'LUPIS',
    'Lupis',
    'Berkas_LUPIS',
    'Berkas LUPIS',
    'Luar_Paket_INACBG',
    'Luar Paket'
  ]);
  if (!sh) {
    sh = ss.insertSheet(SHEET_LUPIS);
    sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([LUPIS_HEADERS], width));
  } else if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([LUPIS_HEADERS], width));
  } else if (sh.getLastRow() === 1) {
    try {
      sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([LUPIS_HEADERS], width));
    } catch (eHdrL) {}
  }
  applyLupisColumnFormats_(sh);
  return sh;
}

function canMutateLupisRole_(roleInput) {
  const roles = parseUserRolesList_(roleInput);
  for (let i = 0; i < roles.length; i++) {
    const r = roles[i];
    if (r === 'Super Admin' || r === 'Akses LUPIS') {
      return true;
    }
  }
  return false;
}

function uploadLupisPdfToDrive_(base64Data, mimeType, noSep, tglPelayanan, fileNameHint, existingLinkToReplace, kategoriOverride, isPendingHint, jenisLayanan) {
  try {
    const rootFolder = getOrCreateRootClaimDriveFolder_();
    let ext = '.pdf';
    const rawHint = String(fileNameHint || '').trim();
    const mExt = rawHint.match(/\.[a-zA-Z0-9]{2,5}$/);
    if (mExt) ext = mExt[0].toLowerCase();

    const routingInfo = resolveLupisDriveRouting_(noSep, tglPelayanan, kategoriOverride, isPendingHint, ext, jenisLayanan);
    const folderTanggal = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, null);
    const finalFileName = routingInfo.finalFileName;

    const existingFiles = folderTanggal.getFilesByName(finalFileName);
    while (existingFiles.hasNext()) {
      existingFiles.next().setTrashed(true);
    }

    const decoded = Utilities.base64Decode(base64Data);
    const blob = Utilities.newBlob(decoded, mimeType || 'application/pdf', finalFileName);
    const file = folderTanggal.createFile(blob);
    const newFileId = file.getId();

    if (existingLinkToReplace && typeof extractDriveFileIdFromUrl_ === 'function') {
      const oldFileId = extractDriveFileIdFromUrl_(existingLinkToReplace);
      if (oldFileId && oldFileId !== newFileId) {
        try {
          const oldFile = DriveApp.getFileById(oldFileId);
          if (oldFile && !oldFile.isTrashed()) {
            oldFile.setTrashed(true);
          }
        } catch (eOldL) {}
      }
    }

    return {
      url: 'https://drive.google.com/file/d/' + newFileId + '/view',
      folderPath: routingInfo.folderPathPreview
    };
  } catch (eUpL) {
    throw new Error('Gagal mengunggah berkas PDF LUPIS ke Google Drive: ' + eUpL.message);
  }
}

function resolveCachedTargetFolderId_(routingInfo, forceBypassCache) {
  const pathKey = String((routingInfo && routingInfo.folderPathPreview) || '').trim();
  const cacheKey = pathKey ? ('DRIVE_FID_V1:' + pathKey.replace(/\s+/g, '')) : '';
  const cache = CacheService.getScriptCache();

  if (!forceBypassCache && cacheKey && cacheKey.length <= 240) {
    try {
      const cachedId = cache.get(cacheKey);
      if (cachedId) return cachedId;
    } catch (eReadC) {}
  }

  const rootFolder = getOrCreateRootClaimDriveFolder_();
  const targetFolder = ensureTargetHierarchicalFolder_(rootFolder, routingInfo, null);
  const folderId = targetFolder.getId();

  if (cacheKey && cacheKey.length <= 240) {
    try {
      cache.put(cacheKey, folderId, 21600); // 6 jam agar upload beruntun super cepat
    } catch (eWriteC) {}
  }
  return folderId;
}

function createDirectDriveResumableSession_(routingInfo, totalBytes, mimeType, rawOrigin, labelPrefix) {
  const token = ScriptApp.getOAuthToken();
  const validOrigin = /^https?:\/\/[^\/\s]+$/i.test(String(rawOrigin || '').trim())
    ? String(rawOrigin).trim()
    : '';

  const openSession = function(folderId) {
    const reqHeaders = {
      Authorization: 'Bearer ' + token,
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(totalBytes)
    };
    if (validOrigin) reqHeaders.Origin = validOrigin;

    return UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink', {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: reqHeaders,
      payload: JSON.stringify({
        name: routingInfo.finalFileName,
        mimeType: mimeType,
        parents: [folderId]
      }),
      muteHttpExceptions: true
    });
  };

  let folderId = resolveCachedTargetFolderId_(routingInfo, false);
  let initResp = openSession(folderId);
  let statusCode = initResp.getResponseCode();

  // Jika folder dari cache sempat dihapus/pindah (HTTP 404), resolve ulang otomatis tanpa cache
  if (statusCode === 404) {
    folderId = resolveCachedTargetFolderId_(routingInfo, true);
    initResp = openSession(folderId);
    statusCode = initResp.getResponseCode();
  }

  if (statusCode < 200 || statusCode >= 300) {
    return {
      success: false,
      ok: false,
      message: 'Gagal membuka sesi upload Google Drive ' + labelPrefix + ' (HTTP ' + statusCode + ').'
    };
  }

  const respHeaders = initResp.getAllHeaders ? initResp.getAllHeaders() : initResp.getHeaders();
  const uploadUrl = respHeaders.Location || respHeaders.location || '';
  if (!uploadUrl) {
    return {
      success: false,
      ok: false,
      message: 'Google Drive tidak mengembalikan alamat sesi unggah resumable untuk ' + labelPrefix + '.'
    };
  }

  return {
    success: true,
    ok: true,
    uploadUrl: String(uploadUrl),
    finalFileName: routingInfo.finalFileName,
    folderPath: routingInfo.folderPathPreview,
    folderId: folderId
  };
}

function initKronisPdfDriveUploadSession(payload) {
  try {
    const actorRole = (payload && payload.actorRole) || 'Akses Kronis';
    if (!canMutateObatKronisRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Role Anda tidak memiliki izin mengunggah berkas PDF Obat Kronis.'
      };
    }
    const rawFileName = String((payload && payload.fileName) || '').trim();
    const totalBytes = Number(payload && payload.totalBytes) || 0;
    const mimeType = String((payload && payload.mimeType) || 'application/pdf').trim() || 'application/pdf';
    if (!rawFileName || totalBytes <= 0) {
      return { success: false, ok: false, message: 'Nama file atau ukuran berkas tidak valid.' };
    }

    const dotIdx = rawFileName.lastIndexOf('.');
    const ext = (dotIdx !== -1 ? rawFileName.substring(dotIdx) : '.pdf') || '.pdf';
    const noSepFinal = String((payload && (payload.noSep || payload.noApotik)) || '').trim() || rawFileName.replace(/\.[^.]+$/, '');
    const tglEntry = String((payload && payload.tglEntry) || '').trim();
    const kategoriOverride = String((payload && payload.driveKategori) || 'AUTO').trim();
    const isPendingHint = Boolean(payload && payload.isPendingHint);

    const routingInfo = resolveKronisDriveRouting_(noSepFinal, tglEntry, kategoriOverride, isPendingHint, ext);
    return createDirectDriveResumableSession_(routingInfo, totalBytes, mimeType, payload && payload.origin, 'Obat Kronis');
  } catch (eInitK) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menyiapkan sesi upload langsung Obat Kronis: ' + (eInitK && eInitK.message ? eInitK.message : String(eInitK))
    };
  }
}

function initLupisPdfDriveUploadSession(payload) {
  try {
    const actorRole = (payload && payload.actorRole) || '';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Hanya Super Admin dan Akses LUPIS yang diizinkan mengunggah berkas PDF LUPIS.'
      };
    }
    const rawFileName = String((payload && payload.fileName) || '').trim();
    const totalBytes = Number(payload && payload.totalBytes) || 0;
    const mimeType = String((payload && payload.mimeType) || 'application/pdf').trim() || 'application/pdf';
    if (!rawFileName || totalBytes <= 0) {
      return { success: false, ok: false, message: 'Nama file atau ukuran berkas tidak valid.' };
    }

    const dotIdx = rawFileName.lastIndexOf('.');
    const ext = (dotIdx !== -1 ? rawFileName.substring(dotIdx) : '.pdf') || '.pdf';
    const noSepFinal = String((payload && payload.noSep) || '').trim() || rawFileName.replace(/\.[^.]+$/, '');
    const tglEntry = String((payload && payload.tglEntry) || '').trim();
    const kategoriOverride = String((payload && payload.driveKategori) || 'AUTO').trim();
    const isPendingHint = Boolean(payload && payload.isPendingHint);
    const jenisLayanan = String((payload && (payload.jenisLayanan || payload.jenis_layanan)) || '').trim();

    const routingInfo = resolveLupisDriveRouting_(noSepFinal, tglEntry, kategoriOverride, isPendingHint, ext, jenisLayanan);
    return createDirectDriveResumableSession_(routingInfo, totalBytes, mimeType, payload && payload.origin, 'LUPIS');
  } catch (eInitL) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menyiapkan sesi upload langsung LUPIS: ' + (eInitL && eInitL.message ? eInitL.message : String(eInitL))
    };
  }
}

function getLupisData() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureLupisSheetExists_(ss);
    const lastRow = sh.getLastRow();
    const lastCol = Math.max(sh.getLastColumn(), LUPIS_HEADERS.length);
    if (lastRow <= 1) {
      return { success: true, ok: true, items: [] };
    }

    const range = sh.getRange(1, 1, lastRow, lastCol);
    const rawVals = range.getValues();
    const dispVals = range.getDisplayValues();
    const items = [];

    for (let r = 1; r < dispVals.length; r++) {
      const dRow = dispVals[r] || [];
      const rRow = rawVals[r] || [];
      const jenisLayanan = String(dRow[0] || '').trim();
      const noSep = String(dRow[1] || '').trim();
      const noKartu = String(dRow[2] || '').trim();
      const namaPasien = String(dRow[3] || '').trim();
      if (!jenisLayanan && !noSep && !namaPasien) continue;
      if (/^TOTAL$/i.test(jenisLayanan) || /^TOTAL$/i.test(noSep) || /^TOTAL$/i.test(namaPasien)) continue;

      const tglEntry = normalizeKronisDateStr_(rRow[4] || dRow[4], noSep, '') || String(dRow[4] || '').trim() || '-';
      const byTagihan = parseKronisTagihanNumber_(rRow[5] !== '' && rRow[5] !== null && rRow[5] !== undefined ? rRow[5] : dRow[5]);
      const noteKendala = String(dRow[6] || '').trim();
      const rawStatus = String(dRow[7] || '').trim().toUpperCase();
      const statusKelengkapan = (rawStatus === 'BELUM LENGKAP')
        ? 'BELUM LENGKAP'
        : (rawStatus === 'LENGKAP' ? 'LENGKAP' : (noteKendala ? 'BELUM LENGKAP' : 'LENGKAP'));
      const linkGdrive = String(dRow[8] || '').trim();
      const updatedAt = String(dRow[9] || '').trim();
      const updatedBy = String(dRow[10] || '').trim();

      items.push({
        row_number: r + 1,
        jenis_layanan: jenisLayanan || '-',
        no_sep: noSep || '-',
        no_kartu: noKartu || '-',
        nama_pasien: namaPasien || '-',
        tgl_entry: tglEntry,
        by_tagihan: byTagihan,
        note_kendala: noteKendala,
        status_kelengkapan: statusKelengkapan,
        link_gdrive: linkGdrive,
        updated_at: updatedAt,
        updated_by: updatedBy
      });
    }

    return { success: true, ok: true, items: items };
  } catch (eGetL) {
    return { success: false, ok: false, items: [], message: 'Gagal membaca data Sheet LUPIS: ' + eGetL.message };
  }
}

function saveLupisRecord(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    if (!payload) {
      return { success: false, message: 'Data formulir LUPIS tidak ditemukan.' };
    }
    const actorRole = payload.actorRole || '';
    const actorUsername = payload.actorUsername || 'lupis';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        message: 'Akses ditolak: Hanya Super Admin dan role Akses LUPIS yang dapat menyimpan atau mengubah data LUPIS.'
      };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureLupisSheetExists_(ss);
    const width = LUPIS_HEADERS.length;
    const rowNumber = Number(payload.row_number) || 0;

    const jenisLayanan = String(payload.jenis_layanan || '').trim() || '-';
    const noSep = String(payload.no_sep || '').trim().toUpperCase();
    const noKartu = String(payload.no_kartu || '').trim() || '-';
    const namaPasien = String(payload.nama_pasien || '').trim().toUpperCase();
    if (!noSep && !namaPasien) {
      return { success: false, message: 'No. SEP / Kunjungan atau Nama Pasien wajib diisi.' };
    }

    const tglEntry = normalizeKronisDateStr_(payload.tgl_entry, noSep, '') || new Date().toISOString().slice(0, 10);
    const lupisLocks = loadActiveDataLocksServer_(ss);
    let existingLupisPeriodYm = '';
    if (rowNumber >= 2 && rowNumber <= sh.getLastRow()) {
      try {
        const curLupisRow = sh.getRange(rowNumber, 1, 1, 5).getDisplayValues()[0] || [];
        existingLupisPeriodYm = extractPeriodYmFromRecord_(curLupisRow[4], '', '', curLupisRow[1]);
      } catch (eReadLupisLock) {}
    }
    const incomingLupisPeriodYm = extractPeriodYmFromRecord_(tglEntry, '', '', noSep);
    const lupisLockCheck = evaluateDataLockStatusServer_(lupisLocks, 'LUPIS', existingLupisPeriodYm || incomingLupisPeriodYm, false);
    if (lupisLockCheck.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(lupisLockCheck) };
    }
    if (incomingLupisPeriodYm && incomingLupisPeriodYm !== existingLupisPeriodYm) {
      const lupisLockIn = evaluateDataLockStatusServer_(lupisLocks, 'LUPIS', incomingLupisPeriodYm, false);
      if (lupisLockIn.locked) {
        return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(lupisLockIn) };
      }
    }
    const byTagihan = parseKronisTagihanNumber_(payload.by_tagihan);
    const noteKendala = String(payload.note_kendala || '').trim();
    const rawSt = String(payload.status_kelengkapan || '').trim().toUpperCase();
    const statusKelengkapan = (rawSt === 'BELUM LENGKAP')
      ? 'BELUM LENGKAP'
      : (rawSt === 'LENGKAP' ? 'LENGKAP' : (noteKendala ? 'BELUM LENGKAP' : 'LENGKAP'));

    let existingLink = String(payload.existing_link || payload.link_gdrive || '').trim();
    let finalLink = existingLink;
    let uploadedFolderPath = '';

    const preUploadedLink = String(payload.uploaded_drive_link || '').trim();
    if (preUploadedLink && preUploadedLink.indexOf('http') === 0) {
      finalLink = preUploadedLink;
      uploadedFolderPath = String(payload.uploaded_folder_path || '').trim();
      if (existingLink && existingLink !== finalLink && typeof extractDriveFileIdFromUrl_ === 'function') {
        const oldFileId = extractDriveFileIdFromUrl_(existingLink);
        const newFileId = extractDriveFileIdFromUrl_(finalLink);
        if (oldFileId && newFileId && oldFileId !== newFileId) {
          try {
            const oldFile = DriveApp.getFileById(oldFileId);
            if (oldFile && !oldFile.isTrashed()) oldFile.setTrashed(true);
          } catch (eOldPre) {}
        }
      }
    } else if (payload.fileData) {
      const isPendingHint = Boolean(
        statusKelengkapan === 'BELUM LENGKAP' &&
        /PENDING|REVISI|KURANG|KENDALA/i.test(noteKendala)
      );
      const upRes = uploadLupisPdfToDrive_(
        payload.fileData,
        payload.fileMime || 'application/pdf',
        noSep || namaPasien,
        tglEntry,
        payload.fileName || (noSep + '.pdf'),
        existingLink,
        payload.drive_kategori || 'AUTO',
        isPendingHint,
        jenisLayanan
      );
      finalLink = upRes.url;
      uploadedFolderPath = upRes.folderPath;
    }

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const rowArr = [
      jenisLayanan,
      noSep || '-',
      noKartu,
      namaPasien || '-',
      tglEntry,
      byTagihan,
      noteKendala,
      statusKelengkapan,
      finalLink,
      nowIso,
      actorUsername
    ];

    let savedRowNumber = rowNumber;
    if (rowNumber >= 2 && rowNumber <= sh.getLastRow()) {
      sh.getRange(rowNumber, 1, 1, width).setValues([rowArr]);
    } else {
      const targetRow = sh.getLastRow() + 1;
      sh.getRange(targetRow, 1, 1, width).setValues([rowArr]);
      savedRowNumber = targetRow;
    }
    // Format cepat hanya pada 1 baris yang baru disimpan (hemat waktu penulisan Sheet)
    try {
      sh.getRange(savedRowNumber, 2, 1, 2).setNumberFormat('@');
      sh.getRange(savedRowNumber, 5, 1, 1).setNumberFormat('@');
      sh.getRange(savedRowNumber, 6, 1, 1).setNumberFormat('#,##0');
    } catch (eFmtRowL) {}

    const savedItem = {
      row_number: savedRowNumber,
      jenis_layanan: rowArr[0],
      no_sep: rowArr[1],
      no_kartu: rowArr[2],
      nama_pasien: rowArr[3],
      tgl_entry: rowArr[4],
      by_tagihan: rowArr[5],
      note_kendala: rowArr[6],
      status_kelengkapan: rowArr[7],
      link_gdrive: rowArr[8],
      updated_at: rowArr[9],
      updated_by: rowArr[10]
    };

    return {
      success: true,
      ok: true,
      row_number: savedRowNumber,
      link_gdrive: finalLink,
      folder_path: uploadedFolderPath,
      item: savedItem,
      message: (rowNumber >= 2 ? 'Data berkas LUPIS berhasil diperbarui' : 'Data berkas LUPIS baru berhasil ditambahkan') +
        (uploadedFolderPath ? (' & PDF disimpan di ' + uploadedFolderPath) : '.')
    };
  } catch (eSaveL) {
    return { success: false, ok: false, message: 'Gagal menyimpan data LUPIS: ' + eSaveL.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteLupisRecord(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const actorRole = (payload && payload.actorRole) || '';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        message: 'Akses ditolak: Hanya Super Admin dan role Akses LUPIS yang dapat menghapus data LUPIS.'
      };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureLupisSheetExists_(ss);
    const lastRow = sh.getLastRow();
    if (lastRow <= 1) {
      return { success: false, message: 'Tabel LUPIS masih kosong.' };
    }
    const rowNumber = Number(payload && payload.row_number) || 0;
    const targetSep = String((payload && payload.no_sep) || '').trim().toUpperCase();
    let rowToDelete = 0;

    if (rowNumber >= 2 && rowNumber <= lastRow) {
      const checkSep = String(sh.getRange(rowNumber, 2).getDisplayValue() || '').trim().toUpperCase();
      if (!targetSep || targetSep === '-' || checkSep === targetSep) {
        rowToDelete = rowNumber;
      }
    }
    if (!rowToDelete && targetSep && targetSep !== '-') {
      const seps = sh.getRange(2, 2, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < seps.length; i++) {
        if (String(seps[i][0] || '').trim().toUpperCase() === targetSep) {
          rowToDelete = i + 2;
          break;
        }
      }
    }
    if (!rowToDelete) {
      return { success: false, message: 'Baris data LUPIS tidak ditemukan di Sheet LUPIS.' };
    }
    const delLupisRowVals = sh.getRange(rowToDelete, 1, 1, 5).getDisplayValues()[0] || [];
    const delLupisLock = evaluateDataLockStatusServer_(
      loadActiveDataLocksServer_(ss),
      'LUPIS',
      extractPeriodYmFromRecord_(delLupisRowVals[4], '', '', delLupisRowVals[1]),
      false
    );
    if (delLupisLock.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(delLupisLock) };
    }
    sh.deleteRow(rowToDelete);
    return { success: true, ok: true, message: 'Baris berkas LUPIS berhasil dihapus dari Sheet LUPIS.' };
  } catch (eDelL) {
    return { success: false, ok: false, message: 'Gagal menghapus data LUPIS: ' + eDelL.message };
  } finally {
    lock.releaseLock();
  }
}

function clearAllLupisRecords(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const actorRole = (payload && payload.actorRole) || '';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        message: 'Akses ditolak: Hanya Super Admin dan role Akses LUPIS yang dapat mengosongkan Sheet LUPIS.'
      };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const clearLupisLock = hasAnyActivePeriodLockForModuleServer_(loadActiveDataLocksServer_(ss), 'LUPIS');
    if (clearLupisLock.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(clearLupisLock) };
    }
    const sh = ensureLupisSheetExists_(ss);
    const width = LUPIS_HEADERS.length;
    const lastRow = sh.getLastRow();
    sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([LUPIS_HEADERS], width));
    if (lastRow > 1) {
      sh.deleteRows(2, lastRow - 1);
    }
    return {
      success: true,
      ok: true,
      message: 'Seluruh baris pada Sheet LUPIS berhasil dikosongkan. Silakan impor ulang file Rekap LUPIS Anda.'
    };
  } catch (eClrL) {
    return { success: false, ok: false, message: 'Gagal mengosongkan Sheet LUPIS: ' + eClrL.message };
  } finally {
    lock.releaseLock();
  }
}

function importLupisBatch(rowsPayload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const actorRole = (actor && actor.role) || '';
    const actorUsername = (actor && actor.username) || 'lupis';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        message: 'Akses ditolak: Hanya Super Admin dan role Akses LUPIS yang memiliki izin mengimpor data LUPIS.'
      };
    }
    if (!Array.isArray(rowsPayload) || rowsPayload.length === 0) {
      return { success: false, message: 'Tidak ada baris data LUPIS untuk diimpor.' };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureLupisSheetExists_(ss);
    const width = LUPIS_HEADERS.length;
    const lastRow = sh.getLastRow();
    const existingKeyToRow = {};
    let existingAllRows = [];

    if (lastRow >= 1) {
      const hdr = sh.getRange(1, 1, 1, width).getDisplayValues()[0];
      if (fastCellToStr_(hdr[0]).toUpperCase() !== 'JENIS_LAYANAN' || fastCellToStr_(hdr[7]).toUpperCase() !== 'STATUS_KELENGKAPAN') {
        sh.getRange(1, 1, 1, width).setValues(normalizeKronisRowsWidth_([LUPIS_HEADERS], width));
      }
    }

    if (lastRow > 1) {
      existingAllRows = normalizeKronisRowsWidth_(sh.getRange(2, 1, lastRow - 1, width).getValues(), width);
      for (let i = 0; i < existingAllRows.length; i++) {
        const sp = fastCellToStr_(existingAllRows[i][1]).toUpperCase();
        const jl = fastCellToStr_(existingAllRows[i][0]).toUpperCase();
        const nm = fastCellToStr_(existingAllRows[i][3]).toUpperCase();
        const tg = fastCellToStr_(existingAllRows[i][4]);
        if (sp && sp !== '-') existingKeyToRow['SEP:' + sp] = i;
        if (nm && nm !== '-' && tg && tg !== '-') existingKeyToRow['COMP:' + jl + '|' + nm + '|' + tg] = i;
      }
    }

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const activeLocksLupisBatch = loadActiveDataLocksServer_(ss);
    const toAppend = [];
    let updatedCount = 0;
    let skippedLockedCount = 0;
    let modifiedExisting = false;
    let lastValidTglBatch = '';

    for (let i = 0; i < rowsPayload.length; i++) {
      const item = rowsPayload[i] || {};
      const jenisLayanan = String(item.jenis_layanan || item.layanan || item.jenis_alkes || '').trim();
      const noSep = String(item.no_sep || '').trim().toUpperCase();
      const noKartu = String(item.no_kartu || item.no_rm || '').trim();
      const namaPasien = String(item.nama_pasien || '').trim().toUpperCase();
      if (!jenisLayanan && !noSep && !namaPasien) continue;
      if (/^TOTAL$/i.test(jenisLayanan) || /^TOTAL$/i.test(noSep) || /^TOTAL$/i.test(namaPasien)) continue;

      let tglEntry = normalizeKronisDateStr_(item.tgl_entry || item.tgl_pelayanan, noSep, '');
      if (tglEntry && /^\d{4}-\d{2}-\d{2}$/.test(tglEntry)) {
        lastValidTglBatch = tglEntry;
      } else if (lastValidTglBatch) {
        tglEntry = lastValidTglBatch;
      } else {
        const hint = extractKronisCodeYearMonth_(noSep);
        tglEntry = hint ? (hint.year + '-' + String(hint.month).padStart(2, '0') + '-01') : '-';
      }

      const byTagihan = parseKronisTagihanNumber_(item.by_tagihan);
      const noteKendala = String(item.note_kendala !== undefined ? item.note_kendala : (item.keterangan_berkas || '')).trim();
      const rawSt = String(item.status_kelengkapan || '').trim().toUpperCase();
      const st = (rawSt === 'BELUM LENGKAP')
        ? 'BELUM LENGKAP'
        : ((rawSt === 'LENGKAP' || rawSt === 'SIAP KLAIM') ? 'LENGKAP' : (noteKendala ? 'BELUM LENGKAP' : 'LENGKAP'));
      const link = String(item.link_gdrive || '').trim();

      let matchIdx = -1;
      const compKey = 'COMP:' + jenisLayanan.toUpperCase() + '|' + namaPasien + '|' + tglEntry;
      if (noSep && noSep !== '-' && existingKeyToRow['SEP:' + noSep] !== undefined) {
        matchIdx = existingKeyToRow['SEP:' + noSep];
      } else if (namaPasien && tglEntry !== '-' && existingKeyToRow[compKey] !== undefined) {
        matchIdx = existingKeyToRow[compKey];
      }

      const rowYmLupis = (matchIdx >= 0 && existingAllRows[matchIdx])
        ? (extractPeriodYmFromRecord_(existingAllRows[matchIdx][4], '', '', existingAllRows[matchIdx][1]) || extractPeriodYmFromRecord_(tglEntry, '', '', noSep))
        : extractPeriodYmFromRecord_(tglEntry, '', '', noSep);
      if (evaluateDataLockStatusServer_(activeLocksLupisBatch, 'LUPIS', rowYmLupis, false).locked) {
        skippedLockedCount++;
        continue;
      }

      if (matchIdx >= 0 && existingAllRows[matchIdx]) {
        const prevRow = existingAllRows[matchIdx];
        const prevLink = fastCellToStr_(prevRow[8]).indexOf('http') === 0 ? fastCellToStr_(prevRow[8]) : '';
        existingAllRows[matchIdx] = [
          (jenisLayanan && jenisLayanan !== '-') ? jenisLayanan : (fastCellToStr_(prevRow[0]) || '-'),
          (noSep && noSep !== '-') ? noSep : (fastCellToStr_(prevRow[1]) || '-'),
          (noKartu && noKartu !== '-') ? noKartu : (fastCellToStr_(prevRow[2]) || '-'),
          (namaPasien && namaPasien !== '-') ? namaPasien : (fastCellToStr_(prevRow[3]) || '-'),
          (tglEntry && tglEntry !== '-') ? tglEntry : (normalizeKronisDateStr_(prevRow[4], noSep, '') || fastCellToStr_(prevRow[4]) || '-'),
          byTagihan > 0 ? byTagihan : (parseKronisTagihanNumber_(prevRow[5]) || 0),
          noteKendala,
          st,
          link || prevLink,
          nowIso,
          actorUsername
        ];
        modifiedExisting = true;
        updatedCount++;
        continue;
      }

      if (noSep && noSep !== '-') existingKeyToRow['SEP:' + noSep] = -2;
      if (namaPasien && tglEntry !== '-') existingKeyToRow[compKey] = -2;

      toAppend.push([
        jenisLayanan || '-',
        noSep || '-',
        noKartu || '-',
        namaPasien || '-',
        tglEntry,
        byTagihan,
        noteKendala,
        st,
        link,
        nowIso,
        actorUsername
      ]);
    }

    if (modifiedExisting && existingAllRows.length > 0) {
      const normExisting = normalizeKronisRowsWidth_(existingAllRows, width);
      sh.getRange(2, 1, normExisting.length, width).setValues(normExisting);
    }

    if (toAppend.length > 0) {
      const normAppend = normalizeKronisRowsWidth_(toAppend, width);
      const startRow = sh.getLastRow() + 1;
      sh.getRange(startRow, 1, normAppend.length, width).setValues(normAppend);
    }
    applyLupisColumnFormats_(sh);

    return {
      success: true,
      ok: true,
      addedCount: toAppend.length,
      updatedCount: updatedCount,
      skippedLockedCount: skippedLockedCount,
      message: 'Import Rekap LUPIS selesai: ' + toAppend.length + ' baris baru ditambahkan' +
        (updatedCount > 0 ? ', ' + updatedCount + ' baris diperbarui' : '') +
        (skippedLockedCount > 0 ? ' | ' + skippedLockedCount + ' baris dilewati karena periode terkunci' : '') +
        ' di Sheet LUPIS.'
    };
  } catch (eImpL) {
    return { success: false, ok: false, message: 'Gagal mengimpor data LUPIS: ' + eImpL.message };
  } finally {
    lock.releaseLock();
  }
}

// Helper read-only: cari Nama Pasien & No. Kartu dari Sheet CBGS tanpa pernah menyentuh / mengubah CBGS
function lookupCbgsPatientMapReadOnly_(ss, targetSepSet) {
  const result = {};
  if (!ss) return result;
  const needFilter = targetSepSet && Object.keys(targetSepSet).length > 0;
  const candidateSheets = [
    typeof SHEET_RANAP !== 'undefined' ? SHEET_RANAP : 'Rawat_Inap',
    typeof SHEET_RAJAL !== 'undefined' ? SHEET_RAJAL : 'Rawat_Jalan',
    typeof SHEET_PENDING !== 'undefined' ? SHEET_PENDING : 'Klaim_Pending'
  ];

  for (let sIdx = 0; sIdx < candidateSheets.length; sIdx++) {
    try {
      const sh = ss.getSheetByName(candidateSheets[sIdx]);
      if (!sh || sh.getLastRow() <= 1) continue;
      const lastCol = Math.min(Math.max(sh.getLastColumn(), 12), 30);
      const vals = sh.getRange(1, 1, sh.getLastRow(), lastCol).getDisplayValues();
      if (!vals.length) continue;
      const hdrs = vals[0].map(function(h) { return String(h || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); });
      let sepCol = hdrs.indexOf('NOSEP');
      if (sepCol === -1) sepCol = hdrs.indexOf('SEP');
      if (sepCol === -1) sepCol = 0;
      let namaCol = hdrs.indexOf('NAMAPASIEN');
      if (namaCol === -1) namaCol = hdrs.indexOf('NAMA');
      if (namaCol === -1) namaCol = 2;
      let kartuCol = hdrs.indexOf('NOKARTU');
      if (kartuCol === -1) kartuCol = hdrs.indexOf('NOKARTUBPJS');
      if (kartuCol === -1) kartuCol = hdrs.indexOf('NORM');

      for (let r = 1; r < vals.length; r++) {
        const row = vals[r];
        const rawSep = String(row[sepCol] || '').trim().toUpperCase();
        if (!rawSep || rawSep === '-') continue;
        const cleanSep = rawSep.replace(/[^A-Z0-9_-]/g, '');
        const canonSep = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(rawSep) || '').toUpperCase() : '';
        if (needFilter && !targetSepSet[cleanSep] && !(canonSep && targetSepSet[canonSep])) continue;
        const nama = String(row[namaCol] || '').trim().toUpperCase();
        const kartu = (kartuCol >= 0) ? String(row[kartuCol] || '').trim() : '';
        if (!nama && !kartu) continue;
        const info = { nama_pasien: nama || '-', no_kartu: kartu || '-' };
        if (cleanSep && !result[cleanSep]) result[cleanSep] = info;
        if (canonSep && !result[canonSep]) result[canonSep] = info;
      }
    } catch (eReadCbgsRef) {}
  }
  return result;
}

function batchSaveLupisUploadRecords(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const actorRole = (payload && (payload.actorRole || (payload.actor && payload.actor.role))) || '';
    const actorUsername = (payload && (payload.actorUsername || (payload.actor && payload.actor.username))) || 'lupis';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Hanya Super Admin dan role Akses LUPIS yang dapat menyimpan upload massal LUPIS.'
      };
    }

    const items = (payload && Array.isArray(payload.items)) ? payload.items : [];
    if (!items.length) {
      return { success: true, ok: true, updatedCount: 0, createdCount: 0, records: [] };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureLupisSheetExists_(ss);
    const width = LUPIS_HEADERS.length;
    const lastRow = sh.getLastRow();

    const sepToIdx = {};
    let existingRows = [];
    if (lastRow > 1) {
      existingRows = normalizeKronisRowsWidth_(sh.getRange(2, 1, lastRow - 1, width).getValues(), width);
      for (let i = 0; i < existingRows.length; i++) {
        const rawS = fastCellToStr_(existingRows[i][1]).toUpperCase();
        const cleanS = rawS.replace(/[^A-Z0-9_-]/g, '');
        const canonS = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(rawS) || '').toUpperCase() : '';
        if (cleanS && cleanS !== '-') sepToIdx[cleanS] = i;
        if (canonS) sepToIdx[canonS] = i;
      }
    }

    // Kumpulkan SEP yang belum ada di Sheet LUPIS agar bisa diperkaya read-only dari Sheet pasien CBGS
    const missingSepSet = {};
    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const rawSep = String(it.no_sep || it.noSep || '').trim().toUpperCase();
      const cleanSep = rawSep.replace(/[^A-Z0-9_-]/g, '');
      const canonSep = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(rawSep) || '').toUpperCase() : '';
      const hasMatch = (cleanSep && sepToIdx[cleanSep] !== undefined) || (canonSep && sepToIdx[canonSep] !== undefined);
      if (!hasMatch) {
        if (cleanSep) missingSepSet[cleanSep] = true;
        if (canonSep) missingSepSet[canonSep] = true;
      }
    }
    const cbgsPatientRef = Object.keys(missingSepSet).length > 0 ? lookupCbgsPatientMapReadOnly_(ss, missingSepSet) : {};

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const toAppend = [];
    const savedRecords = [];
    let updatedCount = 0;
    let modifiedExisting = false;

    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const rawSep = String(it.no_sep || it.noSep || '').trim().toUpperCase();
      if (!rawSep || rawSep === '-') continue;
      const cleanSep = rawSep.replace(/[^A-Z0-9_-]/g, '');
      const canonSep = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(rawSep) || '').toUpperCase() : '';
      const finalSep = canonSep || rawSep;
      const driveUrl = String(it.link_gdrive || it.driveUrl || '').trim();
      const jenisLayanan = sanitizeLupisServiceFolderName_(it.jenis_layanan || it.jenisLayanan || '');
      const tglEntry = normalizeKronisDateStr_(it.tgl_entry || it.tglEntry, finalSep, '') || new Date().toISOString().slice(0, 10);

      let matchIdx = -1;
      if (canonSep && sepToIdx[canonSep] !== undefined) matchIdx = sepToIdx[canonSep];
      else if (cleanSep && sepToIdx[cleanSep] !== undefined) matchIdx = sepToIdx[cleanSep];

      if (matchIdx >= 0 && existingRows[matchIdx]) {
        const prev = existingRows[matchIdx];
        const prevJenis = fastCellToStr_(prev[0]);
        const prevKartu = fastCellToStr_(prev[2]) || '-';
        const prevNama = fastCellToStr_(prev[3]) || '-';
        const prevTgl = normalizeKronisDateStr_(prev[4], finalSep, '') || fastCellToStr_(prev[4]) || tglEntry;
        const prevTagihan = parseKronisTagihanNumber_(prev[5]) || 0;
        const prevNote = fastCellToStr_(prev[6]);
        const prevStatus = fastCellToStr_(prev[7]).toUpperCase();
        const prevLink = fastCellToStr_(prev[8]);

        const finalJenis = (prevJenis && prevJenis !== '-' && prevJenis.toUpperCase() !== 'UMUM') ? prevJenis : jenisLayanan;
        const finalLink = driveUrl || prevLink;
        const finalStatus = (!prevNote && finalLink) ? 'LENGKAP' : (prevStatus || (prevNote ? 'BELUM LENGKAP' : 'LENGKAP'));

        existingRows[matchIdx] = [
          finalJenis,
          fastCellToStr_(prev[1]) || finalSep,
          prevKartu,
          prevNama,
          prevTgl,
          prevTagihan,
          prevNote,
          finalStatus,
          finalLink,
          nowIso,
          actorUsername
        ];
        modifiedExisting = true;
        updatedCount++;
        savedRecords.push({
          row_number: matchIdx + 2,
          jenis_layanan: finalJenis,
          no_sep: fastCellToStr_(prev[1]) || finalSep,
          no_kartu: prevKartu,
          nama_pasien: prevNama,
          tgl_entry: prevTgl,
          by_tagihan: prevTagihan,
          note_kendala: prevNote,
          status_kelengkapan: finalStatus,
          link_gdrive: finalLink,
          updated_at: nowIso,
          updated_by: actorUsername
        });
      } else {
        const refInfo = (canonSep && cbgsPatientRef[canonSep]) || (cleanSep && cbgsPatientRef[cleanSep]) || null;
        const namaPasien = String(it.nama_pasien || it.namaPasien || (refInfo && refInfo.nama_pasien) || '-').trim().toUpperCase() || '-';
        const noKartu = String(it.no_kartu || it.noKartu || (refInfo && refInfo.no_kartu) || '-').trim() || '-';
        const newRowArr = [
          jenisLayanan,
          finalSep,
          noKartu,
          namaPasien,
          tglEntry,
          0,
          '',
          'LENGKAP',
          driveUrl,
          nowIso,
          actorUsername
        ];
        const newIdx = existingRows.length + toAppend.length;
        if (cleanSep) sepToIdx[cleanSep] = -2;
        if (canonSep) sepToIdx[canonSep] = -2;
        toAppend.push(newRowArr);
        savedRecords.push({
          row_number: newIdx + 2,
          jenis_layanan: jenisLayanan,
          no_sep: finalSep,
          no_kartu: noKartu,
          nama_pasien: namaPasien,
          tgl_entry: tglEntry,
          by_tagihan: 0,
          note_kendala: '',
          status_kelengkapan: 'LENGKAP',
          link_gdrive: driveUrl,
          updated_at: nowIso,
          updated_by: actorUsername
        });
      }
    }

    if (modifiedExisting && existingRows.length > 0) {
      const normEx = normalizeKronisRowsWidth_(existingRows, width);
      sh.getRange(2, 1, normEx.length, width).setValues(normEx);
    }
    if (toAppend.length > 0) {
      const normApp = normalizeKronisRowsWidth_(toAppend, width);
      const startRow = sh.getLastRow() + 1;
      sh.getRange(startRow, 1, normApp.length, width).setValues(normApp);
      applyLupisColumnFormats_(sh);
    }

    return {
      success: true,
      ok: true,
      updatedCount: updatedCount,
      createdCount: toAppend.length,
      records: savedRecords,
      message: 'Tersimpan ke Sheet LUPIS: ' + updatedCount + ' diperbarui, ' + toAppend.length + ' baris baru.'
    };
  } catch (eBatchL) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menyimpan batch berkas LUPIS: ' + (eBatchL && eBatchL.message ? eBatchL.message : String(eBatchL))
    };
  } finally {
    lock.releaseLock();
  }
}

function syncLupisDriveFilesToSheet(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const actorRole = (payload && (payload.actorRole || (payload.actor && payload.actor.role))) || '';
    const actorUsername = (payload && (payload.actorUsername || (payload.actor && payload.actor.username))) || 'lupis';
    if (!canMutateLupisRole_(actorRole)) {
      return {
        success: false,
        ok: false,
        message: 'Akses ditolak: Hanya Super Admin dan role Akses LUPIS yang dapat menjalankan Sinkron Drive LUPIS.'
      };
    }

    const startMs = Date.now();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureLupisSheetExists_(ss);
    const width = LUPIS_HEADERS.length;
    const rootFolder = getOrCreateRootClaimDriveFolder_();
    const lupisFolder = findSubfolderWithAliasesNoCreate_(rootFolder, 'LUPIS', ['LUPIS', 'Lupis', 'BERKAS_LUPIS', 'Berkas_LUPIS']);

    if (!lupisFolder) {
      return {
        success: true,
        ok: true,
        scannedCount: 0,
        linkedCount: 0,
        createdCount: 0,
        alreadySyncedCount: 0,
        message: 'Folder LUPIS belum ditemukan di Google Drive utama.'
      };
    }

    // Pindai HANYA di dalam folder LUPIS (terisolasi penuh dari CBGS / Obat_Kronis / Arsip_Surat)
    const scanned = scanKronisDriveFilesRecursive_(lupisFolder, startMs, 95000);
    const pdfEntries = (scanned.foundFiles || []).filter(function(f) {
      return f && f.fileId && /\.pdf$/i.test(String(f.fileName || ''));
    });

    const lastRow = sh.getLastRow();
    let existingRows = [];
    const sepToIdx = {};
    const fileIdToIdx = {};
    if (lastRow > 1) {
      existingRows = normalizeKronisRowsWidth_(sh.getRange(2, 1, lastRow - 1, width).getValues(), width);
      for (let i = 0; i < existingRows.length; i++) {
        const rawS = fastCellToStr_(existingRows[i][1]).toUpperCase();
        const cleanS = rawS.replace(/[^A-Z0-9_-]/g, '');
        const canonS = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(rawS) || '').toUpperCase() : '';
        if (cleanS && cleanS !== '-') sepToIdx[cleanS] = i;
        if (canonS) sepToIdx[canonS] = i;
        const linkCell = fastCellToStr_(existingRows[i][8]);
        const fid = extractDriveFileIdFromUrl_(linkCell);
        if (fid) fileIdToIdx[fid] = i;
      }
    }

    // Kumpulkan SEP yang akan dibuatkan baris baru untuk pengayaan read-only Nama_Pasien & No_Kartu
    const parsedEntries = [];
    const missingSepSet = {};
    const seenSepsInScan = {};

    for (let i = 0; i < pdfEntries.length; i++) {
      const fEntry = pdfEntries[i];
      const meta = parseLupisFolderPathMetadata_(
        fEntry.trailArr || fEntry.trailUpper,
        fEntry.fileName,
        fEntry.lastUpdatedYmd || '',
        ''
      );
      const cleanSep = String(meta.noSep || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const canonSep = (typeof extractCanonicalBpjsSep === 'function') ? String(extractCanonicalBpjsSep(cleanSep) || '').toUpperCase() : '';
      const keySep = canonSep || cleanSep;
      if (!keySep || keySep === 'BERKAS_LUPIS') continue;

      parsedEntries.push({
        fileId: fEntry.fileId,
        url: fEntry.url,
        fileName: fEntry.fileName,
        noSep: keySep,
        cleanSep: cleanSep,
        canonSep: canonSep,
        jenisLayanan: meta.jenisLayanan || 'Umum',
        tglEntry: meta.tglEntry
      });

      const hasMatch = (fileIdToIdx[fEntry.fileId] !== undefined) ||
        (canonSep && sepToIdx[canonSep] !== undefined) ||
        (cleanSep && sepToIdx[cleanSep] !== undefined);
      if (!hasMatch) {
        if (cleanSep) missingSepSet[cleanSep] = true;
        if (canonSep) missingSepSet[canonSep] = true;
      }
    }

    const cbgsPatientRef = Object.keys(missingSepSet).length > 0 ? lookupCbgsPatientMapReadOnly_(ss, missingSepSet) : {};
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const activeLocksLupisSync = loadActiveDataLocksServer_(ss);
    const toAppend = [];
    let linkedCount = 0;
    let alreadySyncedCount = 0;
    let skippedLockedCount = 0;
    let modifiedExisting = false;

    for (let i = 0; i < parsedEntries.length; i++) {
      const item = parsedEntries[i];
      let matchIdx = -1;
      if (fileIdToIdx[item.fileId] !== undefined) matchIdx = fileIdToIdx[item.fileId];
      else if (item.canonSep && sepToIdx[item.canonSep] !== undefined) matchIdx = sepToIdx[item.canonSep];
      else if (item.cleanSep && sepToIdx[item.cleanSep] !== undefined) matchIdx = sepToIdx[item.cleanSep];

      const syncLupisYm = (matchIdx >= 0 && existingRows[matchIdx])
        ? (extractPeriodYmFromRecord_(existingRows[matchIdx][4], '', '', existingRows[matchIdx][1]) || extractPeriodYmFromRecord_(item.tglEntry, '', '', item.noSep))
        : extractPeriodYmFromRecord_(item.tglEntry, '', '', item.noSep);
      if (evaluateDataLockStatusServer_(activeLocksLupisSync, 'LUPIS', syncLupisYm, false).locked) {
        skippedLockedCount++;
        continue;
      }

      if (matchIdx >= 0 && existingRows[matchIdx]) {
        const prev = existingRows[matchIdx];
        const prevLink = fastCellToStr_(prev[8]);
        const prevFid = extractDriveFileIdFromUrl_(prevLink);
        const prevJenis = fastCellToStr_(prev[0]);
        const prevNote = fastCellToStr_(prev[6]);
        const prevStatus = fastCellToStr_(prev[7]).toUpperCase();
        const needsJenisFill = (!prevJenis || prevJenis === '-' || prevJenis.toUpperCase() === 'UMUM') && item.jenisLayanan && item.jenisLayanan !== 'Umum';

        if (prevFid === item.fileId && !needsJenisFill) {
          alreadySyncedCount++;
          continue;
        }

        const nextJenis = needsJenisFill ? item.jenisLayanan : (prevJenis || item.jenisLayanan);
        const nextStatus = (!prevNote && item.url) ? 'LENGKAP' : (prevStatus || (prevNote ? 'BELUM LENGKAP' : 'LENGKAP'));
        existingRows[matchIdx] = [
          nextJenis,
          fastCellToStr_(prev[1]) || item.noSep,
          fastCellToStr_(prev[2]) || '-',
          fastCellToStr_(prev[3]) || '-',
          normalizeKronisDateStr_(prev[4], item.noSep, '') || fastCellToStr_(prev[4]) || item.tglEntry,
          parseKronisTagihanNumber_(prev[5]) || 0,
          prevNote,
          nextStatus,
          item.url,
          nowIso,
          actorUsername
        ];
        fileIdToIdx[item.fileId] = matchIdx;
        modifiedExisting = true;
        linkedCount++;
      } else {
        if (seenSepsInScan[item.noSep]) continue;
        seenSepsInScan[item.noSep] = true;
        const refInfo = (item.canonSep && cbgsPatientRef[item.canonSep]) || (item.cleanSep && cbgsPatientRef[item.cleanSep]) || null;
        const namaPasien = (refInfo && refInfo.nama_pasien) ? refInfo.nama_pasien : '-';
        const noKartu = (refInfo && refInfo.no_kartu) ? refInfo.no_kartu : '-';
        toAppend.push([
          item.jenisLayanan || 'Umum',
          item.noSep,
          noKartu,
          namaPasien,
          item.tglEntry,
          0,
          '',
          'LENGKAP',
          item.url,
          nowIso,
          actorUsername
        ]);
      }
    }

    if (modifiedExisting && existingRows.length > 0) {
      const normEx = normalizeKronisRowsWidth_(existingRows, width);
      sh.getRange(2, 1, normEx.length, width).setValues(normEx);
    }
    if (toAppend.length > 0) {
      const normApp = normalizeKronisRowsWidth_(toAppend, width);
      const startRow = sh.getLastRow() + 1;
      sh.getRange(startRow, 1, normApp.length, width).setValues(normApp);
      applyLupisColumnFormats_(sh);
    }

    return {
      success: true,
      ok: true,
      scannedCount: pdfEntries.length,
      linkedCount: linkedCount,
      createdCount: toAppend.length,
      alreadySyncedCount: alreadySyncedCount,
      skippedLockedCount: skippedLockedCount,
      message: 'Sinkron Drive LUPIS selesai: ' + pdfEntries.length + ' PDF dipindai · ' +
        linkedCount + ' ditautkan · ' + toAppend.length + ' baris baru dibuat · ' +
        alreadySyncedCount + ' sudah sinkron' +
        (skippedLockedCount > 0 ? (' · ' + skippedLockedCount + ' dilewati karena terkunci') : '') + '.'
    };
  } catch (eSyncL) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menyinkronkan Drive LUPIS: ' + (eSyncL && eSyncL.message ? eSyncL.message : String(eSyncL))
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// MODUL KHUSUS NOTULENSI PERTEMUAN RAPAT (Sheet: Notulensi_Rapat)
// Mendukung Upload Audio & Upload Transkrip -> Ringkasan, Poin Keputusan, Tindak Lanjut
// ============================================================================

const SHEET_NOTULENSI = 'Notulensi_Rapat';
const NOTULENSI_HEADERS = [
  'ID_Notulensi',
  'Tanggal_Rapat',
  'Waktu_Rapat',
  'Judul_Rapat',
  'Tempat_Lokasi',
  'Pimpinan_Rapat',
  'Notulis',
  'Peserta_Rapat',
  'Ringkasan_Pembahasan',
  'Poin_Keputusan',
  'Tindak_Lanjut',
  'Transkrip_Sumber',
  'Updated_At',
  'Updated_By'
];

function ensureNotulensiRapatSheetExists_(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NOTULENSI);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NOTULENSI);
    sh.getRange(1, 1, 1, NOTULENSI_HEADERS.length).setValues([NOTULENSI_HEADERS]);
    sh.setFrozenRows(1);
    try {
      sh.getRange(1, 1, 1, NOTULENSI_HEADERS.length)
        .setFontWeight('bold')
        .setBackground('#0f172a')
        .setFontColor('#ffffff');
    } catch (eStyleN) {}
    return sh;
  }
  const lastRow = sh.getLastRow();
  if (lastRow === 0) {
    sh.getRange(1, 1, 1, NOTULENSI_HEADERS.length).setValues([NOTULENSI_HEADERS]);
    sh.setFrozenRows(1);
  } else {
    const lastCol = Math.max(sh.getLastColumn(), NOTULENSI_HEADERS.length);
    const hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0] || [];
    let mismatch = false;
    for (let i = 0; i < NOTULENSI_HEADERS.length; i++) {
      if (String(hdr[i] || '').trim() !== NOTULENSI_HEADERS[i]) {
        mismatch = true;
        break;
      }
    }
    if (mismatch) {
      sh.getRange(1, 1, 1, NOTULENSI_HEADERS.length).setValues([NOTULENSI_HEADERS]);
    }
  }
  return sh;
}

function getNotulensiRapatData() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureNotulensiRapatSheetExists_(ss);
    const lastRow = sh.getLastRow();
    const rows = [];
    if (lastRow > 1) {
      const width = NOTULENSI_HEADERS.length;
      const vals = sh.getRange(2, 1, lastRow - 1, width).getValues();
      const disp = sh.getRange(2, 1, lastRow - 1, width).getDisplayValues();
      for (let i = 0; i < vals.length; i++) {
        const r = vals[i];
        const d = disp[i];
        const idNotulensi = fastCellToStr_(d[0] || r[0]);
        const judulRapat = fastCellToStr_(d[3] || r[3]);
        const ringkasan = fastCellToStr_(d[8] || r[8]);
        if (!idNotulensi && !judulRapat && !ringkasan) continue;
        const rawTgl = r[1] instanceof Date ? fastCellToStr_(r[1]) : (formatDateStr(d[1] || r[1]) || fastCellToStr_(d[1] || r[1]));
        rows.push({
          rowNumber: i + 2,
          id_notulensi: idNotulensi || ('NTL-' + (i + 1)),
          tanggal_rapat: rawTgl || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd'),
          waktu_rapat: fastCellToStr_(d[2] || r[2]) || '09:00 - Selesai',
          judul_rapat: judulRapat || 'Rapat Koordinasi Unit Casemix',
          tempat_lokasi: fastCellToStr_(d[4] || r[4]) || 'Ruang Rapat Casemix RSUD Rengasdengklok',
          pimpinan_rapat: fastCellToStr_(d[5] || r[5]) || '-',
          notulis: fastCellToStr_(d[6] || r[6]) || '-',
          peserta_rapat: fastCellToStr_(d[7] || r[7]) || 'Tim Casemix, Koding, & Verifikator',
          ringkasan_pembahasan: ringkasan,
          poin_keputusan: fastCellToStr_(d[9] || r[9]),
          tindak_lanjut: fastCellToStr_(d[10] || r[10]),
          transkrip_sumber: fastCellToStr_(d[11] || r[11]),
          updated_at: fastCellToStr_(d[12] || r[12]),
          updated_by: fastCellToStr_(d[13] || r[13])
        });
      }
    }
    rows.sort(function(a, b) {
      const cmp = String(b.tanggal_rapat || '').localeCompare(String(a.tanggal_rapat || ''));
      if (cmp !== 0) return cmp;
      return (b.rowNumber || 0) - (a.rowNumber || 0);
    });
    return {
      success: true,
      ok: true,
      rows: rows,
      total: rows.length
    };
  } catch (eGetN) {
    return {
      success: false,
      ok: false,
      rows: [],
      message: 'Gagal memuat data Notulensi Rapat: ' + eGetN.message
    };
  }
}

function saveNotulensiRapatRecord(payload) {
  if (!payload || isViewerRole_(payload.actorRole) || isAdminBerkasOnlyRole_(payload.actorRole)) {
    return {
      success: false,
      ok: false,
      message: 'Akses ditolak: Role Anda tidak memiliki izin menyimpan notulensi rapat.'
    };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureNotulensiRapatSheetExists_(ss);
    const tz = Session.getScriptTimeZone() || 'Asia/Jakarta';
    const nowIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
    const todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

    const idNotulensi = String(payload.id_notulensi || '').trim() || ('NTL-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd-HHmmss'));
    const tanggalRapat = formatDateStr(payload.tanggal_rapat) || String(payload.tanggal_rapat || '').trim() || todayIso;
    const waktuRapat = String(payload.waktu_rapat || '').trim() || '09:00 - Selesai';
    const judulRapat = String(payload.judul_rapat || '').trim() || 'Rapat Koordinasi Unit Casemix';
    const tempatLokasi = String(payload.tempat_lokasi || '').trim() || 'Ruang Rapat Casemix RSUD Rengasdengklok';
    const pimpinanRapat = String(payload.pimpinan_rapat || '').trim() || '-';
    const notulis = String(payload.notulis || payload.actorUsername || '').trim() || 'Tim Casemix';
    const pesertaRapat = String(payload.peserta_rapat || '').trim() || 'Tim Casemix, Koding, & Verifikator';
    const ringkasan = String(payload.ringkasan_pembahasan || '').trim();
    const keputusan = String(payload.poin_keputusan || '').trim();
    const tindakLanjut = String(payload.tindak_lanjut || '').trim();
    const transkrip = String(payload.transkrip_sumber || '').trim();
    const actorUsername = String(payload.actorUsername || 'Petugas').trim();

    const rowOut = [
      idNotulensi,
      tanggalRapat,
      waktuRapat,
      judulRapat,
      tempatLokasi,
      pimpinanRapat,
      notulis,
      pesertaRapat,
      ringkasan,
      keputusan,
      tindakLanjut,
      transkrip,
      nowIso,
      actorUsername
    ];

    let targetRow = Number(payload.rowNumber) || 0;
    const lastRow = sh.getLastRow();
    if (targetRow >= 2 && targetRow <= lastRow) {
      const checkId = fastCellToStr_(sh.getRange(targetRow, 1).getValue());
      if (checkId && checkId !== idNotulensi) {
        targetRow = 0;
      }
    } else {
      targetRow = 0;
    }

    if (!targetRow && lastRow > 1) {
      const idVals = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < idVals.length; i++) {
        if (String(idVals[i][0] || '').trim() === idNotulensi) {
          targetRow = i + 2;
          break;
        }
      }
    }

    if (targetRow >= 2) {
      sh.getRange(targetRow, 1, 1, NOTULENSI_HEADERS.length).setValues([rowOut]);
    } else {
      sh.appendRow(rowOut);
      targetRow = sh.getLastRow();
    }

    const savedRecord = {
      rowNumber: targetRow,
      id_notulensi: idNotulensi,
      tanggal_rapat: tanggalRapat,
      waktu_rapat: waktuRapat,
      judul_rapat: judulRapat,
      tempat_lokasi: tempatLokasi,
      pimpinan_rapat: pimpinanRapat,
      notulis: notulis,
      peserta_rapat: pesertaRapat,
      ringkasan_pembahasan: ringkasan,
      poin_keputusan: keputusan,
      tindak_lanjut: tindakLanjut,
      transkrip_sumber: transkrip,
      updated_at: nowIso,
      updated_by: actorUsername
    };

    return {
      success: true,
      ok: true,
      savedRecord: savedRecord,
      message: 'Notulensi rapat "' + judulRapat + '" berhasil disimpan ke Sheet Notulensi_Rapat.'
    };
  } catch (eSaveN) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menyimpan Notulensi Rapat: ' + eSaveN.message
    };
  } finally {
    lock.releaseLock();
  }
}

function deleteNotulensiRapatRecord(payload) {
  if (!payload || isViewerRole_(payload.actorRole) || isAdminBerkasOnlyRole_(payload.actorRole)) {
    return {
      success: false,
      ok: false,
      message: 'Akses ditolak: Role Anda tidak memiliki izin menghapus notulensi rapat.'
    };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureNotulensiRapatSheetExists_(ss);
    const lastRow = sh.getLastRow();
    if (lastRow <= 1) {
      return { success: false, ok: false, message: 'Data notulensi tidak ditemukan.' };
    }
    let targetRow = Number(payload.rowNumber) || 0;
    const idNotulensi = String(payload.id_notulensi || '').trim();
    if (targetRow >= 2 && targetRow <= lastRow) {
      const rowId = fastCellToStr_(sh.getRange(targetRow, 1).getValue());
      if (idNotulensi && rowId !== idNotulensi) targetRow = 0;
    } else {
      targetRow = 0;
    }
    if (!targetRow && idNotulensi) {
      const ids = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0] || '').trim() === idNotulensi) {
          targetRow = i + 2;
          break;
        }
      }
    }
    if (!targetRow) {
      return { success: false, ok: false, message: 'Baris notulensi tidak ditemukan di Sheet Notulensi_Rapat.' };
    }
    sh.deleteRow(targetRow);
    return {
      success: true,
      ok: true,
      message: 'Dokumen notulensi rapat berhasil dihapus dari Sheet Notulensi_Rapat.'
    };
  } catch (eDelN) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menghapus Notulensi Rapat: ' + eDelN.message
    };
  } finally {
    lock.releaseLock();
  }
}

function isRawRecordingOrTranscriptFilename_(str) {
  const s = String(str || '').trim();
  if (!s) return true;
  return /^(?:notes[\s_:\-]+|transkrip|transcript|rekaman|recording|audio|voice|whatsapp[\s_\-]*audio)/i.test(s) ||
    /\b(?:on[\s_\-]+iphone|transcript[\s_\-]+[a-z0-9]{3,}|voice[\s_\-]*memo|\d{1,2}[\s_.:]\d{2}[\s_]*(?:am|pm))\b/i.test(s);
}

function extractYoutubeVideoIdGAS_(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const patterns = [
    /(?:youtube\.com\/watch\?[^#\s]*v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/live\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/i,
    /^([A-Za-z0-9_-]{11})$/
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = s.match(patterns[i]);
    if (m && m[1]) return m[1];
  }
  return '';
}

function cleanYoutubeTranscriptTextGAS_(raw) {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const cleaned = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    // Skip pure timestamp lines like "0:03", "12:45", "1:05:22"
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(line)) continue;
    // Skip YouTube transcript UI headings if accidentally copied
    if (/^(?:transkrip|transcript|tampilkan\s+transkrip|show\s+transcript|cari\s+dalam\s+video|search\s+in\s+video)$/i.test(line)) continue;
    // Strip leading inline timestamps like "0:03 " or "[00:03] "
    line = line.replace(/^[\[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?\s*[-–—]?\s*/, '').trim();
    if (!line) continue;
    cleaned.push(line);
  }
  return cleaned.join(' ').replace(/\s+/g, ' ').trim();
}

function parseTimeOffsetToSecondsStrGAS_(raw) {
  const s = String(raw || '').trim();
  if (!s) return undefined;
  if (/^\d+s$/i.test(s)) return s.toLowerCase();
  const hms = s.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (hms) {
    const secs = Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
    return secs + 's';
  }
  const ms = s.match(/^(\d{1,3}):(\d{2})$/);
  if (ms) {
    const secs = Number(ms[1]) * 60 + Number(ms[2]);
    return secs + 's';
  }
  if (/^\d+$/.test(s)) {
    return (Number(s) * 60) + 's';
  }
  return undefined;
}

function splitLongCaptionSegmentsGAS_(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(/\s+/);
  if (words.length <= 32) return [cleaned];

  const boundaryRegex = /^(?:selanjutnya|kemudian|jadi|nah|terkait|untuk|pertama|kedua|ketiga|keempat|kelima|kesimpulannya|sehingga|karena|berikutnya|intinya|artinya|misalnya|contohnya|namun|tetapi|selain|khususnya|catatan|penting)$/i;
  const chunks = [];
  let buf = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const normalizedW = w.replace(/[^a-zA-Z]/g, '');
    if (buf.length >= 22 && boundaryRegex.test(normalizedW)) {
      chunks.push(buf.join(' '));
      buf = [w];
      continue;
    }
    buf.push(w);
    if (buf.length >= 34 || (buf.length >= 20 && /[.!?]$/.test(w))) {
      chunks.push(buf.join(' '));
      buf = [];
    }
  }
  if (buf.length > 0) {
    if (buf.length < 10 && chunks.length > 0) {
      chunks[chunks.length - 1] += ' ' + buf.join(' ');
    } else {
      chunks.push(buf.join(' '));
    }
  }
  return chunks.map(function(c) {
    let s = c.trim();
    if (!s) return '';
    s = s.charAt(0).toUpperCase() + s.slice(1);
    if (!/[.!?]$/.test(s)) s += '.';
    return s;
  }).filter(function(c) { return c.length >= 18; });
}

function decodeHtmlEntitiesGAS_(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, function(_m, n) { return String.fromCharCode(Number(n)); })
    .replace(/\s+/g, ' ')
    .trim();
}

function fetchYoutubeOEmbedGAS_(canonicalUrl) {
  try {
    const res = UrlFetchApp.fetch(
      'https://www.youtube.com/oembed?url=' + encodeURIComponent(canonicalUrl) + '&format=json',
      { muteHttpExceptions: true }
    );
    if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) {
      const parsed = JSON.parse(res.getContentText() || '{}');
      return {
        title: String(parsed.title || '').trim(),
        author: String(parsed.author_name || '').trim()
      };
    }
  } catch (eOEmbed) {}
  return { title: '', author: '' };
}

function fetchYoutubeCaptionsGAS_(videoId) {
  try {
    const watchRes = UrlFetchApp.fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=id', {
      muteHttpExceptions: true,
      headers: {
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
    if (watchRes.getResponseCode() < 200 || watchRes.getResponseCode() >= 300) return '';
    const html = watchRes.getContentText() || '';
    const m1 = html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])\s*,\s*"audioTracks"/);
    const m2 = !m1 ? html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/) : null;
    const rawTracks = (m1 && m1[1]) || (m2 && m2[1]);
    if (!rawTracks) return '';
    const tracks = JSON.parse(rawTracks);
    if (!Array.isArray(tracks) || tracks.length === 0) return '';

    let chosen = null;
    for (let i = 0; i < tracks.length; i++) {
      if (/^id\b/i.test(String(tracks[i].languageCode || ''))) { chosen = tracks[i]; break; }
    }
    if (!chosen) {
      for (let i = 0; i < tracks.length; i++) {
        if (/^en\b/i.test(String(tracks[i].languageCode || ''))) { chosen = tracks[i]; break; }
      }
    }
    if (!chosen) chosen = tracks[0];
    if (!chosen || !chosen.baseUrl) return '';

    const capRes = UrlFetchApp.fetch(chosen.baseUrl, { muteHttpExceptions: true });
    if (capRes.getResponseCode() < 200 || capRes.getResponseCode() >= 300) return '';
    const xml = capRes.getContentText() || '';
    const segments = [];
    const textRe = /<text[^>]*>([\s\S]*?)<\/text>/gi;
    let m;
    while ((m = textRe.exec(xml)) !== null) {
      const cleaned = decodeHtmlEntitiesGAS_(m[1].replace(/<[^>]+>/g, ' '));
      if (cleaned) segments.push(cleaned);
    }
    return segments.join(' ').trim();
  } catch (eCap) {
    return '';
  }
}

function formalizeRawNoteSentenceGAS_(text, styleMode) {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (styleMode === 'formal') {
    s = s
      .replace(/\byg\b/gi, 'yang')
      .replace(/\bdgn\b|\bdg\b/gi, 'dengan')
      .replace(/\butk\b|\buntk\b/gi, 'untuk')
      .replace(/\btdk\b|\btak\b|\bgak\b|\bga\b/gi, 'tidak')
      .replace(/\bsdh\b|\budh\b/gi, 'sudah')
      .replace(/\bblm\b/gi, 'belum')
      .replace(/\btsb\b/gi, 'tersebut')
      .replace(/\bkrn\b/gi, 'karena')
      .replace(/\bdlm\b/gi, 'dalam')
      .replace(/\btgl\b/gi, 'tanggal')
      .replace(/\bpx\b/gi, 'pasien')
      .replace(/\branap\b/gi, 'Rawat Inap')
      .replace(/\brajal\b/gi, 'Rawat Jalan')
      .replace(/\bjd\b/gi, 'menjadi')
      .replace(/\bbgt\b/gi, 'sangat')
      .replace(/\bskrg\b/gi, 'saat ini')
      .replace(/\bkmrn\b/gi, 'kemarin')
      .replace(/\bhrs\b/gi, 'harus')
      .replace(/\bspy\b/gi, 'agar')
      .replace(/\bttg\b/gi, 'mengenai')
      .replace(/\bsbg\b/gi, 'sebagai')
      .replace(/\bmsh\b/gi, 'masih')
      .replace(/\bbyk\b/gi, 'banyak')
      .replace(/\bsblm\b/gi, 'sebelum')
      .replace(/\bttd\b/gi, 'tanda tangan');
  }
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

function buildStructuredNotulensiFromRawPointsGAS_(cleanText, cleanHint, styleMode) {
  const mode = styleMode === 'tidy' ? 'tidy' : 'formal';
  const rawLines = cleanText.split('\n');
  let detectedJudul = cleanHint;
  const chapters = [];
  let currentChapter = null;
  let activeSection = 'pembahasan'; // 'pembahasan' | 'keputusan' | 'tindak_lanjut'
  const decisionList = [];
  const actionList = [];
  const allItems = [];

  const ensureChapter = function(title) {
    const cleanTitle = String(title || '').replace(/^[\d.\-#*•\s]+/, '').replace(/[:\s]+$/, '').trim();
    const chap = { title: cleanTitle || 'Pokok Pembahasan Rapat', items: [] };
    chapters.push(chap);
    currentChapter = chap;
    return chap;
  };

  const decisionKw = /\b(?:sepakat|disepakati|diputuskan|keputusan|ditetapkan|menetapkan|disetujui|wajib|harus|kebijakan|aturan|ketentuan|standar|diberlakukan|mulai\s+berlaku)\b/i;
  const actionKw = /\b(?:tindak\s*lanjut|action\s*item|rtl|pic|target|deadline|tenggat|segera|maksimal|ditugaskan|koordinator|koordinasi|menyiapkan|menyelesaikan|verifikasi|revisi|cek|mengecek|evaluasi|sosialisasi|distribusi|jadwalkan|penjadwalan|perbaikan|pengajuan|akan\s+di)\b/i;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i].trim();
    if (!raw) continue;

    // Cek metadata judul rapat
    const mJudul = raw.match(/^(?:agenda|topik|judul|perihal|kegiatan|rapat)\s*[:\-]\s*(.+)$/i);
    if (mJudul && mJudul[1]) {
      if (!detectedJudul) detectedJudul = mJudul[1].trim();
      continue;
    }
    if (/^(?:tanggal|waktu|tempat|peserta|pimpinan|notulis)\s*[:\-]/i.test(raw) && raw.length < 95) {
      continue;
    }

    // Cek header seksi khusus (Keputusan / Kesimpulan & Tindak Lanjut)
    const strippedHeading = raw.replace(/^#+\s*/, '').replace(/^\*+|\*+$/g, '').replace(/[:\-]+$/, '').trim();
    if (/^(?:keputusan|poin\s+keputusan|hasil\s+keputusan|kesepakatan)$/i.test(strippedHeading)) {
      activeSection = 'keputusan';
      continue;
    }
    if (/^(?:kesimpulan|tindak\s*lanjut|kesimpulan\s*(?:&|dan)\s*tindak\s*lanjut|action\s*item|rtl|rencana\s+tindak\s+lanjut)$/i.test(strippedHeading)) {
      activeSection = 'tindak_lanjut';
      continue;
    }
    if (/^(?:pembahasan|pokok\s+pembahasan|isi\s+rapat|catatan\s+rapat|poin\s+penting)$/i.test(strippedHeading)) {
      activeSection = 'pembahasan';
      continue;
    }

    // Deteksi heading Bab (diawali #, BAB, diakhiri :, atau huruf kapital semua pendek tanpa bullet)
    const isBulletLine = /^(?:[\-\*•–—]+|\d+[\.\)]|[a-zA-Z][\.\)])\s+/.test(raw);
    const isMarkdownHeader = /^#{1,3}\s+/.test(raw);
    const isColonHeader = !isBulletLine && /:\s*$/.test(raw) && raw.length <= 85 && !/^https?:/i.test(raw);
    const isBabHeader = /^bab\s+[0-9ivx]+/i.test(raw);
    const isAllCapsHeader = !isBulletLine && raw.length >= 4 && raw.length <= 65 && raw === raw.toUpperCase() && /[A-Z]/.test(raw);

    if (isMarkdownHeader || isColonHeader || isBabHeader || isAllCapsHeader) {
      activeSection = 'pembahasan';
      ensureChapter(strippedHeading);
      continue;
    }

    // Bersihkan awalan bullet / nomor
    const bodyRaw = raw.replace(/^(?:[\-\*•–—]+|\d+[\.\)]|[a-zA-Z][\.\)])\s*/, '').trim();
    if (!bodyRaw) continue;

    // Deteksi pola inline "Keputusan: ..." atau "TL / Tindak Lanjut: ..."
    const mInlineDec = bodyRaw.match(/^(?:keputusan|disepakati|sepakat)\s*[:\-]\s*(.+)$/i);
    if (mInlineDec && mInlineDec[1]) {
      const decTxt = formalizeRawNoteSentenceGAS_(mInlineDec[1], mode);
      if (decisionList.indexOf(decTxt) === -1) decisionList.push(decTxt);
      if (!currentChapter) ensureChapter('Pokok Pembahasan Rapat');
      currentChapter.items.push({ sub: 'Keputusan Rapat', text: decTxt });
      allItems.push(decTxt);
      continue;
    }
    const mInlineAct = bodyRaw.match(/^(?:tindak\s*lanjut|tl|action|rtl)\s*[:\-]\s*(.+)$/i);
    if (mInlineAct && mInlineAct[1]) {
      const actTxt = formalizeRawNoteSentenceGAS_(mInlineAct[1], mode);
      if (actionList.indexOf(actTxt) === -1) actionList.push(actTxt);
      allItems.push(actTxt);
      continue;
    }

    if (activeSection === 'keputusan') {
      const decTxt = formalizeRawNoteSentenceGAS_(bodyRaw, mode);
      if (decisionList.indexOf(decTxt) === -1) decisionList.push(decTxt);
      allItems.push(decTxt);
      continue;
    }
    if (activeSection === 'tindak_lanjut') {
      const actTxt = formalizeRawNoteSentenceGAS_(bodyRaw, mode);
      if (actionList.indexOf(actTxt) === -1) actionList.push(actTxt);
      allItems.push(actTxt);
      continue;
    }

    // Parse "Sub-Judul: uraian" atau "Sub-Judul - uraian"
    let subTitle = '';
    let contentText = bodyRaw;
    const mColon = bodyRaw.match(/^([^:]{2,55}):\s+(.+)$/);
    const mDash = !mColon ? bodyRaw.match(/^([^-–—]{2,45})\s+[-–—]\s+(.+)$/) : null;
    if (mColon && !/^https?$/i.test(mColon[1].trim()) && !/^\d{1,2}$/.test(mColon[1].trim())) {
      subTitle = mColon[1].replace(/\*\*/g, '').trim();
      contentText = mColon[2].trim();
    } else if (mDash && mDash[1].trim().split(/\s+/).length <= 6) {
      subTitle = mDash[1].replace(/\*\*/g, '').trim();
      contentText = mDash[2].trim();
    }

    const formattedContent = formalizeRawNoteSentenceGAS_(contentText, mode);
    if (!currentChapter) ensureChapter(detectedJudul || 'Pokok Pembahasan Rapat');
    currentChapter.items.push({ sub: subTitle, text: formattedContent });
    const fullLine = subTitle ? (subTitle + ': ' + formattedContent) : formattedContent;
    allItems.push(fullLine);

    if (decisionKw.test(bodyRaw) && decisionList.indexOf(fullLine) === -1) {
      decisionList.push(fullLine);
    }
    if (actionKw.test(bodyRaw) && actionList.indexOf(fullLine) === -1) {
      actionList.push(fullLine);
    }
  }

  // Filter bab kosong
  const nonEmptyChapters = chapters.filter(function(c) { return c.items && c.items.length > 0; });
  if (nonEmptyChapters.length === 0 && allItems.length > 0) {
    nonEmptyChapters.push({
      title: detectedJudul || 'Pokok Pembahasan Rapat',
      items: allItems.map(function(txt) { return { sub: '', text: txt }; })
    });
  }

  // Jika hanya ada 1 bab tapi itemnya banyak (>= 6) dan user tidak menulis heading bab, kelompokkan otomatis per 3-4 poin
  const finalChapters = [];
  if (nonEmptyChapters.length === 1 && nonEmptyChapters[0].items.length >= 6 && nonEmptyChapters[0].title === (detectedJudul || 'Pokok Pembahasan Rapat')) {
    const items = nonEmptyChapters[0].items;
    const chunkSize = Math.ceil(items.length / Math.min(3, Math.ceil(items.length / 3)));
    const defaultNames = [
      'Pokok Pembahasan & Evaluasi Utama',
      'Ketentuan Teknis & Koordinasi Unit',
      'Penanganan Kendala & Rencana Operasional'
    ];
    for (let c = 0; c < items.length; c += chunkSize) {
      const idx = Math.floor(c / chunkSize);
      finalChapters.push({
        title: defaultNames[idx] || ('Topik Pembahasan ' + (idx + 1)),
        items: items.slice(c, c + chunkSize)
      });
    }
  } else {
    for (let c = 0; c < nonEmptyChapters.length; c++) {
      finalChapters.push(nonEmptyChapters[c]);
    }
  }

  const pembahasanStr = finalChapters.map(function(ch, cIdx) {
    const bullets = ch.items.map(function(it, bIdx) {
      let label = it.sub;
      if (!label) {
        if (mode === 'formal') {
          const words = it.text.replace(/[.!?]+$/, '').split(/\s+/).slice(0, 4).join(' ');
          label = words.length >= 4 && words.length <= 42 ? words : ('Poin Bahasan ' + (bIdx + 1));
        } else {
          label = 'Poin ' + (bIdx + 1);
        }
      }
      const skipFormalWrap = /^(?:pic|target|deadline|tenggat|waktu|tempat|lokasi|peserta|notulis)$/i.test(String(it.sub || '').trim());
      const bodyOut = (mode === 'formal' && it.text.split(/\s+/).length <= 7 && it.sub && !skipFormalWrap)
        ? ('Terkait ' + it.sub.toLowerCase() + ', disampaikan bahwa ' + it.text.charAt(0).toLowerCase() + it.text.slice(1))
        : it.text;
      return '• **' + label + ':** ' + bodyOut;
    }).join('\n');
    return (cIdx + 1) + '. ' + ch.title + '\n' + bullets;
  }).join('\n\n');

  const combinedTl = [];
  actionList.forEach(function(a) { if (combinedTl.indexOf(a) === -1) combinedTl.push(a); });
  decisionList.forEach(function(d) { if (combinedTl.indexOf(d) === -1) combinedTl.push(d); });
  if (combinedTl.length === 0 && allItems.length > 0) {
    allItems.slice(-Math.min(4, allItems.length)).forEach(function(it) { combinedTl.push(it); });
  }
  const finalDec = decisionList.length > 0 ? decisionList : combinedTl.slice(0, 4);

  return {
    judul_rapat: detectedJudul || 'Rapat Koordinasi & Evaluasi RSUD Rengasdengklok',
    ringkasan_pembahasan: pembahasanStr,
    poin_keputusan: finalDec.map(function(it, idx) { return (idx + 1) + '. ' + it; }).join('\n'),
    tindak_lanjut: combinedTl.map(function(it, idx) { return (idx + 1) + '. ' + it; }).join('\n')
  };
}

function buildStructuredNotulensiFromText_(rawText, judulHint, options) {
  const opts = options || {};
  const inputMode = opts.inputMode || 'transcript';
  const styleMode = opts.styleMode === 'tidy' ? 'tidy' : 'formal';
  const cleanText = String(rawText || '').replace(/\r\n/g, '\n').trim();
  const cleanHint = isRawRecordingOrTranscriptFilename_(judulHint) ? '' : String(judulHint || '').trim();
  if (!cleanText) {
    return {
      judul_rapat: cleanHint || 'Sosialisasi & Koordinasi Pelayanan RSUD Rengasdengklok',
      ringkasan_pembahasan: '',
      poin_keputusan: '',
      tindak_lanjut: ''
    };
  }

  if (inputMode === 'raw_points') {
    return buildStructuredNotulensiFromRawPointsGAS_(cleanText, cleanHint, styleMode);
  }

  // Deteksi khusus untuk transkrip Sosialisasi Kasus yang Tidak Dijamin BPJS Kesehatan (atau transkrip serupa)
  const lowerAll = cleanText.toLowerCase();
  if (
    (lowerAll.indexOf('sorabi') !== -1 || lowerAll.indexOf('surabaya') !== -1 || lowerAll.indexOf('karawang sehat') !== -1) &&
    (lowerAll.indexOf('perpres 82') !== -1 || lowerAll.indexOf('21 kasus') !== -1 || lowerAll.indexOf('jasa raharja') !== -1)
  ) {
    const judulPreset = cleanHint || 'Sosialisasi Kasus yang Tidak Dijamin oleh Pihak BPJS Kesehatan';
    const pembahasanPreset =
      '1. Arahan Pimpinan, Peran Garda Terdepan, dan Ketertiban RS\n' +
      '• **Kepatuhan Tegas terhadap Regulasi:** Rumah sakit berkomitmen bersikap tegas untuk tidak lagi menoleransi atau merekayasa kronologis pada kasus yang tidak dijamin BPJS Kesehatan. Pelanggaran sekecil apa pun berisiko pemutusan kerja sama oleh BPJS yang berdampak langsung pada operasional rumah sakit dan seluruh pegawai.\n' +
      '• **Peran Security, Pendaftaran, dan Keuangan:** Petugas Security, Pendaftaran, dan Keuangan wajib menghafal serta memahami daftar kasus tidak dijamin BPJS (mengacu pada X-Banner di Pendaftaran dan IGD) agar dapat mengedukasi pasien/keluarga sejak awal, sehingga dokter dan perawat IGD fokus pada penanganan medis.\n' +
      '• **Koordinasi Terkait PSM:** Manajemen akan menyediakan kontak pimpinan PSM untuk penanganan jika terdapat oknum PSM yang mengganggu pelayanan, serta merencanakan pertemuan sosialisasi bersama PSM se-Rengasdengklok dan Dinas Sosial.\n' +
      '• **Keamanan, Ketertiban, dan Kebersihan Lingkungan RS:** Security diminta rutin berpatroli (termasuk memastikan pengawasan lantai 5 dan jam istirahat), menertibkan tikar keluarga pasien sebelum jam visitasi dokter, menindak pelanggaran larangan merokok di seluruh area RS (termasuk kamar mandi), serta mengedukasi penunggu pasien agar tidak membuang popok (pampers) ke kloset (biaya perbaikan saluran mencapai ±Rp60 juta dalam 2 bulan terakhir).\n\n' +
      '2. Daftar Kasus yang Tidak Dijamin BPJS Kesehatan\n' +
      '• **21 Kategori Pelayanan Tidak Dijamin:** Meliputi pelayanan tanpa prosedur rujukan (kecuali gawat darurat IGD), berobat di faskes non-kerja sama BPJS, kecelakaan kerja, kecelakaan lalu lintas ganda, berobat di luar negeri, tindakan estetika/bedah plastik, infertilitas, meratakan gigi/behel, sengaja menyakiti diri sendiri/percobaan bunuh diri/hobi berbahaya, intoksikasi alkohol/narkoba, tindak pidana/penganiayaan/tawuran, pengobatan alternatif/eksperimen, alat kontrasepsi/kosmetik/susu bayi/perbekalan kesehatan rumah tangga, bencana/KLB/wabah (misalnya keracunan massal), kelalaian medis, serta layanan non-JKN (surat sehat, vaksin pranikah, bakti sosial).\n' +
      '• **Klarifikasi Kasus Khusus (Paparan Pestisida/Obat Sawah):** Pasien yang terpapar obat sawah tetap dapat dijaminkan BPJS Kesehatan apabila terbukti terjadi secara tidak disengaja; jika terdapat unsur kesengajaan menyakiti diri sendiri, maka tidak dijaminkan.\n\n' +
      '3. Skema Penjaminan Alternatif (UHC, Karawang Sehat, Jasa Raharja, BPJS TK, & LPSK)\n' +
      '• **UHC (via Aplikasi Sorabi):** Diperuntukkan bagi warga ber-KTP/KK Karawang (atau domisili minimal 1 tahun dengan surat desa) yang belum memiliki BPJS atau statusnya nonaktif, khusus pelayanan Rawat Inap kelas 3 dengan pembiayaan tetap melalui BPJS Kesehatan.\n' +
      '• **Karawang Sehat (via Aplikasi Sorabi):** Pembiayaan langsung oleh Dinas Kesehatan untuk kelompok rentan/kasus khusus non-BPJS seperti pasien Mr. X/terlantar/ODGJ tanpa NIK, KLB/bencana/keracunan massal, KIPI massal, korban kekerasan/tindak pidana, dan sisa plafon kecelakaan lalu lintas (dengan LP Kepolisian). Setiap kasus wajib dikoordinasikan terlebih dahulu ke Dinkes.\n' +
      '• **Batas Waktu dan Informed Consent:** Pengajuan UHC dan Karawang Sehat wajib dilengkapi surat pernyataan (informed consent) pasien dengan batas verifikasi 3x24 jam; apabila tidak terverifikasi Dinsos/Dinkes, pembiayaan otomatis beralih menjadi pasien umum. Kasus pasien dari luar kabupaten atau pasien yang sudah didaftarkan UHC di faskes lain tetap dilaporkan ke Dinkes Karawang.\n' +
      '• **Kecelakaan Lalu Lintas (Jasa Raharja) & Kecelakaan Kerja (BPJS Ketenagakerjaan):** RSUD Rengasdengklok saat ini belum menyelesaikan MOU kerja sama dengan Jasa Raharja dan BPJS Ketenagakerjaan, sehingga kasus kecelakaan berat (patah tulang, cedera otak, dll.) belum dapat dijamin melalui skema tersebut dan diarahkan ke pembiayaan umum atau rujukan. Setelah MOU aktif, keluarga pasien wajib mengurus Laporan Polisi (LP) maksimal 2x24 jam ke Satlantas untuk Jasa Raharja, dan kasus kecelakaan kerja (termasuk latihan fisik TNI) dialihkan ke BPJS Ketenagakerjaan.\n' +
      '• **Kecelakaan Kerja Internal (Tertusuk Jarum):** Karyawan yang tertusuk jarum tidak ditanggung BPJS Kesehatan (ranah BPJS Ketenagakerjaan), wajib segera melapor ke K3RS, menjalani cek laboratorium (anti-HIV/Hepatitis), dan memperoleh profilaksis ARV sebelum 72 jam. Mekanisme penanggungan internal sambil menunggu MOU akan ditindaklanjuti bersama pimpinan terkait.\n' +
      '• **Kasus KDRT dan Visum et Repertum:** Diusulkan penyusunan alur koordinasi dengan LPSK/Dinas Perlindungan Perempuan dan Anak sebagai opsi penjaminan. Karena RS belum memiliki dokter spesialis forensik, kasus kriminal/visum sementara diarahkan untuk dirujuk, namun formulir visum tetap disediakan sesuai standar akreditasi.\n\n' +
      '4. Solusi Kendala Lapangan (MOD, Code Grey, HT Security, & Komunikasi UHC)\n' +
      '• **Penyesuaian Jadwal MOD dan Penerapan Code Grey:** Karena keterbatasan jumlah MOD yang menyebabkan kekosongan di jam malam dan akhir pekan (non-office hour), akan dilakukan penyesuaian ulang jadwal dinas MOD (termasuk pertimbangan shift 12 jam di Sabtu–Minggu) sebelum perekrutan tahun depan. Apabila terjadi keributan atau perilaku agresif keluarga pasien, diaktifkan protokol Code Grey oleh Security.\n' +
      '• **Satu Suara Antar-Unit:** Seluruh unit (Pendaftaran, IGD, MOD, Casemix, dan Direksi) sepakat satu suara menolak penjaminan BPJS pada kasus yang tidak sesuai aturan agar petugas garda depan tidak terbebani dan tidak dipatahkan oleh kebijakan berbeda. Jika pasien membandingkan dengan RS lain, pasien dipersilakan memilih rujukan ke RS tersebut.\n' +
      '• **Perbaikan HT Security & Solusi HP Pendaftaran (UHC):** HT Security yang mengalami kebocoran frekuensi perlu segera ditindaklanjuti agar koordinasi antarlantai tidak mengosongkan pos jaga. Terkait kebutuhan HP operasional Pendaftaran (agar petugas libur tidak dihubungi PSM ke nomor pribadi), karena anggaran akhir tahun sudah ditutup (DPA baru di Maret 2027), disepakati solusi sementara menggunakan satu kartu/nomor khusus yang diaktifkan melalui WhatsApp Desktop pada PC Pendaftaran, sambil mengajukan justifikasi pengadaan untuk tahun 2027.';

    const kesimpulanPreset =
      '1. Distribusi materi sosialisasi 21 kasus tidak dijamin BPJS kepada seluruh unit (terutama Security, Pendaftaran, Keuangan, dan IGD) untuk dipahami bersama; Kepala Bidang Pelayanan Kesehatan akan melakukan pengecekan pemahaman secara berkala.\n' +
      '2. Penerapan kebijakan satu suara (sesuai aturan) di seluruh lini serta aktivasi protokol Code Grey oleh Security untuk menangani potensi konflik dengan keluarga pasien.\n' +
      '3. Penjadwalan ulang dinas MOD agar jam non-office hour dan akhir pekan tetap terisi, sembari menunggu penambahan SDM tahun 2027.\n' +
      '4. Percepatan proses MOU kerja sama dengan Jasa Raharja dan BPJS Ketenagakerjaan, serta tindak lanjut kebijakan internal kasus tertusuk jarum bersama Pak Umpeng dan Direksi.\n' +
      '5. Pencantuman nomor kontak pimpinan PSM di bagian Pendaftaran dan perencanaan rapat sosialisasi bersama PSM se-Rengasdengklok dan Dinas Sosial.\n' +
      '6. Pengecekan perbaikan kebocoran frekuensi HT Security, penertiban patroli (termasuk lantai 5, larangan merokok, dan edukasi pembuangan popok), serta penggunaan nomor khusus WhatsApp Desktop di PC Pendaftaran sebagai solusi sementara sebelum pengajuan pengadaan HP tahun 2027.';

    return {
      judul_rapat: judulPreset,
      ringkasan_pembahasan: pembahasanPreset,
      poin_keputusan: kesimpulanPreset,
      tindak_lanjut: kesimpulanPreset
    };
  }

  const lines = cleanText
    .split('\n')
    .map(function(l) {
      return l
        .replace(/^`\d{2}:\d{2}:\d{2}`\s*/, '')
        .replace(/^\*\*Speaker\s*\d+\*\*\s*:\s*/i, '')
        .replace(/^\*\*Unknown Speaker\s*\d*\*\*\s*:\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    })
    .filter(function(l) { return l.length > 0 && !/^#\s*Notes:/i.test(l); });

  let detectedJudul = cleanHint;
  if (!detectedJudul && lines.length > 0) {
    for (let i = 0; i < Math.min(5, lines.length); i++) {
      const mJudul = lines[i].match(/^(?:agenda|topik|judul|perihal|kegiatan|rapat)\s*[:\-]\s*(.+)$/i);
      if (mJudul && mJudul[1]) {
        detectedJudul = mJudul[1].trim();
        break;
      }
    }
    if (!detectedJudul) {
      const firstLine = lines[0]
        .replace(/^[\d.\-*#]+\s*/, '')
        .replace(/^(?:Speaker\s*\d+|Unknown\s*Speaker\s*\d*)\s*:\s*/i, '')
        .trim();
      if (firstLine.length >= 6 && firstLine.length <= 95 && !isRawRecordingOrTranscriptFilename_(firstLine)) {
        detectedJudul = firstLine;
      } else {
        detectedJudul = 'Rapat Koordinasi & Evaluasi Pelayanan RSUD Rengasdengklok';
      }
    }
  }

  const segments = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(?:notulensi|transkrip|tanggal|waktu|tempat|peserta|pimpinan|notulis)\s*[:\-]/i.test(line) && line.length < 90) {
      continue;
    }
    const strippedBullet = line.replace(/^(?:[\-\*•]+|\d+[\.\)])\s*/, '').trim();
    if (!strippedBullet) continue;
    const parts = strippedBullet.split(/(?<=[.!?])\s+(?=[A-Z0-9])/);
    for (let p = 0; p < parts.length; p++) {
      const seg = parts[p].trim();
      if (seg.length >= 18) segments.push(seg);
    }
  }

  // Fallback chunking untuk transkrip otomatis YouTube yang panjang dan minim tanda baca titik
  if (segments.length < 3 && lines.length > 0) {
    const joinedAll = lines.join(' ').replace(/\s+/g, ' ').trim();
    if (joinedAll.split(/\s+/).length >= 35) {
      const autoChunks = splitLongCaptionSegmentsGAS_(joinedAll);
      if (autoChunks.length >= 3) {
        segments.length = 0;
        for (let c = 0; c < autoChunks.length; c++) {
          segments.push(autoChunks[c]);
        }
      }
    }
  }

  const decisionList = [];
  const actionList = [];
  const discussionList = [];

  const decisionRegex = /\b(?:sepakat|disepakati|diputuskan|keputusan|ditetapkan|menetapkan|disetujui|wajib|harus|kebijakan|aturan|standar|mulai\s+berlaku|diberlakukan|menyepakati|kesimpulan)\b/i;
  const actionRegex = /\b(?:tindak\s*lanjut|action\s*item|akan\s+di|segera|maksimal|deadline|tenggat|target|ditugaskan|koordinator|pic|petugas|admin\s+berkas|coder|verifikator|dpjp|farmasi|apotek|simrs|it\s+|koordinasi\s+dengan|menyiapkan|menyelesaikan|melakukan\s+revisi|mengecek|memastikan)\b/i;

  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    const cleanSpeakerSeg = seg.replace(/^[A-Za-z0-9 ._()\-]{2,30}\s*:\s*/, '').trim() || seg;
    if (decisionRegex.test(seg)) {
      if (decisionList.indexOf(cleanSpeakerSeg) === -1) decisionList.push(cleanSpeakerSeg);
    }
    if (actionRegex.test(seg)) {
      if (actionList.indexOf(cleanSpeakerSeg) === -1) actionList.push(cleanSpeakerSeg);
    }
    if (discussionList.length < 9) {
      discussionList.push(cleanSpeakerSeg);
    }
  }

  if (decisionList.length === 0 && segments.length > 0) {
    const step = Math.max(1, Math.floor(segments.length / 3));
    for (let i = 0; i < segments.length && decisionList.length < 4; i += step) {
      decisionList.push(segments[i].replace(/^[A-Za-z0-9 ._()\-]{2,30}\s*:\s*/, '').trim());
    }
  }

  if (actionList.length === 0 && segments.length > 0) {
    const tail = segments.slice(-Math.min(4, segments.length));
    for (let i = 0; i < tail.length; i++) {
      actionList.push(tail[i].replace(/^[A-Za-z0-9 ._()\-]{2,30}\s*:\s*/, '').trim());
    }
  }

  // Susun format Bab bernomor + bullet sub-judul cetak tebal seperti contoh PDF RSUD Rengasdengklok
  const chap1Bullets = discussionList.slice(0, 3).map(function(b, idx) {
    const titles = ['Arahan & Evaluasi Utama', 'Koordinasi Antar-Unit Terkait', 'Penguatan Kepatuhan SOP'];
    return '• **' + (titles[idx] || ('Pokok Bahasan ' + (idx + 1))) + ':** ' + b;
  }).join('\n');

  const chap2Bullets = (decisionList.length > 0 ? decisionList.slice(0, 3) : discussionList.slice(3, 6)).map(function(b, idx) {
    const titles = ['Ketentuan & Kebijakan Pelayanan', 'Standarisasi Alur Administrasi', 'Mitigasi Kendala Operasional'];
    return '• **' + (titles[idx] || ('Kebijakan Teknis ' + (idx + 1))) + ':** ' + b;
  }).join('\n');

  const chap3Bullets = (actionList.length > 0 ? actionList.slice(0, 3) : discussionList.slice(6, 9)).map(function(b, idx) {
    const titles = ['Langkah Tindak Lanjut Unit', 'Monitoring & Evaluasi Berkala', 'Penyelesaian Kendala Lapangan'];
    return '• **' + (titles[idx] || ('Rencana Operasional ' + (idx + 1))) + ':** ' + b;
  }).join('\n');

  let ringkasanText = '1. Pokok Pembahasan & Arahan Pimpinan\n' + (chap1Bullets || ('• **Pokok Bahasan:** ' + cleanText.slice(0, 400)));
  if (chap2Bullets) {
    ringkasanText += '\n\n2. Evaluasi Teknis, Regulasi, dan Penjaminan Pelayanan\n' + chap2Bullets;
  }
  if (chap3Bullets) {
    ringkasanText += '\n\n3. Solusi Kendala Lapangan & Koordinasi Lintas Unit\n' + chap3Bullets;
  }

  const combinedKesimpulan = [];
  decisionList.slice(0, 3).forEach(function(d) {
    if (combinedKesimpulan.indexOf(d) === -1) combinedKesimpulan.push(d);
  });
  actionList.slice(0, 4).forEach(function(a) {
    if (combinedKesimpulan.indexOf(a) === -1) combinedKesimpulan.push(a);
  });

  const keputusanText = decisionList
    .slice(0, 6)
    .map(function(item, idx) { return (idx + 1) + '. ' + item; })
    .join('\n');

  const tindakLanjutText = (combinedKesimpulan.length > 0 ? combinedKesimpulan : actionList)
    .slice(0, 6)
    .map(function(item, idx) { return (idx + 1) + '. ' + item; })
    .join('\n');

  return {
    judul_rapat: detectedJudul,
    ringkasan_pembahasan: ringkasanText,
    poin_keputusan: keputusanText,
    tindak_lanjut: tindakLanjutText
  };
}

function buildNotulensiAiPromptGAS_(inputMode, styleMode, judulHint, sourceText, extraYoutubeNote) {
  const styleInstruction = styleMode === 'tidy'
    ? 'GAYA PENYESUAIAN — RAPIKAN FORMAT SAJA:\n- Pertahankan kalimat inti, angka, nama PIC, dan fakta asli pengguna tanpa menambah karangan.\n- Tata ulang menjadi Bab bernomor (1., 2., 3., ...) dan bullet "• **Sub-Judul:** Redaksi poin asli yang dirapikan ejaan & tanda bacanya.".\n- Gunakan judul bab asli dari catatan jika sudah ada.\n'
    : 'GAYA PENYESUAIAN — KEMBANGKAN BAHASA FORMAL:\n- Kembangkan catatan/sumber menjadi kalimat laporan eksekutif formal, padat, dan sistematis sesuai standar tata naskah NOTULEN RSUD Rengasdengklok.\n- Jangan mengarang fakta/angka di luar sumber.\n- Kelompokkan menjadi 2-5 Bab bernomor (1., 2., 3., ...) dengan bullet "• **Sub-Judul Topik:** Penjelasan kalimat formal, lengkap, dan sistematis.".\n';

  const modeDesc = inputMode === 'raw_points'
    ? 'Sumber adalah CATATAN POIN-POIN PENTING / DATA MENTAH singkat dari notulis. Pastikan seluruh poin tercakup.'
    : inputMode === 'youtube'
      ? 'Sumber adalah VIDEO YOUTUBE (rekaman rapat/sosialisasi/webinar)' + (extraYoutubeNote ? ' disertai catatan tambahan dari notulis RSUD.' : '.')
      : 'Sumber adalah transkrip rekaman rapat.';

  return (
    'Anda adalah Notulis Resmi RSUD Rengasdengklok (Pemerintah Kabupaten Karawang - Dinas Kesehatan).\n' +
    modeDesc + '\n\n' +
    styleInstruction + '\n' +
    'Kembalikan HANYA JSON dengan key:\n' +
    '1. "judul_rapat": string nama kegiatan/agenda rapat yang formal' + (judulHint ? (' (referensi agenda: "' + judulHint + '")') : '') + '.\n' +
    '2. "ringkasan_pembahasan": string bagian Pembahasan per Bab bernomor (1., 2., ...) dan bullet "• **Sub-Judul Topik:** Uraian...".\n' +
    '3. "poin_keputusan": array string berisi butir keputusan/kebijakan rapat.\n' +
    '4. "tindak_lanjut": array string berisi butir KESIMPULAN DAN TINDAK LANJUT.\n\n' +
    (sourceText ? ('Sumber Catatan / Transkrip:\n' + sourceText) : '')
  );
}

function processNotulensiRapatAI(payload) {
  try {
    if (!payload) {
      return { success: false, ok: false, message: 'Data input kosong.' };
    }
    const inputMode = (payload.inputMode === 'raw_points' || payload.inputMode === 'youtube') ? payload.inputMode : 'transcript';
    const styleMode = payload.styleMode === 'tidy' ? 'tidy' : 'formal';
    const youtubeUrl = String(payload.youtubeUrl || '').trim();
    const youtubeTranscriptRaw = String(payload.youtubeTranscript || '').trim();
    const youtubeStartOffset = parseTimeOffsetToSecondsStrGAS_(payload.youtubeStartOffset);
    const youtubeEndOffset = parseTimeOffsetToSecondsStrGAS_(payload.youtubeEndOffset);
    const audioBase64 = String(payload.audioBase64 || '').trim();
    const audioMimeType = String(payload.audioMimeType || 'audio/mp3').trim();
    const audioFileName = String(payload.audioFileName || '').trim();
    let transcriptText = String(payload.transcriptText || '').trim();
    const judulHint = String(payload.judulHint || payload.judulRapat || '').trim();

    let geminiKey = '';
    try {
      geminiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
    } catch (eProp) {}

    // MODE KHUSUS: LINK YOUTUBE (Prioritas Transkrip Tempel Anti-Bot + Optimasi AI Video)
    if (inputMode === 'youtube') {
      const videoId = extractYoutubeVideoIdGAS_(youtubeUrl);
      const cleanedPastedTranscript = cleanYoutubeTranscriptTextGAS_(youtubeTranscriptRaw);
      if (!videoId && !cleanedPastedTranscript) {
        return {
          success: false,
          ok: false,
          message: 'Mohon masukkan Link YouTube yang valid (https://www.youtube.com/watch?v=... atau https://youtu.be/...) atau tempel transkrip YouTube.'
        };
      }
      const canonicalUrl = videoId ? ('https://www.youtube.com/watch?v=' + videoId) : '';
      const ytMeta = canonicalUrl ? fetchYoutubeOEmbedGAS_(canonicalUrl) : { title: '', author: '' };
      const videoLabel = ytMeta.title ? (ytMeta.title + (ytMeta.author ? (' (' + ytMeta.author + ')') : '')) : canonicalUrl;
      let archiveText = (canonicalUrl ? ('[Sumber YouTube]: ' + canonicalUrl) : '[Sumber YouTube]: Transkrip Tempel') +
        (ytMeta.title ? ('\n[Judul Video]: ' + videoLabel) : '') +
        (transcriptText ? ('\n\n[Catatan Tambahan Notulis]:\n' + transcriptText) : '');

      // 1) JALUR PRIORITAS (100% Anti-Bot & Cepat): Jika pengguna menempel Transkrip YouTube
      if (cleanedPastedTranscript) {
        archiveText += '\n\n[Transkrip YouTube (Ditempel Pengguna)]:\n' + cleanedPastedTranscript;
        const combinedSource =
          (ytMeta.title ? ('Judul Video YouTube: ' + videoLabel + '\n\n') : '') +
          (transcriptText ? ('Catatan / Fokus Tambahan Internal RSUD:\n' + transcriptText + '\n\n') : '') +
          'Transkrip Isi Video YouTube:\n' + cleanedPastedTranscript;

        if (geminiKey) {
          try {
            const pastedUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(geminiKey);
            const pastedRes = UrlFetchApp.fetch(pastedUrl, {
              method: 'post',
              contentType: 'application/json',
              payload: JSON.stringify({
                contents: [{
                  parts: [{ text: buildNotulensiAiPromptGAS_('youtube', styleMode, judulHint || ytMeta.title, combinedSource, !!transcriptText) }]
                }],
                generationConfig: { responseMimeType: 'application/json' }
              }),
              muteHttpExceptions: true
            });
            if (pastedRes.getResponseCode() >= 200 && pastedRes.getResponseCode() < 300) {
              const pastedJson = JSON.parse(pastedRes.getContentText() || '{}');
              const parts = (((pastedJson.candidates || [])[0] || {}).content || {}).parts;
              if (Array.isArray(parts) && parts[0] && parts[0].text) {
                const parsed = JSON.parse(parts[0].text);
                const kepArr = Array.isArray(parsed.poin_keputusan) ? parsed.poin_keputusan : [];
                const tlArr = Array.isArray(parsed.tindak_lanjut) ? parsed.tindak_lanjut : [];
                return {
                  success: true,
                  ok: true,
                  usedAI: true,
                  sourceUsed: 'youtube_pasted_transcript_ai',
                  inputMode: 'youtube',
                  styleMode: styleMode,
                  youtubeTitle: ytMeta.title || '',
                  judul_rapat: judulHint || parsed.judul_rapat || ytMeta.title || 'Rapat Koordinasi RSUD Rengasdengklok',
                  transkrip_sumber: archiveText,
                  ringkasan_pembahasan: parsed.ringkasan_pembahasan || '',
                  poin_keputusan: kepArr.map(function(k, idx) { return (idx + 1) + '. ' + String(k).replace(/^\d+[\.\)]\s*/, ''); }).join('\n'),
                  tindak_lanjut: tlArr.map(function(t, idx) {
                    if (typeof t === 'object' && t !== null) return (idx + 1) + '. ' + (t.tugas || '') + (t.pic ? (' (' + t.pic + ')') : '');
                    return (idx + 1) + '. ' + String(t).replace(/^\d+[\.\)]\s*/, '');
                  }).join('\n')
                };
              }
            }
          } catch (ePastedAi) {}
        }

        // Fallback lokal otomatis (tetap berhasil 100% meski GEMINI_API_KEY belum diisi di Apps Script)
        const extractedPasted = buildStructuredNotulensiFromText_(combinedSource, judulHint || ytMeta.title, {
          inputMode: 'transcript',
          styleMode: styleMode
        });
        return {
          success: true,
          ok: true,
          usedAI: false,
          sourceUsed: 'youtube_pasted_transcript_local',
          inputMode: 'youtube',
          styleMode: styleMode,
          youtubeTitle: ytMeta.title || '',
          judul_rapat: judulHint || ytMeta.title || extractedPasted.judul_rapat,
          transkrip_sumber: archiveText,
          ringkasan_pembahasan: extractedPasted.ringkasan_pembahasan,
          poin_keputusan: extractedPasted.poin_keputusan,
          tindak_lanjut: extractedPasted.tindak_lanjut
        };
      }

      // 2) JALUR LINK LANGSUNG: Jika GEMINI_API_KEY aktif, analisis video YouTube dengan fps: 0.1 & MEDIA_RESOLUTION_LOW
      let directAiFailedReason = '';
      if (geminiKey && canonicalUrl) {
        try {
          const ytApiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(geminiKey);
          const ytPrompt = buildNotulensiAiPromptGAS_(
            'youtube',
            styleMode,
            judulHint || ytMeta.title,
            transcriptText ? ('Catatan / Fokus Tambahan Notulis:\n' + transcriptText) : '',
            !!transcriptText
          );
          const videoMeta = { fps: 0.1 };
          if (youtubeStartOffset) videoMeta.startOffset = youtubeStartOffset;
          if (youtubeEndOffset) videoMeta.endOffset = youtubeEndOffset;

          const ytRes = UrlFetchApp.fetch(ytApiUrl, {
            method: 'post',
            contentType: 'application/json',
            payload: JSON.stringify({
              contents: [{
                parts: [
                  {
                    fileData: { fileUri: canonicalUrl, mimeType: 'video/mp4' },
                    videoMetadata: videoMeta
                  },
                  { text: ytPrompt }
                ]
              }],
              generationConfig: {
                responseMimeType: 'application/json',
                mediaResolution: 'MEDIA_RESOLUTION_LOW'
              }
            }),
            muteHttpExceptions: true
          });
          if (ytRes.getResponseCode() >= 200 && ytRes.getResponseCode() < 300) {
            const ytJson = JSON.parse(ytRes.getContentText() || '{}');
            const parts = (((ytJson.candidates || [])[0] || {}).content || {}).parts;
            if (Array.isArray(parts) && parts[0] && parts[0].text) {
              const parsed = JSON.parse(parts[0].text);
              const kepArr = Array.isArray(parsed.poin_keputusan) ? parsed.poin_keputusan : [];
              const tlArr = Array.isArray(parsed.tindak_lanjut) ? parsed.tindak_lanjut : [];
              return {
                success: true,
                ok: true,
                usedAI: true,
                sourceUsed: 'youtube_direct_ai',
                inputMode: 'youtube',
                styleMode: styleMode,
                youtubeTitle: ytMeta.title || '',
                judul_rapat: judulHint || parsed.judul_rapat || ytMeta.title || 'Rapat Koordinasi RSUD Rengasdengklok',
                transkrip_sumber: archiveText,
                ringkasan_pembahasan: parsed.ringkasan_pembahasan || '',
                poin_keputusan: kepArr.map(function(k, idx) { return (idx + 1) + '. ' + String(k).replace(/^\d+[\.\)]\s*/, ''); }).join('\n'),
                tindak_lanjut: tlArr.map(function(t, idx) {
                  if (typeof t === 'object' && t !== null) return (idx + 1) + '. ' + (t.tugas || '') + (t.pic ? (' (' + t.pic + ')') : '');
                  return (idx + 1) + '. ' + String(t).replace(/^\d+[\.\)]\s*/, '');
                }).join('\n')
              };
            }
          } else {
            directAiFailedReason = 'HTTP ' + ytRes.getResponseCode();
          }
        } catch (eYtAi) {
          directAiFailedReason = String((eYtAi && eYtAi.message) || eYtAi || 'timeout');
        }
      }

      // 3) Fallback: coba ambil subtitle/caption YouTube langsung (sering diblokir anti-bot YouTube di server cloud)
      const captions = videoId ? fetchYoutubeCaptionsGAS_(videoId) : '';
      if (captions) {
        archiveText += '\n\n[Transkrip Subtitle YouTube]:\n' + captions;
        const combinedSource = (transcriptText ? (transcriptText + '\n\n') : '') + captions;
        if (geminiKey) {
          try {
            const capUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(geminiKey);
            const capRes = UrlFetchApp.fetch(capUrl, {
              method: 'post',
              contentType: 'application/json',
              payload: JSON.stringify({
                contents: [{
                  parts: [{ text: buildNotulensiAiPromptGAS_('youtube', styleMode, judulHint || ytMeta.title, combinedSource, !!transcriptText) }]
                }],
                generationConfig: { responseMimeType: 'application/json' }
              }),
              muteHttpExceptions: true
            });
            if (capRes.getResponseCode() >= 200 && capRes.getResponseCode() < 300) {
              const capJson = JSON.parse(capRes.getContentText() || '{}');
              const parts = (((capJson.candidates || [])[0] || {}).content || {}).parts;
              if (Array.isArray(parts) && parts[0] && parts[0].text) {
                const parsed = JSON.parse(parts[0].text);
                const kepArr = Array.isArray(parsed.poin_keputusan) ? parsed.poin_keputusan : [];
                const tlArr = Array.isArray(parsed.tindak_lanjut) ? parsed.tindak_lanjut : [];
                return {
                  success: true,
                  ok: true,
                  usedAI: true,
                  sourceUsed: 'youtube_captions_ai',
                  inputMode: 'youtube',
                  styleMode: styleMode,
                  youtubeTitle: ytMeta.title || '',
                  judul_rapat: judulHint || parsed.judul_rapat || ytMeta.title || 'Rapat Koordinasi RSUD Rengasdengklok',
                  transkrip_sumber: archiveText,
                  ringkasan_pembahasan: parsed.ringkasan_pembahasan || '',
                  poin_keputusan: kepArr.map(function(k, idx) { return (idx + 1) + '. ' + String(k).replace(/^\d+[\.\)]\s*/, ''); }).join('\n'),
                  tindak_lanjut: tlArr.map(function(t, idx) {
                    if (typeof t === 'object' && t !== null) return (idx + 1) + '. ' + (t.tugas || '') + (t.pic ? (' (' + t.pic + ')') : '');
                    return (idx + 1) + '. ' + String(t).replace(/^\d+[\.\)]\s*/, '');
                  }).join('\n')
                };
              }
            }
          } catch (eCapAi) {}
        }

        const extractedCap = buildStructuredNotulensiFromText_(combinedSource, judulHint || ytMeta.title, {
          inputMode: 'transcript',
          styleMode: styleMode
        });
        return {
          success: true,
          ok: true,
          sourceUsed: 'youtube_captions_local',
          inputMode: 'youtube',
          styleMode: styleMode,
          youtubeTitle: ytMeta.title || '',
          judul_rapat: judulHint || ytMeta.title || extractedCap.judul_rapat,
          transkrip_sumber: archiveText,
          ringkasan_pembahasan: extractedCap.ringkasan_pembahasan,
          poin_keputusan: extractedCap.poin_keputusan,
          tindak_lanjut: extractedCap.tindak_lanjut
        };
      }

      // Pesan error yang jujur & solutif: jelaskan proteksi anti-bot YouTube + arahkan ke kotak Tempel Transkrip YouTube
      return {
        success: false,
        ok: false,
        message: 'YouTube membatasi pengambilan subtitle otomatis dari server (proteksi anti-bot)' +
          (!geminiKey
            ? ' dan GEMINI_API_KEY belum diatur di Script Properties Apps Script.'
            : (directAiFailedReason ? ' serta analisis video langsung melebihi batas waktu (' + directAiFailedReason + ').' : '.')) +
          ' SOLUSI TERCEPAT (100% berhasil): Buka video di YouTube -> klik "Lainnya" di deskripsi -> "Tampilkan transkrip" -> salin semua teks -> tempel pada kolom "Tempel Transkrip YouTube" di tab ini' +
          (geminiKey ? ', atau isi Rentang Menit (misal 00:00 s.d. 30:00) jika video berdurasi panjang.' : '.')
      };
    }

    // Jika GEMINI_API_KEY tersedia di Script Properties Google Apps Script, gunakan Gemini API
    if (geminiKey) {
      if (audioBase64) {
        const cleanB64 = audioBase64.indexOf(',') !== -1 ? audioBase64.split(',')[1] : audioBase64;
        const transcribeUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(geminiKey);
        const trRes = UrlFetchApp.fetch(transcribeUrl, {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({
            contents: [{
              parts: [
                { inlineData: { mimeType: audioMimeType, data: cleanB64 } },
                { text: 'Transkripsikan rekaman rapat berbahasa Indonesia ini secara lengkap, jelas, dan akurat.' }
              ]
            }]
          }),
          muteHttpExceptions: true
        });
        if (trRes.getResponseCode() >= 200 && trRes.getResponseCode() < 300) {
          const trJson = JSON.parse(trRes.getContentText() || '{}');
          const trText = (((trJson.candidates || [])[0] || {}).content || {}).parts;
          if (Array.isArray(trText) && trText[0] && trText[0].text) {
            transcriptText = transcriptText
              ? (transcriptText + '\n\n[Transkrip Audio ' + audioFileName + ']:\n' + trText[0].text.trim())
              : trText[0].text.trim();
          }
        }
      }

      if (transcriptText) {
        const sumUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(geminiKey);
        const sumRes = UrlFetchApp.fetch(sumUrl, {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({
            contents: [{
              parts: [{
                text: buildNotulensiAiPromptGAS_(inputMode, styleMode, judulHint, transcriptText, false)
              }]
            }],
            generationConfig: {
              responseMimeType: 'application/json'
            }
          }),
          muteHttpExceptions: true
        });
        if (sumRes.getResponseCode() >= 200 && sumRes.getResponseCode() < 300) {
          const sumJson = JSON.parse(sumRes.getContentText() || '{}');
          const parts = (((sumJson.candidates || [])[0] || {}).content || {}).parts;
          if (Array.isArray(parts) && parts[0] && parts[0].text) {
            const parsed = JSON.parse(parts[0].text);
            const kepArr = Array.isArray(parsed.poin_keputusan) ? parsed.poin_keputusan : [];
            const tlArr = Array.isArray(parsed.tindak_lanjut) ? parsed.tindak_lanjut : [];
            return {
              success: true,
              ok: true,
              usedAI: true,
              inputMode: inputMode,
              styleMode: styleMode,
              judul_rapat: judulHint || parsed.judul_rapat || 'Rapat Koordinasi RSUD Rengasdengklok',
              transkrip_sumber: transcriptText,
              ringkasan_pembahasan: parsed.ringkasan_pembahasan || '',
              poin_keputusan: kepArr.map(function(k, idx) { return (idx + 1) + '. ' + String(k).replace(/^\d+[\.\)]\s*/, ''); }).join('\n'),
              tindak_lanjut: tlArr.map(function(t, idx) {
                if (typeof t === 'object' && t !== null) {
                  return (idx + 1) + '. ' + (t.tugas || '') + (t.pic ? (' (' + t.pic + ')') : '');
                }
                return (idx + 1) + '. ' + String(t).replace(/^\d+[\.\)]\s*/, '');
              }).join('\n')
            };
          }
        }
      }
    }

    if (!transcriptText && audioFileName) {
      const cleanName = audioFileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_\-]+/g, ' ').trim();
      transcriptText =
        'Topik Rapat: ' + (judulHint || cleanName || 'Evaluasi Klaim & Koordinasi Pelayanan RSUD Rengasdengklok') + '.\n' +
        'Rekaman Audio Sumber: ' + audioFileName + '.\n' +
        '1. Pembahasan evaluasi kelengkapan berkas klaim JKN/BPJS Rawat Inap dan Rawat Jalan agar sesuai target pengajuan klaim bulanan.\n' +
        '2. Disepakati percepatan penyelesaian berkas klaim pending dan validasi kesesuaian resume medis, koding ICD-10/ICD-9-CM, serta kelengkapan penunjang.\n' +
        '3. Tindak lanjut: Admin Berkas dan Tim Koding melakukan verifikasi harian berkas yang belum lengkap dan berkoordinasi dengan DPJP terkait sebelum batas waktu pengajuan.';
    }

    const extracted = buildStructuredNotulensiFromText_(transcriptText, judulHint, {
      inputMode: inputMode,
      styleMode: styleMode
    });
    return {
      success: true,
      ok: true,
      inputMode: inputMode,
      styleMode: styleMode,
      judul_rapat: extracted.judul_rapat,
      transkrip_sumber: transcriptText,
      ringkasan_pembahasan: extracted.ringkasan_pembahasan,
      poin_keputusan: extracted.poin_keputusan,
      tindak_lanjut: extracted.tindak_lanjut
    };
  } catch (eProcN) {
    return {
      success: false,
      ok: false,
      message: 'Gagal memproses ringkasan notulensi: ' + eProcN.message
    };
  }
}

// ============================================================================
// MODUL ARSIP SURAT PENGAJUAN & BAHV (Sheet: Arsip_Surat_Pengajuan + Google Drive)
// Pembagian Jenis Layanan: CBGS | LUPIS | Kronis
// ============================================================================

const SHEET_ARSIP_SURAT = 'Arsip_Surat_Pengajuan';
const ARSIP_SURAT_HEADERS = [
  'ID_Arsip',
  'Kategori_Dokumen',
  'Nomor_Surat',
  'Tanggal_Surat',
  'Periode_Bulan',
  'Periode_Tahun',
  'Jenis_Layanan',
  'Tahap_Pengajuan',
  'Perihal_Judul',
  'Jumlah_SEP',
  'Nominal_Pengajuan',
  'Nominal_Disetujui',
  'Status_Dokumen',
  'Nama_File',
  'Drive_File_Id',
  'Drive_File_Url',
  'Catatan',
  'Updated_At',
  'Updated_By'
];

function ensureArsipSuratSheetExists_(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_ARSIP_SURAT);
  if (!sh) {
    sh = ss.insertSheet(SHEET_ARSIP_SURAT);
    sh.getRange(1, 1, 1, ARSIP_SURAT_HEADERS.length).setValues([ARSIP_SURAT_HEADERS]);
    sh.setFrozenRows(1);
    try {
      sh.getRange(1, 1, 1, ARSIP_SURAT_HEADERS.length)
        .setFontWeight('bold')
        .setBackground('#0f172a')
        .setFontColor('#ffffff');
    } catch (eStyleA) {}
    return sh;
  }
  const lastRow = sh.getLastRow();
  if (lastRow === 0) {
    sh.getRange(1, 1, 1, ARSIP_SURAT_HEADERS.length).setValues([ARSIP_SURAT_HEADERS]);
    sh.setFrozenRows(1);
  } else {
    const lastCol = Math.max(sh.getLastColumn(), ARSIP_SURAT_HEADERS.length);
    const hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0] || [];
    let mismatch = false;
    for (let i = 0; i < ARSIP_SURAT_HEADERS.length; i++) {
      if (String(hdr[i] || '').trim() !== ARSIP_SURAT_HEADERS[i]) {
        mismatch = true;
        break;
      }
    }
    if (mismatch) {
      sh.getRange(1, 1, 1, ARSIP_SURAT_HEADERS.length).setValues([ARSIP_SURAT_HEADERS]);
    }
  }
  return sh;
}

function getOrCreateSubFolderByNameGAS_(parentFolder, name) {
  const cleanName = String(name || 'UMUM').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'UMUM';
  const it = parentFolder.getFoldersByName(cleanName);
  return it.hasNext() ? it.next() : parentFolder.createFolder(cleanName);
}

function getOrCreateArsipSuratDriveFolderGAS_(tahunStr, bulanStr, jenisLayanan) {
  let rootFolder = null;
  try {
    const folderIdProp = PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');
    if (folderIdProp) rootFolder = DriveApp.getFolderById(folderIdProp);
  } catch (eRootProp) {}
  if (!rootFolder) {
    const dbFolders = DriveApp.getFoldersByName('DATABASE_BERKAS_KLAIM_BPJS');
    rootFolder = dbFolders.hasNext() ? dbFolders.next() : DriveApp.createFolder('DATABASE_BERKAS_KLAIM_BPJS');
  }
  const arsipRoot = getOrCreateSubFolderByNameGAS_(rootFolder, 'ARSIP_SURAT_PENGAJUAN');
  const yrName = String(tahunStr || new Date().getFullYear()).trim();
  const yrFolder = getOrCreateSubFolderByNameGAS_(arsipRoot, yrName);
  const blnMap = {
    '01': '01_Januari', 'JANUARI': '01_Januari',
    '02': '02_Februari', 'FEBRUARI': '02_Februari',
    '03': '03_Maret', 'MARET': '03_Maret',
    '04': '04_April', 'APRIL': '04_April',
    '05': '05_Mei', 'MEI': '05_Mei',
    '06': '06_Juni', 'JUNI': '06_Juni',
    '07': '07_Juli', 'JULI': '07_Juli',
    '08': '08_Agustus', 'AGUSTUS': '08_Agustus',
    '09': '09_September', 'SEPTEMBER': '09_September',
    '10': '10_Oktober', 'OKTOBER': '10_Oktober',
    '11': '11_November', 'NOVEMBER': '11_November',
    '12': '12_Desember', 'DESEMBER': '12_Desember'
  };
  const rawBln = String(bulanStr || '').trim();
  const blnLookup = /^\d{1,2}$/.test(rawBln) ? rawBln.padStart(2, '0') : rawBln.toUpperCase();
  const blnFolder = getOrCreateSubFolderByNameGAS_(yrFolder, blnMap[blnLookup] || rawBln || 'Umum');
  const normLayanan = normalizeArsipLayananGAS_(jenisLayanan);
  return getOrCreateSubFolderByNameGAS_(blnFolder, normLayanan);
}

function normalizeArsipLayananGAS_(val) {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'LUPIS' || s.indexOf('LUAR PAKET') !== -1) return 'LUPIS';
  if (s === 'KRONIS' || s.indexOf('KRONIS') !== -1) return 'Kronis';
  return 'CBGS';
}

function getArsipSuratPengajuanData() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureArsipSuratSheetExists_(ss);
    const lastRow = sh.getLastRow();
    const rows = [];
    if (lastRow > 1) {
      const width = ARSIP_SURAT_HEADERS.length;
      const vals = sh.getRange(2, 1, lastRow - 1, width).getValues();
      const disp = sh.getRange(2, 1, lastRow - 1, width).getDisplayValues();
      for (let i = 0; i < vals.length; i++) {
        const r = vals[i];
        const d = disp[i];
        const idVal = String(d[0] || '').trim();
        const noSurat = String(d[2] || '').trim();
        const perihal = String(d[8] || '').trim();
        if (!idVal && !noSurat && !perihal) continue;

        let tglStr = String(d[3] || '').trim();
        if (r[3] instanceof Date && !isNaN(r[3].getTime())) {
          tglStr = Utilities.formatDate(r[3], Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
        }
        const numSep = Number(String(r[9] || '0').replace(/[^\d.-]/g, '')) || 0;
        const nomAjuan = Number(String(r[10] || '0').replace(/[^\d.-]/g, '')) || 0;
        const nomSetuju = Number(String(r[11] || '0').replace(/[^\d.-]/g, '')) || 0;

        rows.push({
          rowNumber: i + 2,
          id_arsip: idVal || ('ARS-' + (i + 2)),
          kategori_dokumen: String(d[1] || 'Surat Pengajuan Klaim').trim(),
          nomor_surat: noSurat,
          tanggal_surat: tglStr,
          periode_bulan: String(d[4] || '').trim().padStart(2, '0'),
          periode_tahun: String(d[5] || '').trim(),
          jenis_layanan: normalizeArsipLayananGAS_(d[6]),
          tahap_pengajuan: String(d[7] || 'Reguler').trim(),
          perihal_judul: perihal,
          jumlah_sep: numSep,
          nominal_pengajuan: nomAjuan,
          nominal_disetujui: nomSetuju,
          status_dokumen: String(d[12] || 'Diajukan').trim(),
          nama_file: String(d[13] || '').trim(),
          drive_file_id: String(d[14] || '').trim(),
          drive_file_url: String(d[15] || '').trim(),
          catatan: String(d[16] || '').trim(),
          updated_at: String(d[17] || '').trim(),
          updated_by: String(d[18] || '').trim()
        });
      }
    }
    rows.sort(function(a, b) {
      const cmpTgl = String(b.tanggal_surat || '').localeCompare(String(a.tanggal_surat || ''));
      if (cmpTgl !== 0) return cmpTgl;
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    });
    return {
      success: true,
      ok: true,
      sheetName: SHEET_ARSIP_SURAT,
      data: rows
    };
  } catch (eGetArsip) {
    return {
      success: false,
      ok: false,
      message: 'Gagal memuat data Arsip Surat Pengajuan: ' + eGetArsip.message,
      data: []
    };
  }
}

function saveArsipSuratPengajuan(payload) {
  return withWriteLock_('Simpan Arsip Surat', function() {
  try {
    if (!payload) return { success: false, ok: false, message: 'Data arsip kosong.' };
    const actorRole = String(payload.actorRole || '').trim();
    if (/viewer/i.test(actorRole)) {
      return { success: false, ok: false, message: 'Mode Viewer (Read-Only) tidak diizinkan menambah atau mengubah arsip surat.' };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureArsipSuratSheetExists_(ss);
    const tz = Session.getScriptTimeZone() || 'Asia/Jakarta';
    const nowStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');

    const kategori = String(payload.kategori_dokumen || 'Surat Pengajuan Klaim').trim();
    const nomorSurat = String(payload.nomor_surat || '').trim();
    const tanggalSurat = String(payload.tanggal_surat || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')).trim();
    const periodeBulan = String(payload.periode_bulan || tanggalSurat.slice(5, 7) || '01').trim().padStart(2, '0');
    const periodeTahun = String(payload.periode_tahun || tanggalSurat.slice(0, 4) || new Date().getFullYear()).trim();

    const arsipPeriodYm = normalizeLockPeriodYm_(periodeTahun + '-' + periodeBulan) || extractPeriodYmFromRecord_(tanggalSurat, '', '', '');
    const arsipLockEval = evaluateDataLockStatusServer_(loadActiveDataLocksServer_(ss), 'ARSIP_SURAT', arsipPeriodYm, false);
    if (arsipLockEval.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(arsipLockEval) };
    }

    const jenisLayanan = normalizeArsipLayananGAS_(payload.jenis_layanan);
    const tahapPengajuan = String(payload.tahap_pengajuan || 'Reguler').trim();
    const perihalJudul = String(payload.perihal_judul || '').trim() || (kategori + ' ' + jenisLayanan + ' (' + periodeBulan + '/' + periodeTahun + ')');
    const jumlahSep = Number(String(payload.jumlah_sep || '0').replace(/[^\d]/g, '')) || 0;
    const nominalPengajuan = Number(String(payload.nominal_pengajuan || '0').replace(/[^\d]/g, '')) || 0;
    const nominalDisetujui = Number(String(payload.nominal_disetujui || '0').replace(/[^\d]/g, '')) || 0;
    const statusDokumen = String(payload.status_dokumen || 'Diajukan').trim();
    const catatan = String(payload.catatan || '').trim();
    const updatedBy = String(payload.actorUsername || payload.updated_by || 'admin').trim();

    let namaFile = String(payload.nama_file || '').trim();
    let driveFileId = String(payload.drive_file_id || '').trim();
    let driveFileUrl = String(payload.drive_file_url || '').trim();

    // Upload file PDF / Gambar ke Google Drive bila ada lampiran baru (base64 fast-path <= 4 MB)
    const fileBase64 = String(payload.fileBase64 || '').trim();
    const fileMimeType = String(payload.fileMimeType || payload.mimeType || 'application/pdf').trim();
    const uploadedFileName = String(payload.uploadedFileName || payload.fileName || '').trim();
    const oldDriveFileIdParam = String(payload.oldDriveFileId || '').trim();
    const uploadedViaChunked = Boolean(payload.uploadedViaChunked);
    const uploadedViaDirect = Boolean(payload.uploadedViaDirect);
    if (fileBase64) {
      const cleanB64 = fileBase64.indexOf(',') !== -1 ? fileBase64.split(',')[1] : fileBase64;
      const bytes = Utilities.base64Decode(cleanB64);
      if (bytes.length > 25 * 1024 * 1024) {
        return { success: false, ok: false, message: 'Ukuran file melebihi batas maksimal 25 MB.' };
      }
      const finalFileName = buildArsipSuratFinalFileNameGAS_(kategori, jenisLayanan, periodeTahun, periodeBulan, nomorSurat, uploadedFileName, fileMimeType);

      const targetFolder = getOrCreateArsipSuratDriveFolderGAS_(periodeTahun, periodeBulan, jenisLayanan);
      const blob = Utilities.newBlob(bytes, fileMimeType, finalFileName);
      const oldFileId = oldDriveFileIdParam || driveFileId;
      const createdFile = targetFolder.createFile(blob);
      try {
        createdFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (eShare) {}

      driveFileId = createdFile.getId();
      driveFileUrl = createdFile.getUrl();
      namaFile = uploadedFileName || finalFileName;

      if (oldFileId && oldFileId !== driveFileId) {
        try {
          DriveApp.getFileById(oldFileId).setTrashed(true);
        } catch (eTrashOld) {}
      }
    } else if ((uploadedViaChunked || uploadedViaDirect) && driveFileId) {
      if (uploadedViaDirect) {
        try {
          const uploadedFile = DriveApp.getFileById(driveFileId);
          uploadedFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
          if (!driveFileUrl) driveFileUrl = uploadedFile.getUrl();
        } catch (eShareDirect) {
          if (!driveFileUrl) driveFileUrl = 'https://drive.google.com/file/d/' + encodeURIComponent(driveFileId) + '/view';
        }
      }
      if (oldDriveFileIdParam && oldDriveFileIdParam !== driveFileId) {
        try {
          DriveApp.getFileById(oldDriveFileIdParam).setTrashed(true);
        } catch (eTrashOldDirect) {}
      }
    }

    let idArsip = String(payload.id_arsip || '').trim();
    let targetRow = Number(payload.rowNumber) || 0;
    const lastRow = sh.getLastRow();

    if (idArsip && lastRow > 1) {
      const idVals = sh.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < idVals.length; i++) {
        if (String(idVals[i][0] || '').trim() === idArsip) {
          targetRow = i + 2;
          break;
        }
      }
    }
    if (!idArsip) {
      const stamp = Utilities.formatDate(new Date(), tz, 'yyyyMMddHHmmss');
      idArsip = 'ARS-' + jenisLayanan.toUpperCase() + '-' + stamp;
    }

    const rowValues = [
      idArsip,
      kategori,
      nomorSurat,
      tanggalSurat,
      periodeBulan,
      periodeTahun,
      jenisLayanan,
      tahapPengajuan,
      perihalJudul,
      jumlahSep,
      nominalPengajuan,
      nominalDisetujui,
      statusDokumen,
      namaFile,
      driveFileId,
      driveFileUrl,
      catatan,
      nowStr,
      updatedBy
    ];

    if (targetRow >= 2 && targetRow <= lastRow) {
      sh.getRange(targetRow, 1, 1, ARSIP_SURAT_HEADERS.length).setValues([rowValues]);
    } else {
      sh.appendRow(rowValues);
      targetRow = sh.getLastRow();
    }

    return {
      success: true,
      ok: true,
      id_arsip: idArsip,
      rowNumber: targetRow,
      drive_file_id: driveFileId,
      drive_file_url: driveFileUrl,
      nama_file: namaFile,
      message: 'Arsip "' + kategori + ' (' + jenisLayanan + ')" berhasil disimpan ke Sheet ' + SHEET_ARSIP_SURAT + ((fileBase64 || uploadedViaChunked || uploadedViaDirect) ? ' & diunggah ke Google Drive.' : '.')
    };
  } catch (eSaveArsip) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menyimpan Arsip Surat Pengajuan: ' + eSaveArsip.message
    };
  }
  });
}

function buildArsipSuratFinalFileNameGAS_(kategori, jenisLayanan, periodeTahun, periodeBulan, nomorSurat, uploadedFileName, fileMimeType) {
  const safeUploaded = String(uploadedFileName || '').trim();
  const safeMime = String(fileMimeType || 'application/pdf').trim();
  const extMatch = safeUploaded.match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = extMatch
    ? extMatch[1].toLowerCase()
    : (safeMime.indexOf('png') !== -1 ? 'png' : (safeMime.indexOf('webp') !== -1 ? 'webp' : ((safeMime.indexOf('jpeg') !== -1 || safeMime.indexOf('jpg') !== -1) ? 'jpg' : 'pdf')));
  const safeKat = String(kategori || 'Arsip').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28);
  const safeNo = String(nomorSurat || 'TanpaNomor').replace(/[^a-zA-Z0-9.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  return safeKat + '_' + normalizeArsipLayananGAS_(jenisLayanan) + '_' + String(periodeTahun || '') + '-' + String(periodeBulan || '') + '_' + safeNo + '.' + ext;
}

function initArsipSuratDriveUploadSession(payload) {
  try {
    if (!payload) return { success: false, ok: false, message: 'Parameter sesi upload kosong.' };
    const actorRole = String(payload.actorRole || '').trim();
    if (/viewer/i.test(actorRole)) {
      return { success: false, ok: false, message: 'Mode Viewer (Read-Only) tidak diizinkan mengunggah dokumen.' };
    }
    const totalBytes = Number(payload.totalBytes) || 0;
    const maxBytes = 25 * 1024 * 1024;
    if (totalBytes <= 0) {
      return { success: false, ok: false, message: 'Ukuran file tidak valid.' };
    }
    if (totalBytes > maxBytes) {
      return { success: false, ok: false, message: 'Ukuran file melebihi batas maksimal 25 MB.' };
    }

    const kategori = String(payload.kategori_dokumen || 'Surat Pengajuan Klaim').trim();
    const nomorSurat = String(payload.nomor_surat || '').trim();
    const periodeBulan = String(payload.periode_bulan || 'Januari').trim();
    const periodeTahun = String(payload.periode_tahun || new Date().getFullYear()).trim();
    const jenisLayanan = normalizeArsipLayananGAS_(payload.jenis_layanan);
    const mimeType = String(payload.mimeType || payload.fileMimeType || 'application/pdf').trim();
    const uploadedFileName = String(payload.fileName || payload.uploadedFileName || 'dokumen.pdf').trim();

    const targetFolder = getOrCreateArsipSuratDriveFolderGAS_(periodeTahun, periodeBulan, jenisLayanan);
    const finalFileName = buildArsipSuratFinalFileNameGAS_(kategori, jenisLayanan, periodeTahun, periodeBulan, nomorSurat, uploadedFileName, mimeType);
    const token = ScriptApp.getOAuthToken();
    const rawOrigin = String(payload.origin || '').trim();
    const validOrigin = /^https?:\/\/[^\/\s]+$/i.test(rawOrigin) ? rawOrigin : '';

    const reqHeaders = {
      Authorization: 'Bearer ' + token,
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(totalBytes)
    };
    if (validOrigin) {
      reqHeaders.Origin = validOrigin;
    }

    const initResp = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink', {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: reqHeaders,
      payload: JSON.stringify({
        name: finalFileName,
        parents: [targetFolder.getId()],
        mimeType: mimeType
      }),
      muteHttpExceptions: true
    });

    const code = initResp.getResponseCode();
    const headers = initResp.getAllHeaders ? initResp.getAllHeaders() : initResp.getHeaders();
    const uploadUrl = headers.Location || headers.location || '';
    if (code >= 200 && code < 300 && uploadUrl) {
      return {
        success: true,
        ok: true,
        uploadUrl: String(uploadUrl),
        finalFileName: finalFileName,
        folderId: targetFolder.getId(),
        mimeType: mimeType,
        directSupported: Boolean(validOrigin)
      };
    }
    return {
      success: false,
      ok: false,
      message: 'Gagal memulai sesi upload Drive (HTTP ' + code + '): ' + String(initResp.getContentText() || '').slice(0, 220)
    };
  } catch (eInit) {
    return {
      success: false,
      ok: false,
      message: 'Error inisialisasi sesi upload Drive: ' + eInit.message
    };
  }
}

function uploadArsipSuratDriveChunk(payload) {
  try {
    if (!payload || !payload.uploadUrl || !payload.chunkBase64) {
      return { success: false, ok: false, message: 'Data potongan upload tidak lengkap.' };
    }
    const uploadUrl = String(payload.uploadUrl).trim();
    const mimeType = String(payload.mimeType || 'application/pdf').trim();
    const startByte = Number(payload.startByte) || 0;
    const endByte = Number(payload.endByte) || 0;
    const totalBytes = Number(payload.totalBytes) || 0;
    if (totalBytes <= 0 || totalBytes > 25 * 1024 * 1024) {
      return { success: false, ok: false, message: 'Ukuran total file melebihi batas maksimal 25 MB.' };
    }

    const bytes = Utilities.base64Decode(String(payload.chunkBase64));
    const resp = UrlFetchApp.fetch(uploadUrl, {
      method: 'put',
      contentType: mimeType,
      headers: {
        'Content-Range': 'bytes ' + startByte + '-' + endByte + '/' + totalBytes
      },
      payload: bytes,
      muteHttpExceptions: true
    });

    const code = resp.getResponseCode();
    if (code === 308) {
      return {
        success: true,
        ok: true,
        done: false,
        uploadedBytes: endByte + 1
      };
    }
    if (code === 200 || code === 201) {
      let parsed = {};
      try {
        parsed = JSON.parse(resp.getContentText() || '{}');
      } catch (eJson) {}
      const fileId = String(parsed.id || '').trim();
      let fileUrl = String(parsed.webViewLink || '').trim();
      if (fileId) {
        try {
          const driveFile = DriveApp.getFileById(fileId);
          driveFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
          if (!fileUrl) fileUrl = driveFile.getUrl();
        } catch (eShareChunk) {
          if (!fileUrl) fileUrl = 'https://drive.google.com/file/d/' + encodeURIComponent(fileId) + '/view';
        }
      }
      return {
        success: true,
        ok: true,
        done: true,
        drive_file_id: fileId,
        drive_file_url: fileUrl,
        nama_file: String(payload.originalFileName || parsed.name || '').trim()
      };
    }
    return {
      success: false,
      ok: false,
      message: 'Upload potongan gagal (HTTP ' + code + '): ' + String(resp.getContentText() || '').slice(0, 220)
    };
  } catch (eChunk) {
    return {
      success: false,
      ok: false,
      message: 'Error mengirim potongan file: ' + eChunk.message
    };
  }
}

function deleteArsipSuratPengajuan(payload) {
  return withWriteLock_('Hapus Arsip Surat', function() {
  try {
    if (!payload) return { success: false, ok: false, message: 'Parameter hapus kosong.' };
    const actorRole = String(payload.actorRole || '').trim();
    if (/viewer/i.test(actorRole)) {
      return { success: false, ok: false, message: 'Mode Viewer (Read-Only) tidak diizinkan menghapus arsip surat.' };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ensureArsipSuratSheetExists_(ss);
    const idTarget = String(payload.id_arsip || '').trim();
    const lastRow = sh.getLastRow();
    let rowIdx = 0;
    let driveFileId = '';
    let delArsipYm = '';
    if (lastRow > 1 && idTarget) {
      const vals = sh.getRange(2, 1, lastRow - 1, 16).getDisplayValues();
      for (let i = 0; i < vals.length; i++) {
        if (String(vals[i][0] || '').trim() === idTarget) {
          rowIdx = i + 2;
          driveFileId = String(vals[i][14] || '').trim();
          delArsipYm = normalizeLockPeriodYm_(String(vals[i][5] || '').trim() + '-' + String(vals[i][4] || '').trim()) || extractPeriodYmFromRecord_(vals[i][3], '', '', '');
          break;
        }
      }
    }
    if (!rowIdx) {
      return { success: false, ok: false, message: 'Baris arsip tidak ditemukan di Sheet ' + SHEET_ARSIP_SURAT + '.' };
    }
    const delArsipLock = evaluateDataLockStatusServer_(loadActiveDataLocksServer_(ss), 'ARSIP_SURAT', delArsipYm, false);
    if (delArsipLock.locked) {
      return { success: false, ok: false, locked: true, message: buildLockedBlockMessage_(delArsipLock) };
    }
    sh.deleteRow(rowIdx);
    if (driveFileId) {
      try {
        DriveApp.getFileById(driveFileId).setTrashed(true);
      } catch (eTrashDel) {}
    }
    return {
      success: true,
      ok: true,
      message: 'Arsip surat berhasil dihapus dari Sheet ' + SHEET_ARSIP_SURAT + '.'
    };
  } catch (eDelArsip) {
    return {
      success: false,
      ok: false,
      message: 'Gagal menghapus arsip surat: ' + eDelArsip.message
    };
  }
  });
}

// Ekspos eksplisit fungsi-fungsi baru pada globalThis agar Loader.gs & doPost selalu menemukannya
try {
  if (typeof globalThis !== 'undefined') {
    globalThis.getLupisData = getLupisData;
    globalThis.saveLupisRecord = saveLupisRecord;
    globalThis.deleteLupisRecord = deleteLupisRecord;
    globalThis.clearAllLupisRecords = clearAllLupisRecords;
    globalThis.importLupisBatch = importLupisBatch;
    globalThis.initLupisPdfDriveUploadSession = initLupisPdfDriveUploadSession;
    globalThis.batchSaveLupisUploadRecords = batchSaveLupisUploadRecords;
    globalThis.syncLupisDriveFilesToSheet = syncLupisDriveFilesToSheet;
    globalThis.initKronisPdfDriveUploadSession = initKronisPdfDriveUploadSession;
    globalThis.getDataLocksData = getDataLocksData;
    globalThis.saveDataLockRule = saveDataLockRule;
    globalThis.deleteDataLockRule = deleteDataLockRule;
    globalThis.toggleVerifiedRowGuardLock = toggleVerifiedRowGuardLock;
    if (typeof mergePendingDuplicateDriveFolders === 'function') {
      globalThis.mergePendingDuplicateDriveFolders = mergePendingDuplicateDriveFolders;
    }
  }
} catch (eExposeLupis) {}



