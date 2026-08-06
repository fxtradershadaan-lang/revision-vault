import * as db from './db.js';

let wakeLockRef = null;

// ============ STATE ============
let state = {
  subjects: [],
  chapters: [],
  sessions: [],
  exams: [],
  revisionCycles: [],
  quizAttempts: [],
  settings: {},
  currentView: 'dashboard',
  currentSubjectId: null,
  timerRunning: false,
  timerStartMs: 0,
  timerElapsedMs: 0,
  timerCurrentSession: null,
  currentQuiz: null,
};

const ICONS = ['📚', '🔬', '⚗️', '🧬', '🧮', '✏️', '🌍', '🎭', '📖', '🎯'];
const COLORS = ['#5B9CFF', '#FF6B5B', '#4ECB71', '#FFB85C', '#A78BFA', '#EC4899', '#F43F5E', '#06B6D4', '#8B5CF6', '#D946EF'];

// ============ BADGES ============
const BADGE_DEFS = [
  { id: 'first_session', name: 'First Session', icon: '🎬', desc: 'Complete your first study session', check: s => s.sessions.length >= 1 },
  { id: 'first_subject', name: 'First Subject', icon: '📚', desc: 'Add your first subject', check: s => s.subjects.length >= 1 },
  { id: 'first_revision', name: 'First Revision', icon: '🔄', desc: 'Complete your first revision test', check: s => s.quizAttempts.length >= 1 },
  { id: 'streak_7', name: '7 Day Streak', icon: '🔥', desc: 'Study 7 days in a row', check: s => (s.settings.longestStreak || 0) >= 7 },
  { id: 'streak_30', name: '30 Day Streak', icon: '⚡', desc: 'Study 30 days in a row', check: s => (s.settings.longestStreak || 0) >= 30 },
  { id: 'hours_10', name: '10 Hours', icon: '⏱️', desc: 'Study for 10 total hours', check: s => totalStudyHours(s) >= 10 },
  { id: 'hours_50', name: '50 Hours', icon: '🕐', desc: 'Study for 50 total hours', check: s => totalStudyHours(s) >= 50 },
  { id: 'hours_100', name: '100 Hours', icon: '💯', desc: 'Study for 100 total hours', check: s => totalStudyHours(s) >= 100 },
  { id: 'chapters_10', name: '10 Chapters', icon: '📖', desc: 'Create 10 chapters', check: s => s.chapters.length >= 10 },
  { id: 'perfect_quiz', name: 'Perfect Quiz', icon: '🌟', desc: 'Score 100% on a revision test', check: s => s.quizAttempts.some(a => a.score === 100) },
  { id: 'quiz_master', name: 'Quiz Master', icon: '🧠', desc: 'Complete 10 revision tests', check: s => s.quizAttempts.length >= 10 },
  { id: 'revision_master', name: 'Revision Master', icon: '👑', desc: 'Complete 25 revision tests', check: s => s.quizAttempts.length >= 25 },
];

function totalStudyHours(s) {
  return s.sessions.reduce((sum, sess) => sum + sess.durationMs, 0) / 3600000;
}

function checkBadges(silent) {
  const unlockedIds = state.settings.unlockedBadges || [];
  const newlyUnlocked = [];
  BADGE_DEFS.forEach(b => {
    if (!unlockedIds.includes(b.id) && b.check(state)) {
      unlockedIds.push(b.id);
      newlyUnlocked.push(b);
    }
  });
  if (newlyUnlocked.length) {
    state.settings.unlockedBadges = unlockedIds;
    db.setSetting('unlockedBadges', unlockedIds);
    if (!silent) showBadgeUnlock(newlyUnlocked[0]);
  }
  return newlyUnlocked;
}

function showBadgeUnlock(badge) {
  document.getElementById('badgeUnlockIcon').textContent = badge.icon;
  document.getElementById('badgeUnlockName').textContent = badge.name;
  document.getElementById('badgeUnlockDesc').textContent = badge.desc;
  openModal('badgeUnlockModal');
  fireConfetti();
}

// ============ INIT ============
async function init() {
  await db.openDB();
  state.settings = await db.getSettings();
  state.subjects = await db.getAll('subjects');
  state.chapters = await db.getAll('chapters');
  state.sessions = await db.getAll('sessions');
  state.exams = await db.getAll('exams');
  state.revisionCycles = await db.getAll('revisionCycles');
  state.quizAttempts = await db.getAll('quizAttempts');
  
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'dark');
  setupDOM();
  renderDashboard();
  checkBadges(true);
  registerServiceWorker();
}

