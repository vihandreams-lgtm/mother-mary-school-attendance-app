import React, { useState, useRef, useEffect, useMemo } from 'react';
import QRCode from 'react-qr-code';
import QRCodeGenerator from 'qrcode';
import JSZip from 'jszip';
import { Scanner } from '@yudiel/react-qr-scanner';
import { onAuthStateChanged, signOut, signInWithEmailAndPassword } from 'firebase/auth';
import { auth, db } from './firebase';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  setDoc,
  getDocs,
} from 'firebase/firestore';
import DutyTeacherScanner from './components/DutyTeacherScanner';

// ============ WHITE-LABEL VARIABLES ============
const SCHOOL_NAME = import.meta.env.VITE_SCHOOL_NAME || "St. Mary's Demo Primary School";
const SCHOOL_ADDRESS = import.meta.env.VITE_SCHOOL_ADDRESS || "P.O. Box 115301 Wakiso";
const SMS_WORKER_URL = import.meta.env.VITE_SMS_WORKER_URL || 'https://hidden-star-3e60.vihandreams.workers.dev/';

// 🟢 THEME COLORS
const PRIMARY_COLOR = import.meta.env.VITE_PRIMARY_COLOR || '#991b1b';
const PRIMARY_DARK = import.meta.env.VITE_PRIMARY_DARK || '#7f1d1d';
const PRIMARY_LIGHT = import.meta.env.VITE_PRIMARY_LIGHT || '#fee2e2';

const useMediaQuery = (query) => {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const handler = (e) => setMatches(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [query]);
  return matches;
};

const getEATDate = () => {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
};