// ============ DOM SETUP ============
function setupDOM() {
  // Nav
  document.querySelectorAll('[data-view]').forEach(el => {
    el.addEventListener('click', () => switchView(el.dataset.view));
    if (el.getAttribute('role') === 'button') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          switchView(el.dataset.view);
        }
      });
    }
  });

  // Hamburger
  document.getElementById('hamburgerBtn').addEventListener('click', () => {
    document.querySelector('.sidebar').classList.toggle('open');
    document.getElementById('drawerScrim').classList.toggle('open');
  });
  document.getElementById('drawerScrim').addEventListener('click', () => {
    document.querySelector('.sidebar').classList.remove('open');
    document.getElementById('drawerScrim').classList.remove('open');
  });

  // Theme
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);

  // Dashboard
  document.getElementById('startSessionBtn').addEventListener('click', openStartModal);
  document.getElementById('addSubjectQuickBtn').addEventListener('click', openSubjectModal);
  document.getElementById('viewRevisionsBtn').addEventListener('click', () => switchView('revisions'));
  document.getElementById('bottomStartBtn').addEventListener('click', openStartModal);

  // Subjects
  document.getElementById('addSubjectBtn').addEventListener('click', openSubjectModal);
  setupIconPicker();
  setupColorPicker();
  document.getElementById('saveSubjectBtn').addEventListener('click', saveNewSubject);

  // Chapters
  document.getElementById('difficultyRow').addEventListener('click', (e) => {
    if (e.target.classList.contains('chip')) {
      document.querySelectorAll('#difficultyRow .chip').forEach(c => c.classList.remove('selected'));
      e.target.classList.add('selected');
    }
  });
  document.getElementById('saveChapterBtn').addEventListener('click', saveNewChapter);

  // Sessions
  document.getElementById('confirmStartBtn').addEventListener('click', startSession);
  document.getElementById('pauseResumeBtn').addEventListener('click', toggleTimerPause);
  document.getElementById('finishSessionBtn').addEventListener('click', finishSession);
  document.getElementById('cancelSessionBtn').addEventListener('click', cancelSession);
  setupStarRating();
  document.getElementById('saveSessionBtn').addEventListener('click', saveSession);

  // Exams
  document.getElementById('addExamBtn').addEventListener('click', openExamModal);
  document.getElementById('saveExamBtn').addEventListener('click', saveNewExam);

  // Calendar
  document.getElementById('prevMonth').addEventListener('click', () => renderCalendar(-1));
  document.getElementById('nextMonth').addEventListener('click', () => renderCalendar(1));

  // Settings
  document.getElementById('settingName').addEventListener('change', async (e) => {
    await db.setSetting('name', e.target.value);
    state.settings.name = e.target.value;
  });
  document.getElementById('goalChipRow').addEventListener('click', (e) => {
    if (e.target.classList.contains('chip')) {
      document.querySelectorAll('#goalChipRow .chip').forEach(c => c.classList.remove('selected'));
      e.target.classList.add('selected');
      const mins = parseInt(e.target.dataset.mins);
      db.setSetting('dailyGoalMinutes', mins);
      state.settings.dailyGoalMinutes = mins;
      renderDashboard();
    }
  });
  document.getElementById('themeChipRow').addEventListener('click', (e) => {
    if (e.target.classList.contains('chip')) {
      document.querySelectorAll('#themeChipRow .chip').forEach(c => c.classList.remove('selected'));
      e.target.classList.add('selected');
      toggleTheme(e.target.dataset.theme);
    }
  });
  document.getElementById('exportDataBtn').addEventListener('click', exportData);
  document.getElementById('resetDataBtn').addEventListener('click', resetAllData);
  document.getElementById('importDataBtn').addEventListener('click', () => document.getElementById('importFileInput').click());
  document.getElementById('importFileInput').addEventListener('change', importData);

  // Notification toggles
  document.getElementById('notifToggle').addEventListener('change', async (e) => {
    if (e.target.checked && 'Notification' in window) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        e.target.checked = false;
        showToast('Notifications blocked by browser');
        return;
      }
    }
    await db.setSetting('notifEnabled', e.target.checked);
    state.settings.notifEnabled = e.target.checked;
  });
  ['notifRevisionToggle', 'notifGoalToggle', 'notifExamToggle', 'timerSoundToggle', 'wakeLockToggle'].forEach(id => {
    document.getElementById(id).addEventListener('change', async (e) => {
      await db.setSetting(id, e.target.checked);
      state.settings[id] = e.target.checked;
    });
  });

  // Modal close
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', (e) => closeModal(e.target.dataset.close));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-scrim.open').forEach(m => m.classList.remove('open'));
    }
  });
}

// ============ NAVIGATION ============
function switchView(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${view}`).classList.add('active');

  document.querySelectorAll('[data-view]').forEach(el => { el.classList.remove('active'); el.removeAttribute('aria-current'); });
  document.querySelectorAll(`[data-view="${view}"]`).forEach(el => { el.classList.add('active'); el.setAttribute('aria-current', 'page'); });

  document.querySelector('.sidebar').classList.remove('open');
  document.getElementById('drawerScrim').classList.remove('open');

  const titles = {
    dashboard: 'Dashboard', subjects: 'Subjects & Chapters', revisions: 'Revisions Due',
    exams: 'Exams', calendar: 'Calendar', analytics: 'Analytics', profile: 'Profile', settings: 'Settings'
  };
  document.getElementById('topbarTitle').textContent = titles[view] || 'ReviseVault';

  state.currentView = view;
  
  if (view === 'dashboard') renderDashboard();
  else if (view === 'subjects') renderSubjectsView();
  else if (view === 'revisions') renderRevisionsView();
  else if (view === 'exams') renderExamsView();
  else if (view === 'calendar') renderCalendar(0);
  else if (view === 'analytics') renderAnalyticsView();
  else if (view === 'profile') renderProfileView();
  else if (view === 'settings') renderSettingsView();
}

// ============ THEME ============
async function toggleTheme(theme) {
  if (typeof theme === 'string') {
    state.settings.theme = theme;
  } else {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', state.settings.theme);
  await db.setSetting('theme', state.settings.theme);
}

// ============ DASHBOARD ============
function renderDashboard() {
  updateGreeting();
  updateDatePill();
  updateProgressRing();
  updateDueRevisions();
  updateStreakXp();
  updateOverview();
  renderRecentSessions();
  updateSettingsView();
}

function updateGreeting() {
  const hour = new Date().getHours();
  let text = 'Good evening';
  if (hour < 12) text = 'Good morning';
  else if (hour < 18) text = 'Good afternoon';
  
  const name = state.settings.name || 'there';
  document.getElementById('greetText').textContent = `${text}, ${name}! 👋`;
}

function updateDatePill() {
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  document.getElementById('dateToday').textContent = new Date().toLocaleDateString('en-US', opts);
}

function updateProgressRing() {
  const goal = state.settings.dailyGoalMinutes || 60;
  const todayMs = getTodayStudyMs();
  const todayMins = Math.floor(todayMs / 60000);
  const pct = Math.min(100, Math.round((todayMins / goal) * 100));
  const circumference = 2 * Math.PI * 52;
  const offset = circumference * (1 - pct / 100);

  document.getElementById('goalRing').style.strokeDashoffset = offset;
  document.getElementById('goalPercent').textContent = `${pct}%`;
  document.getElementById('todayTime').textContent = formatMinutes(todayMins);
  document.getElementById('sessionsToday').textContent = countTodaySessions();

  if (pct >= 100) {
    const today = new Date().toISOString().split('T')[0];
    if (state.settings.dailyGoalCelebratedDate !== today) {
      state.settings.dailyGoalCelebratedDate = today;
      db.setSetting('dailyGoalCelebratedDate', today);
      state.settings.xp = (state.settings.xp || 0) + 50;
      db.setSetting('xp', state.settings.xp);
      fireConfetti();
      showToast('🎉 Daily goal complete! +50 XP');
    }
  }
}

function updateStreakXp() {
  const xp = state.settings.xp || 0;
  const level = getLevel(xp);
  const xpForLevel = getXpForLevel(level);
  const xpForNext = getXpForLevel(level + 1);
  const progress = xp - xpForLevel;
  const needed = xpForNext - xpForLevel;
  const pct = (progress / needed) * 100;

  document.getElementById('curStreak').textContent = state.settings.currentStreak || 0;
  document.getElementById('totalXp').textContent = xp;
  document.getElementById('xpFill').style.width = `${pct}%`;
  document.getElementById('levelName').textContent = `${getLevelName(level)} · Lv ${level}`;
  document.getElementById('xpToNext').textContent = `${progress}/${needed}`;
  document.getElementById('sbLevelNum').textContent = `Lv ${level}`;
  document.getElementById('sbLevelFill').style.width = `${pct}%`;
}

function updateOverview() {
  document.getElementById('totalSubjects').textContent = state.subjects.length;
  document.getElementById('totalChapters').textContent = state.chapters.length;
  
  const today = new Date().toISOString().split('T')[0];
  const due = state.revisionCycles.filter(r => r.dueDate === today).length;
  document.getElementById('dueRevisions').textContent = due;
}

function updateDueRevisions() {
  const today = new Date().toISOString().split('T')[0];
  const due = state.revisionCycles.filter(r => r.dueDate <= today && !r.completedDate);
  
  const list = document.getElementById('dueRevisionsList');
  if (!due.length) {
    list.innerHTML = '<div class="list-empty">All caught up!</div>';
    return;
  }

  list.innerHTML = due.slice(0, 5).map(r => {
    const ch = state.chapters.find(c => c.id === r.chapterId);
    const subj = state.subjects.find(s => s.id === ch?.subjectId);
    return `
      <div class="session-row" style="cursor:pointer;" onclick="reviseChapter(${r.chapterId})">
        <div class="session-ic" style="background:${subj?.color || '#4F8EFF'}44;">${subj?.icon || '📚'}</div>
        <div class="session-mid">
          <b>${ch?.name}</b>
          <small>${subj?.name} · Due ${r.daysUntilDue === 0 ? 'Today' : r.daysUntilDue === -1 ? 'Overdue' : 'in ' + -r.daysUntilDue + 'd'}</small>
        </div>
        <div class="session-right" style="color:var(--warning);">🔄</div>
      </div>
    `;
  }).join('');
}

function renderRecentSessions() {
  const list = document.getElementById('recentSessionsList');
  const recent = state.sessions.slice(-5).reverse();
  if (!recent.length) {
    list.innerHTML = '<div class="list-empty">No sessions yet.</div>';
    return;
  }
  list.innerHTML = recent.map(s => `
    <div class="session-row">
      <div class="session-ic" style="background:${s.subjectColor || '#4F8EFF'}44;">${s.subjectIcon || '📚'}</div>
      <div class="session-mid">
        <b>${s.subjectName || 'Study'}</b>
        <small>${s.date} · ${formatMinutes(Math.round(s.durationMs / 60000))}</small>
      </div>
      <div class="session-right">★${s.focusRating}</div>
    </div>
  `).join('');
}

// ============ SUBJECTS ============
async function openSubjectModal() {
  document.getElementById('newSubjectName').value = '';
  resetIconPicker();
  resetColorPicker();
  openModal('subjectModal');
}

function setupIconPicker() {
  const picker = document.getElementById('iconPicker');
  picker.innerHTML = ICONS.map(ic => `<button class="icon-opt" data-ic="${ic}">${ic}</button>`).join('');
  picker.addEventListener('click', (e) => {
    if (e.target.classList.contains('icon-opt')) {
      picker.querySelectorAll('.icon-opt').forEach(o => o.classList.remove('selected'));
      e.target.classList.add('selected');
    }
  });
  resetIconPicker();
}

function resetIconPicker() {
  document.getElementById('iconPicker').querySelector('.icon-opt').classList.add('selected');
}

function setupColorPicker() {
  const picker = document.getElementById('colorPicker');
  picker.innerHTML = COLORS.map(col => `<button class="color-opt" data-col="${col}" style="background:${col};"></button>`).join('');
  picker.addEventListener('click', (e) => {
    if (e.target.classList.contains('color-opt')) {
      picker.querySelectorAll('.color-opt').forEach(o => o.classList.remove('selected'));
      e.target.classList.add('selected');
    }
  });
  resetColorPicker();
}

function resetColorPicker() {
  document.getElementById('colorPicker').querySelector('.color-opt').classList.add('selected');
}

async function saveNewSubject() {
  const name = document.getElementById('newSubjectName').value.trim();
  if (!name) {
    showToast('Enter subject name');
    return;
  }
  const icon = document.querySelector('#iconPicker .selected').dataset.ic;
  const color = document.querySelector('#colorPicker .selected').dataset.col;

  const subject = { name, icon, color, createdAt: new Date().toISOString(), totalChapters: 0, studyTimeMs: 0 };
  const id = await db.put('subjects', subject);
  subject.id = id;
  state.subjects.push(subject);
  showToast(`✓ ${name} added`);
  closeModal('subjectModal');
  renderSubjectsView();
}

function renderSubjectsView() {
  const rail = document.getElementById('subjectRail');
  const pane = document.getElementById('chapterPane');

  if (!state.subjects.length) {
    rail.innerHTML = '<div class="empty-state"><p>No subjects.</p></div>';
    pane.innerHTML = '<div class="empty-state"><div class="empty-emoji">📚</div><p>Create your first subject.</p></div>';
    return;
  }

  const activeId = state.currentSubjectId || state.subjects[0].id;
  state.currentSubjectId = activeId;

  rail.innerHTML = state.subjects.map(s => `
    <div class="subject-chip ${s.id === activeId ? 'active' : ''}" data-id="${s.id}">
      <div class="sc-ic" style="background:${s.color}44;">${s.icon}</div>
      <div>
        <b>${s.name}</b>
        <small>${s.totalChapters || 0} chapters</small>
      </div>
    </div>
  `).join('');

  rail.querySelectorAll('.subject-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      state.currentSubjectId = parseInt(chip.dataset.id);
      renderSubjectsView();
    });
  });

  const active = state.subjects.find(s => s.id === activeId);
  const subChaps = state.chapters.filter(c => c.subjectId === activeId);

  if (!subChaps.length) {
    pane.innerHTML = `
      <div class="chapter-head">
        <h2>${active.name}</h2>
        <button class="qa-btn primary sm" data-add-chapter><span>+</span>Add Chapter</button>
      </div>
      <div class="empty-state"><p>No chapters. Create your first one.</p></div>
    `;
  } else {
    pane.innerHTML = `
      <div class="chapter-head">
        <h2>${active.name}</h2>
        <button class="qa-btn primary sm" data-add-chapter><span>+</span>Add Chapter</button>
      </div>
      ${subChaps.map(c => {
        const mastery = calculateMastery(c);
        return `
          <div class="chapter-card" onclick="startRevisionTest(${c.id})">
            <div class="cc-ic" style="background:${active.color}22;">📖</div>
            <div class="chapter-mid">
              <b>${c.name}</b>
              <small>${c.difficulty} · ${formatMinutes(Math.round((c.studyTimeMs || 0) / 60000))} studied</small>
            </div>
            <div class="chapter-info">
              <div class="mastery-bar"><div class="mastery-bar-fill" style="width:${mastery}%"></div></div>
              <span style="font-size:11px; color:var(--text-dim);">${Math.round(mastery)}%</span>
            </div>
          </div>
        `;
      }).join('')}
    `;
  }

  pane.querySelectorAll('[data-add-chapter]').forEach(btn => {
    btn.addEventListener('click', openChapterModal);
  });
}

async function openChapterModal() {
  if (!state.currentSubjectId) {
    showToast('Select a subject first');
    return;
  }
  document.getElementById('newChapterName').value = '';
  document.querySelectorAll('#difficultyRow .chip').forEach(c => c.classList.remove('selected'));
  document.querySelector('#difficultyRow .chip').classList.add('selected');
  openModal('chapterModal');
}

async function saveNewChapter() {
  const name = document.getElementById('newChapterName').value.trim();
  if (!name) {
    showToast('Enter chapter name');
    return;
  }
  const diff = document.querySelector('#difficultyRow .selected')?.dataset.diff || 'Medium';

  const chapter = {
    subjectId: state.currentSubjectId,
    name, difficulty: diff, status: 'notstarted',
    studyTimeMs: 0, createdAt: new Date().toISOString(),
  };

  const id = await db.put('chapters', chapter);
  chapter.id = id;
  state.chapters.push(chapter);

  const subject = state.subjects.find(s => s.id === state.currentSubjectId);
  if (subject) {
    subject.totalChapters = (subject.totalChapters || 0) + 1;
    await db.put('subjects', subject);
  }

  showToast(`✓ ${name} added`);
  closeModal('chapterModal');
  renderSubjectsView();
}

// ============ SOUND ============
function playBeep() {
  if (state.settings.timerSoundToggle === false) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch (e) { /* audio unsupported, fail silently */ }
}

// ============ WAKE LOCK ============
async function requestWakeLock() {
  if (!state.settings.wakeLockToggle) return;
  if (!('wakeLock' in navigator)) return;
  try {
    wakeLockRef = await navigator.wakeLock.request('screen');
    wakeLockRef.addEventListener('release', () => { wakeLockRef = null; });
  } catch (err) {
    // Permission denied or unsupported — fail silently, timer still works via timestamps
    wakeLockRef = null;
  }
}

async function releaseWakeLock() {
  if (wakeLockRef) {
    try { await wakeLockRef.release(); } catch (e) { /* already released */ }
    wakeLockRef = null;
  }
}

// Re-acquire wake lock if tab becomes visible again mid-session (browsers auto-release on hide)
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && state.timerRunning && state.settings.wakeLockToggle && !wakeLockRef) {
    await requestWakeLock();
  }
});

// ============ SESSIONS ============
async function openStartModal() {
  const subjectSelect = document.getElementById('sessSubjectSelect');
  subjectSelect.innerHTML = '<option value="">— Select subject —</option>' +
    state.subjects.map(s => `<option value="${s.id}">${s.name}</option>`).join('');

  subjectSelect.addEventListener('change', () => {
    const subId = parseInt(subjectSelect.value);
    const chaps = state.chapters.filter(c => c.subjectId === subId);
    document.getElementById('sessChapterSelect').innerHTML =
      '<option value="">— No specific chapter —</option>' +
      chaps.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
  });

  document.getElementById('sessGoal').value = '';
  openModal('startModal');
}

async function startSession() {
  const subId = parseInt(document.getElementById('sessSubjectSelect').value);
  const chapId = document.getElementById('sessChapterSelect').value ? parseInt(document.getElementById('sessChapterSelect').value) : null;
  const goal = document.getElementById('sessGoal').value;

  if (!subId) {
    showToast('Select a subject');
    return;
  }

  const subject = state.subjects.find(s => s.id === subId);
  const chapter = chapId ? state.chapters.find(c => c.id === chapId) : null;

  state.timerCurrentSession = { subjectId: subId, subjectName: subject.name, subjectIcon: subject.icon, subjectColor: subject.color, chapterId: chapId, chapterName: chapter?.name || null, goal };
  state.timerRunning = true;
  state.timerStartMs = Date.now();
  state.timerElapsedMs = 0;

  closeModal('startModal');
  openModal('timerModal');
  updateTimerDisplay();
  requestWakeLock();
  const interval = setInterval(() => {
    if (state.timerRunning) updateTimerDisplay();
    if (!state.timerRunning) clearInterval(interval);
  }, 500);
}

function updateTimerDisplay() {
  const now = Date.now();
  const elapsed = now - state.timerStartMs + state.timerElapsedMs;
  const secs = Math.floor(elapsed / 1000);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  document.getElementById('timerDisplay').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  document.getElementById('timerSubjectLabel').textContent = `${state.timerCurrentSession.subjectName}${state.timerCurrentSession.chapterName ? ' · ' + state.timerCurrentSession.chapterName : ''}`;
}

function toggleTimerPause() {
  state.timerRunning = !state.timerRunning;
  if (state.timerRunning) {
    state.timerStartMs = Date.now();
    document.getElementById('pauseResumeBtn').textContent = 'Pause';
    requestWakeLock();
  } else {
    state.timerElapsedMs += Date.now() - state.timerStartMs;
    document.getElementById('pauseResumeBtn').textContent = 'Resume';
    releaseWakeLock();
  }
}

function cancelSession() {
  state.timerRunning = false;
  closeModal('timerModal');
  releaseWakeLock();
  showToast('Session cancelled');
}

async function finishSession() {
  const elapsed = state.timerElapsedMs + (Date.now() - state.timerStartMs);
  const mins = elapsed / 60000;

  if (mins < 1) {
    showToast('Session too short (≥1 minute)');
    return;
  }

  state.timerRunning = false;
  state.timerElapsedMs = elapsed;

  const baseXp = 20 + Math.round(mins / 5);
  document.getElementById('sumTime').textContent = formatMinutes(Math.round(mins));
  document.getElementById('sumXp').textContent = `+${baseXp}`;
  document.getElementById('focusStars').querySelectorAll('span').forEach(s => {
    s.classList.remove('on');
    if (parseInt(s.dataset.v) <= 3) s.classList.add('on');
  });

  closeModal('timerModal');
  openModal('summaryModal');
  releaseWakeLock();
  playBeep();
}

function setupStarRating() {
  const stars = document.getElementById('focusStars').querySelectorAll('span');
  stars.forEach((star) => {
    star.addEventListener('click', () => {
      const rating = parseInt(star.dataset.v);
      state.timerCurrentSession.focusRating = rating;
      stars.forEach((s, j) => {
        s.classList.toggle('on', parseInt(s.dataset.v) <= rating);
      });
    });
  });
}

async function saveSession() {
  const elapsed = state.timerElapsedMs;
  const mins = elapsed / 60000;
  const baseXp = 20 + Math.round(mins / 5);

  const session = {
    ...state.timerCurrentSession,
    durationMs: elapsed,
    focusRating: state.timerCurrentSession.focusRating || 3,
    date: new Date().toISOString().split('T')[0],
    createdAt: new Date().toISOString(),
  };

  const id = await db.put('sessions', session);
  session.id = id;
  state.sessions.push(session);

  // Update subject
  if (session.subjectId) {
    const subject = state.subjects.find(s => s.id === session.subjectId);
    if (subject) {
      subject.studyTimeMs = (subject.studyTimeMs || 0) + elapsed;
      await db.put('subjects', subject);
    }
  }

  // Update chapter & create 21-day cycle
  if (session.chapterId) {
    const chapter = state.chapters.find(c => c.id === session.chapterId);
    if (chapter) {
      chapter.studyTimeMs = (chapter.studyTimeMs || 0) + elapsed;
      if (!chapter.status || chapter.status === 'notstarted') chapter.status = 'studying';
      await db.put('chapters', chapter);

      // Create revision cycle if not exists
      const existing = state.revisionCycles.find(r => r.chapterId === chapter.id && !r.completedDate);
      if (!existing) {
        const studiedDate = new Date();
        const dueDate = new Date(studiedDate.getTime() + 21 * 86400000);
        const revCycle = {
          chapterId: chapter.id, studiedDate: studiedDate.toISOString().split('T')[0],
          dueDate: dueDate.toISOString().split('T')[0], daysUntilDue: 21, completedDate: null, createdAt: new Date().toISOString(),
        };
        const cycleId = await db.put('revisionCycles', revCycle);
        revCycle.id = cycleId;
        state.revisionCycles.push(revCycle);
      }
    }
  }

  // Award XP & update streaks
  state.settings.xp = (state.settings.xp || 0) + baseXp;
  await db.setSetting('xp', state.settings.xp);

  if (mins >= 15) {
    const today = new Date().toISOString().split('T')[0];
    const lastDate = state.settings.lastQualifyingDate;
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split('T')[0];

    if (lastDate !== today) {
      if (lastDate === yesterdayStr) {
        state.settings.currentStreak = (state.settings.currentStreak || 0) + 1;
      } else {
        state.settings.currentStreak = 1;
      }
      state.settings.longestStreak = Math.max(state.settings.longestStreak || 0, state.settings.currentStreak);
      state.settings.lastQualifyingDate = today;

      await db.setSetting('currentStreak', state.settings.currentStreak);
      await db.setSetting('longestStreak', state.settings.longestStreak);
      await db.setSetting('lastQualifyingDate', today);
    }
  }

  closeModal('summaryModal');
  state.timerCurrentSession = null;
  renderDashboard();
  checkBadges();
  showToast(`✓ Session saved (+${baseXp} XP)`);
}

// ============ REVISIONS (21-DAY CYCLE) ============
function renderRevisionsView() {
  const today = new Date().toISOString().split('T')[0];
  const due = state.revisionCycles.filter(r => r.dueDate <= today && !r.completedDate);

  const list = document.getElementById('revisionsList');
  if (!due.length) {
    list.innerHTML = '<div class="list-empty">No revisions due.</div>';
    return;
  }

  list.innerHTML = due.map(r => {
    const ch = state.chapters.find(c => c.id === r.chapterId);
    const subj = state.subjects.find(s => s.id === ch?.subjectId);
    return `
      <div class="chapter-card" onclick="startRevisionTest(${r.chapterId})">
        <div class="cc-ic" style="background:${subj?.color || '#4F8EFF'}22;">🔄</div>
        <div class="chapter-mid">
          <b>${ch?.name}</b>
          <small>${subj?.name} · Due ${r.daysUntilDue === 0 ? 'Today' : r.daysUntilDue < 0 ? 'Overdue' : 'in ' + r.daysUntilDue + 'd'}</small>
        </div>
      </div>
    `;
  }).join('');
}

function reviseChapter(chapterId) {
  startRevisionTest(chapterId);
}

async function startRevisionTest(chapterId) {
  const chapter = state.chapters.find(c => c.id === chapterId);
  if (!chapter) return;

  const questions = generateQuizQuestions(chapter);
  state.currentQuiz = { chapterId, questions, currentQuestion: 0, answers: [], startedAt: new Date().toISOString() };

  displayQuizQuestion();
  openModal('quizModal');
}

function generateQuizQuestions(chapter) {
  // Demo questions for all chapters
  const questions = [
    { type: 'mcq', text: `What is the capital of ${chapter.name}?`, options: ['Option A', 'Option B', 'Option C', 'Option D'], correct: 0 },
    { type: 'tf', text: `${chapter.name} is important.`, correct: true },
    { type: 'mcq', text: `Which of the following relates to ${chapter.name}?`, options: ['Choice 1', 'Choice 2', 'Choice 3', 'Choice 4'], correct: 1 },
    { type: 'fill', text: `${chapter.name} is a _____.`, correct: 'concept' },
    { type: 'short', text: `Briefly explain ${chapter.name}.`, correct: 'sample answer' },
  ];
  return questions.slice(0, 5);
}

function displayQuizQuestion() {
  const quiz = state.currentQuiz;
  const q = quiz.questions[quiz.currentQuestion];
  const total = quiz.questions.length;
  const progress = ((quiz.currentQuestion + 1) / total) * 100;

  document.getElementById('quizProgress').textContent = `${quiz.currentQuestion + 1} / ${total}`;
  document.getElementById('quizBar').innerHTML = `<div class="progress-bar-fill" style="width:${progress}%"></div>`;

  const content = document.getElementById('quizContent');
  content.innerHTML = `
    <div class="quiz-question active">
      <div class="quiz-q-text">${q.text}</div>
      ${q.type === 'mcq' ? `
        <div class="quiz-options">
          ${q.options.map((opt, i) => `<div class="quiz-option" onclick="answerQuiz(${i})">${opt}</div>`).join('')}
        </div>
      ` : q.type === 'tf' ? `
        <div class="quiz-options">
          <div class="quiz-option" onclick="answerQuiz(true)">True</div>
          <div class="quiz-option" onclick="answerQuiz(false)">False</div>
        </div>
      ` : `
        <input id="quizAnswer" class="input" type="text" placeholder="Your answer" />
        <button class="qa-btn primary full" onclick="submitQuizAnswer()">Submit</button>
      `}
    </div>
  `;
}

function answerQuiz(answer) {
  state.currentQuiz.answers.push(answer);
  moveToNextQuestion();
}

function submitQuizAnswer() {
  const answer = document.getElementById('quizAnswer').value;
  state.currentQuiz.answers.push(answer);
  moveToNextQuestion();
}

function moveToNextQuestion() {
  state.currentQuiz.currentQuestion++;
  if (state.currentQuiz.currentQuestion < state.currentQuiz.questions.length) {
    displayQuizQuestion();
  } else {
    completeQuiz();
  }
}

async function completeQuiz() {
  const quiz = state.currentQuiz;
  const correct = quiz.answers.filter((ans, i) => {
    const q = quiz.questions[i];
    if (q.type === 'tf') return ans === q.correct;
    return ans === q.correct;
  }).length;

  const score = Math.round((correct / quiz.questions.length) * 100);
  const xpAward = Math.round(30 + (score / 100) * 20);

  const attempt = {
    chapterId: quiz.chapterId, score, totalQuestions: quiz.questions.length,
    correctAnswers: correct, completedAt: new Date().toISOString(),
  };
  const id = await db.put('quizAttempts', attempt);
  attempt.id = id;
  state.quizAttempts.push(attempt);

  // Mark revision as complete
  const cycle = state.revisionCycles.find(r => r.chapterId === quiz.chapterId && !r.completedDate);
  if (cycle) {
    cycle.completedDate = new Date().toISOString().split('T')[0];
    await db.put('revisionCycles', cycle);
  }

  // Update chapter status
  const chapter = state.chapters.find(c => c.id === quiz.chapterId);
  if (chapter && chapter.status !== 'mastered') chapter.status = 'revised';
  if (score >= 80) chapter.status = 'mastered';
  await db.put('chapters', chapter);

  state.settings.xp = (state.settings.xp || 0) + xpAward;
  await db.setSetting('xp', state.settings.xp);

  closeModal('quizModal');
  showToast(`✓ Quiz complete! ${score}% (+ ${xpAward} XP)`);
  state.currentQuiz = null;
  renderDashboard();
  checkBadges();
}

// ============ EXAMS ============
function renderExamsView() {
  const list = document.getElementById('examsList');
  if (!state.exams.length) {
    list.innerHTML = '<div class="list-empty">No exams yet.</div>';
    return;
  }

  const sorted = [...state.exams].sort((a, b) => new Date(a.date) - new Date(b.date));
  list.innerHTML = sorted.map(e => {
    const daysUntil = Math.ceil((new Date(e.date) - new Date()) / 86400000);
    return `
      <div class="chapter-card">
        <div class="cc-ic" style="background:rgba(245,158,11,0.2);">📝</div>
        <div class="chapter-mid">
          <b>${e.name}</b>
          <small>${e.date}${e.time ? ' at ' + e.time : ''}</small>
        </div>
        <div class="session-right" style="color:${daysUntil < 0 ? 'var(--danger)' : daysUntil < 7 ? 'var(--warning)' : 'var(--success)'};">
          ${daysUntil < 0 ? 'Passed' : daysUntil + 'd'}
        </div>
      </div>
    `;
  }).join('');
}

async function openExamModal() {
  document.getElementById('newExamName').value = '';
  document.getElementById('newExamDate').value = '';
  document.getElementById('newExamTime').value = '';
  openModal('examModal');
}

async function saveNewExam() {
  const name = document.getElementById('newExamName').value.trim();
  const date = document.getElementById('newExamDate').value;
  const time = document.getElementById('newExamTime').value;

  if (!name || !date) {
    showToast('Enter exam name and date');
    return;
  }

  const exam = { name, date, time, createdAt: new Date().toISOString() };
  const id = await db.put('exams', exam);
  exam.id = id;
  state.exams.push(exam);

  showToast(`✓ ${name} added`);
  closeModal('examModal');
  renderExamsView();
}

// ============ CALENDAR ============
let calendarMonth = new Date();
function renderCalendar(offset) {
  calendarMonth.setMonth(calendarMonth.getMonth() + offset);
  
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDayOfWeek = firstDay.getDay();

  document.getElementById('calTitle').textContent = calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const grid = document.getElementById('calendarGrid');
  grid.innerHTML = '';

  for (let i = 0; i < startingDayOfWeek; i++) {
    const day = document.createElement('div');
    day.className = 'cal-day other-month';
    grid.appendChild(day);
  }

  const today = new Date().toISOString().split('T')[0];
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayEl = document.createElement('div');
    dayEl.className = 'cal-day';
    if (dateStr === today) dayEl.classList.add('today');
    
    const sessionsOnDay = state.sessions.filter(s => s.date === dateStr).length;
    if (sessionsOnDay > 0) dayEl.classList.add('has-session');

    dayEl.textContent = day;
    dayEl.addEventListener('click', () => showCalendarHistory(dateStr));
    grid.appendChild(dayEl);
  }
}

function showCalendarHistory(date) {
  const sessions = state.sessions.filter(s => s.date === date);
  const html = sessions.length ? sessions.map(s => `
    <div style="padding:8px 0; border-bottom:1px solid var(--border);">
      <b>${s.subjectName}</b> · ${formatMinutes(Math.round(s.durationMs / 60000))} · ★${s.focusRating}
    </div>
  `).join('') : `<div class="list-empty">No sessions on ${date}</div>`;
  document.getElementById('historyList').innerHTML = html;
}

// ============ ANALYTICS ============
function renderAnalyticsView() {
  // Study time
  const now = new Date();
  const weekStart = new Date(now.getTime() - 7 * 86400000);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const weekMs = state.sessions.filter(s => new Date(s.date) >= weekStart).reduce((sum, s) => sum + s.durationMs, 0);
  const monthMs = state.sessions.filter(s => new Date(s.date) >= monthStart).reduce((sum, s) => sum + s.durationMs, 0);
  const totalMs = state.sessions.reduce((sum, s) => sum + s.durationMs, 0);

  document.getElementById('weekHours').textContent = formatHours(weekMs);
  document.getElementById('monthHours').textContent = formatHours(monthMs);
  document.getElementById('totalHours').textContent = formatHours(totalMs);

  // Subject stats
  const subjectStats = state.subjects.map(s => {
    const chaptersInSubj = state.chapters.filter(c => c.subjectId === s.id);
    const sessionsInSubj = state.sessions.filter(ss => ss.subjectId === s.id);
    const subjectMs = sessionsInSubj.reduce((sum, ss) => sum + ss.durationMs, 0);
    return { name: s.name, hours: subjectMs / 3600000, chapters: chaptersInSubj.length };
  });

  document.getElementById('subjectStats').innerHTML = subjectStats.map(s => `
    <div style="display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid var(--border); font-size:13px;">
      <span>${s.name}</span>
      <span>${s.hours.toFixed(1)}h · ${s.chapters} ch</span>
    </div>
  `).join('');

  // Mastery
  const masteryList = state.chapters.map(c => {
    const mastery = calculateMastery(c);
    return { name: c.name, mastery, status: c.status };
  }).sort((a, b) => b.mastery - a.mastery);

  document.getElementById('masteryList').innerHTML = masteryList.map(m => `
    <div style="display:flex; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid var(--border); font-size:13px;">
      <span>${m.name}</span>
      <div class="mastery-bar"><div class="mastery-bar-fill" style="width:${m.mastery}%"></div></div>
      <span>${Math.round(m.mastery)}%</span>
    </div>
  `).join('');
}

// ============ PROFILE ============
function renderProfileView() {
  const name = state.settings.name || 'Student';
  document.getElementById('profileAvatar').textContent = name.charAt(0).toUpperCase();
  document.getElementById('profileName').textContent = name;

  const joinDate = state.settings.joinDate || new Date().toISOString();
  if (!state.settings.joinDate) {
    db.setSetting('joinDate', joinDate);
    state.settings.joinDate = joinDate;
  }
  document.getElementById('profileJoinDate').textContent = `Joined ${new Date(joinDate).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`;

  const xp = state.settings.xp || 0;
  const level = getLevel(xp);
  const xpForLevel = getXpForLevel(level);
  const xpForNext = getXpForLevel(level + 1);
  const progress = xp - xpForLevel;
  const needed = xpForNext - xpForLevel;
  document.getElementById('profileLevelName').textContent = `${getLevelName(level)} · Lv ${level}`;
  document.getElementById('profileXpFill').style.width = `${(progress / needed) * 100}%`;
  document.getElementById('profileXpText').textContent = `${progress} / ${needed} XP`;

  document.getElementById('profTotalHours').textContent = formatHours(state.sessions.reduce((s, x) => s + x.durationMs, 0));
  document.getElementById('profTotalSessions').textContent = state.sessions.length;
  document.getElementById('profTotalRevisions').textContent = state.quizAttempts.length;
  document.getElementById('profCurStreak').textContent = state.settings.currentStreak || 0;
  document.getElementById('profLongStreak').textContent = state.settings.longestStreak || 0;
  document.getElementById('profStudyDays').textContent = new Set(state.sessions.map(s => s.date)).size;
  document.getElementById('profSubjects').textContent = state.subjects.length;
  document.getElementById('profChapters').textContent = state.chapters.length;
  const avgQuiz = state.quizAttempts.length ? Math.round(state.quizAttempts.reduce((s, a) => s + a.score, 0) / state.quizAttempts.length) : 0;
  document.getElementById('profAvgQuiz').textContent = `${avgQuiz}%`;

  // Badges
  const unlockedIds = state.settings.unlockedBadges || [];
  document.getElementById('badgeCount').textContent = `${unlockedIds.length} / ${BADGE_DEFS.length}`;
  document.getElementById('badgeGrid').innerHTML = BADGE_DEFS.map(b => {
    const unlocked = unlockedIds.includes(b.id);
    return `
      <div class="badge-item ${unlocked ? '' : 'locked'}">
        <div class="badge-icon">${b.icon}</div>
        <small>${b.name}</small>
      </div>
    `;
  }).join('');

  // Achievements (progress-based view of the same badges)
  document.getElementById('achievementList').innerHTML = BADGE_DEFS.map(b => {
    const unlocked = unlockedIds.includes(b.id);
    return `
      <div class="achievement-row ${unlocked ? 'done' : ''}">
        <div class="ach-ic">${unlocked ? '✓' : b.icon}</div>
        <div class="ach-mid">
          <b>${b.name}</b>
          <small class="muted">${b.desc}</small>
        </div>
      </div>
    `;
  }).join('');
}

// ============ CONFETTI ============
function fireConfetti() {
  const canvas = document.getElementById('confettiCanvas');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  canvas.style.display = 'block';
  const ctx = canvas.getContext('2d');

  const colors = ['#5B9CFF', '#1D4ED8', '#22C55E', '#F59E0B', '#EC4899'];
  const particles = Array.from({ length: 80 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * canvas.height * 0.3,
    r: 4 + Math.random() * 4,
    color: colors[Math.floor(Math.random() * colors.length)],
    vy: 2 + Math.random() * 3,
    vx: -1.5 + Math.random() * 3,
    rot: Math.random() * 360,
    vr: -6 + Math.random() * 12,
  }));

  let frame = 0;
  function animate() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 1.6);
      ctx.restore();
    });
    if (frame < 110) {
      requestAnimationFrame(animate);
    } else {
      canvas.style.display = 'none';
    }
  }
  animate();
}

// ============ IMPORT / EXPORT ============
async function importData(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (!confirm('Import will merge this backup with your current data. Continue?')) {
      e.target.value = '';
      return;
    }

    for (const s of data.subjects || []) { delete s.id; const id = await db.put('subjects', s); s.id = id; state.subjects.push(s); }
    for (const c of data.chapters || []) { delete c.id; const id = await db.put('chapters', c); c.id = id; state.chapters.push(c); }
    for (const s of data.sessions || []) { delete s.id; const id = await db.put('sessions', s); s.id = id; state.sessions.push(s); }
    for (const ex of data.exams || []) { delete ex.id; const id = await db.put('exams', ex); ex.id = id; state.exams.push(ex); }
    for (const r of data.revisionCycles || []) { delete r.id; const id = await db.put('revisionCycles', r); r.id = id; state.revisionCycles.push(r); }
    for (const q of data.quizAttempts || []) { delete q.id; const id = await db.put('quizAttempts', q); q.id = id; state.quizAttempts.push(q); }

    if (data.settings) {
      state.settings.xp = Math.max(state.settings.xp || 0, data.settings.xp || 0);
      await db.setSetting('xp', state.settings.xp);
    }

    showToast('✓ Backup imported');
    renderDashboard();
  } catch (err) {
    showToast('✗ Invalid backup file');
  }
  e.target.value = '';
}

// ============ SETTINGS ============
function renderSettingsView() {
  document.getElementById('settingName').value = state.settings.name || 'Student';

  const goal = state.settings.dailyGoalMinutes || 60;
  document.querySelectorAll('#goalChipRow .chip').forEach(c => {
    c.classList.toggle('selected', parseInt(c.dataset.mins) === goal);
  });

  const theme = state.settings.theme || 'dark';
  document.querySelectorAll('#themeChipRow .chip').forEach(c => {
    c.classList.toggle('selected', c.dataset.theme === theme);
  });

  document.getElementById('notifToggle').checked = !!state.settings.notifEnabled;
  document.getElementById('notifRevisionToggle').checked = state.settings.notifRevisionToggle !== false;
  document.getElementById('notifGoalToggle').checked = state.settings.notifGoalToggle !== false;
  document.getElementById('notifExamToggle').checked = state.settings.notifExamToggle !== false;
  document.getElementById('timerSoundToggle').checked = state.settings.timerSoundToggle !== false;
  document.getElementById('wakeLockToggle').checked = !!state.settings.wakeLockToggle;
}

// ============ HELPERS ============
function getLevel(xp) {
  const levels = [0, 200, 500, 900, 1400, 2000, 2700, 3500, 4400, 5400];
  for (let i = levels.length - 1; i >= 0; i--) {
    if (xp >= levels[i]) return i + 1;
  }
  return 1;
}

function getXpForLevel(level) {
  const levels = [0, 200, 500, 900, 1400, 2000, 2700, 3500, 4400, 5400];
  return levels[Math.min(level - 1, levels.length - 1)];
}

function getLevelName(level) {
  const names = ['', 'Beginner', 'Explorer', 'Learner', 'Scholar', 'Master', 'Sage', 'Expert', 'Prodigy', 'Legend'];
  return names[Math.min(level, names.length - 1)] || 'Legend';
}

function calculateMastery(chapter) {
  const attempts = state.quizAttempts.filter(a => a.chapterId === chapter.id);
  if (!attempts.length) return 0;
  const avgScore = attempts.reduce((sum, a) => sum + a.score, 0) / attempts.length;
  return Math.min(100, Math.round(avgScore * 0.6 + (attempts.length * 10)));
}

function getTodayStudyMs() {
  const today = new Date().toISOString().split('T')[0];
  return state.sessions.filter(s => s.date === today).reduce((sum, s) => sum + s.durationMs, 0);
}

function countTodaySessions() {
  const today = new Date().toISOString().split('T')[0];
  return state.sessions.filter(s => s.date === today).length;
}

function formatMinutes(mins) {
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${h}h ${m}m`;
}

function formatHours(ms) {
  const hours = ms / 3600000;
  return hours.toFixed(1) + 'h';
}

// ============ MODALS ============
let lastFocusedEl = null;

function openModal(id) {
  lastFocusedEl = document.activeElement;
  const modal = document.getElementById(id);
  modal.classList.add('open');
  // Focus first focusable element inside for keyboard/screen-reader users
  const focusable = modal.querySelector('input, select, textarea, button');
  if (focusable) setTimeout(() => focusable.focus(), 50);
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
    lastFocusedEl.focus();
  }
}