// ============ PHOTO HELPERS ============
const compressImage = (file, maxSize = 320, quality = 0.75) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read_failed'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode_failed'));
      img.onload = () => {
        let { width, height } = img;
        if (width > height) {
          if (width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
};

// ============ SMS HELPERS ============
const normalizePhone = (raw) => {
  if (!raw) return null;
  const digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return null;
  if (digits.length === 10 && digits.startsWith('0')) return '+256' + digits.slice(1);
  if (digits.length === 9) return '+256' + digits;
  if (digits.length === 12 && digits.startsWith('256')) return '+' + digits;
  if (digits.length >= 11 && digits.length <= 15) return '+' + digits;
  return null;
};

const sendAttendanceSMS = async ({ phone, pupilName, type, time, date }) => {
  try {
    const normalized = normalizePhone(phone);
    if (!normalized) {
      console.warn('[SMS] Skipped — invalid phone number:', phone);
      return { ok: false, error: 'invalid_phone' };
    }
    const message =
      type === 'arrival'
        ? `${SCHOOL_NAME}: Dear Parent, your child ${pupilName} has arrived at school safely on ${date} at ${time}.`
        : `${SCHOOL_NAME}: Dear Parent, your child ${pupilName} has departed from school on ${date} at ${time}.`;

    const res = await fetch(SMS_WORKER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: normalized,
        message,
        sender_id: 'WizaSMS',
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[SMS] Send failed:', res.status, data);
      return { ok: false, error: data };
    }
    console.log(`[SMS] ${type} sent to ${normalized} for ${pupilName}`);
    return { ok: true, data };
  } catch (err) {
    console.error('[SMS] Exception during send:', err);
    return { ok: false, error: err.message };
  }
};

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: '#cbd5e1', fontFamily: 'Inter, system-ui, sans-serif', padding: '20px', boxSizing: 'border-box' }}>
      <div style={{ background: '#faf9f7', borderRadius: '16px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)', padding: '30px', width: '100%', maxWidth: '400px', border: '1px solid #d1d5db' }}>
        <h2 style={{ margin: '0 0 8px 0', fontSize: '20px', fontWeight: '900', color: '#111827', textAlign: 'center' }}>Sign In</h2>
        <p style={{ margin: '0 0 24px 0', fontSize: '13px', color: '#4b5563', textAlign: 'center' }}>{SCHOOL_NAME}</p>
        {error && (<div style={{ background: PRIMARY_LIGHT, color: PRIMARY_COLOR, padding: '10px', borderRadius: '8px', marginBottom: '16px', fontSize: '13px', fontWeight: '700' }}>{error}</div>)}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Email Address</label>
            <input type="email" placeholder="admin@school.com" value={email} onChange={(e) => setEmail(e.target.value)} required style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', boxSizing: 'border-box', background: '#f3f4f6' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Password</label>
            <div style={{ position: 'relative' }}>
              <input type={showPassword ? 'text' : 'password'} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ width: '100%', padding: '12px 45px 12px 12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', boxSizing: 'border-box', background: '#f3f4f6' }} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {showPassword ? (
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4b5563" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4b5563" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                )}
              </button>
            </div>
          </div>
          <button type="submit" disabled={loading} style={{ padding: '14px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: loading ? 'not-allowed' : 'pointer', fontSize: '14px', opacity: loading ? 0.7 : 1, transition: 'opacity 0.2s' }}>{loading ? 'Signing In...' : 'Sign In'}</button>
        </form>
      </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [userRole, setUserRole] = useState(null);
  const [roleLoading, setRoleLoading] = useState(false);

  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showInstallModal, setShowInstallModal] = useState(false);

  useEffect(() => {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    });
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') console.log('User accepted install');
      setDeferredPrompt(null);
    } else {
      setShowInstallModal(true);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setUserRole(null);
      setRoleLoading(false);
      return;
    }
    setRoleLoading(true);
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          setUserRole(snap.data().role || 'admin');
        } else {
          setUserRole('admin');
        }
      } catch (err) {
        console.error('Role lookup failed:', err);
        setUserRole('admin');
      } finally {
        setRoleLoading(false);
      }
    })();
  }, [user]);

  const handleLogout = async () => {
    try { await signOut(auth); } catch (error) { console.error('Logout error:', error); }
  };

  const [pupils, setPupils] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [nonTeaching, setNonTeaching] = useState([]);
  const [photoCache, setPhotoCache] = useState({});

  useEffect(() => {
    const unsubPupils = onSnapshot(collection(db, 'pupils'), (snapshot) => {
      setPupils(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });
    const unsubTeachers = onSnapshot(collection(db, 'teachers'), (snapshot) => {
      setTeachers(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });
    const unsubNonTeaching = onSnapshot(collection(db, 'nonTeaching'), (snapshot) => {
      setNonTeaching(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });

    return () => { unsubPupils(); unsubTeachers(); unsubNonTeaching(); };
  }, []);

  const getPhotoKey = (person) => `${person.category}_${person.id}`;

  const getPhotoForUser = async (person) => {
    const key = getPhotoKey(person);
    if (photoCache[key] !== undefined) return photoCache[key];
    try {
      const snap = await getDoc(doc(db, 'photos', key));
      const photo = snap.exists() ? (snap.data().photo || null) : null;
      setPhotoCache(prev => ({ ...prev, [key]: photo }));
      return photo;
    } catch (err) { return null; }
  };

  const migratePhotosIfNeeded = async () => {
    try {
      const flagSnap = await getDoc(doc(db, 'settings', 'photoMigration'));
      if (flagSnap.exists() && flagSnap.data().done) return;
      const cols = [{ name: 'pupils', category: 'Pupil' }, { name: 'teachers', category: 'Teacher' }, { name: 'nonTeaching', category: 'Non-Teaching' }];
      let migrated = 0;
      for (const col of cols) {
        const snap = await getDocs(collection(db, col.name));
        for (const docSnap of snap.docs) {
          const data = docSnap.data();
          if (data.photo && String(data.photo).trim()) {
            const key = `${col.category}_${docSnap.id}`;
            await setDoc(doc(db, 'photos', key), { photo: data.photo });
            await updateDoc(doc(db, col.name, docSnap.id), { photo: deleteField() });
            migrated++;
          }
        }
      }
      await setDoc(doc(db, 'settings', 'photoMigration'), { done: true, migratedAt: new Date().toISOString(), count: migrated });
    } catch (err) { }
  };

  useEffect(() => {
    if (!user || !userRole) return;
    if (userRole !== 'admin' && userRole !== 'dev_admin') return;
    migratePhotosIfNeeded();
  }, [user, userRole]);

  const resetDailyIfNeeded = async () => {
    try {
      const eatDate = getEATDate();
      const settingsRef = doc(db, 'settings', 'dailyReset');
      const settingsSnap = await getDoc(settingsRef);
      const lastResetDate = settingsSnap.exists() ? settingsSnap.data().lastResetDate : null;
      if (lastResetDate === eatDate) return;

      const allCols = ['pupils', 'teachers', 'nonTeaching'];
      const updatePromises = [];
      for (const col of allCols) {
        const snapshot = await getDocs(collection(db, col));
        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.category === 'Administrator') return;
          if (data.attendanceHistory && data.attendanceHistory[eatDate]) return;
          updatePromises.push(updateDoc(doc(db, col, docSnap.id), { status: 'Absent', arrivalTime: '--', morningStatus: 'Absent', departureTime: '--', eveningStatus: 'Absent' }));
        });
      }
      await Promise.all(updatePromises);
      await setDoc(settingsRef, { lastResetDate: eatDate }, { merge: true });
    } catch (err) { }
  };

  useEffect(() => { if (user) resetDailyIfNeeded(); }, [user]);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [openDropdown, setOpenDropdown] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isMobile = useMediaQuery('(max-width: 768px)');
  const [sidebarWidth, setSidebarWidth] = useState(300);
  const isResizing = useRef(false);

  const today = getEATDate();
  const [selectedDate, setSelectedDate] = useState(today);

  const getRecordForDate = (person, dateStr) => {
    const rec = person.attendanceHistory?.[dateStr];
    if (rec) return { arrivalTime: rec.arrivalTime || '--', morningStatus: rec.morningStatus || 'Absent', departureTime: rec.departureTime || '--', eveningStatus: rec.eveningStatus || 'Absent' };
    if (dateStr === today) return { arrivalTime: person.arrivalTime || '--', morningStatus: person.morningStatus || 'Absent', departureTime: person.departureTime || '--', eveningStatus: person.eveningStatus || 'Absent' };
    return { arrivalTime: '--', morningStatus: 'Absent', departureTime: '--', eveningStatus: 'Absent' };
  };

  const timeToMinutes = (t) => {
    if (!t || t === '--') return Number.MAX_SAFE_INTEGER;
    const m = String(t).match(/(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
    if (!m) return Number.MAX_SAFE_INTEGER;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ampm = (m[3] || '').toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  };

  const [termStartDate, setTermStartDate] = useState('2026-01-01');
  const [termEndDate, setTermEndDate] = useState('2026-12-31');
  const [publicHolidays, setPublicHolidays] = useState([{ date: '2026-01-01', name: 'New Year' }, { date: '2026-12-25', name: 'Christmas' }]);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');
  const [arrivalDeadline, setArrivalDeadline] = useState('08:00');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSaveMsg, setSettingsSaveMsg] = useState('');

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const ref = doc(db, 'settings', 'attendanceSettings');
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const d = snap.data();
          if (d.termStartDate) setTermStartDate(d.termStartDate);
          if (d.termEndDate) setTermEndDate(d.termEndDate);
          if (d.arrivalDeadline) setArrivalDeadline(d.arrivalDeadline);
          if (Array.isArray(d.publicHolidays)) setPublicHolidays(d.publicHolidays);
        }
      } catch (err) { }
    })();
  }, [user]);

  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    setSettingsSaveMsg('');
    try {
      await setDoc(doc(db, 'settings', 'attendanceSettings'), { termStartDate, termEndDate, arrivalDeadline, publicHolidays, updatedAt: new Date().toISOString() }, { merge: true });
      setSettingsSaveMsg('✓ Settings saved successfully');
      setTimeout(() => setSettingsSaveMsg(''), 3000);
    } catch (err) { setSettingsSaveMsg('⚠️ Failed to save. Please try again.'); }
    finally { setSettingsSaving(false); }
  };

  const [bulkDeleteTarget, setBulkDeleteTarget] = useState(null);
  const [historyModal, setHistoryModal] = useState(null);
  const [historyDate, setHistoryDate] = useState(today);
  const [modalCategory, setModalCategory] = useState(null);

  const [scanLog, setScanLog] = useState([]);
  const lastScanTimeRef = useRef({});

  const [registrationSuccess, setRegistrationSuccess] = useState(null);
  const [regType, setRegType] = useState('pupil');
  const [nameInput, setNameInput] = useState('');
  const [classInput, setClassInput] = useState('Baby Class');
  const [sexInput, setSexInput] = useState('Male');
  const [telInput, setTelInput] = useState('');
  const [roleInput, setRoleInput] = useState('Security');
  const [photoInput, setPhotoInput] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [editingPerson, setEditingPerson] = useState(null);
  const [editPhotoBusy, setEditPhotoBusy] = useState(false);

  const [webcamOpen, setWebcamOpen] = useState(false);
  const [webcamBusy, setWebcamBusy] = useState(false);
  const [webcamError, setWebcamError] = useState('');
  const webcamVideoRef = useRef(null);
  const webcamStreamRef = useRef(null);
  const webcamTargetRef = useRef(null);

  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [promoteNewClass, setPromoteNewClass] = useState('');
  const [promoteLoading, setPromoteLoading] = useState(false);

  const schoolClasses = ["Baby Class", "Middle Class", "Top Class", "P.1", "P.2", "P.3", "P.4", "P.5", "P.6", "P.7"];
  const [selectedClassView, setSelectedClassView] = useState("P.2");
  const [studentSearchQuery, setStudentSearchQuery] = useState("");
  const [classFilterStatus, setClassFilterStatus] = useState('all');
  const [teacherFilterStatus, setTeacherFilterStatus] = useState("all");
  const [nonTeachingFilterStatus, setNonTeachingFilterStatus] = useState("all");

  const [idSearchQuery, setIdSearchQuery] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [idCategoryFilter, setIdCategoryFilter] = useState("All");
  const [idClassFilter, setIdClassFilter] = useState("All");
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const rowsPerPage = 10;

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualEntryName, setManualEntryName] = useState('');
  const [manualEntryStatus, setManualEntryStatus] = useState('');
  const [manualEntrySelectedPerson, setManualEntrySelectedPerson] = useState(null);
  const [manualSuggestions, setManualSuggestions] = useState([]);

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isResizing.current) return;
      const newWidth = e.clientX;
      if (newWidth >= 260 && newWidth <= 450) setSidebarWidth(newWidth);
    };
    const handleMouseUp = () => {
      isResizing.current = false;
      document.body.style.cursor = 'default';
      document.body.style.userSelect = 'auto';
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => { window.removeEventListener('mousemove', handleMouseMove); window.removeEventListener('mouseup', handleMouseUp); };
  }, []);

  const startResizing = () => { isResizing.current = true; document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none'; };

  const allUsers = useMemo(() => [...pupils, ...teachers, ...nonTeaching], [pupils, teachers, nonTeaching]);
  const allUserNames = useMemo(() => allUsers.map((u) => u.name), [allUsers]);
  const filteredSuggestions = idSearchQuery.trim() === "" ? [] : allUserNames.filter((name) => name.toLowerCase().includes(idSearchQuery.toLowerCase())).slice(0, 8);

  const isLateArrival = (currentDate) => {
    const [deadlineHour, deadlineMinute] = arrivalDeadline.split(':').map(Number);
    const currentHour = currentDate.getHours();
    const currentMinute = currentDate.getMinutes();
    return currentHour > deadlineHour || (currentHour === deadlineHour && currentMinute > deadlineMinute);
  };

  const isWithinCooldown = (personKey) => {
    const last = lastScanTimeRef.current[personKey];
    if (!last) return false;
    return Date.now() - last < 20000;
  };

  const handleScan = async (result) => {
    if (!result || !result[0]?.rawValue) return { ok: false, reason: 'empty' };
    try {
      const parsed = JSON.parse(result[0].rawValue);
      const matchingPerson = allUsers.find((u) => u.name === parsed.name && u.category === parsed.type);
      if (!matchingPerson) return { ok: false, reason: 'unknown_qr', name: parsed.name };
      const personKey = `${matchingPerson.category}-${matchingPerson.id}`;
      if (isWithinCooldown(personKey)) {
        const elapsed = Date.now() - lastScanTimeRef.current[personKey];
        const remaining = Math.max(1, Math.ceil((20000 - elapsed) / 1000));
        return { ok: false, reason: 'cooldown', name: matchingPerson.name, remaining };
      }
      lastScanTimeRef.current[personKey] = Date.now();

      const now = new Date();
      const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const dateKey = getEATDate();
      const morningStatus = isLateArrival(now) ? 'Late' : 'Present';

      let collectionName = '';
      if (matchingPerson.category === 'Pupil') collectionName = 'pupils';
      else if (matchingPerson.category === 'Teacher') collectionName = 'teachers';
      else if (matchingPerson.category === 'Non-Teaching') collectionName = 'nonTeaching';

      if (!collectionName) return { ok: false, reason: 'invalid_category', name: matchingPerson.name };

      const docRef = doc(db, collectionName, matchingPerson.id);
      const docSnap = await getDoc(docRef);
      if (!docSnap.exists()) return { ok: false, reason: 'not_found', name: matchingPerson.name };

      const person = docSnap.data();
      let action = null;
      let updatedPerson = { ...person };

      if (person.status === 'Absent') {
        action = 'arrival';
        updatedPerson = {
          ...person, status: 'Present', morningStatus, arrivalTime: timeString, eveningStatus: 'On Campus',
          attendanceCount: (person.attendanceCount || 0) + 1,
          attendanceHistory: { ...(person.attendanceHistory || {}), [dateKey]: { arrivalTime: timeString, morningStatus, departureTime: '--', eveningStatus: 'On Campus' } },
        };
        await addDoc(collection(db, 'attendance'), {
          name: person.name, category: person.category, date: dateKey, arrivalTime: timeString, morningStatus, departureTime: '--', eveningStatus: 'On Campus',
          timestamp: now.toISOString(), scannedBy: auth.currentUser?.uid || null, scannedByName: auth.currentUser?.email || 'Unknown', source: userRole === 'scanner_agent' ? 'duty_scanner' : 'admin_scanner',
        });
      } else if (person.status === 'Present' && person.eveningStatus !== 'Departed') {
        action = 'departure';
        updatedPerson = {
          ...person, departureTime: timeString, eveningStatus: 'Departed',
          attendanceHistory: { ...(person.attendanceHistory || {}), [dateKey]: { ...(person.attendanceHistory?.[dateKey] || {}), departureTime: timeString, eveningStatus: 'Departed' } },
        };
        await addDoc(collection(db, 'attendance'), {
          name: person.name, category: person.category, date: dateKey, arrivalTime: person.arrivalTime || '--', morningStatus: person.morningStatus || 'Present', departureTime: timeString, eveningStatus: 'Departed',
          timestamp: now.toISOString(), scannedBy: auth.currentUser?.uid || null, scannedByName: auth.currentUser?.email || 'Unknown', source: userRole === 'scanner_agent' ? 'duty_scanner' : 'admin_scanner',
        });
      } else {
        setScanLog((prev) => [{ name: person.name, category: person.category, time: timeString, status: 'Already Departed for Today' }, ...prev].slice(0, 10));
        return { ok: false, reason: 'already_departed', name: person.name, time: timeString };
      }

      await updateDoc(docRef, updatedPerson);

      if (person.category === 'Pupil' && person.parentTel && String(person.parentTel).trim() && action) {
        const smsDate = new Date(dateKey + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        sendAttendanceSMS({ phone: person.parentTel, pupilName: person.name, type: action, time: timeString, date: smsDate }).catch((err) => console.error('[SMS] unhandled:', err));
      }

      const logStatus = action === 'arrival' ? morningStatus : 'Departed';
      setScanLog((prev) => [{ name: person.name, category: person.category, time: timeString, status: logStatus }, ...prev].slice(0, 10));

      return { ok: true, action, name: person.name, category: person.category, status: logStatus, time: timeString };
    } catch (e) {
      return { ok: false, reason: 'error', message: e.message };
    }
  };

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    try {
      const compressed = await compressImage(file, 320, 0.75);
      setPhotoInput(compressed);
    } catch (err) { alert('Could not process that image.'); }
    finally { setPhotoBusy(false); e.target.value = ''; }
  };

  const handleEditPhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditPhotoBusy(true);
    try {
      const compressed = await compressImage(file, 320, 0.75);
      setEditingPerson((prev) => (prev ? { ...prev, photo: compressed } : prev));
    } catch (err) { alert('Could not process that image.'); }
    finally { setEditPhotoBusy(false); e.target.value = ''; }
  };

  const openWebcam = (target) => {
    webcamTargetRef.current = target;
    setWebcamError('');
    setWebcamBusy(false);
    setWebcamOpen(true);
  };

  const closeWebcam = () => setWebcamOpen(false);

  useEffect(() => {
    if (!webcamOpen) return;
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setWebcamError('Camera not supported.'); return; }
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 720 }, height: { ideal: 720 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        webcamStreamRef.current = stream;
        if (webcamVideoRef.current) webcamVideoRef.current.srcObject = stream;
      } catch (err) { setWebcamError('Could not access camera.'); }
    })();
    return () => {
      cancelled = true;
      if (webcamStreamRef.current) { webcamStreamRef.current.getTracks().forEach((t) => t.stop()); webcamStreamRef.current = null; }
      if (webcamVideoRef.current) webcamVideoRef.current.srcObject = null;
    };
  }, [webcamOpen]);

  const captureWebcam = async () => {
    if (!webcamVideoRef.current) return;
    setWebcamBusy(true);
    try {
      const video = webcamVideoRef.current;
      const vw = video.videoWidth || 640, vh = video.videoHeight || 640;
      const size = Math.min(vw, vh);
      const crop = document.createElement('canvas'); crop.width = size; crop.height = size;
      const cctx = crop.getContext('2d'); const sx = (vw - size) / 2, sy = (vh - size) / 2;
      cctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);
      const out = document.createElement('canvas'); out.width = 320; out.height = 320;
      const octx = out.getContext('2d'); octx.drawImage(crop, 0, 0, 320, 320);
      const dataUrl = out.toDataURL('image/webp', 0.75);
      if (webcamTargetRef.current === 'register') setPhotoInput(dataUrl);
      else if (webcamTargetRef.current === 'edit') setEditingPerson((prev) => (prev ? { ...prev, photo: dataUrl } : prev));
      closeWebcam();
    } catch (err) { setWebcamError('Could not capture photo.'); }
    finally { setWebcamBusy(false); }
  };

  const openEditModal = async (person) => {
    const key = getPhotoKey(person);
    let photo = photoCache[key];
    if (photo === undefined) {
      try { const snap = await getDoc(doc(db, 'photos', key)); photo = snap.exists() ? (snap.data().photo || '') : ''; } catch (err) { photo = ''; }
    }
    setEditingPerson({ id: person.id, category: person.category, name: person.name || '', class: person.class || 'Baby Class', sex: person.sex || 'Male', tel: person.parentTel || '', role: person.role || 'Security', photo: photo || '' });
  };

  const handleEditSave = async (e) => {
    e.preventDefault();
    if (!editingPerson) return;
    const trimmedName = editingPerson.name.trim();
    if (!trimmedName) { alert('Name cannot be empty.'); return; }
    let collectionName = '';
    if (editingPerson.category === 'Pupil') collectionName = 'pupils';
    else if (editingPerson.category === 'Teacher') collectionName = 'teachers';
    else if (editingPerson.category === 'Non-Teaching') collectionName = 'nonTeaching';
    if (!collectionName) return;

    try {
      const updateData = { name: trimmedName };
      if (editingPerson.category === 'Pupil') {
        updateData.class = editingPerson.class; updateData.sex = editingPerson.sex; updateData.parentTel = editingPerson.tel;
        updateData.qrCodeData = JSON.stringify({ type: 'Pupil', name: trimmedName, class: editingPerson.class });
      } else if (editingPerson.category === 'Teacher') {
        updateData.qrCodeData = JSON.stringify({ type: 'Teacher', name: trimmedName });
      } else if (editingPerson.category === 'Non-Teaching') {
        updateData.role = editingPerson.role;
        updateData.qrCodeData = JSON.stringify({ type: 'Non-Teaching', name: trimmedName, role: editingPerson.role });
      }
      await updateDoc(doc(db, collectionName, editingPerson.id), updateData);
      const photoKey = getPhotoKey(editingPerson);
      if (editingPerson.photo) {
        await setDoc(doc(db, 'photos', photoKey), { photo: editingPerson.photo });
        setPhotoCache(prev => ({ ...prev, [photoKey]: editingPerson.photo }));
      } else {
        try { await deleteDoc(doc(db, 'photos', photoKey)); } catch (err) { }
        setPhotoCache(prev => ({ ...prev, [photoKey]: null }));
      }
      setEditingPerson(null);
    } catch (err) { alert('Failed to save changes.'); }
  };

  const handleRegistration = async (e) => {
    e.preventDefault();
    if (!nameInput.trim()) { alert('Please enter a name!'); return; }
    const newPerson = {
      name: nameInput, category: regType === 'teacher' ? 'Teacher' : regType === 'non-teaching' ? 'Non-Teaching' : 'Pupil',
      status: 'Absent', arrivalTime: '--', morningStatus: 'Absent', departureTime: '--', eveningStatus: 'Absent',
      attendanceCount: 0, attendanceHistory: {},
      qrCodeData: JSON.stringify({ type: regType === 'teacher' ? 'Teacher' : regType === 'non-teaching' ? 'Non-Teaching' : 'Pupil', name: nameInput, ...(regType === 'pupil' && { class: classInput }), ...(regType === 'non-teaching' && { role: roleInput }) }),
    };
    if (regType === 'pupil') { newPerson.class = classInput; newPerson.sex = sexInput; newPerson.parentTel = telInput; }
    else if (regType === 'teacher') { newPerson.lastSeen = 'Never'; }
    else if (regType === 'non-teaching') { newPerson.role = roleInput; }

    const collectionName = regType === 'pupil' ? 'pupils' : regType === 'teacher' ? 'teachers' : 'nonTeaching';
    try {
      const docRef = await addDoc(collection(db, collectionName), newPerson);
      if (photoInput) {
        const photoKey = `${newPerson.category}_${docRef.id}`;
        await setDoc(doc(db, 'photos', photoKey), { photo: photoInput });
        setPhotoCache(prev => ({ ...prev, [photoKey]: photoInput }));
      }
      setNameInput(''); setTelInput(''); setPhotoInput('');
      setRegistrationSuccess(newPerson.name);
    } catch (error) { alert('Failed to register.'); }
  };

  const handleDeletePerson = async (id, category, name) => {
    if (window.confirm(`Are you sure you want to delete ${name} from the system records?`)) {
      const collectionName = category === 'Pupil' ? 'pupils' : category === 'Teacher' ? 'teachers' : 'nonTeaching';
      try {
        await deleteDoc(doc(db, collectionName, id));
        try { await deleteDoc(doc(db, 'photos', `${category}_${id}`)); } catch (err) { }
        setPhotoCache(prev => ({ ...prev, [`${category}_${id}`]: undefined }));
      } catch (error) { alert('Failed to delete record.'); }
    }
  };

  const handleManualMarkPresent = async (personId, category, tag) => {
    const now = new Date();
    const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const morningStatus = tag.includes('Arrived Early') ? 'Present' : 'Late';
    const dateKey = getEATDate();
    const collectionName = category === 'pupil' ? 'pupils' : category === 'teacher' ? 'teachers' : 'nonTeaching';
    if (!collectionName) return;
    const docRef = doc(db, collectionName, personId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const person = docSnap.data();
      const updatedPerson = {
        ...person, status: 'Present', morningStatus, arrivalTime: timeString, eveningStatus: 'On Campus',
        attendanceCount: (person.attendanceCount || 0) + 1,
        attendanceHistory: { ...(person.attendanceHistory || {}), [dateKey]: { arrivalTime: timeString, morningStatus, departureTime: '--', eveningStatus: 'On Campus' } },
      };
      await updateDoc(docRef, updatedPerson);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualEntryName.trim() || !manualEntryStatus) { alert('Please fill in all fields.'); return; }
    const name = manualEntryName.trim();
    const status = manualEntryStatus;
    let person = manualEntrySelectedPerson;
    if (!person) {
      const allPeople = [...pupils, ...teachers, ...nonTeaching];
      person = allPeople.find(p => p.name.toLowerCase() === name.toLowerCase());
      if (!person) { alert('Person not found.'); return; }
    }
    const now = new Date();
    const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateKey = getEATDate();
    const morningStatus = status.includes('Arrived Early') ? 'Present' : 'Late';
    let collectionName = '';
    if (person.category === 'Pupil') collectionName = 'pupils';
    else if (person.category === 'Teacher') collectionName = 'teachers';
    else if (person.category === 'Non-Teaching') collectionName = 'nonTeaching';
    if (!collectionName) { alert('Invalid category.'); return; }

    const docRef = doc(db, collectionName, person.id);
    try {
      const docSnap = await getDoc(docRef);
      if (!docSnap.exists()) { alert('Person record not found.'); return; }
      const existing = docSnap.data();
      const updatedPerson = {
        ...existing, status: 'Present', morningStatus, arrivalTime: timeString, eveningStatus: 'On Campus',
        attendanceCount: (existing.attendanceCount || 0) + 1,
        attendanceHistory: { ...(existing.attendanceHistory || {}), [dateKey]: { arrivalTime: timeString, morningStatus, departureTime: '--', eveningStatus: 'On Campus' } },
      };
      await updateDoc(docRef, updatedPerson);
      await addDoc(collection(db, 'attendance'), {
        name: existing.name, category: existing.category, date: dateKey, arrivalTime: timeString, morningStatus, departureTime: '--', eveningStatus: 'On Campus',
        timestamp: now.toISOString(), scannedBy: auth.currentUser?.uid || null, scannedByName: auth.currentUser?.email || 'Unknown', source: userRole === 'scanner_agent' ? 'duty_scanner' : 'admin_scanner',
      });
      setManualEntryName(''); setManualEntryStatus(''); setManualEntrySelectedPerson(null); setManualModalOpen(false);
    } catch (error) { alert('Failed to save attendance.'); }
  };

  const handleManualNameChange = (e) => {
    const value = e.target.value;
    setManualEntryName(value);
    setManualEntrySelectedPerson(null);
    if (value.trim() === '') { setManualSuggestions([]); return; }
    const query = value.toLowerCase();
    const results = allUsers.filter(person => person.name.toLowerCase().includes(query)).slice(0, 8);
    setManualSuggestions(results);
  };

  const handleSuggestionClick = (person) => {
    setManualEntryName(person.name); setManualEntrySelectedPerson(person); setManualSuggestions([]);
  };

  // ============ VERTICAL BADGE CANVAS ============
  const generateBadgeCanvas = async (user, photoOverride) => {
    const W = 400;
    const H = 600;
    const photo = photoOverride !== undefined ? photoOverride : user.photo;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = PRIMARY_COLOR;
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, W - 24, H - 24);

    ctx.strokeStyle = PRIMARY_LIGHT;
    ctx.lineWidth = 1;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // --- SCHOOL NAME WRAPPING LOGIC ---
    ctx.fillStyle = PRIMARY_COLOR;
    ctx.font = 'bold 16px Inter, Arial, sans-serif'; // Slightly smaller font for long names
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    const schoolMaxWidth = W - 40;
    const schoolWords = SCHOOL_NAME.split(/\s+/).filter(Boolean);
    const schoolLines = [];
    let currentSchoolLine = '';
    
    for (const word of schoolWords) {
      const test = currentSchoolLine ? currentSchoolLine + ' ' + word : word;
      if (ctx.measureText(test).width <= schoolMaxWidth) {
        currentSchoolLine = test;
      } else {
        if (currentSchoolLine) schoolLines.push(currentSchoolLine);
        currentSchoolLine = word;
      }
    }
    if (currentSchoolLine) schoolLines.push(currentSchoolLine);
    if (schoolLines.length === 0) schoolLines.push(SCHOOL_NAME);

    // Draw wrapped school name
    let currentY = 45;
    const schoolLineHeight = 18;
    schoolLines.forEach((line) => {
      ctx.fillText(line, W / 2, currentY);
      currentY += schoolLineHeight;
    });

    // Address
    ctx.fillStyle = '#6b7280';
    ctx.font = 'bold 10px Inter, Arial, sans-serif';
    ctx.fillText(SCHOOL_ADDRESS, W / 2, currentY);
    currentY += 14;

    // Divider Line
    ctx.strokeStyle = PRIMARY_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(70, currentY);
    ctx.lineTo(W - 70, currentY);
    ctx.stroke();

    // --- DYNAMIC Y-POSITIONS FOR THE REST ---
    const headerOffset = currentY - 88; // Compensate for extra lines
    const pcx = W / 2;
    const pcy = 168 + headerOffset;
    const pr = 66;

    let photoImg = null;
    if (photo) {
      photoImg = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = photo;
      });
    }

    if (photoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pcx, pcy, pr, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(photoImg, pcx - pr, pcy - pr, pr * 2, pr * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = '#e5e7eb';
      ctx.beginPath();
      ctx.arc(pcx, pcy, pr, 0, Math.PI * 2);
      ctx.fill();

      const initials = (user.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
      ctx.fillStyle = PRIMARY_COLOR;
      ctx.font = 'bold 40px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, pcx, pcy + 2);
      ctx.textBaseline = 'alphabetic';
    }

    ctx.strokeStyle = PRIMARY_COLOR;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(pcx, pcy, pr, 0, Math.PI * 2);
    ctx.stroke();

    // Pupil/Teacher Name Wrapping
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 22px Inter, Arial, sans-serif';
    const nameMaxWidth = W - 80;
    const rawName = (user.name || '').trim();
    const words = rawName.split(/\s+/).filter(Boolean);
    const nameLines = [];
    let currentLine = '';
    
    for (const word of words) {
      const test = currentLine ? currentLine + ' ' + word : word;
      if (ctx.measureText(test).width <= nameMaxWidth) {
        currentLine = test;
      } else {
        if (currentLine) nameLines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) nameLines.push(currentLine);
    if (nameLines.length === 0) nameLines.push(rawName);

    const nameLineHeight = 28;
    const nameFirstY = (275 + headerOffset) - (nameLines.length - 1) * 14;
    
    nameLines.forEach((line, i) => {
      ctx.fillText(line, W / 2, nameFirstY + i * nameLineHeight);
    });

    const subtitleY = nameFirstY + (nameLines.length - 1) * nameLineHeight + 22;

    ctx.fillStyle = '#6b7280';
    ctx.font = 'bold 13px Inter, Arial, sans-serif';
    let subtitle = user.category || '';
    if (user.class) subtitle += ` • ${user.class}`;
    if (user.sex) subtitle += ` • ${user.sex}`;
    if (user.role) subtitle += ` • ${user.role}`;
    ctx.fillText(subtitle, W / 2, subtitleY);

    const qrDataUrl = await QRCodeGenerator.toDataURL(user.qrCodeData || 'empty', {
      margin: 1, width: 300, color: { dark: '#000000', light: '#ffffff' }
    });

    const qrImg = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.src = qrDataUrl;
    });

    const qrBoxSize = 150;
    const qrBoxX = (W - qrBoxSize) / 2;
    const qrBoxY = 330 + headerOffset;

    ctx.fillStyle = '#f9fafb';
    ctx.fillRect(qrBoxX - 8, qrBoxY - 8, qrBoxSize + 16, qrBoxSize + 16);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.strokeRect(qrBoxX - 8, qrBoxY - 8, qrBoxSize + 16, qrBoxSize + 16);
    ctx.drawImage(qrImg, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

    ctx.fillStyle = '#9ca3af';
    ctx.font = 'italic 10px Inter, Arial, sans-serif';
    ctx.fillText('Scan this QR code to mark attendance', W / 2, 520 + headerOffset);

    ctx.strokeStyle = PRIMARY_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(80, 548 + headerOffset);
    ctx.lineTo(W - 80, 548 + headerOffset);
    ctx.stroke();

    ctx.fillStyle = PRIMARY_COLOR;
    ctx.font = 'bold 9px Inter, Arial, sans-serif';
    ctx.fillText('OFFICIAL SCHOOL ID', W / 2, 568 + headerOffset);

    return canvas;
  };

  const downloadQRCode = async (user) => {
    if (userRole !== 'dev_admin') { alert("Downloads are restricted to the System Developer."); return; }
    try {
      const photo = await getPhotoForUser(user);
      const canvas = await generateBadgeCanvas(user, photo);
      const pngFile = canvas.toDataURL('image/png');
      const downloadLink = document.createElement('a');
      downloadLink.download = `${(user.name || 'Badge').replace(/\s+/g, '_')}_Badge.png`;
      downloadLink.href = pngFile;
      downloadLink.click();
    } catch (err) { alert('Could not generate the badge.'); }
  };

  const handleBulkDownload = async () => {
    if (userRole !== 'dev_admin') return;
    if (filteredBadges.length === 0) { alert("No badges to download in the current filter."); return; }
    if (!window.confirm(`Generate a ZIP file with ${filteredBadges.length} badges?`)) return;

    try {
      const zip = new JSZip();
      const folder = zip.folder("Badges");
      for (const u of filteredBadges) {
        const photo = await getPhotoForUser(u);
        const canvas = await generateBadgeCanvas(u, photo);
        const base64Data = canvas.toDataURL('image/png').split(',')[1];
        const safeName = (u.name || 'Badge').replace(/[^a-z0-9]/gi, '_');
        folder.file(`${safeName}_Badge.png`, base64Data, { base64: true });
      }
      const content = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Badges_ZIP_${new Date().toISOString().split('T')[0]}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) { alert("Failed to create ZIP file."); }
  };

  const handlePromoteClass = async () => {
    if (!promoteNewClass || promoteNewClass === idClassFilter) { alert("Please select a valid new class."); return; }
    const pupilsToPromote = pupils.filter(p => p.class === idClassFilter);
    if (pupilsToPromote.length === 0) return;
    setPromoteLoading(true);
    try {
      for (const pupil of pupilsToPromote) {
        await updateDoc(doc(db, 'pupils', pupil.id), {
          class: promoteNewClass,
          qrCodeData: JSON.stringify({ type: 'Pupil', name: pupil.name, class: promoteNewClass }),
        });
      }
      alert(`Successfully promoted ${pupilsToPromote.length} pupils to ${promoteNewClass}!`);
      setPromoteModalOpen(false); setIdClassFilter(promoteNewClass);
    } catch (err) { alert("Failed to promote class."); }
    finally { setPromoteLoading(false); }
  };

  const filteredBadges = useMemo(() => {
    return allUsers
      .filter((user) => {
        const matchesSearch = submittedSearch.trim() === '' || user.name.toLowerCase().includes(submittedSearch.toLowerCase());
        const matchesCategory = idCategoryFilter === 'All' || user.category === idCategoryFilter;
        const matchesClass = idCategoryFilter !== 'Pupil' || idClassFilter === 'All' || user.class === idClassFilter;
        return matchesSearch && matchesCategory && matchesClass;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allUsers, submittedSearch, idCategoryFilter, idClassFilter]);

  useEffect(() => {
    if (activeTab !== 'ids' || filteredBadges.length === 0) return;
    const fetchMissing = async () => {
      const missing = filteredBadges.filter(u => photoCache[getPhotoKey(u)] === undefined);
      if (missing.length === 0) return;
      const results = await Promise.all(
        missing.map(async (u) => {
          const key = getPhotoKey(u);
          try { const snap = await getDoc(doc(db, 'photos', key)); return { key, photo: snap.exists() ? (snap.data().photo || null) : null }; } catch (err) { return { key, photo: null }; }
        })
      );
      setPhotoCache(prev => { const next = { ...prev }; results.forEach(r => { next[r.key] = r.photo; }); return next; });
    };
    fetchMissing();
  }, [activeTab, filteredBadges]);

  const badgesCountLabel = useMemo(() => {
    const count = filteredBadges.length;
    const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;
    if (idCategoryFilter === 'Pupil') {
      if (idClassFilter !== 'All') return `${idClassFilter}: ${count} ${plural(count, 'pupil')}`;
      return `All Pupils: ${count}`;
    }
    if (idCategoryFilter === 'Teacher') return `Teaching Staff: ${count}`;
    if (idCategoryFilter === 'Non-Teaching') return `Non-Teaching Staff: ${count}`;
    return `All Badges: ${count}`;
  }, [filteredBadges.length, idCategoryFilter, idClassFilter]);

  const presentPupilsArray = pupils.filter((p) => { const r = getRecordForDate(p, selectedDate); return r.morningStatus === 'Present' || r.morningStatus === 'Late'; });
  const presentPupils = presentPupilsArray.length;
  const totalPupils = pupils.length;
  const absentPupils = totalPupils - presentPupils;
  const presentBoys = presentPupilsArray.filter(p => p.sex === 'Male').length;
  const presentGirls = presentPupilsArray.filter(p => p.sex === 'Female').length;

  const totalTeachers = teachers.length;
  const presentTeachers = teachers.filter((t) => { const r = getRecordForDate(t, selectedDate); return r.morningStatus === 'Present' || r.morningStatus === 'Late'; }).length;
  const absentTeachers = totalTeachers - presentTeachers;

  const totalNonTeaching = nonTeaching.length;
  const presentNonTeaching = nonTeaching.filter((n) => { const r = getRecordForDate(n, selectedDate); return r.morningStatus === 'Present' || r.morningStatus === 'Late'; }).length;
  const absentNonTeaching = totalNonTeaching - presentNonTeaching;

  const dailyReport = useMemo(() => {
    const allPersons = [...pupils, ...teachers, ...nonTeaching];
    return allPersons.map((person) => {
      const attendance = person.attendanceHistory?.[selectedDate];
      if (attendance) return { name: person.name, category: person.category, arrivalTime: attendance.arrivalTime || '--', morningStatus: attendance.morningStatus || 'Absent', departureTime: attendance.departureTime || '--', eveningStatus: attendance.eveningStatus || 'Absent' };
      else if (selectedDate === today) return { name: person.name, category: person.category, arrivalTime: person.arrivalTime || '--', morningStatus: person.morningStatus || 'Absent', departureTime: person.departureTime || '--', eveningStatus: person.eveningStatus || 'Absent' };
      else return { name: person.name, category: person.category, arrivalTime: '--', morningStatus: 'Absent', departureTime: '--', eveningStatus: 'Absent' };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [pupils, teachers, nonTeaching, selectedDate, today]);

  const arrivedReport = dailyReport
    .filter(row => row.morningStatus === 'Present' || row.morningStatus === 'Late')
    .sort((a, b) => {
      const ta = timeToMinutes(a.arrivalTime); const tb = timeToMinutes(b.arrivalTime);
      if (ta !== tb) return ta - tb;
      return a.name.localeCompare(b.name);
    });

  const totalRows = arrivedReport.length;
  const totalPages = Math.ceil(totalRows / rowsPerPage);
  const startIndex = (currentPage - 1) * rowsPerPage;
  const endIndex = Math.min(startIndex + rowsPerPage, totalRows);
  const pageRows = arrivedReport.slice(startIndex, endIndex);

  const handleExportPDF = () => {
    const printWindow = window.open('', '', 'width=900,height=700');
    if (!printWindow) { alert('Please allow pop-ups to download the PDF.'); return; }
    const tableRows = arrivedReport.map(row => {
      const noScanOut = selectedDate !== today && row.arrivalTime !== '--' && (row.departureTime === '--' || !row.departureTime);
      const eveningLabel = noScanOut ? 'No Scan Out' : row.eveningStatus;
      const eveningColor = noScanOut ? '#9a3412' : row.eveningStatus === 'Departed' ? '#0369a1' : row.eveningStatus === 'On Campus' ? '#854d0e' : '#4b5563';
      return `
        <tr>
          <td>${row.name || ''}</td><td>${row.category || ''}</td><td>${row.arrivalTime || ''}</td>
          <td>${row.morningStatus || ''}</td><td>${row.departureTime || ''}</td>
          <td style="color:${eveningColor}; font-weight:700;">${eveningLabel}</td>
        </tr>
      `;
    }).join('');
    
    printWindow.document.write(`
      <html>
        <head>
          <title>Attendance Report - ${selectedDate}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111827; }
            .header { text-align: center; border-bottom: 3px solid ${PRIMARY_COLOR}; padding-bottom: 12px; margin-bottom: 20px; }
            .header h1 { margin: 0; color: ${PRIMARY_COLOR}; font-size: 20px; }
            .header p { margin: 4px 0 0 0; font-size: 13px; color: #4b5563; font-weight: 700; }
            .header h2 { margin: 12px 0 4px 0; font-size: 16px; color: #111827; }
            .summary-box { display: flex; justify-content: space-between; background: #f3f4f6; padding: 15px; border-radius: 8px; border: 1px solid #d1d5db; margin-bottom: 20px; }
            .summary-item { flex: 1; text-align: center; border-right: 1px solid #d1d5db; }
            .summary-item:last-child { border-right: none; }
            .summary-item h4 { margin: 0 0 6px 0; font-size: 12px; color: #4b5563; text-transform: uppercase; letter-spacing: 0.5px;}
            .summary-item p { margin: 2px 0; font-size: 13px; font-weight: 700; }
            .summary-item .green { color: #16a34a; }
            .summary-item .red { color: #dc2626; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th { background: ${PRIMARY_COLOR}; color: white; padding: 10px; text-align: left; font-size: 13px; }
            td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; font-size: 13px; }
            tr:nth-child(even) { background: #f9fafb; }
            .footer { margin-top: 30px; text-align: center; font-size: 11px; color: #6b7280; font-style: italic; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>${SCHOOL_NAME}</h1>
            <p>${SCHOOL_ADDRESS}</p>
            <h2>Daily Attendance Report</h2>
            <p>${formattedSelectedDate}</p>
          </div>
          <div class="summary-box">
            <div class="summary-item">
              <h4>Pupils</h4>
              <p>Total: ${totalPupils} | Present: <span class="green">${presentPupils}</span> | Absent: <span class="red">${absentPupils}</span></p>
              <p style="font-size:11px; color:#6b7280;">(Boys: ${presentBoys} • Girls: ${presentGirls})</p>
            </div>
            <div class="summary-item">
              <h4>Teaching Staff</h4>
              <p>Total: ${totalTeachers} | Present: <span class="green">${presentTeachers}</span> | Absent: <span class="red">${absentTeachers}</span></p>
            </div>
            <div class="summary-item">
              <h4>Non-Teaching</h4>
              <p>Total: ${totalNonTeaching} | Present: <span class="green">${presentNonTeaching}</span> | Absent: <span class="red">${absentNonTeaching}</span></p>
            </div>
          </div>
          <table>
            <thead>
              <tr><th>Name</th><th>Category</th><th>Arrival Time</th><th>Morning Status</th><th>Departure Time</th><th>Evening Status</th></tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
          <p class="footer">Generated on ${new Date().toLocaleString()} • Total Records: ${arrivedReport.length}</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    setTimeout(() => { printWindow.focus(); printWindow.print(); }, 250);
  };

  const classPupils = pupils.filter((p) => p.class === selectedClassView);
  const totalInClass = classPupils.length;
  const presentInClassArray = classPupils.filter((p) => { const r = getRecordForDate(p, selectedDate); return r.morningStatus === 'Present' || r.morningStatus === 'Late'; });
  const presentInClass = presentInClassArray.length;
  const absentInClass = totalInClass - presentInClass;
  const classBoys = presentInClassArray.filter(p => p.sex === 'Male').length;
  const classGirls = presentInClassArray.filter(p => p.sex === 'Female').length;

  const filteredClassPupils = classPupils
    .filter((p) => {
      const matchesSearch = p.name.toLowerCase().includes(studentSearchQuery.toLowerCase());
      const r = getRecordForDate(p, selectedDate);
      if (classFilterStatus === 'present') return matchesSearch && (r.morningStatus === 'Present' || r.morningStatus === 'Late');
      if (classFilterStatus === 'absent') return matchesSearch && r.morningStatus === 'Absent';
      return matchesSearch;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const filteredTeachers = teachers
    .filter((t) => {
      const r = getRecordForDate(t, selectedDate);
      if (teacherFilterStatus === 'present') return r.morningStatus === 'Present' || r.morningStatus === 'Late';
      if (teacherFilterStatus === 'absent') return r.morningStatus === 'Absent';
      return true;
    }).sort((a, b) => a.name.localeCompare(b.name));

  const filteredNonTeaching = nonTeaching
    .filter((n) => {
      const r = getRecordForDate(n, selectedDate);
      if (nonTeachingFilterStatus === 'present') return r.morningStatus === 'Present' || r.morningStatus === 'Late';
      if (nonTeachingFilterStatus === 'absent') return r.morningStatus === 'Absent';
      return true;
    }).sort((a, b) => a.name.localeCompare(b.name));

  const closeModal = () => setModalCategory(null);
  const resetIdFilters = () => { setIdSearchQuery(''); setSubmittedSearch(''); setIdCategoryFilter('All'); setIdClassFilter('All'); setShowSuggestions(false); };

  const formattedSelectedDate = new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const isWeekend = (date) => date.getDay() === 0 || date.getDay() === 6;
  const isHoliday = (date) => publicHolidays.some((h) => h.date === new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(date));
  const isValidSchoolDay = (date) => !isWeekend(date) && !isHoliday(date);
  
  const calculateBusinessDays = (start, end) => {
    let count = 0; let cur = new Date(start); const endDate = new Date(end);
    while (cur <= endDate) { if (isValidSchoolDay(cur)) count++; cur.setDate(cur.getDate() + 1); }
    return count;
  };

  const getAttendanceStats = (person) => {
    const start = new Date(termStartDate); const end = new Date(Math.min(new Date(), new Date(termEndDate)));
    const expectedDays = calculateBusinessDays(start, end);
    const presentDays = person.attendanceCount || 0;
    const absentDays = Math.max(0, expectedDays - presentDays);
    const attendanceRate = expectedDays > 0 ? ((presentDays / expectedDays) * 100).toFixed(1) : 0;
    return { expectedDays, presentDays, absentDays, attendanceRate };
  };

  const openHistoryModal = (person, category) => { setHistoryModal({ person, category }); setHistoryDate(today); };
  const closeHistoryModal = () => setHistoryModal(null);

  const handleBulkDelete = (type, label) => setBulkDeleteTarget({ type, label });
  const confirmBulkDelete = async () => {
    if (!bulkDeleteTarget) return;
    const { type, label } = bulkDeleteTarget;
    try {
      if (type === 'class') {
        const pupilsToDelete = pupils.filter((p) => p.class === label);
        for (const pupil of pupilsToDelete) {
          await deleteDoc(doc(db, 'pupils', pupil.id));
          try { await deleteDoc(doc(db, 'photos', `Pupil_${pupil.id}`)); } catch (err) { }
        }
      } else if (type === 'category') {
        let collectionName = ''; let categoryLabel = '';
        if (label === 'Pupils') { collectionName = 'pupils'; categoryLabel = 'Pupil'; }
        else if (label === 'Teaching Staff') { collectionName = 'teachers'; categoryLabel = 'Teacher'; }
        else if (label === 'Non-Teaching Staff') { collectionName = 'nonTeaching'; categoryLabel = 'Non-Teaching'; }
        if (collectionName) {
          const docsToDelete = collectionName === 'pupils' ? pupils : collectionName === 'teachers' ? teachers : nonTeaching;
          for (const item of docsToDelete) {
            await deleteDoc(doc(db, collectionName, item.id));
            try { await deleteDoc(doc(db, 'photos', `${categoryLabel}_${item.id}`)); } catch (err) { }
          }
        }
      }
      setPhotoCache({}); setBulkDeleteTarget(null);
    } catch (error) { alert('Failed to delete records.'); }
  };

  const formatRegType = (type) => type.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join('-');
  const toggleDropdown = (menu) => { setOpenDropdown(openDropdown === menu ? null : menu); };

  if (authLoading || (user && roleLoading)) {
    return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: '#e2e8f0' }}><div style={{ fontSize: '24px', fontWeight: '900', color: PRIMARY_COLOR }}>Loading...</div></div>;
  }

  if (!user) return <LoginForm />;

  if (userRole === 'scanner_agent') {
    return <DutyTeacherScanner onScan={async (parsed, rawValue) => { return await handleScan([{ rawValue }]); }} onLogout={() => {}} />;
  }

  const sidebarContent = (
    <aside style={{ width: isMobile ? '280px' : `${sidebarWidth}px`, minWidth: isMobile ? '280px' : `${sidebarWidth}px`, background: '#d1d5db', display: 'flex', flexDirection: 'column', padding: '24px 20px', boxSizing: 'border-box', height: '100vh', zIndex: isMobile ? 1001 : 10, boxShadow: '4px 0 20px rgba(0,0,0,0.06)', position: isMobile ? 'fixed' : 'sticky', top: 0, transform: isMobile ? (mobileMenuOpen ? 'translateX(0)' : 'translateX(-100%)') : 'none', transition: isMobile ? 'transform 0.3s ease' : 'none', ...(isMobile ? { left: 0 } : {}) }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: '6px', marginBottom: '14px' }}>
        <div style={{ marginBottom: '24px', paddingBottom: '16px', borderBottom: '2px solid #9ca3af' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: PRIMARY_COLOR, lineHeight: '1.3' }}>{SCHOOL_NAME}</h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', fontWeight: '700', color: '#4b5563' }}>{SCHOOL_ADDRESS}</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <button onClick={() => { setActiveTab('dashboard'); setOpenDropdown(null); setMobileMenuOpen(false); }} className="sidebar-main-btn pop-card" style={{ width: '100%', padding: '14px 16px', background: activeTab === 'dashboard' ? '#f3f4f6' : '#d1d5db', border: activeTab === 'dashboard' ? `2px solid ${PRIMARY_COLOR}` : '1px solid #9ca3af', borderRadius: '10px', color: activeTab === 'dashboard' ? PRIMARY_COLOR : '#1f2937', fontWeight: '900', cursor: 'pointer', fontSize: '13px', textAlign: 'left', transform: activeTab === 'dashboard' ? 'translateX(4px)' : 'none' }}>
            📊 General Overview
          </button>

          <div>
            <button onClick={() => toggleDropdown('attendance')} className="sidebar-main-btn pop-card" style={{ width: '100%', padding: '14px 16px', background: activeTab === 'classes' || activeTab === 'teacher-logs' ? '#f3f4f6' : '#d1d5db', border: activeTab === 'classes' || activeTab === 'teacher-logs' ? `2px solid ${PRIMARY_COLOR}` : '1px solid #9ca3af', borderRadius: '10px', color: activeTab === 'classes' || activeTab === 'teacher-logs' ? PRIMARY_COLOR : '#1f2937', fontWeight: '900', cursor: 'pointer', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>📅 Attendance</span>
              <span>{openDropdown === 'attendance' ? '▲' : '▼'}</span>
            </button>
            {openDropdown === 'attendance' && (
              <div className="animated-pane" style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '16px', marginTop: '8px', borderLeft: `3px solid ${PRIMARY_COLOR}` }}>
                <button onClick={() => { setActiveTab('classes'); setMobileMenuOpen(false); }} className="submenu-btn" style={{ padding: '10px 12px', background: activeTab === 'classes' ? PRIMARY_LIGHT : '#e5e7eb', border: '1px solid #9ca3af', borderRadius: '8px', fontSize: '12px', fontWeight: '900', color: activeTab === 'classes' ? PRIMARY_COLOR : '#1f2937', cursor: 'pointer', textAlign: 'left' }}>🏫 Pupil Attendance</button>
                <button onClick={() => { setActiveTab('teacher-logs'); setMobileMenuOpen(false); }} className="submenu-btn" style={{ padding: '10px 12px', background: activeTab === 'teacher-logs' ? PRIMARY_LIGHT : '#e5e7eb', border: '1px solid #9ca3af', borderRadius: '8px', fontSize: '12px', fontWeight: '900', color: activeTab === 'teacher-logs' ? PRIMARY_COLOR : '#1f2937', cursor: 'pointer', textAlign: 'left' }}>👩‍🏫 Staff Attendance</button>
              </div>
            )}
          </div>

          <button onClick={() => { setActiveTab('scanner'); setOpenDropdown(null); setMobileMenuOpen(false); }} className="sidebar-main-btn pop-card" style={{ width: '100%', padding: '14px 16px', background: activeTab === 'scanner' ? '#f3f4f6' : '#d1d5db', border: activeTab === 'scanner' ? `2px solid ${PRIMARY_COLOR}` : '1px solid #9ca3af', borderRadius: '10px', color: activeTab === 'scanner' ? PRIMARY_COLOR : '#1f2937', fontWeight: '900', cursor: 'pointer', fontSize: '13px', textAlign: 'left', transform: activeTab === 'scanner' ? 'translateX(4px)' : 'none' }}>📷 Live QR Scanner</button>

          <div>
            <button onClick={() => toggleDropdown('registration')} className="sidebar-main-btn pop-card" style={{ width: '100%', padding: '14px 16px', background: activeTab === 'registration' ? '#f3f4f6' : '#d1d5db', border: activeTab === 'registration' ? `2px solid ${PRIMARY_COLOR}` : '1px solid #9ca3af', borderRadius: '10px', color: activeTab === 'registration' ? PRIMARY_COLOR : '#1f2937', fontWeight: '900', cursor: 'pointer', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>📝 Registration</span>
              <span>{openDropdown === 'registration' ? '▲' : '▼'}</span>
            </button>
            {openDropdown === 'registration' && (
              <div className="animated-pane" style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '16px', marginTop: '8px', borderLeft: `3px solid ${PRIMARY_COLOR}` }}>
                {['pupil', 'teacher', 'non-teaching'].map((type) => (
                  <button key={type} onClick={() => { setActiveTab('registration'); setRegType(type); setMobileMenuOpen(false); }} className="submenu-btn" style={{ padding: '10px 12px', background: regType === type && activeTab === 'registration' ? PRIMARY_LIGHT : '#e5e7eb', border: regType === type && activeTab === 'registration' ? `1px solid ${PRIMARY_LIGHT}` : '1px solid #9ca3af', borderRadius: '8px', fontSize: '12px', fontWeight: '900', color: regType === type && activeTab === 'registration' ? PRIMARY_COLOR : '#1f2937', cursor: 'pointer', textAlign: 'left' }}>+ Register {formatRegType(type)}</button>
                ))}
              </div>
            )}
          </div>

          <button onClick={() => { setActiveTab('ids'); setOpenDropdown(null); setMobileMenuOpen(false); }} className="sidebar-main-btn pop-card" style={{ width: '100%', padding: '14px 16px', background: activeTab === 'ids' ? '#f3f4f6' : '#d1d5db', border: activeTab === 'ids' ? `2px solid ${PRIMARY_COLOR}` : '1px solid #9ca3af', borderRadius: '10px', color: activeTab === 'ids' ? PRIMARY_COLOR : '#1f2937', fontWeight: '900', cursor: 'pointer', fontSize: '13px', textAlign: 'left', transform: activeTab === 'ids' ? 'translateX(4px)' : 'none' }}>🖨️ QR Badges &amp; IDs</button>

          <button onClick={() => { setActiveTab('calendar'); setOpenDropdown(null); setMobileMenuOpen(false); }} className="sidebar-main-btn pop-card" style={{ width: '100%', padding: '14px 16px', background: activeTab === 'calendar' ? '#f3f4f6' : '#d1d5db', border: activeTab === 'calendar' ? `2px solid ${PRIMARY_COLOR}` : '1px solid #9ca3af', borderRadius: '10px', color: activeTab === 'calendar' ? PRIMARY_COLOR : '#1f2937', fontWeight: '900', cursor: 'pointer', fontSize: '13px', textAlign: 'left', transform: activeTab === 'calendar' ? 'translateX(4px)' : 'none' }}>🗓️ Calendar Settings</button>
        </div>
      </div>

      <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <button onClick={handleInstallClick} className="pop-card" style={{ width: '100%', padding: '12px', background: '#16a34a', color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', boxShadow: '0 4px 10px rgba(22,163,74,0.3)' }}>
          📲 Install App
        </button>

        <div style={{ background: '#e5e7eb', border: '1px solid #9ca3af', padding: '14px', borderRadius: '10px' }} className="pop-card">
          <p style={{ margin: 0, fontSize: '13px', fontWeight: '900', color: '#111827' }}>Admin Portal Active</p>
          <p style={{ margin: '3px 0 0 0', fontSize: '11px', color: '#16a34a', fontWeight: '900' }}>● System Secure</p>
          <p style={{ margin: '6px 0 0 0', fontSize: '11px', color: '#4b5563', fontWeight: '700' }}>Today: {formattedSelectedDate}</p>
          <button onClick={handleLogout} style={{ marginTop: '10px', width: '100%', padding: '8px', background: PRIMARY_LIGHT, color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_LIGHT}`, borderRadius: '6px', fontWeight: '700', cursor: 'pointer', fontSize: '12px' }}>Sign Out</button>
        </div>
      </div>
    </aside>
  );

  const cardContainerStyle = { background: '#faf9f7', borderRadius: '16px', boxShadow: '0 4px 6px rgba(0,0,0,0.05), 0 1px 3px rgba(0,0,0,0.03)', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px', border: '1px solid #d1d5db', position: 'relative', transition: 'all 0.3s ease' };
  const cardTopAccentStyle = { position: 'absolute', top: 0, left: 0, right: 0, height: '6px', background: PRIMARY_COLOR, borderRadius: '16px 16px 0 0' };
  const metricBoxStyle = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: '8px', background: '#e5e7eb', border: '1px solid #cbd5e1', fontSize: '14px', fontWeight: '700', color: '#111827' };
  const absentBoxStyle = { ...metricBoxStyle, cursor: 'pointer', background: PRIMARY_LIGHT, border: `1px solid ${PRIMARY_LIGHT}` };
  const sectionHeaderStyle = { background: '#faf9f7', padding: isMobile ? '16px' : '20px 24px', borderRadius: '16px', border: '1px solid #d1d5db', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', marginBottom: '24px' };

  const renderBadgePhoto = (u) => {
    const key = getPhotoKey(u);
    const photo = photoCache[key] || u.photo;
    if (photo) return <img src={photo} alt={u.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />;
    return <span style={{ fontSize: '36px', fontWeight: '900', color: PRIMARY_COLOR }}>{(u.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>;
  };

  return (
    <div style={{ width: '100%', minHeight: '100vh', background: '#cbd5e1', fontFamily: 'Inter, system-ui, sans-serif', color: '#111827', display: 'flex', boxSizing: 'border-box', overflowX: 'hidden' }}>
      <style>{`
        @keyframes fadeInScale { from { opacity: 0; transform: scale(0.97); } to { opacity: 1; transform: scale(1); } }
        .animated-pane { animation: fadeInScale 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .pop-card { box-shadow: 0 10px 25px rgba(0,0,0,0.08), 0 4px 10px rgba(0,0,0,0.04); transition: transform 0.2s ease, box-shadow 0.2s ease; }
        .pop-card:hover { transform: translateY(-4px); box-shadow: 0 16px 35px rgba(0,0,0,0.12), 0 6px 15px rgba(0,0,0,0.06); }
        .modal-overlay { position: fixed; top:0; left:0; right:0; bottom:0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 2000; }
        .modal-content { background: #e5e7eb; border-radius: 16px; padding: 24px; width: 90%; max-width: 500px; max-height: 80vh; overflow-y: auto; }
        .submenu-btn:hover { background-color: ${PRIMARY_LIGHT} !important; color: ${PRIMARY_COLOR} !important; }
        .divider-bar:hover { background-color: ${PRIMARY_DARK}; }
        .sidebar-main-btn { transition: all 0.2s ease; }
        .sidebar-main-btn:hover { background-color: ${PRIMARY_LIGHT} !important; border-color: ${PRIMARY_COLOR} !important; color: ${PRIMARY_COLOR} !important; transform: translateX(4px); }
        .button-delete { transition: all 0.15s ease; }
        .button-delete:hover { background-color: #dc2626 !important; color: white !important; box-shadow: 0 4px 8px rgba(0,0,0,0.15); transform: translateY(-2px); }
        .button-delete:active { transform: translateY(0); box-shadow: none; }
        .date-picker { transition: transform 0.2s ease, box-shadow 0.2s ease; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }
        .date-picker:hover { transform: translateY(-2px); box-shadow: 0 6px 12px -2px rgba(0,0,0,0.2); }
        .history-btn { transition: all 0.15s ease; }
        .history-btn:hover { background-color: #d1d5db !important; color: ${PRIMARY_COLOR} !important; }
        .pop-card, input, select, button, textarea { border: 1px solid #d1d5db; }
        input, select, textarea { border: 1px solid #9ca3af; background: #e5e7eb; }
        button { border: 1px solid #d1d5db; }
        .mobile-menu-btn { display: none; }
        aside > div:first-child { scrollbar-width: none; -ms-overflow-style: none; }
        aside > div:first-child::-webkit-scrollbar { display: none; }
        @media (max-width: 768px) {
          .mobile-menu-btn { display: block; }
          .resizer { display: none; }
        }
      `}</style>

      {isMobile && mobileMenuOpen && <div onClick={() => setMobileMenuOpen(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', zIndex: 999 }} />}
      {sidebarContent}
      {!isMobile && <div onMouseDown={startResizing} className="divider-bar resizer" style={{ width: '6px', background: PRIMARY_COLOR, cursor: 'col-resize', zIndex: 20 }} />}

      <div className="main-content" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, height: '100vh', overflowY: 'auto', ...(isMobile ? { marginLeft: 0, width: '100%' } : {}) }}>
        <header style={{ background: `linear-gradient(135deg, ${PRIMARY_COLOR} 0%, ${PRIMARY_DARK} 100%)`, color: 'white', padding: isMobile ? '16px 20px' : '22px 30px', display: 'flex', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? '10px' : '0', boxShadow: '0 6px 20px rgba(0,0,0,0.12)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {isMobile && <button className="mobile-menu-btn" onClick={() => setMobileMenuOpen(!mobileMenuOpen)} style={{ background: 'transparent', border: '1px solid white', color: 'white', fontSize: '24px', cursor: 'pointer', padding: '4px 10px', borderRadius: '6px' }}>☰</button>}
            <h1 style={{ margin: 0, fontSize: isMobile ? '18px' : '22px', fontWeight: '900' }}>Smart Attendance System</h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '13px', fontWeight: '700', opacity: 0.9 }}>Select Date:</span>
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="date-picker" style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid white', background: 'rgba(255,255,255,0.2)', color: 'white', fontWeight: '700', outline: 'none', cursor: 'pointer', fontSize: '13px' }} />
          </div>
        </header>

        <main className="animated-pane" style={{ padding: isMobile ? '16px' : '28px', boxSizing: 'border-box', background: '#cbd5e1' }}>
          {activeTab === 'dashboard' && (
            <div>
              <div style={sectionHeaderStyle}>
                <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', margin: 0 }}>Attendance Overview</h2>
                <p style={{ fontSize: '13px', color: '#4b5563', fontWeight: '700', margin: '4px 0 0 0' }}>{formattedSelectedDate}</p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', gap: '20px', marginBottom: '24px' }}>
                <div className="pop-card" style={cardContainerStyle}>
                  <div style={cardTopAccentStyle}></div>
                  <p style={{ margin: 0, fontSize: '16px', fontWeight: '900', color: PRIMARY_COLOR }}>Pupils</p>
                  <div style={metricBoxStyle}><span>Total</span><strong style={{ fontSize: '18px', color: '#111827' }}>{totalPupils}</strong></div>
                  <div style={metricBoxStyle}>
                    <span>Present</span>
                    <strong style={{ fontSize: '18px', color: '#16a34a' }}>{presentPupils} ({totalPupils > 0 ? Math.round((presentPupils / totalPupils) * 100) : 0}%)</strong>
                  </div>
                  <div style={absentBoxStyle} onClick={() => setManualModalOpen(true)} title="Click to manually enter attendance"><span>Absent</span><strong style={{ fontSize: '18px', color: '#dc2626' }}>{absentPupils}</strong></div>
                </div>
                <div className="pop-card" style={cardContainerStyle}>
                  <div style={cardTopAccentStyle}></div>
                  <p style={{ margin: 0, fontSize: '16px', fontWeight: '900', color: PRIMARY_COLOR }}>Teaching Staff</p>
                  <div style={metricBoxStyle}><span>Total</span><strong style={{ fontSize: '18px', color: '#111827' }}>{totalTeachers}</strong></div>
                  <div style={metricBoxStyle}><span>Present</span><strong style={{ fontSize: '18px', color: '#16a34a' }}>{presentTeachers} ({totalTeachers > 0 ? Math.round((presentTeachers / totalTeachers) * 100) : 0}%)</strong></div>
                  <div style={absentBoxStyle} onClick={() => setManualModalOpen(true)} title="Click to manually enter attendance"><span>Absent</span><strong style={{ fontSize: '18px', color: '#dc2626' }}>{absentTeachers}</strong></div>
                </div>
                <div className="pop-card" style={cardContainerStyle}>
                  <div style={cardTopAccentStyle}></div>
                  <p style={{ margin: 0, fontSize: '16px', fontWeight: '900', color: PRIMARY_COLOR }}>Non-Teaching Staff</p>
                  <div style={metricBoxStyle}><span>Total</span><strong style={{ fontSize: '18px', color: '#111827' }}>{totalNonTeaching}</strong></div>
                  <div style={metricBoxStyle}><span>Present</span><strong style={{ fontSize: '18px', color: '#16a34a' }}>{presentNonTeaching} ({totalNonTeaching > 0 ? Math.round((presentNonTeaching / totalNonTeaching) * 100) : 0}%)</strong></div>
                  <div style={absentBoxStyle} onClick={() => setManualModalOpen(true)} title="Click to manually enter attendance"><span>Absent</span><strong style={{ fontSize: '18px', color: '#dc2626' }}>{absentNonTeaching}</strong></div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <div style={{ padding: '10px 18px', background: '#e0f2fe', color: '#0369a1', borderRadius: '10px', fontWeight: '900', fontSize: '14px', border: '1px solid #7dd3fc', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 4px rgba(0,0,0,0.05)' }}>
                    <span>♂</span> BOYS PRESENT: {presentBoys}
                  </div>
                  <div style={{ padding: '10px 18px', background: '#fce7f3', color: '#be185d', borderRadius: '10px', fontWeight: '900', fontSize: '14px', border: '1px solid #f9a8d4', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 4px rgba(0,0,0,0.05)' }}>
                    <span>♀</span> GIRLS PRESENT: {presentGirls}
                  </div>
                </div>
                <button onClick={handleExportPDF} style={{ padding: '10px 20px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: `0 4px 10px ${PRIMARY_COLOR}40` }}>📄 Export as PDF</button>
              </div>

              <div className="pop-card" style={{ background: '#e5e7eb', borderRadius: '12px', border: '1px solid #d1d5db', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px', minWidth: '600px' }}>
                  <thead>
                    <tr style={{ background: PRIMARY_COLOR, color: 'white' }}>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Name</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Category</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Arrival Time</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Morning Status</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Departure Time</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Evening Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.length === 0 ? (
                      <tr><td colSpan="6" style={{ padding: '24px', textAlign: 'center', color: '#4b5563', fontWeight: '700' }}>No arrivals recorded for this date.</td></tr>
                    ) : (
                      pageRows.map((row, idx) => {
                        const noScanOut = selectedDate !== today && row.arrivalTime !== '--' && (row.departureTime === '--' || !row.departureTime);
                        const eveningLabel = noScanOut ? 'No Scan Out' : row.eveningStatus;
                        const eveningStyle = noScanOut ? { background: '#fed7aa', color: '#9a3412', border: '1px solid #fdba74' } : row.eveningStatus === 'Departed' ? { background: '#e0f2fe', color: '#0369a1' } : row.eveningStatus === 'On Campus' ? { background: '#fef9c3', color: '#854d0e' } : { background: '#f1f5f9', color: '#4b5563' };
                        return (
                          <tr key={idx} style={{ borderBottom: '1px solid #d1d5db', background: idx % 2 === 0 ? '#f3f4f6' : '#e5e7eb' }}>
                            <td style={{ padding: '12px 14px', fontWeight: '900', color: '#111827' }}>{row.name}</td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{row.category}</td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{row.arrivalTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: '900', background: row.morningStatus === 'Present' ? '#dcfce7' : row.morningStatus === 'Late' ? '#fef9c3' : PRIMARY_LIGHT, color: row.morningStatus === 'Present' ? '#166534' : row.morningStatus === 'Late' ? '#854d0e' : PRIMARY_COLOR }}>{row.morningStatus}</span></td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{row.departureTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: '900', ...eveningStyle }}>{eveningLabel}</span></td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '16px', flexWrap: 'wrap', gap: '8px' }}>
                <p style={{ margin: 0, fontSize: '13px', color: '#4b5563', fontWeight: '700' }}>{startIndex + 1} - {endIndex} of {totalRows}</p>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} disabled={currentPage === 1} style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #d1d5db', background: currentPage === 1 ? '#e5e7eb' : '#f3f4f6', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', fontWeight: '700', fontSize: '13px' }}>‹ Prev</button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                    <button key={page} onClick={() => setCurrentPage(page)} style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #d1d5db', background: page === currentPage ? PRIMARY_COLOR : '#f3f4f6', color: page === currentPage ? 'white' : '#1f2937', cursor: 'pointer', fontWeight: '700', fontSize: '13px' }}>{page}</button>
                  ))}
                  <button onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} disabled={currentPage === totalPages} style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #d1d5db', background: currentPage === totalPages ? '#e5e7eb' : '#f3f4f6', cursor: currentPage === totalPages ? 'not-allowed' : 'pointer', fontWeight: '700', fontSize: '13px' }}>Next ›</button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'calendar' && (
            <div className="animated-pane" style={{ background: '#e5e7eb', padding: isMobile ? '16px' : '32px', borderRadius: '20px', border: '1px solid #d1d5db', maxWidth: '700px', margin: '0 auto', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', marginBottom: '20px' }}>Calendar Settings</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Term Start Date</label><input type="date" value={termStartDate} onChange={(e) => setTermStartDate(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} /></div>
                <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Term End Date</label><input type="date" value={termEndDate} onChange={(e) => setTermEndDate(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} /></div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Late Threshold Time</label>
                  <input type="time" value={arrivalDeadline} onChange={(e) => setArrivalDeadline(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} />
                  <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#4b5563' }}>Any check-in after this time will be marked as 'Late'.</p>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Public Holidays</label>
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                    <input type="date" value={newHolidayDate} onChange={(e) => setNewHolidayDate(e.target.value)} style={{ flex: 1, minWidth: '150px', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} />
                    <input type="text" placeholder="Holiday Name" value={newHolidayName} onChange={(e) => setNewHolidayName(e.target.value)} style={{ flex: 2, minWidth: '200px', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} />
                    <button onClick={() => { if (newHolidayDate && newHolidayName.trim() && !publicHolidays.some(h => h.date === newHolidayDate)) { setPublicHolidays([...publicHolidays, { date: newHolidayDate, name: newHolidayName.trim() }]); setNewHolidayDate(''); setNewHolidayName(''); } }} style={{ padding: '12px 20px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer' }}>Add</button>
                  </div>
                  <ul style={{ listStyle: 'none', padding: 0 }}>
                    {publicHolidays.map((holiday, idx) => (
                      <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: '8px', marginBottom: '6px' }}>
                        <span><strong>{holiday.name}</strong> — {holiday.date}</span>
                        <button onClick={() => setPublicHolidays(publicHolidays.filter(h => h.date !== holiday.date))} className="button-delete" style={{ padding: '4px 8px', background: PRIMARY_LIGHT, color: PRIMARY_COLOR, border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}>Remove</button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div style={{ marginTop: '8px', paddingTop: '16px', borderTop: '2px solid #cbd5e1', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  {settingsSaveMsg && <span style={{ fontSize: '13px', fontWeight: '900', color: settingsSaveMsg.startsWith('✓') ? '#16a34a' : '#dc2626' }}>{settingsSaveMsg}</span>}
                  <button onClick={handleSaveSettings} disabled={settingsSaving} style={{ padding: '14px 28px', background: settingsSaving ? PRIMARY_DARK : PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: settingsSaving ? 'not-allowed' : 'pointer', fontSize: '14px', opacity: settingsSaving ? 0.7 : 1, boxShadow: `0 4px 8px ${PRIMARY_COLOR}50` }}>{settingsSaving ? '💾 Saving...' : '💾 Save Settings'}</button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'classes' && (
            <div className="animated-pane" style={{ background: '#e5e7eb', padding: isMobile ? '16px' : '32px', borderRadius: '20px', border: '1px solid #d1d5db', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <div style={sectionHeaderStyle}>
                <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', margin: '0 0 6px 0' }}>Pupil Attendance ({selectedClassView})</h2>
                <p style={{ fontSize: '13px', color: '#4b5563', fontWeight: '700', margin: '0 0 4px 0' }}>{formattedSelectedDate}</p>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '24px' }}>
                {schoolClasses.map((cls) => {
                  const isActive = selectedClassView === cls;
                  return (
                    <button key={cls} onClick={() => { setSelectedClassView(cls); setClassFilterStatus('all'); }} className="pop-card" style={{ padding: '10px 18px', background: isActive ? PRIMARY_COLOR : '#f3f4f6', color: isActive ? '#ffffff' : '#1f2937', border: isActive ? `2px solid ${PRIMARY_DARK}` : '1px solid #d1d5db', borderRadius: '10px', fontWeight: '900', fontSize: '13px', cursor: 'pointer', boxShadow: '0 2px 4px rgba(0,0,0,0.05)' }}>{cls}</button>
                  );
                })}
              </div>

              <div className="summary-cards-grid" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px', marginBottom: '28px' }}>
                <div onClick={() => setClassFilterStatus('all')} className="pop-card" style={cardContainerStyle}>
                  <div style={cardTopAccentStyle}></div>
                  <p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>TOTAL IN {selectedClassView.toUpperCase()}</p>
                  <h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#111827' }}>{totalInClass}</h3>
                </div>
                <div onClick={() => setClassFilterStatus('present')} className="pop-card" style={cardContainerStyle}>
                  <div style={cardTopAccentStyle}></div>
                  <p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>PRESENT (CLICK TO FILTER)</p>
                  <h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#16a34a' }}>{presentInClass}</h3>
                  <p style={{ margin: 0, fontSize: '12px', color: '#4b5563', fontWeight: '700' }}>Boys: {classBoys} • Girls: {classGirls}</p>
                </div>
                <div onClick={() => setClassFilterStatus('absent')} className="pop-card" style={cardContainerStyle}>
                  <div style={cardTopAccentStyle}></div>
                  <p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>ABSENT (CLICK TO VIEW LIST)</p>
                  <h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#dc2626' }}>{absentInClass}</h3>
                </div>
              </div>

              <div style={{ position: 'relative', marginBottom: '24px' }}>
                <span style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', fontSize: '16px' }}>🔍</span>
                <input type="text" placeholder={`Search student in ${selectedClassView}...`} value={studentSearchQuery} onChange={(e) => setStudentSearchQuery(e.target.value)} style={{ width: '100%', padding: '12px 12px 12px 40px', borderRadius: '10px', border: '1px solid #d1d5db', background: '#f3f4f6', fontSize: '14px', fontWeight: '700', outline: 'none', boxSizing: 'border-box' }} />
              </div>

              <div style={{ overflowX: 'auto', border: '1px solid #d1d5db', borderRadius: '12px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px', minWidth: isMobile ? '700px' : 'auto' }}>
                  <thead>
                    <tr style={{ background: PRIMARY_COLOR, color: 'white' }}>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Student Name</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Arrival Time</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Morning Status</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Departure Time</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>Evening Status</th>
                      <th style={{ padding: '12px 14px', fontWeight: '900' }}>History</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredClassPupils.length === 0 ? (
                      <tr><td colSpan="6" style={{ padding: '30px', textAlign: 'center', color: '#4b5563', fontWeight: '700' }}>No students found in {selectedClassView}.</td></tr>
                    ) : (
                      filteredClassPupils.map((pupil, idx) => {
                        const rec = getRecordForDate(pupil, selectedDate);
                        const isPresent = rec.morningStatus === 'Present';
                        const isLate = rec.morningStatus === 'Late';
                        const noScanOut = selectedDate !== today && rec.arrivalTime !== '--' && (rec.departureTime === '--' || !rec.departureTime);
                        const eveningLabel = noScanOut ? 'No Scan Out' : rec.eveningStatus;
                        const eveningStyle = noScanOut ? { background: '#fed7aa', color: '#9a3412', border: '1px solid #fdba74' } : rec.eveningStatus === 'Departed' ? { background: '#e0f2fe', color: '#0369a1' } : rec.eveningStatus === 'On Campus' ? { background: '#fef9c3', color: '#854d0e' } : { background: '#f1f5f9', color: '#4b5563' };
                        return (
                          <tr key={pupil.id} style={{ borderBottom: '1px solid #d1d5db', background: idx % 2 === 0 ? '#f3f4f6' : '#e5e7eb' }}>
                            <td style={{ padding: '12px 14px', fontWeight: '900', color: '#111827' }}>{pupil.name}</td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{rec.arrivalTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: '900', background: isPresent ? '#dcfce7' : isLate ? '#fef9c3' : PRIMARY_LIGHT, color: isPresent ? '#166534' : isLate ? '#854d0e' : PRIMARY_COLOR, display: 'inline-block' }}>{rec.morningStatus}</span></td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{rec.departureTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: '900', display: 'inline-block', ...eveningStyle }}>{eveningLabel}</span></td>
                            <td style={{ padding: '12px 14px' }}><button onClick={() => openHistoryModal(pupil, 'Pupil')} className="history-btn" style={{ padding: '6px 12px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '12px' }}>📊 View</button></td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'teacher-logs' && (
            <div className="animated-pane">
              <div style={{ background: '#e5e7eb', padding: isMobile ? '16px' : '32px', borderRadius: '20px', border: '1px solid #d1d5db', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', marginBottom: '30px' }}>
                <div style={sectionHeaderStyle}>
                  <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', margin: '0 0 6px 0' }}>Teaching Staff Attendance</h2>
                  <p style={{ fontSize: '13px', color: '#4b5563', fontWeight: '700', margin: '0 0 4px 0' }}>{formattedSelectedDate}</p>
                </div>
                <div className="summary-cards-grid" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px', marginBottom: '28px' }}>
                  <div onClick={() => setTeacherFilterStatus('all')} className="pop-card" style={cardContainerStyle}><div style={cardTopAccentStyle}></div><p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>TOTAL REGISTERED</p><h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#111827' }}>{totalTeachers}</h3></div>
                  <div onClick={() => setTeacherFilterStatus('present')} className="pop-card" style={cardContainerStyle}><div style={cardTopAccentStyle}></div><p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>PRESENT (CLICK TO FILTER)</p><h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#16a34a' }}>{presentTeachers}</h3></div>
                  <div onClick={() => setTeacherFilterStatus('absent')} className="pop-card" style={cardContainerStyle}><div style={cardTopAccentStyle}></div><p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>ABSENT (CLICK TO VIEW LIST)</p><h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#dc2626' }}>{absentTeachers}</h3></div>
                </div>
                <div style={{ overflowX: 'auto', border: '1px solid #d1d5db', borderRadius: '12px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px', minWidth: isMobile ? '700px' : 'auto' }}>
                    <thead><tr style={{ background: PRIMARY_COLOR, color: 'white' }}><th style={{ padding: '12px 14px', fontWeight: '900' }}>Name</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Arrival</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Morning Status</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Departure</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Evening Status</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>History</th></tr></thead>
                    <tbody>
                      {filteredTeachers.length === 0 ? <tr><td colSpan="6" style={{ padding: '30px', textAlign: 'center', color: '#4b5563', fontWeight: '700' }}>No teachers found.</td></tr> : filteredTeachers.map((teacher, idx) => {
                        const rec = getRecordForDate(teacher, selectedDate);
                        const isPresent = rec.morningStatus === 'Present'; const isLate = rec.morningStatus === 'Late';
                        const noScanOut = selectedDate !== today && rec.arrivalTime !== '--' && (rec.departureTime === '--' || !rec.departureTime);
                        const eveningLabel = noScanOut ? 'No Scan Out' : rec.eveningStatus;
                        const eveningStyle = noScanOut ? { background: '#fed7aa', color: '#9a3412', border: '1px solid #fdba74' } : rec.eveningStatus === 'Departed' ? { background: '#e0f2fe', color: '#0369a1' } : rec.eveningStatus === 'On Campus' ? { background: '#fef9c3', color: '#854d0e' } : { background: '#f1f5f9', color: '#4b5563' };
                        return (
                          <tr key={teacher.id} style={{ borderBottom: '1px solid #d1d5db', background: idx % 2 === 0 ? '#f3f4f6' : '#e5e7eb' }}>
                            <td style={{ padding: '12px 14px', fontWeight: '900', color: '#111827' }}>{teacher.name}</td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{rec.arrivalTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: '900', background: isPresent ? '#dcfce7' : isLate ? '#fef9c3' : PRIMARY_LIGHT, color: isPresent ? '#166534' : isLate ? '#854d0e' : PRIMARY_COLOR, display: 'inline-block' }}>{rec.morningStatus}</span></td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{rec.departureTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: '900', display: 'inline-block', ...eveningStyle }}>{eveningLabel}</span></td>
                            <td style={{ padding: '12px 14px' }}><button onClick={() => openHistoryModal(teacher, 'Teacher')} className="history-btn" style={{ padding: '6px 12px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '12px' }}>📊 View</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div style={{ background: '#e5e7eb', padding: isMobile ? '16px' : '32px', borderRadius: '20px', border: '1px solid #d1d5db', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                <div style={sectionHeaderStyle}>
                  <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', margin: '0 0 6px 0' }}>Non-Teaching Staff Attendance</h2>
                  <p style={{ fontSize: '13px', color: '#4b5563', fontWeight: '700', margin: '0 0 4px 0' }}>{formattedSelectedDate}</p>
                </div>
                <div className="summary-cards-grid" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px', marginBottom: '28px' }}>
                  <div onClick={() => setNonTeachingFilterStatus('all')} className="pop-card" style={cardContainerStyle}><div style={cardTopAccentStyle}></div><p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>TOTAL REGISTERED</p><h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#111827' }}>{totalNonTeaching}</h3></div>
                  <div onClick={() => setNonTeachingFilterStatus('present')} className="pop-card" style={cardContainerStyle}><div style={cardTopAccentStyle}></div><p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>PRESENT (CLICK TO FILTER)</p><h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#16a34a' }}>{presentNonTeaching}</h3></div>
                  <div onClick={() => setNonTeachingFilterStatus('absent')} className="pop-card" style={cardContainerStyle}><div style={cardTopAccentStyle}></div><p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '900', color: PRIMARY_COLOR }}>ABSENT (CLICK TO VIEW LIST)</p><h3 style={{ margin: '0 0 4px 0', fontSize: '28px', fontWeight: '900', color: '#dc2626' }}>{absentNonTeaching}</h3></div>
                </div>
                <div style={{ overflowX: 'auto', border: '1px solid #d1d5db', borderRadius: '12px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px', minWidth: isMobile ? '800px' : 'auto' }}>
                    <thead><tr style={{ background: PRIMARY_COLOR, color: 'white' }}><th style={{ padding: '12px 14px', fontWeight: '900' }}>Name</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Role</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Arrival</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Morning Status</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Departure</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>Evening Status</th><th style={{ padding: '12px 14px', fontWeight: '900' }}>History</th></tr></thead>
                    <tbody>
                      {filteredNonTeaching.length === 0 ? <tr><td colSpan="7" style={{ padding: '30px', textAlign: 'center', color: '#4b5563', fontWeight: '700' }}>No staff found.</td></tr> : filteredNonTeaching.map((staff, idx) => {
                        const rec = getRecordForDate(staff, selectedDate);
                        const isPresent = rec.morningStatus === 'Present'; const isLate = rec.morningStatus === 'Late';
                        const noScanOut = selectedDate !== today && rec.arrivalTime !== '--' && (rec.departureTime === '--' || !rec.departureTime);
                        const eveningLabel = noScanOut ? 'No Scan Out' : rec.eveningStatus;
                        const eveningStyle = noScanOut ? { background: '#fed7aa', color: '#9a3412', border: '1px solid #fdba74' } : rec.eveningStatus === 'Departed' ? { background: '#e0f2fe', color: '#0369a1' } : rec.eveningStatus === 'On Campus' ? { background: '#fef9c3', color: '#854d0e' } : { background: '#f1f5f9', color: '#4b5563' };
                        return (
                          <tr key={staff.id} style={{ borderBottom: '1px solid #d1d5db', background: idx % 2 === 0 ? '#f3f4f6' : '#e5e7eb' }}>
                            <td style={{ padding: '12px 14px', fontWeight: '900', color: '#111827' }}>{staff.name}</td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{staff.role}</td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{rec.arrivalTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: '900', background: isPresent ? '#dcfce7' : isLate ? '#fef9c3' : PRIMARY_LIGHT, color: isPresent ? '#166534' : isLate ? '#854d0e' : PRIMARY_COLOR, display: 'inline-block' }}>{rec.morningStatus}</span></td>
                            <td style={{ padding: '12px 14px', fontWeight: '700', color: '#4b5563' }}>{rec.departureTime}</td>
                            <td style={{ padding: '12px 14px' }}><span style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: '900', display: 'inline-block', ...eveningStyle }}>{eveningLabel}</span></td>
                            <td style={{ padding: '12px 14px' }}><button onClick={() => openHistoryModal(staff, 'Non-Teaching')} className="history-btn" style={{ padding: '6px 12px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '12px' }}>📊 View</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'registration' && (
            <div className="animated-pane" style={{ background: '#e5e7eb', padding: isMobile ? '16px' : '32px', borderRadius: '20px', border: '1px solid #d1d5db', maxWidth: '700px', margin: '0 auto', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', marginBottom: '20px' }}>Register New {formatRegType(regType)}</h2>
              <form onSubmit={handleRegistration} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Photo (optional)</label>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ width: '110px', height: '110px', borderRadius: '50%', overflow: 'hidden', border: `3px solid ${PRIMARY_COLOR}`, background: '#e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {photoBusy ? <span style={{ fontSize: '11px', fontWeight: '900', color: '#4b5563', textAlign: 'center' }}>Processing…</span> : photoInput ? <img src={photoInput} alt="preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: '40px', opacity: 0.4 }}>📷</span>}
                    </div>
                    <div style={{ flex: 1, minWidth: '180px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => openWebcam('register')} style={{ padding: '10px 14px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '8px', fontSize: '12px', fontWeight: '900', cursor: 'pointer' }}>📷 Take Photo</button>
                        <label style={{ padding: '10px 14px', background: '#f3f4f6', color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_COLOR}`, borderRadius: '8px', fontSize: '12px', fontWeight: '900', cursor: 'pointer', display: 'inline-block' }}>📁 Upload<input type="file" accept="image/*" onChange={handlePhotoChange} style={{ display: 'none' }} /></label>
                        {photoInput && <button type="button" onClick={() => setPhotoInput('')} style={{ padding: '10px 14px', background: PRIMARY_LIGHT, color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_LIGHT}`, borderRadius: '8px', fontSize: '12px', fontWeight: '900', cursor: 'pointer' }}>Remove</button>}
                      </div>
                    </div>
                  </div>
                </div>

                <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Full Name</label><input type="text" placeholder="Enter full name..." value={nameInput} onChange={(e) => setNameInput(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', boxSizing: 'border-box', fontWeight: '700', background: '#f3f4f6' }} /></div>

                {regType === 'pupil' && (
                  <>
                    <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Class</label><select value={classInput} onChange={(e) => setClassInput(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}>{schoolClasses.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
                    <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Sex</label><select value={sexInput} onChange={(e) => setSexInput(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}><option value="Male">Male</option><option value="Female">Female</option></select></div>
                    <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Parent Tel</label><input type="text" placeholder="0770000000" value={telInput} onChange={(e) => setTelInput(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} /></div>
                  </>
                )}

                {regType === 'non-teaching' && <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Role (Type to enter)</label><input type="text" placeholder="e.g. Security, Cook, Nurse..." value={roleInput} onChange={(e) => setRoleInput(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} /></div>}

                <button type="submit" style={{ padding: '14px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', marginTop: '10px' }}>Complete Registration & Generate QR</button>
              </form>
            </div>
          )}

          {activeTab === 'ids' && (
            <div className="animated-pane">
              <div style={sectionHeaderStyle}>
                <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', margin: 0 }}>ID Badges & QR Codes</h2>
              </div>
              
              <div style={{ position: 'relative', display: 'flex', gap: '12px', marginBottom: '16px', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '200px', position: 'relative' }}>
                  <input type="text" placeholder="Search name for ID badge..." value={idSearchQuery} onChange={(e) => { setIdSearchQuery(e.target.value); setShowSuggestions(true); if (e.target.value.trim() === '') setSubmittedSearch(''); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setSubmittedSearch(idSearchQuery); setShowSuggestions(false); } }} onBlur={() => setTimeout(() => setShowSuggestions(false), 150)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', boxSizing: 'border-box', background: '#f3f4f6' }} />
                  {showSuggestions && filteredSuggestions.length > 0 && (
                    <div style={{ position: 'absolute', top: '45px', left: 0, right: 0, background: '#e5e7eb', border: '1px solid #d1d5db', borderRadius: '8px', zIndex: 50, maxHeight: '200px', overflowY: 'auto', boxShadow: '0 8px 16px rgba(0,0,0,0.1)' }}>
                      {filteredSuggestions.map((suggestion, idx) => (
                        <div key={idx} onMouseDown={() => { setIdSearchQuery(suggestion); setSubmittedSearch(suggestion); setShowSuggestions(false); }} style={{ padding: '10px 14px', cursor: 'pointer', fontWeight: '700', color: '#1f2937', borderBottom: idx < filteredSuggestions.length - 1 ? '1px solid #d1d5db' : 'none', background: idx % 2 === 0 ? '#f3f4f6' : '#e5e7eb' }} onMouseEnter={(e) => e.target.style.background = PRIMARY_LIGHT} onMouseLeave={(e) => e.target.style.background = idx % 2 === 0 ? '#f3f4f6' : '#e5e7eb'}>{suggestion}</div>
                      ))}
                    </div>
                  )}
                </div>
                <button onClick={() => { setSubmittedSearch(idSearchQuery); setShowSuggestions(false); }} style={{ padding: '12px 24px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', whiteSpace: 'nowrap' }}>Search</button>
                <button onClick={resetIdFilters} style={{ padding: '12px 20px', background: '#d1d5db', color: '#1f2937', border: '1px solid #9ca3af', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', whiteSpace: 'nowrap' }}>Clear</button>
              </div>

              <div style={{ display: 'flex', gap: '12px', marginBottom: '24px', flexWrap: 'wrap', alignItems: 'center' }}>
                <select value={idCategoryFilter} onChange={(e) => { setIdCategoryFilter(e.target.value); if (e.target.value !== 'Pupil') setIdClassFilter('All'); }} style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}>
                  <option value="All">All Categories</option><option value="Pupil">Pupils</option><option value="Teacher">Teaching Staff</option><option value="Non-Teaching">Non-Teaching Staff</option>
                </select>
                {idCategoryFilter === 'Pupil' && (
                  <select value={idClassFilter} onChange={(e) => setIdClassFilter(e.target.value)} style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}>
                    <option value="All">All Classes</option>{schoolClasses.map(cls => <option key={cls} value={cls}>{cls}</option>)}
                  </select>
                )}
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 18px', background: `linear-gradient(135deg, ${PRIMARY_COLOR} 0%, ${PRIMARY_DARK} 100%)`, color: 'white', borderRadius: '10px', fontWeight: '900', fontSize: '13px', boxShadow: `0 4px 10px ${PRIMARY_COLOR}40`, letterSpacing: '0.3px', whiteSpace: 'nowrap' }}>
                  <span style={{ fontSize: '15px' }}>📋</span><span>{badgesCountLabel}</span>
                </div>

                {userRole === 'dev_admin' && <button onClick={handleBulkDownload} style={{ padding: '10px 18px', background: '#16a34a', color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap', boxShadow: '0 4px 10px rgba(22,163,74,0.25)', display: 'flex', alignItems: 'center', gap: '6px' }}>📦 Download All (ZIP)</button>}
                {userRole === 'admin' || userRole === 'dev_admin' ? (
                  idCategoryFilter === 'Pupil' && idClassFilter !== 'All' && (
                    <button onClick={() => { setPromoteNewClass(''); setPromoteModalOpen(true); }} style={{ padding: '10px 18px', background: '#eab308', color: '#422006', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap', boxShadow: '0 4px 10px rgba(234,179,8,0.25)', display: 'flex', alignItems: 'center', gap: '6px' }}>🚀 Promote Class</button>
                  )
                ) : null}
              </div>

              <div className="badge-grid" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(260px, 1fr))', gap: '20px' }}>
                {filteredBadges.map((user) => (
                  <div key={user.id} className="pop-card" style={{ background: '#f3f4f6', padding: '20px', borderRadius: '16px', border: `2px solid ${PRIMARY_COLOR}`, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                    <div style={{ width: '110px', height: '110px', borderRadius: '50%', overflow: 'hidden', border: `4px solid ${PRIMARY_COLOR}`, background: '#e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '14px', flexShrink: 0 }}>
                      {renderBadgePhoto(user)}
                    </div>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '13px', fontWeight: '900', color: PRIMARY_COLOR }}>{SCHOOL_NAME}</h3>
                    <p style={{ margin: '0 0 12px 0', fontSize: '10px', color: '#4b5563', fontWeight: '700' }}>{SCHOOL_ADDRESS}</p>
                    <div style={{ background: '#e5e7eb', padding: '10px', border: '1px solid #d1d5db', borderRadius: '8px', marginBottom: '12px' }}>
                      <QRCode id={`qr-svg-${user.id}`} value={user.qrCodeData} size={72} level="H" />
                    </div>
                    <h4 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: '900', color: '#111827' }}>{user.name}</h4>
                    <p style={{ margin: '0 0 14px 0', fontSize: '12px', color: '#4b5563', fontWeight: '700' }}>
                      {user.category}{user.class ? ` • ${user.class}` : ''}{user.sex ? ` • ${user.sex}` : ''}{user.role ? ` • ${user.role}` : ''}
                    </p>
                    <div style={{ display: 'flex', gap: '6px', width: '100%' }}>
                      {userRole === 'dev_admin' && <button onClick={() => downloadQRCode(user)} style={{ flex: 1, padding: '10px 6px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '11px' }}>⬇ Download</button>}
                      <button onClick={() => openEditModal(user)} style={{ flex: 1, padding: '10px 6px', background: '#f3f4f6', color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_COLOR}`, borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '11px' }}>✎ Edit</button>
                      <button onClick={() => handleDeletePerson(user.id, user.category, user.name)} className="button-delete" style={{ flex: 1, padding: '10px 6px', background: PRIMARY_LIGHT, color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_LIGHT}`, borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '11px' }}>🗑 Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'scanner' && (
            <div className="animated-pane" style={{ background: '#e5e7eb', padding: isMobile ? '16px' : '32px', borderRadius: '20px', border: '1px solid #d1d5db', maxWidth: '900px', margin: '0 auto', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <h2 style={{ fontSize: '20px', fontWeight: '900', color: '#111827', marginBottom: '10px' }}>Live QR Code Attendance Scanner</h2>
              <p style={{ fontSize: '13px', color: '#4b5563', marginBottom: '20px', fontWeight: '700' }}>Hold student or staff QR badge in front of camera to log arrival / scan-in</p>
              <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', flexDirection: isMobile ? 'column' : 'row' }}>
                <div style={{ flex: 1, minWidth: isMobile ? '100%' : '250px', height: '350px', background: '#1f2937', borderRadius: '12px', overflow: 'hidden', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                  <Scanner onScan={handleScan} onError={(error) => console.log(error)} />
                </div>
                <div style={{ width: isMobile ? '100%' : '250px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', maxHeight: '350px', overflowY: 'auto' }}>
                  <h3 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: '900', color: '#111827' }}>Recent Scans</h3>
                  {scanLog.length === 0 ? <p style={{ margin: 0, fontSize: '13px', color: '#4b5563' }}>No scans yet.</p> : scanLog.map((entry, idx) => (
                    <div key={idx} style={{ padding: '6px 0', borderBottom: '1px solid #d1d5db', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ color: '#16a34a', fontWeight: '900' }}>✓</span>
                      <span style={{ fontWeight: '900', color: '#111827' }}>{entry.name}</span>
                      <span style={{ color: '#4b5563' }}> - {entry.time}</span>
                      <span style={{ marginLeft: 'auto', color: entry.status === 'Late' ? '#b45309' : entry.status === 'Departed' ? '#0369a1' : entry.status === 'Already Departed for Today' ? '#dc2626' : '#166534', fontWeight: '900', fontSize: '11px' }}>{entry.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MODALS */}
      {manualModalOpen && (
        <div className="modal-overlay" onClick={() => setManualModalOpen(false)}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>Manual Attendance Entry</h2>
              <button onClick={() => setManualModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <form onSubmit={handleManualSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ position: 'relative' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Full Name</label>
                <input type="text" placeholder="Type to search..." value={manualEntryName} onChange={handleManualNameChange} onFocus={() => { if (manualEntryName.trim() !== '') handleManualNameChange({ target: { value: manualEntryName } }); }} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', boxSizing: 'border-box', background: '#f3f4f6' }} required />
                {manualSuggestions.length > 0 && (
                  <div style={{ position: 'absolute', top: '70px', left: 0, right: 0, background: '#e5e7eb', border: '1px solid #d1d5db', borderRadius: '8px', zIndex: 100, maxHeight: '200px', overflowY: 'auto', boxShadow: '0 8px 16px rgba(0,0,0,0.1)' }}>
                    {manualSuggestions.map((person) => {
                      const context = person.category === 'Pupil' ? `Class: ${person.class}` : person.category === 'Teacher' ? 'Teacher' : `Role: ${person.role}`;
                      return (
                        <div key={person.id} onMouseDown={() => handleSuggestionClick(person)} style={{ padding: '10px 14px', cursor: 'pointer', fontWeight: '700', color: '#1f2937', borderBottom: '1px solid #d1d5db', background: '#f3f4f6' }} onMouseEnter={(e) => e.target.style.background = PRIMARY_LIGHT} onMouseLeave={(e) => e.target.style.background = '#f3f4f6'}>
                          {person.name} - <span style={{ fontSize: '12px', color: '#4b5563' }}>{context}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Status / Arrival</label>
                <select value={manualEntryStatus} onChange={(e) => setManualEntryStatus(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} required>
                  <option value="" disabled>Select status...</option>
                  <option value="Arrived Early - Forgot/Lost ID">Arrived Early - Forgot/Lost ID</option>
                  <option value="Arrived Late - Forgot/Lost ID">Arrived Late - Forgot/Lost ID</option>
                </select>
              </div>
              <button type="submit" style={{ padding: '14px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', marginTop: '10px' }}>Submit Attendance</button>
            </form>
          </div>
        </div>
      )}

      {modalCategory && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>Pending - {modalCategory === 'pupil' ? 'Pupils' : modalCategory === 'teacher' ? 'Teaching Staff' : 'Non-Teaching Staff'}</h2>
              <button onClick={closeModal} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <p style={{ fontSize: '13px', color: '#4b5563', marginBottom: '16px', fontWeight: '700' }}>The following individuals are currently marked as absent/pending. Click "Mark Present" to manually confirm their attendance.</p>
            <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
              {modalCategory === 'pupil' && pupils.filter(p => p.status === 'Absent').map((pupil) => (
                <div key={pupil.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #d1d5db' }}>
                  <div><p style={{ margin: 0, fontWeight: '900', color: '#111827' }}>{pupil.name}</p><p style={{ margin: 0, fontSize: '12px', color: '#4b5563' }}>{pupil.class}</p></div>
                  <select defaultValue="" onChange={(e) => { if (e.target.value) handleManualMarkPresent(pupil.id, 'pupil', e.target.value); }} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontWeight: '700', cursor: 'pointer', background: '#f3f4f6' }}>
                    <option value="" disabled>Mark Present...</option>
                    <option value="Arrived Early - Forgot/Lost ID">Arrived Early - Forgot/Lost ID</option>
                    <option value="Arrived Late - Forgot/Lost ID">Arrived Late - Forgot/Lost ID</option>
                  </select>
                </div>
              ))}
              {modalCategory === 'teacher' && teachers.filter(t => t.status === 'Absent').map((teacher) => (
                <div key={teacher.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #d1d5db' }}>
                  <div><p style={{ margin: 0, fontWeight: '900', color: '#111827' }}>{teacher.name}</p><p style={{ margin: 0, fontSize: '12px', color: '#4b5563' }}>Teaching Staff</p></div>
                  <select defaultValue="" onChange={(e) => { if (e.target.value) handleManualMarkPresent(teacher.id, 'teacher', e.target.value); }} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontWeight: '700', cursor: 'pointer', background: '#f3f4f6' }}>
                    <option value="" disabled>Mark Present...</option>
                    <option value="Arrived Early - Forgot/Lost ID">Arrived Early - Forgot/Lost ID</option>
                    <option value="Arrived Late - Forgot/Lost ID">Arrived Late - Forgot/Lost ID</option>
                  </select>
                </div>
              ))}
              {modalCategory === 'non-teaching' && nonTeaching.filter(n => n.status === 'Absent').map((staff) => (
                <div key={staff.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #d1d5db' }}>
                  <div><p style={{ margin: 0, fontWeight: '900', color: '#111827' }}>{staff.name}</p><p style={{ margin: 0, fontSize: '12px', color: '#4b5563' }}>{staff.role}</p></div>
                  <select defaultValue="" onChange={(e) => { if (e.target.value) handleManualMarkPresent(staff.id, 'non-teaching', e.target.value); }} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontWeight: '700', cursor: 'pointer', background: '#f3f4f6' }}>
                    <option value="" disabled>Mark Present...</option>
                    <option value="Arrived Early - Forgot/Lost ID">Arrived Early - Forgot/Lost ID</option>
                    <option value="Arrived Late - Forgot/Lost ID">Arrived Late - Forgot/Lost ID</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {historyModal && (
        <div className="modal-overlay" onClick={closeHistoryModal}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>Attendance History: {historyModal.person.name}</h2>
              <button onClick={closeHistoryModal} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '20px' }}>
              <div className="pop-card" style={{ background: '#f3f4f6', padding: '16px', borderRadius: '12px', border: '1px solid #d1d5db', textAlign: 'center' }}><p style={{ margin: 0, fontSize: '12px', fontWeight: '900', color: '#4b5563' }}>PRESENT</p><h3 style={{ margin: '6px 0 0', fontSize: '24px', fontWeight: '900', color: '#16a34a' }}>{historyModal.person.attendanceCount || 0}</h3></div>
              <div className="pop-card" style={{ background: '#f3f4f6', padding: '16px', borderRadius: '12px', border: '1px solid #d1d5db', textAlign: 'center' }}><p style={{ margin: 0, fontSize: '12px', fontWeight: '900', color: '#4b5563' }}>ABSENT</p><h3 style={{ margin: '6px 0 0', fontSize: '24px', fontWeight: '900', color: '#ea580c' }}>{getAttendanceStats(historyModal.person).absentDays}</h3></div>
              <div className="pop-card" style={{ background: '#f3f4f6', padding: '16px', borderRadius: '12px', border: '1px solid #d1d5db', textAlign: 'center' }}><p style={{ margin: 0, fontSize: '12px', fontWeight: '900', color: '#4b5563' }}>RATE</p><h3 style={{ margin: '6px 0 0', fontSize: '24px', fontWeight: '900', color: PRIMARY_COLOR }}>{getAttendanceStats(historyModal.person).attendanceRate}%</h3></div>
            </div>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Inspect Specific Date</label>
              <input type="date" value={historyDate} onChange={(e) => setHistoryDate(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} />
              {historyModal.person.attendanceHistory && historyModal.person.attendanceHistory[historyDate] ? (
                <div style={{ marginTop: '12px', background: '#f3f4f6', padding: '12px', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                  <p style={{ margin: '0 0 6px', fontSize: '14px', fontWeight: '900', color: '#111827' }}>Details for {historyDate}:</p>
                  <p style={{ margin: '4px 0', fontSize: '13px', color: '#4b5563' }}>Arrival: <strong>{historyModal.person.attendanceHistory[historyDate].arrivalTime}</strong></p>
                  <p style={{ margin: '4px 0', fontSize: '13px', color: '#4b5563' }}>Morning: <strong>{historyModal.person.attendanceHistory[historyDate].morningStatus}</strong></p>
                  <p style={{ margin: '4px 0', fontSize: '13px', color: '#4b5563' }}>Departure: <strong>{historyModal.person.attendanceHistory[historyDate].departureTime === '--' ? 'Not scanned out' : historyModal.person.attendanceHistory[historyDate].departureTime}</strong></p>
                  <p style={{ margin: '4px 0', fontSize: '13px', color: '#4b5563' }}>Evening: <strong>{historyModal.person.attendanceHistory[historyDate].eveningStatus}</strong></p>
                </div>
              ) : <p style={{ marginTop: '12px', fontSize: '13px', color: '#4b5563' }}>No record for this date.</p>}
            </div>
          </div>
        </div>
      )}

      {editingPerson && (
        <div className="modal-overlay" onClick={() => setEditingPerson(null)}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>✎ Edit {editingPerson.category}</h2>
              <button onClick={() => setEditingPerson(null)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <form onSubmit={handleEditSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Photo (optional)</label>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ width: '110px', height: '110px', borderRadius: '50%', overflow: 'hidden', border: `3px solid ${PRIMARY_COLOR}`, background: '#e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {editPhotoBusy ? <span style={{ fontSize: '11px', fontWeight: '900', color: '#4b5563', textAlign: 'center' }}>Processing…</span> : editingPerson.photo ? <img src={editingPerson.photo} alt="preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: '40px', opacity: 0.4 }}>📷</span>}
                  </div>
                  <div style={{ flex: 1, minWidth: '180px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button type="button" onClick={() => openWebcam('edit')} style={{ padding: '10px 14px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '8px', fontSize: '12px', fontWeight: '900', cursor: 'pointer' }}>📷 Take Photo</button>
                      <label style={{ padding: '10px 14px', background: '#f3f4f6', color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_COLOR}`, borderRadius: '8px', fontSize: '12px', fontWeight: '900', cursor: 'pointer', display: 'inline-block' }}>📁 Upload<input type="file" accept="image/*" onChange={handleEditPhotoChange} style={{ display: 'none' }} /></label>
                      {editingPerson.photo && <button type="button" onClick={() => setEditingPerson((prev) => (prev ? { ...prev, photo: '' } : prev))} style={{ padding: '10px 14px', background: PRIMARY_LIGHT, color: PRIMARY_COLOR, border: `1px solid ${PRIMARY_LIGHT}`, borderRadius: '8px', fontSize: '12px', fontWeight: '900', cursor: 'pointer' }}>Remove</button>}
                    </div>
                  </div>
                </div>
              </div>

              <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Full Name</label><input type="text" value={editingPerson.name} onChange={(e) => setEditingPerson((prev) => (prev ? { ...prev, name: e.target.value } : prev))} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} required /></div>

              {editingPerson.category === 'Pupil' && (
                <>
                  <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Class</label><select value={editingPerson.class} onChange={(e) => setEditingPerson((prev) => (prev ? { ...prev, class: e.target.value } : prev))} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}>{schoolClasses.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                  <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Sex</label><select value={editingPerson.sex} onChange={(e) => setEditingPerson((prev) => (prev ? { ...prev, sex: e.target.value } : prev))} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}><option value="Male">Male</option><option value="Female">Female</option></select></div>
                  <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Parent Tel</label><input type="text" placeholder="0770000000" value={editingPerson.tel} onChange={(e) => setEditingPerson((prev) => (prev ? { ...prev, tel: e.target.value } : prev))} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} /></div>
                </>
              )}

              {editingPerson.category === 'Non-Teaching' && <div><label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Role (Type to enter)</label><input type="text" placeholder="e.g. Security, Cook, Nurse..." value={editingPerson.role} onChange={(e) => setEditingPerson((prev) => (prev ? { ...prev, role: e.target.value } : prev))} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }} /></div>}

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button type="button" onClick={() => setEditingPerson(null)} style={{ padding: '12px 20px', background: '#d1d5db', color: '#1f2937', border: '1px solid #9ca3af', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '13px' }}>Cancel</button>
                <button type="submit" style={{ padding: '12px 24px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '13px' }}>Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {webcamOpen && (
        <div className="modal-overlay" onClick={closeWebcam}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>📷 Take Photo</h2>
              <button onClick={closeWebcam} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>

            {webcamError ? (
              <div style={{ padding: '16px', background: PRIMARY_LIGHT, color: PRIMARY_COLOR, borderRadius: '10px', fontWeight: '700', fontSize: '13px', marginBottom: '16px' }}>{webcamError}</div>
            ) : (
              <>
                <div style={{ background: '#0f172a', borderRadius: '12px', overflow: 'hidden', aspectRatio: '1 / 1', marginBottom: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <video ref={webcamVideoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
                <p style={{ margin: '0 0 14px 0', fontSize: '12px', color: '#4b5563', fontWeight: '700', textAlign: 'center' }}>Point the camera at the subject, then tap Capture.</p>
              </>
            )}

            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" onClick={closeWebcam} style={{ padding: '12px 20px', background: '#d1d5db', color: '#1f2937', border: '1px solid #9ca3af', borderRadius: '10px', fontWeight: '900', cursor: 'pointer', fontSize: '13px' }}>Cancel</button>
              <button type="button" onClick={captureWebcam} disabled={webcamBusy || !!webcamError} style={{ padding: '12px 24px', background: (webcamBusy || webcamError) ? PRIMARY_DARK : PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '10px', fontWeight: '900', cursor: (webcamBusy || webcamError) ? 'not-allowed' : 'pointer', fontSize: '13px', opacity: (webcamBusy || webcamError) ? 0.6 : 1 }}>{webcamBusy ? 'Capturing…' : '📸 Capture'}</button>
            </div>
          </div>
        </div>
      )}

      {bulkDeleteTarget && (
        <div className="modal-overlay" onClick={() => setBulkDeleteTarget(null)}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#dc2626' }}>⚠️ DANGER: Bulk Deletion</h2>
              <button onClick={() => setBulkDeleteTarget(null)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <p style={{ fontSize: '13px', color: '#4b5563', marginBottom: '16px', fontWeight: '700' }}>You are about to permanently delete ALL records for: <strong>{bulkDeleteTarget.label}</strong>. This action cannot be undone. Please confirm to proceed.</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button onClick={() => setBulkDeleteTarget(null)} style={{ padding: '10px 20px', background: '#d1d5db', color: '#1f2937', border: '1px solid #9ca3af', borderRadius: '8px', fontWeight: '900', cursor: 'pointer' }}>Cancel</button>
              <button onClick={confirmBulkDelete} className="button-delete" style={{ padding: '10px 20px', background: '#dc2626', color: 'white', border: 'none', borderRadius: '8px', fontWeight: '900', cursor: 'pointer' }}>Delete All Permanently</button>
            </div>
          </div>
        </div>
      )}

      {registrationSuccess && (
        <div className="modal-overlay" onClick={() => setRegistrationSuccess(null)}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#16a34a' }}>✓ Registration Successful</h2>
              <button onClick={() => setRegistrationSuccess(null)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <p style={{ fontSize: '13px', color: '#4b5563', marginBottom: '16px', fontWeight: '700' }}>{registrationSuccess} has been successfully registered. Their QR badge is now available in the QR Badges &amp; IDs section.</p>
            <button onClick={() => setRegistrationSuccess(null)} style={{ padding: '10px 20px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '8px', fontWeight: '900', cursor: 'pointer' }}>OK</button>
          </div>
        </div>
      )}

      {promoteModalOpen && (
        <div className="modal-overlay" onClick={() => setPromoteModalOpen(false)}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>🚀 Promote Class</h2>
              <button onClick={() => setPromoteModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <p style={{ fontSize: '13px', color: '#4b5563', marginBottom: '16px', fontWeight: '700' }}>You are about to promote <strong>{pupils.filter(p => p.class === idClassFilter).length} pupils</strong> from <strong>{idClassFilter}</strong> to a new class. This will update their class records and generate new QR codes for them automatically.</p>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '900', color: '#4b5563', marginBottom: '6px' }}>Select New Class</label>
              <select value={promoteNewClass} onChange={(e) => setPromoteNewClass(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #d1d5db', fontWeight: '700', background: '#f3f4f6' }}>
                <option value="" disabled>Select destination class...</option>
                {schoolClasses.filter(c => c !== idClassFilter).map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button onClick={() => setPromoteModalOpen(false)} disabled={promoteLoading} style={{ padding: '10px 20px', background: '#d1d5db', color: '#1f2937', border: '1px solid #9ca3af', borderRadius: '8px', fontWeight: '900', cursor: promoteLoading ? 'not-allowed' : 'pointer' }}>Cancel</button>
              <button onClick={handlePromoteClass} disabled={promoteLoading || !promoteNewClass} className="pop-card" style={{ padding: '10px 20px', background: promoteLoading ? '#ca8a04' : '#eab308', color: '#422006', border: 'none', borderRadius: '8px', fontWeight: '900', cursor: (promoteLoading || !promoteNewClass) ? 'not-allowed' : 'pointer' }}>{promoteLoading ? 'Promoting...' : 'Confirm Promote'}</button>
            </div>
          </div>
        </div>
      )}

      {showInstallModal && (
        <div className="modal-overlay" onClick={() => setShowInstallModal(false)}>
          <div className="modal-content animated-pane" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '900', color: '#111827' }}>📲 Install App Instructions</h2>
              <button onClick={() => setShowInstallModal(false)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#4b5563', fontWeight: '900' }}>×</button>
            </div>
            <div style={{ fontSize: '14px', color: '#4b5563', lineHeight: '1.6' }}>
              <p>To install this app on your device, follow these steps:</p>
              <p><strong>On Android (Chrome):</strong> Tap the three dots in the top right corner, then select "Install App" or "Add to Home Screen".</p>
              <p><strong>On iPhone/iPad (Safari):</strong> Tap the share icon (box with an arrow pointing up) at the bottom of the screen, then scroll down and select "Add to Home Screen".</p>
              <p><strong>On PC/Mac (Chrome/Edge):</strong> Look for the install icon (a small monitor with an arrow) in the address bar, or click the three dots and select "Install Smart Attendance System".</p>
            </div>
            <button onClick={() => setShowInstallModal(false)} style={{ marginTop: '16px', padding: '12px 20px', background: PRIMARY_COLOR, color: 'white', border: 'none', borderRadius: '8px', fontWeight: '900', cursor: 'pointer', fontSize: '14px', width: '100%' }}>Got it</button>
          </div>
        </div>
      )}

    </div>
  );
}

export default App;