// ============ DATA ============
async function exportData() {
  const data = { settings: state.settings, subjects: state.subjects, chapters: state.chapters, sessions: state.sessions, exams: state.exams, revisionCycles: state.revisionCycles, quizAttempts: state.quizAttempts, unlockedBadges: state.settings.unlockedBadges || [], exportedAt: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vault-backup-${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  showToast('✓ Data exported');
}

async function resetAllData() {
  if (!confirm('Reset ALL data?')) return;
  await db.clearStore('subjects');
  await db.clearStore('chapters');
  await db.clearStore('sessions');
  await db.clearStore('exams');
  await db.clearStore('revisionCycles');
  await db.clearStore('quizAttempts');
  state.subjects = [];
  state.chapters = [];
  state.sessions = [];
  state.exams = [];
  state.revisionCycles = [];
  state.quizAttempts = [];
  renderDashboard();
  showToast('✓ Data reset');
}

// ============ TOAST ============
function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

// ============ PWA ============
async function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('sw.js');
    } catch (e) {
      console.log('SW registration skipped');
    }
  }
}

// ============ GLOBAL EXPOSURE (for inline onclick handlers) ============
window.reviseChapter = reviseChapter;
window.startRevisionTest = startRevisionTest;
window.answerQuiz = answerQuiz;
window.submitQuizAnswer = submitQuizAnswer;

// ============ STARTUP ============
document.addEventListener('DOMContentLoaded', init);
