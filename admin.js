// ==== ThoMathClass — admin.js ====
// Yêu cầu: firebase-config.js đã chạy trước (auth, db, CLASS_LIST, LOGIN_EMAIL_DOMAIN, ADMIN_UID)

const viewLogin = document.getElementById("view-login");
const viewAdmin = document.getElementById("view-admin");
const viewForbidden = document.getElementById("view-forbidden");

// App phụ dùng riêng để tạo tài khoản học sinh mà KHÔNG làm đăng xuất admin
// (createUserWithEmailAndPassword trên app chính sẽ tự động đổi phiên đăng nhập)
const secondaryApp = firebase.initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = secondaryApp.auth();

let currentStudentUid = null;
let currentStudentData = null;
let currentStudentClassId = null;

// ---------- Đăng nhập Giáo viên ----------
document.getElementById("btn-admin-login").addEventListener("click", () => {
  const email = document.getElementById("admin-email").value.trim();
  const password = document.getElementById("admin-password").value;
  const errorEl = document.getElementById("admin-login-error");
  errorEl.textContent = "";
  if (!email || !password) {
    errorEl.textContent = "Nhập đủ email và mật khẩu.";
    return;
  }
  auth.signInWithEmailAndPassword(email, password).catch((err) => {
    console.error(err);
    errorEl.textContent = "Sai email hoặc mật khẩu.";
  });
});

document.getElementById("btn-admin-logout").addEventListener("click", () => auth.signOut());
document.getElementById("btn-forbidden-logout").addEventListener("click", () => auth.signOut());

auth.onAuthStateChanged((user) => {
  if (!user) {
    viewLogin.hidden = false;
    viewAdmin.hidden = true;
    viewForbidden.hidden = true;
    return;
  }
  if (user.uid === ADMIN_UID) {
    viewLogin.hidden = true;
    viewAdmin.hidden = false;
    viewForbidden.hidden = true;
    initAdminPanel();
  } else {
    viewLogin.hidden = true;
    viewAdmin.hidden = true;
    viewForbidden.hidden = false;
  }
});

// ---------- Tiện ích xử lý tên tiếng Việt ----------
function removeDiacritics(str) {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

function slugifyName(name) {
  return removeDiacritics(name)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .join("");
}

const HEADER_WORDS = [
  "stt", "tt", "hoten", "hovaten", "ten", "hocsinh", "danhsach",
  "lop", "sbd", "ngaysinh", "gioitinh", "ghichu", "email", "sdt",
  "dienthoai", "sonienlac", "makhoahoc", "masinhvien", "mahocsinh",
];

function looksLikeName(cell) {
  if (!cell) return false;
  const trimmed = String(cell).trim();
  if (!trimmed) return false;
  if (/^\d+$/.test(trimmed)) return false;
  if (trimmed.length < 3) return false;
  if (!/^[\p{L}\s]+$/u.test(trimmed)) return false;
  const noAccent = removeDiacritics(trimmed).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (HEADER_WORDS.includes(noAccent)) return false;
  return true;
}

function extractNamesFromRows(rows) {
  const names = [];
  rows.forEach((row) => {
    if (!row) return;
    for (const cellRaw of row) {
      const cell = cellRaw === undefined || cellRaw === null ? "" : String(cellRaw).trim();
      if (looksLikeName(cell)) {
        names.push(cell);
        break;
      }
    }
  });
  return names;
}

function extractNamesFromText(text) {
  const names = [];
  text.split(/\r?\n/).forEach((lineRaw) => {
    let line = lineRaw.trim().replace(/^\d+[\.\)]\s*/, "").replace(/\t/g, " ").trim();
    if (looksLikeName(line)) names.push(line);
  });
  return names;
}

// ---------- Khởi tạo bảng điều khiển ----------
function initAdminPanel() {
  populateClassSelects();
  initContentManager();
  loadMembersList();
  initTuitionPanel();
  initAdminSidebar();
  initPhanAnhPanel();
  initRenLuyenSettings();
}

// ==========================================================
// ĐIỀU HƯỚNG SIDEBAR (bố cục 2 cột: sidebar trái + nội dung phải)
// ==========================================================
function initAdminSidebar() {
  const sidebar = document.getElementById("admin-sidebar");
  const overlay = document.getElementById("admin-sidebar-overlay");
  const toggleBtn = document.getElementById("admin-sidebar-toggle");
  if (!sidebar || sidebar.dataset.wired) return; // tránh gắn lại nếu initAdminPanel chạy nhiều lần
  sidebar.dataset.wired = "1";

  function closeMobileSidebar() {
    sidebar.classList.remove("open");
    overlay.classList.remove("open");
  }

  toggleBtn.addEventListener("click", () => {
    sidebar.classList.add("open");
    overlay.classList.add("open");
  });
  overlay.addEventListener("click", closeMobileSidebar);

  document.querySelectorAll(".admin-sidebar-link").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.section;
      document.querySelectorAll(".admin-sidebar-link").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".admin-content .admin-section").forEach((sec) => {
        sec.hidden = sec.dataset.section !== key;
      });
      closeMobileSidebar();
    });
  });
}

function populateClassSelects() {
  const selects = [
    document.getElementById("new-class"),
    document.getElementById("pick-class"),
    document.getElementById("export-class"),
    document.getElementById("delete-class"),
    document.getElementById("journal-class"),
    document.getElementById("link-target-class"),
    document.getElementById("link-source-class"),
  ];
  selects.forEach((sel) => {
    sel.innerHTML = "";
    CLASS_LIST.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = c.name;
      sel.appendChild(opt);
    });
  });
  document.getElementById("link-target-class").value = "tho-2k9-minhan";
  document.getElementById("link-source-class").value = RENLUYEN_CLASS_ID;
  // Mặc định mở thẳng lớp 10C5 (đổi lớp khác bằng ô "Chọn lớp")
  document.getElementById("pick-class").value = RENLUYEN_CLASS_ID;
  loadStudentPicker(document.getElementById("pick-class").value);
  renderBulkClassGrid();
  loadDeleteList();
  renderJournalAdminList(document.getElementById("journal-class").value);
}

// ---------- Lưới chọn lớp cho khu vực "Thêm học sinh hàng loạt" ----------
let bulkSelectedClassId = null;

function renderBulkClassGrid() {
  const grid = document.getElementById("bulk-class-grid");
  grid.innerHTML = "";
  CLASS_LIST.forEach((cls) => {
    const card = document.createElement("button");
    card.className = "class-card";
    card.innerHTML = `
      <div class="icon-wrap">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
          <path d="M4 19V6a2 2 0 0 1 2-2h9l5 5v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>
          <path d="M9 22v-6h6v6"/>
        </svg>
      </div>
      <h3>${cls.name}</h3>
      <p>Bấm để tải file danh sách cho lớp này</p>
    `;
    card.addEventListener("click", () => openBulkImportFor(cls.id, cls.name));
    grid.appendChild(card);
  });
}

function openBulkImportFor(classId, className) {
  bulkSelectedClassId = classId;
  document.getElementById("bulk-import-class-name").textContent = "Lớp: " + className;
  document.getElementById("bulk-class-grid").hidden = true;
  document.getElementById("bulk-import-panel").hidden = false;
  document.getElementById("import-file").value = "";
  document.getElementById("import-error").textContent = "";
  document.getElementById("import-preview").hidden = true;
  importPreviewNames = [];
}

document.getElementById("btn-bulk-back").addEventListener("click", () => {
  document.getElementById("bulk-class-grid").hidden = false;
  document.getElementById("bulk-import-panel").hidden = true;
  bulkSelectedClassId = null;
});

document.getElementById("pick-class").addEventListener("change", (e) => {
  loadStudentPicker(e.target.value);
});

function loadStudentPicker(classId) {
  currentStudentClassId = classId;
  refreshClassCounts();
  const pickStudent = document.getElementById("pick-student");
  pickStudent.innerHTML = '<option value="">— Đang tải... —</option>';
  document.getElementById("student-editor").hidden = true;
  document.getElementById("renluyen-panel").hidden = true;
  document.getElementById("renluyen-bang-tong").hidden = true;

  db.collection("roster")
    .where("classId", "==", classId)
    .orderBy("order")
    .get()
    .then((snap) => {
      pickStudent.innerHTML = '<option value="">— Chọn học sinh —</option>';
      const students = [];
      snap.forEach((doc) => {
        const d = doc.data();
        students.push({ uid: doc.id, fullName: d.fullName });
        const opt = document.createElement("option");
        opt.value = doc.id;
        opt.textContent = d.fullName;
        pickStudent.appendChild(opt);
      });
      renderStudentAvatarList(students);
      if (isRenLuyenClass(classId) && !pickStudent.value) loadRenLuyenBangTong(students);
    });
}

document.getElementById("pick-student").addEventListener("change", (e) => {
  const uid = e.target.value;
  filterStudentAvatarList(uid);
  if (!uid) {
    document.getElementById("student-editor").hidden = true;
    document.getElementById("renluyen-panel").hidden = true;
    if (isRenLuyenClass(currentStudentClassId)) loadRenLuyenBangTong(renLuyenBtStudents);
    return;
  }
  document.getElementById("renluyen-bang-tong").hidden = true;
  currentStudentUid = uid;
  loadStudentEditor(uid);
});

function loadStudentEditor(uid) {
  db.collection("students")
    .doc(uid)
    .get()
    .then((doc) => {
      currentStudentData = doc.exists ? doc.data() : { scores: [], comments: [] };
      renderScoreTable();
      renderCommentTable();
      document.getElementById("tuition-override").value =
        currentStudentData.nextMonthTuitionOverride === undefined || currentStudentData.nextMonthTuitionOverride === null
          ? ""
          : currentStudentData.nextMonthTuitionOverride;
      document.getElementById("tuition-override-note").value = currentStudentData.nextMonthTuitionNote || "";
      document.getElementById("tuition-override-status").textContent = "";
      document.getElementById("tuition-fixed").value =
        currentStudentData.fixedTuitionAmount === undefined || currentStudentData.fixedTuitionAmount === null
          ? ""
          : currentStudentData.fixedTuitionAmount;
      document.getElementById("tuition-fixed-status").textContent = "";
      document.getElementById("student-editor").hidden = false;

      if (isRenLuyenClass(currentStudentClassId)) {
        document.getElementById("renluyen-panel").hidden = false;
        loadRenLuyenAdminPanel(uid);
      } else {
        document.getElementById("renluyen-panel").hidden = true;
      }
    });
}

document.getElementById("btn-save-tuition-override").addEventListener("click", () => {
  const statusEl = document.getElementById("tuition-override-status");
  if (!currentStudentUid) return;
  const raw = document.getElementById("tuition-override").value.trim();
  if (raw !== "" && (isNaN(Number(raw)) || Number(raw) < 0)) {
    statusEl.textContent = "Số tiền phải là số không âm, hoặc để trống để dùng mặc định.";
    return;
  }
  statusEl.textContent = "Đang lưu...";
  const overrideNote = document.getElementById("tuition-override-note").value.trim();
  const update =
    raw === ""
      ? {
          nextMonthTuitionOverride: firebase.firestore.FieldValue.delete(),
          nextMonthTuitionNote: firebase.firestore.FieldValue.delete(),
        }
      : {
          nextMonthTuitionOverride: Number(raw),
          nextMonthTuitionNote: overrideNote || firebase.firestore.FieldValue.delete(),
        };
  db.collection("students")
    .doc(currentStudentUid)
    .set(update, { merge: true })
    .then(() => {
      statusEl.textContent = "✓ Đã lưu.";
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
});

document.getElementById("btn-save-tuition-fixed").addEventListener("click", () => {
  const statusEl = document.getElementById("tuition-fixed-status");
  if (!currentStudentUid) return;
  const raw = document.getElementById("tuition-fixed").value.trim();
  if (raw !== "" && (isNaN(Number(raw)) || Number(raw) < 0)) {
    statusEl.textContent = "Số tiền phải là số không âm, hoặc để trống để dùng mặc định.";
    return;
  }
  statusEl.textContent = "Đang lưu...";
  const update =
    raw === ""
      ? { fixedTuitionAmount: firebase.firestore.FieldValue.delete() }
      : { fixedTuitionAmount: Number(raw) };
  db.collection("students")
    .doc(currentStudentUid)
    .set(update, { merge: true })
    .then(() => {
      statusEl.textContent = "✓ Đã lưu.";
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
});

// ---------- Hàm dùng chung: tạo 1 tài khoản học sinh ----------
// Trả về Promise resolve({ok:true}) hoặc resolve({ok:false, error}) — không reject,
// để vòng lặp nhập hàng loạt không bị dừng giữa chừng khi 1 học sinh lỗi.
function createStudentAccount(fullName, classId, code, password) {
  const email = code + "@" + LOGIN_EMAIL_DOMAIN;
  return secondaryAuth
    .createUserWithEmailAndPassword(email, password)
    .then((cred) => {
      const uid = cred.user.uid;
      const order = Date.now();
      return Promise.all([
        db.collection("roster").doc(uid).set({ fullName, classId, code, order }),
        db.collection("students").doc(uid).set({ fullName, classId, scores: [], comments: [] }),
      ]).then(() => secondaryAuth.signOut());
    })
    .then(() => ({ ok: true }))
    .catch((err) => {
      try { secondaryAuth.signOut(); } catch (e) {}
      return { ok: false, error: err };
    });
}

// ---------- Thêm 1 học sinh (form đơn lẻ) ----------
document.getElementById("btn-add-student").addEventListener("click", () => {
  const classId = document.getElementById("new-class").value;
  const fullName = document.getElementById("new-fullname").value.trim();
  const code = document.getElementById("new-code").value.trim().toLowerCase();
  const password = document.getElementById("new-password").value || "123abc";
  const errorEl = document.getElementById("new-student-error");
  errorEl.textContent = "";

  if (!fullName || !code || !password) {
    errorEl.textContent = "Điền đủ họ tên, mã học sinh và mật khẩu.";
    return;
  }
  if (password.length < 6) {
    errorEl.textContent = "Mật khẩu cần ít nhất 6 ký tự.";
    return;
  }

  errorEl.textContent = "Đang tạo tài khoản...";

  createStudentAccount(fullName, classId, code, password).then((result) => {
    if (result.ok) {
      errorEl.textContent = "";
      alert("Đã thêm học sinh: " + fullName + "\nMã đăng nhập: " + code + "\nMật khẩu: " + password);
      document.getElementById("new-fullname").value = "";
      document.getElementById("new-code").value = "";
      document.getElementById("new-password").value = "123abc";
      loadStudentPicker(document.getElementById("pick-class").value);
    } else {
      const err = result.error;
      if (err && err.code === "auth/email-already-in-use") {
        errorEl.textContent = "Mã học sinh này đã được dùng, thầy chọn mã khác.";
      } else {
        errorEl.textContent = "Lỗi: " + (err ? err.message : "không xác định");
      }
    }
  });
});

// ---------- Điểm số ----------
function renderScoreTable() {
  const body = document.getElementById("score-data-body");
  body.innerHTML = "";
  const scores = currentStudentData.scores || [];
  // Mới nhất lên đầu (mảng lưu theo thứ tự thêm, nên duyệt ngược; idx vẫn là vị trí thật để xoá đúng)
  for (let idx = scores.length - 1; idx >= 0; idx--) {
    const s = scores[idx];
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${escapeHtml(s.label)}</td><td>${escapeHtml(s.date || "")}</td><td>${escapeHtml(String(s.value))}</td>
      <td><button class="mini-btn" data-idx="${idx}">Xoá</button></td>`;
    tr.querySelector(".mini-btn").addEventListener("click", () => deleteScore(idx));
    body.appendChild(tr);
  }
}

document.getElementById("btn-add-score").addEventListener("click", () => {
  const label = document.getElementById("score-label").value.trim();
  const value = document.getElementById("score-value").value.trim();
  const date = document.getElementById("score-date").value || new Date().toISOString().slice(0, 10);
  if (!label || !value) {
    alert("Nhập đủ nội dung và điểm.");
    return;
  }
  const newScore = { label, value, date };
  const scores = (currentStudentData.scores || []).concat([newScore]);
  db.collection("students")
    .doc(currentStudentUid)
    .update({ scores })
    .then(() => {
      currentStudentData.scores = scores;
      renderScoreTable();
      document.getElementById("score-label").value = "";
      document.getElementById("score-value").value = "";
    })
    .catch((err) => alert("Lỗi: " + err.message));
});

function deleteScore(idx) {
  const scores = (currentStudentData.scores || []).slice();
  scores.splice(idx, 1);
  db.collection("students")
    .doc(currentStudentUid)
    .update({ scores })
    .then(() => {
      currentStudentData.scores = scores;
      renderScoreTable();
    });
}

// ---------- Nhận xét ----------
function renderCommentTable() {
  const body = document.getElementById("comment-data-body");
  body.innerHTML = "";
  const comments = currentStudentData.comments || [];
  for (let idx = comments.length - 1; idx >= 0; idx--) {
    const c = comments[idx];
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${escapeHtml(c.date || "")}</td><td>${escapeHtml(c.text)}</td>
      <td><button class="mini-btn" data-idx="${idx}">Xoá</button></td>`;
    tr.querySelector(".mini-btn").addEventListener("click", () => deleteComment(idx));
    body.appendChild(tr);
  }
}

document.getElementById("btn-add-comment").addEventListener("click", () => {
  const text = document.getElementById("comment-text").value.trim();
  const date = document.getElementById("comment-date").value || new Date().toISOString().slice(0, 10);
  if (!text) {
    alert("Nhập nội dung nhận xét.");
    return;
  }
  const newComment = { text, date };
  const comments = (currentStudentData.comments || []).concat([newComment]);
  db.collection("students")
    .doc(currentStudentUid)
    .update({ comments })
    .then(() => {
      currentStudentData.comments = comments;
      renderCommentTable();
      document.getElementById("comment-text").value = "";
    })
    .catch((err) => alert("Lỗi: " + err.message));
});

function deleteComment(idx) {
  const comments = (currentStudentData.comments || []).slice();
  comments.splice(idx, 1);
  db.collection("students")
    .doc(currentStudentUid)
    .update({ comments })
    .then(() => {
      currentStudentData.comments = comments;
      renderCommentTable();
    });
}

// ==========================================================
// ẢNH ĐẠI DIỆN HỌC SINH — chỉ admin xem/tải lên (studentAvatars/{uid})
// ==========================================================
function renderStudentAvatarList(students) {
  const wrap = document.getElementById("student-avatar-list");
  wrap.innerHTML = "";
  students.forEach((s) => {
    const row = document.createElement("div");
    row.className = "avatar-row";
    row.dataset.uid = s.uid;
    row.hidden = true;
    row.innerHTML = `
      <img class="avatar-thumb" id="avatar-thumb-${s.uid}" alt="" hidden />
      <span class="avatar-thumb-empty" id="avatar-thumb-empty-${s.uid}">${escapeHtml((s.fullName || "?").charAt(0).toUpperCase())}</span>
      <button type="button" class="link-btn" data-uid="${s.uid}">${escapeHtml(s.fullName)}</button>
      <label class="btn btn-outline btn-small avatar-upload-btn">
        Đổi ảnh
        <input type="file" accept="image/*" hidden />
      </label>
      <span class="field-error" id="avatar-status-${s.uid}"></span>
    `;
    row.querySelector(".link-btn").addEventListener("click", () => {
      document.getElementById("pick-student").value = s.uid;
      currentStudentUid = s.uid;
      loadStudentEditor(s.uid);
    });
    row.querySelector('input[type="file"]').addEventListener("change", (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) uploadStudentAvatar(s.uid, file);
    });
    wrap.appendChild(row);

    db.collection("studentAvatars")
      .doc(authUidOfProfile(s.uid))
      .get()
      .then((doc) => {
        if (doc.exists && doc.data().avatarUrl) {
          showAvatarThumb(s.uid, doc.data().avatarUrl);
        }
      })
      .catch((err) => console.error("Không tải được ảnh đại diện:", err));
  });
}

function filterStudentAvatarList(selectedUid) {
  const wrap = document.getElementById("student-avatar-list");
  wrap.querySelectorAll(".avatar-row").forEach((row) => {
    row.hidden = row.dataset.uid !== selectedUid;
  });
}

function showAvatarThumb(uid, url) {
  const img = document.getElementById("avatar-thumb-" + uid);
  const empty = document.getElementById("avatar-thumb-empty-" + uid);
  if (!img || !empty) return;
  img.src = url;
  img.hidden = false;
  empty.hidden = true;
}

async function uploadStudentAvatar(uid, file) {
  const statusEl = document.getElementById("avatar-status-" + uid);
  statusEl.textContent = "Đang tải lên...";
  try {
    const blob = await compressImageFile(file, 480, 0.8);
    const authUid = authUidOfProfile(uid); // ảnh dùng chung cho mọi lớp của cùng một tài khoản
    const ref = storage.ref().child("studentAvatars/" + authUid + "/avatar.jpg");
    await ref.put(blob);
    const url = await ref.getDownloadURL();
    await db.collection("studentAvatars").doc(authUid).set({
      avatarUrl: url,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
    showAvatarThumb(uid, url);
    statusEl.textContent = "✓ Đã cập nhật.";
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Lỗi: " + err.message;
  }
}

// ==========================================================
// NHẬT KÝ LỚP HỌC — collection classJournal, áp dụng mọi lớp trong CLASS_LIST
// ==========================================================
let journalEditingId = null;
let journalOriginalImages = [];
let journalKeptImages = [];

document.getElementById("journal-class").addEventListener("change", (e) => {
  cancelEditJournalEntry();
  renderJournalAdminList(e.target.value);
});

function renderJournalAdminList(classId) {
  const wrap = document.getElementById("journal-admin-list");
  if (!classId) {
    wrap.innerHTML = "";
    return;
  }
  wrap.innerHTML = '<p class="empty-note">Đang tải...</p>';
  db.collection("classJournal")
    .where("classId", "==", classId)
    .get()
    .then((snap) => {
      const entries = [];
      snap.forEach((doc) => entries.push(Object.assign({ id: doc.id }, doc.data())));
      entries.sort((a, b) => {
        const ta = a.createdAt ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });

      wrap.innerHTML = "";
      if (!entries.length) {
        wrap.innerHTML = '<p class="empty-note">Lớp này chưa có bài nhật ký nào.</p>';
        return;
      }
      entries.forEach((entry) => {
        const dateStr = entry.createdAt ? new Date(entry.createdAt.toMillis()).toLocaleString("vi-VN") : "";
        const imagesHtml = (entry.images || [])
          .map((url) => `<img src="${escapeHtml(url)}" class="journal-thumb" />`)
          .join("");
        const authorHtml = `<p class="date" style="margin-top:6px;">Đăng bởi: ${escapeHtml(entry.authorName || "Không rõ")}${
          entry.authorRole ? " - " + escapeHtml(entry.authorRole) : ""
        }</p>`;
        const div = document.createElement("div");
        div.className = "journal-post";
        div.innerHTML = `
          <span class="date">${escapeHtml(dateStr)}</span>
          <p>${escapeHtml(entry.content || "")}</p>
          <div class="journal-images">${imagesHtml}</div>
          ${authorHtml}
          <div style="margin-top:8px;display:flex;gap:14px;">
            <button type="button" class="mini-btn" data-action="edit">Sửa</button>
            <button type="button" class="mini-btn" data-action="delete" style="color:var(--muted);">Xoá</button>
          </div>
        `;
        div.querySelector('[data-action="edit"]').addEventListener("click", () => startEditJournalEntry(entry));
        div.querySelector('[data-action="delete"]').addEventListener("click", () => deleteJournalEntry(entry));
        wrap.appendChild(div);
      });
    })
    .catch((err) => {
      console.error(err);
      wrap.innerHTML = '<p class="field-error">Không tải được: ' + escapeHtml(err.message) + "</p>";
    });
}

function startEditJournalEntry(entry) {
  journalEditingId = entry.id;
  journalOriginalImages = (entry.images || []).slice();
  journalKeptImages = (entry.images || []).slice();
  document.getElementById("journal-class").value = entry.classId;
  document.getElementById("journal-class").disabled = true;
  document.getElementById("journal-content").value = entry.content || "";
  document.getElementById("btn-journal-post").textContent = "Lưu chỉnh sửa";
  const bannerEl = document.getElementById("journal-edit-banner");
  bannerEl.hidden = false;
  bannerEl.style.display = "flex";
  renderJournalKeptImages();
  document.getElementById("journal-form").scrollIntoView({ behavior: "smooth" });
}

function cancelEditJournalEntry() {
  journalEditingId = null;
  journalOriginalImages = [];
  journalKeptImages = [];
  document.getElementById("journal-class").disabled = false;
  document.getElementById("journal-content").value = "";
  document.getElementById("journal-images").value = "";
  document.getElementById("btn-journal-post").textContent = "Đăng bài";
  const bannerEl = document.getElementById("journal-edit-banner");
  bannerEl.hidden = true;
  bannerEl.style.display = "";
  document.getElementById("journal-kept-images").innerHTML = "";
  document.getElementById("journal-status").textContent = "";
}

document.getElementById("btn-journal-cancel-edit").addEventListener("click", cancelEditJournalEntry);

function renderJournalKeptImages() {
  const wrap = document.getElementById("journal-kept-images");
  wrap.innerHTML = "";
  journalKeptImages.forEach((url, idx) => {
    const box = document.createElement("div");
    box.className = "journal-thumb-wrap";
    box.innerHTML = `<img src="${escapeHtml(url)}" class="journal-thumb" /><button type="button" class="journal-thumb-remove" title="Bỏ ảnh này">×</button>`;
    box.querySelector("button").addEventListener("click", () => {
      journalKeptImages.splice(idx, 1);
      renderJournalKeptImages();
    });
    wrap.appendChild(box);
  });
}

document.getElementById("btn-journal-post").addEventListener("click", async () => {
  const classId = document.getElementById("journal-class").value;
  const content = document.getElementById("journal-content").value.trim();
  const filesInput = document.getElementById("journal-images");
  const files = Array.from(filesInput.files || []);
  const statusEl = document.getElementById("journal-status");
  const btn = document.getElementById("btn-journal-post");

  if (!content && !files.length && journalKeptImages.length === 0) {
    statusEl.textContent = "Nhập nội dung hoặc chọn ít nhất 1 ảnh.";
    return;
  }

  statusEl.textContent = "Đang đăng...";
  btn.disabled = true;
  try {
    const entryRef = journalEditingId ? db.collection("classJournal").doc(journalEditingId) : db.collection("classJournal").doc();

    const uploadedUrls = [];
    for (const file of files) {
      const blob = await compressImageFile(file, 1200, 0.75);
      const path = "classJournal/" + classId + "/" + entryRef.id + "/" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".jpg";
      const ref = storage.ref().child(path);
      await ref.put(blob);
      const url = await ref.getDownloadURL();
      uploadedUrls.push(url);
    }

    if (journalEditingId) {
      const finalImages = journalKeptImages.concat(uploadedUrls);
      const removed = journalOriginalImages.filter((u) => journalKeptImages.indexOf(u) === -1);
      await Promise.all(
        removed.map((url) =>
          storage
            .refFromURL(url)
            .delete()
            .catch((err) => console.error("Không xoá được ảnh cũ trên Storage:", err))
        )
      );
      await entryRef.update({
        content,
        images: finalImages,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      await entryRef.set({
        classId,
        content,
        images: uploadedUrls,
        authorUid: null,
        authorName: "Giáo viên",
        authorRole: null,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      });
    }

    cancelEditJournalEntry();
    renderJournalAdminList(classId);
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Lỗi: " + err.message;
  } finally {
    btn.disabled = false;
  }
});

function deleteJournalEntry(entry) {
  if (!confirm("Xoá bài nhật ký này? Không thể hoàn tác.")) return;
  Promise.all(
    (entry.images || []).map((url) =>
      storage
        .refFromURL(url)
        .delete()
        .catch((err) => console.error("Không xoá được ảnh trên Storage:", err))
    )
  )
    .then(() => db.collection("classJournal").doc(entry.id).delete())
    .then(() => {
      if (journalEditingId === entry.id) cancelEditJournalEntry();
      renderJournalAdminList(entry.classId);
    })
    .catch((err) => alert("Lỗi khi xoá: " + err.message));
}

// ==========================================================
// NHẬP DANH SÁCH HÀNG LOẠT TỪ FILE WORD/EXCEL
// ==========================================================
let importPreviewNames = []; // danh sách tên đang chờ xem trước

document.getElementById("btn-read-file").addEventListener("click", () => {
  const fileInput = document.getElementById("import-file");
  const errorEl = document.getElementById("import-error");
  errorEl.textContent = "";

  const file = fileInput.files[0];
  if (!file) {
    errorEl.textContent = "Thầy chọn file trước đã nhé.";
    return;
  }

  const ext = file.name.split(".").pop().toLowerCase();
  const reader = new FileReader();

  reader.onerror = () => {
    errorEl.textContent = "Không đọc được file, thầy thử lại nhé.";
  };

  if (ext === "docx") {
    reader.onload = (e) => {
      mammoth
        .extractRawText({ arrayBuffer: e.target.result })
        .then((result) => {
          const names = extractNamesFromText(result.value);
          showImportPreview(names, errorEl);
        })
        .catch((err) => {
          console.error(err);
          errorEl.textContent = "Không đọc được file Word: " + err.message;
        });
    };
    reader.readAsArrayBuffer(file);
  } else if (ext === "xlsx" || ext === "xls" || ext === "csv") {
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
        const names = extractNamesFromRows(rows);
        showImportPreview(names, errorEl);
      } catch (err) {
        console.error(err);
        errorEl.textContent = "Không đọc được file Excel: " + err.message;
      }
    };
    reader.readAsArrayBuffer(file);
  } else {
    errorEl.textContent = "Chỉ hỗ trợ file .xlsx, .csv hoặc .docx.";
  }
});

function showImportPreview(names, errorEl) {
  if (!names.length) {
    errorEl.textContent = "Không tìm thấy tên học sinh nào trong file. Thầy có thể thêm dòng trống bên dưới để tự nhập.";
  }
  importPreviewNames = names.map((n) => ({ name: n }));
  renderImportPreview();
  document.getElementById("import-preview").hidden = false;
}

function renderImportPreview() {
  const body = document.getElementById("import-preview-body");
  const countEl = document.getElementById("import-count");
  body.innerHTML = "";
  countEl.textContent = importPreviewNames.length;

  importPreviewNames.forEach((item, idx) => {
    const tr = document.createElement("tr");

    const nameTd = document.createElement("td");
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = item.name;
    nameInput.style.cssText = "width:100%;border:1px solid var(--card-border);border-radius:6px;padding:6px 8px;font-family:inherit;";
    nameInput.addEventListener("input", () => {
      importPreviewNames[idx].name = nameInput.value;
      codeSpan.textContent = buildImportCode(idx);
    });
    nameTd.appendChild(nameInput);

    const codeTd = document.createElement("td");
    const codeSpan = document.createElement("span");
    codeSpan.className = "mono";
    codeSpan.textContent = buildImportCode(idx);
    codeTd.appendChild(codeSpan);

    const actionTd = document.createElement("td");
    const delBtn = document.createElement("button");
    delBtn.className = "mini-btn";
    delBtn.textContent = "Xoá";
    delBtn.addEventListener("click", () => {
      importPreviewNames.splice(idx, 1);
      renderImportPreview();
    });
    actionTd.appendChild(delBtn);

    tr.appendChild(nameTd);
    tr.appendChild(codeTd);
    tr.appendChild(actionTd);
    body.appendChild(tr);
  });
}

function buildImportCode(idx) {
  const classId = bulkSelectedClassId;
  const usedCodes = new Set();
  let targetCode = "";
  for (let i = 0; i <= idx; i++) {
    const base = classId + "-" + (slugifyName(importPreviewNames[i].name) || "hocsinh");
    let candidate = base;
    let n = 2;
    while (usedCodes.has(candidate)) {
      candidate = base + n;
      n++;
    }
    usedCodes.add(candidate);
    if (i === idx) targetCode = candidate;
  }
  return targetCode;
}

document.getElementById("btn-add-blank-row").addEventListener("click", () => {
  importPreviewNames.push({ name: "" });
  renderImportPreview();
});

document.getElementById("btn-import-confirm").addEventListener("click", async () => {
  const classId = bulkSelectedClassId;
  const className = (CLASS_LIST.find((c) => c.id === classId) || {}).name || classId;
  const progressEl = document.getElementById("import-progress");
  const confirmBtn = document.getElementById("btn-import-confirm");

  const validNames = importPreviewNames.map((n) => n.name.trim()).filter((n) => n.length >= 2);
  if (!validNames.length) {
    progressEl.textContent = "Danh sách đang trống, chưa có tên nào để tạo.";
    return;
  }

  confirmBtn.disabled = true;
  const usedCodes = new Set();
  let successCount = 0;
  const failed = [];
  const createdAccounts = []; // để xuất ra Excel: Họ tên, Mã học sinh, Mật khẩu

  for (let i = 0; i < validNames.length; i++) {
    const fullName = validNames[i];
    const base = classId + "-" + (slugifyName(fullName) || "hocsinh");
    let code = base;
    let n = 2;
    while (usedCodes.has(code)) {
      code = base + n;
      n++;
    }
    usedCodes.add(code);

    progressEl.textContent = `Đang tạo tài khoản ${i + 1}/${validNames.length}: ${fullName}...`;

    const result = await createStudentAccount(fullName, classId, code, "123abc");
    if (result.ok) {
      successCount++;
      createdAccounts.push({ "Họ tên học sinh": fullName, "Mã học sinh": code, "Mật khẩu ban đầu": "123abc" });
    } else {
      failed.push(fullName + " (" + (result.error ? result.error.code : "lỗi") + ")");
    }
  }

  confirmBtn.disabled = false;
  progressEl.textContent = `Hoàn tất: đã tạo ${successCount}/${validNames.length} tài khoản.` +
    (failed.length ? " Lỗi: " + failed.join(", ") : "");

  // Xuất file Excel danh sách tài khoản vừa tạo
  if (createdAccounts.length) {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet(createdAccounts);
    XLSX.utils.book_append_sheet(wb, sheet, "Tai khoan");
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `TaiKhoan_${className.replace(/\s+/g, "")}_${today}.xlsx`);
  }

  alert(
    `Đã tạo ${successCount}/${validNames.length} tài khoản học sinh cho lớp ${className}.\n` +
      `Mật khẩu mặc định cho tất cả: 123abc\n` +
      `File Excel danh sách tài khoản đã được tải về máy.` +
      (failed.length ? "\n\nKhông tạo được: " + failed.join(", ") : "")
  );

  importPreviewNames = [];
  renderImportPreview();
  document.getElementById("import-file").value = "";
  loadStudentPicker(document.getElementById("pick-class").value);
});

// ==========================================================
// XUẤT ĐIỂM & NHẬN XÉT RA EXCEL
// ==========================================================
document.getElementById("btn-export-excel").addEventListener("click", () => {
  const classId = document.getElementById("export-class").value;
  const className = (CLASS_LIST.find((c) => c.id === classId) || {}).name || classId;
  const statusEl = document.getElementById("export-status");
  statusEl.textContent = "Đang tổng hợp dữ liệu...";

  db.collection("roster")
    .where("classId", "==", classId)
    .orderBy("order")
    .get()
    .then((rosterSnap) => {
      const students = [];
      rosterSnap.forEach((doc) => students.push({ uid: doc.id, fullName: doc.data().fullName }));

      if (!students.length) {
        statusEl.textContent = "Lớp này chưa có học sinh nào.";
        return null;
      }

      if (isRenLuyenClass(classId)) {
        return exportRenLuyenVaHocTapExcel(students, className, statusEl, classId);
      }
      return exportDiemVaNhanXetExcel(students, className, statusEl);
    })
    .catch((err) => {
      console.error(err);
      statusEl.textContent = "Có lỗi khi xuất file: " + err.message;
    });
});

// Xuất Excel như cũ (2 sheet: Điểm số, Nhận xét) — dùng cho MỌI lớp không có điểm rèn luyện.
function exportDiemVaNhanXetExcel(students, className, statusEl) {
  return Promise.all(students.map((s) => db.collection("students").doc(s.uid).get())).then((studentDocs) => {
    const scoreRows = [];
    const commentRows = [];

    studentDocs.forEach((doc) => {
      if (!doc.exists) return;
      const d = doc.data();
      const scores = d.scores || [];
      const comments = d.comments || [];

      if (scores.length === 0) {
        scoreRows.push({ "Họ tên": d.fullName, "Nội dung": "", "Ngày": "", "Điểm": "" });
      } else {
        scores.forEach((s) => {
          scoreRows.push({ "Họ tên": d.fullName, "Nội dung": s.label, "Ngày": s.date || "", "Điểm": s.value });
        });
      }

      comments.forEach((c) => {
        commentRows.push({ "Họ tên": d.fullName, "Ngày": c.date || "", "Nhận xét": c.text });
      });
    });

    const wb = XLSX.utils.book_new();
    const scoreSheet = XLSX.utils.json_to_sheet(scoreRows);
    const commentSheet = XLSX.utils.json_to_sheet(commentRows.length ? commentRows : [{ "Họ tên": "", "Ngày": "", "Nhận xét": "" }]);
    XLSX.utils.book_append_sheet(wb, scoreSheet, "Điểm số");
    XLSX.utils.book_append_sheet(wb, commentSheet, "Nhận xét");

    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `Diem_${className.replace(/\s+/g, "")}_${today}.xlsx`);
    statusEl.textContent = "Đã xuất file Excel thành công.";
  });
}

// Xuất Excel riêng cho lớp có điểm rèn luyện (10C5, ThoMath MinhAn) — 2 sheet: "Điểm rèn luyện" (trước) rồi "Điểm học tập"
// (gộp Điểm số + Nhận xét, có cột "Loại" để phân biệt từng dòng).
function exportRenLuyenVaHocTapExcel(students, className, statusEl, classId) {
  return getRenLuyenConfig(classId).then((cfg) => {
    const hocKyHienTai = cfg.hocKyHienTai || "";
    const capHocKy = capHocKyTrongNam(hocKyHienTai);

    return Promise.all([
      Promise.all(students.map((s) => db.collection("renluyenTong").doc(s.uid).get())),
      Promise.all(
        students.map((s) =>
          hocKyHienTai
            ? db.collection("students").doc(s.uid).collection("renluyen").where("hocKy", "==", hocKyHienTai).get()
            : Promise.resolve(null)
        )
      ),
      Promise.all(students.map((s) => db.collection("students").doc(s.uid).get())),
    ]).then(([tongDocs, renluyenSnaps, studentDocs]) => {
      const cotCong = "Tổng điểm cộng (" + (hocKyHienTai || "chưa đặt học kỳ") + ")";
      const cotTru = "Tổng điểm trừ (" + (hocKyHienTai || "chưa đặt học kỳ") + ")";

      const renluyenRows = students.map((s, idx) => {
        const tong = tongDocs[idx].exists ? tongDocs[idx].data() || {} : {};
        const diemHK1 = typeof tong[capHocKy.hk1] === "number" ? tong[capHocKy.hk1] : 0;
        const diemHK2 = capHocKy.hk2 && typeof tong[capHocKy.hk2] === "number" ? tong[capHocKy.hk2] : 0;

        let tongCong = 0;
        let tongTru = 0;
        if (renluyenSnaps[idx]) {
          renluyenSnaps[idx].forEach((doc) => {
            const d = doc.data();
            if (d.huy) return;
            if (d.diem > 0) tongCong += d.diem;
            else if (d.diem < 0) tongTru += d.diem;
          });
        }

        const row = {
          STT: idx + 1,
          "Họ và tên": s.fullName,
          "Điểm HK1": diemHK1,
          "Điểm HK2": diemHK2,
          "Điểm cả năm": diemHK1 + diemHK2,
        };
        row[cotCong] = tongCong;
        row[cotTru] = tongTru;
        return row;
      });

      const hocTapRows = [];
      studentDocs.forEach((doc, idx) => {
        const fullName = students[idx].fullName;
        if (!doc.exists) return;
        const d = doc.data();
        const scores = d.scores || [];
        const comments = d.comments || [];
        scores.forEach((sc) => {
          hocTapRows.push({ "Họ tên": fullName, Loại: "Điểm số", "Nội dung": sc.label, Ngày: sc.date || "", Điểm: sc.value });
        });
        comments.forEach((c) => {
          hocTapRows.push({ "Họ tên": fullName, Loại: "Nhận xét", "Nội dung": c.text, Ngày: c.date || "", Điểm: "" });
        });
      });

      const wb = XLSX.utils.book_new();
      const renluyenSheet = XLSX.utils.json_to_sheet(renluyenRows);
      const hocTapSheet = XLSX.utils.json_to_sheet(
        hocTapRows.length ? hocTapRows : [{ "Họ tên": "", Loại: "", "Nội dung": "", Ngày: "", Điểm: "" }]
      );
      XLSX.utils.book_append_sheet(wb, renluyenSheet, "Điểm rèn luyện");
      XLSX.utils.book_append_sheet(wb, hocTapSheet, "Điểm học tập");

      const today = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Diem_${className.replace(/\s+/g, "")}_${today}.xlsx`);
      statusEl.textContent = "Đã xuất file Excel thành công.";
    });
  });
}

// ==========================================================
// XOÁ HỌC SINH: xoá lẻ / nhiều / cả lớp
// ==========================================================
let deleteRosterCache = []; // [{uid, fullName, code}]

document.getElementById("delete-class").addEventListener("change", loadDeleteList);

function loadDeleteList() {
  const classId = document.getElementById("delete-class").value;
  const body = document.getElementById("delete-list-body");
  const emptyNote = document.getElementById("delete-list-empty");
  const selectAll = document.getElementById("delete-select-all");
  selectAll.checked = false;
  body.innerHTML = "";
  emptyNote.hidden = true;
  deleteRosterCache = [];

  db.collection("roster")
    .where("classId", "==", classId)
    .orderBy("order")
    .get()
    .then((snap) => {
      if (snap.empty) {
        emptyNote.hidden = false;
        return;
      }
      snap.forEach((doc) => {
        const d = doc.data();
        deleteRosterCache.push({ uid: doc.id, fullName: d.fullName, code: d.code });
        const tr = document.createElement("tr");
        const roleOptionsHtml =
          '<option value="">Không có</option>' +
          Object.keys(CLASS_ROLE_LABELS)
            .map((key) => `<option value="${key}">${escapeHtml(CLASS_ROLE_LABELS[key])}</option>`)
            .join("");
        tr.innerHTML = `
          <td><input type="checkbox" class="delete-row-check" data-uid="${doc.id}" /></td>
          <td>${escapeHtml(d.fullName || "")}</td>
          <td class="mono">${escapeHtml(d.code || "")}</td>
          <td>
            <select class="class-role-select" data-uid="${doc.id}">${roleOptionsHtml}</select>
            <span class="field-error" id="class-role-status-${doc.id}"></span>
          </td>
          <td style="white-space:nowrap;">
            ${doc.id.indexOf(PROFILE_SEP) === -1
              ? `<button class="mini-btn" data-action="reset" data-uid="${doc.id}">Reset mật khẩu</button>&nbsp;`
              : `<span style="color:var(--muted);font-size:0.8rem;">Dùng chung tài khoản lớp khác&nbsp;</span>`}
            ${classId === "10c-lqd" ? `<button class="mini-btn" data-action="restore-rl" data-uid="${doc.id}">Khôi phục RL</button>&nbsp;` : ""}
            <button class="mini-btn" data-action="delete-one" data-uid="${doc.id}" style="color:var(--muted);">Xoá</button>
          </td>
        `;
        tr.querySelector(".class-role-select").value = d.classRole || "";
        tr.querySelector(".class-role-select").addEventListener("change", (e) => saveClassRole(doc.id, e.target.value));
        const resetBtn = tr.querySelector('[data-action="reset"]');
        if (resetBtn) resetBtn.addEventListener("click", () => resetStudentPassword(doc.id));
        const restoreBtn = tr.querySelector('[data-action="restore-rl"]');
        if (restoreBtn) restoreBtn.addEventListener("click", () => restoreRenLuyenFromOldUid(doc.id));
        tr.querySelector('[data-action="delete-one"]').addEventListener("click", () => {
          const s = deleteRosterCache.find((x) => x.uid === doc.id);
          if (!confirm(`Xoá học sinh "${s.fullName}"?\n\nKhông thể hoàn tác.`)) return;
          const statusEl = document.getElementById("delete-status");
          statusEl.textContent = "Đang xoá...";
          deleteStudentsByUids([doc.id])
            .then(() => {
              statusEl.textContent = `Đã xoá ${s.fullName}.`;
              loadDeleteList();
              loadStudentPicker(document.getElementById("pick-class").value);
            })
            .catch((err) => (statusEl.textContent = "Lỗi khi xoá: " + err.message));
        });
        body.appendChild(tr);
      });
    })
    .catch((err) => {
      console.error(err);
      emptyNote.hidden = false;
      emptyNote.textContent = "Không tải được danh sách: " + err.message;
    });
}

// ---------- Gán/đổi chức vụ lớp (cho phép viết Nhật ký lớp học) ----------
function saveClassRole(uid, classRole) {
  const statusEl = document.getElementById("class-role-status-" + uid);
  if (statusEl) statusEl.textContent = "Đang lưu...";
  const update = classRole ? { classRole } : { classRole: firebase.firestore.FieldValue.delete() };
  db.collection("roster")
    .doc(uid)
    .set(update, { merge: true })
    .then(() => {
      if (statusEl) statusEl.textContent = "✓ Đã lưu.";
    })
    .catch((err) => {
      if (statusEl) statusEl.textContent = "Lỗi: " + err.message;
    });
}

document.getElementById("delete-select-all").addEventListener("change", (e) => {
  document.querySelectorAll(".delete-row-check").forEach((cb) => (cb.checked = e.target.checked));
});

// Xoá roster + students cho 1 danh sách uid, trả về Promise
function deleteStudentsByUids(uids) {
  const batchPromises = uids.map((uid) =>
    Promise.all([
      db.collection("roster").doc(uid).delete(),
      db.collection("students").doc(uid).delete(),
    ])
  );
  return Promise.all(batchPromises);
}

document.getElementById("btn-delete-selected").addEventListener("click", () => {
  const statusEl = document.getElementById("delete-status");
  const checked = Array.from(document.querySelectorAll(".delete-row-check:checked"));
  if (!checked.length) {
    statusEl.textContent = "Thầy chưa tick chọn học sinh nào.";
    return;
  }
  const uids = checked.map((cb) => cb.dataset.uid);
  const names = uids
    .map((uid) => (deleteRosterCache.find((s) => s.uid === uid) || {}).fullName)
    .filter(Boolean);

  if (!confirm(`Xoá ${uids.length} học sinh sau đây?\n\n${names.join("\n")}\n\nKhông thể hoàn tác.`)) {
    return;
  }

  statusEl.textContent = "Đang xoá...";
  deleteStudentsByUids(uids)
    .then(() => {
      statusEl.textContent = `Đã xoá ${uids.length} học sinh.`;
      loadDeleteList();
      loadStudentPicker(document.getElementById("pick-class").value);
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi khi xoá: " + err.message;
    });
});

document.getElementById("btn-delete-whole-class").addEventListener("click", () => {
  const classId = document.getElementById("delete-class").value;
  const className = (CLASS_LIST.find((c) => c.id === classId) || {}).name || classId;
  const statusEl = document.getElementById("delete-status");

  if (!deleteRosterCache.length) {
    statusEl.textContent = "Lớp này đang không có học sinh nào.";
    return;
  }

  const typed = prompt(
    `Thao tác này sẽ xoá TOÀN BỘ ${deleteRosterCache.length} học sinh trong lớp "${className}".\n` +
      `Không thể hoàn tác.\n\nĐể xác nhận, gõ chính xác tên lớp vào ô bên dưới:`
  );
  if (typed === null) return;
  if (typed.trim().toLowerCase() !== className.trim().toLowerCase()) {
    statusEl.textContent = "Tên lớp gõ không khớp, đã huỷ thao tác xoá.";
    return;
  }

  const uids = deleteRosterCache.map((s) => s.uid);
  statusEl.textContent = "Đang xoá cả lớp...";
  deleteStudentsByUids(uids)
    .then(() => {
      statusEl.textContent = `Đã xoá toàn bộ ${uids.length} học sinh trong lớp ${className}.`;
      loadDeleteList();
      loadStudentPicker(document.getElementById("pick-class").value);
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi khi xoá: " + err.message;
    });
});

// ==========================================================
// RESET MẬT KHẨU: tạo lại tài khoản với mật khẩu mặc định,
// giữ nguyên điểm số + nhận xét + điểm rèn luyện (lượt chấm, tổng điểm, quyền chấm) + ảnh đại diện (mã đăng nhập có thể đổi nhẹ)
// ==========================================================
function resetStudentPassword(oldUid) {
  const statusEl = document.getElementById("delete-status");
  const student = deleteRosterCache.find((s) => s.uid === oldUid);
  if (!student) return;

  if (
    !confirm(
      `Reset mật khẩu cho "${student.fullName}" về mặc định (123abc)?\n\n` +
        `Mã đăng nhập có thể đổi nhẹ (thêm số ở cuối), hệ thống sẽ báo mã mới sau khi xong.\n` +
        `Điểm số, nhận xét và điểm rèn luyện cũ sẽ được giữ nguyên.`
    )
  ) {
    return;
  }

  statusEl.textContent = `Đang reset mật khẩu cho ${student.fullName}...`;

  Promise.all([
    db.collection("roster").doc(oldUid).get(),
    db.collection("students").doc(oldUid).get(),
    db.collection("students").doc(oldUid).collection("renluyen").get(),
    db.collection("renluyenTong").doc(oldUid).get(),
    db.collection("studentAvatars").doc(oldUid).get(),
  ])
    .then(([rosterDoc, studentDoc, renluyenSnap, tongDoc, avatarDoc]) => {
      if (!rosterDoc.exists || !studentDoc.exists) {
        throw new Error("Không tìm thấy dữ liệu học sinh này.");
      }
      const rosterData = rosterDoc.data();
      const studentData = studentDoc.data();
      const baseCode = rosterData.code || student.fullName.toLowerCase();
      const classId = rosterData.classId;
      const fullName = rosterData.fullName;

      // Dữ liệu gắn với uid cũ phải chép sang uid mới, nếu không sẽ mất sau khi reset
      const carry = {
        renluyen: renluyenSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
        tong: tongDoc.exists ? tongDoc.data() : null,
        avatar: avatarDoc.exists ? avatarDoc.data() : null,
      };
      return tryCreateWithFreeCode(baseCode, classId, fullName, studentData, carry).then((res) =>
        // người được giao quyền chấm điểm rèn luyện (mọi lớp): đổi uid cũ -> uid mới trong config
        Promise.all(
          RENLUYEN_CLASS_IDS.map((cid) =>
            renLuyenConfigRef(cid)
              .get()
              .then((cfg) => {
                const ds = cfg.exists ? cfg.data().nguoiDuocCham || [] : [];
                if (ds.indexOf(oldUid) === -1) return;
                return renLuyenConfigRef(cid).update({
                  nguoiDuocCham: ds.filter((u) => u !== oldUid).concat([res.uid]),
                });
              })
          )
        )
          .then(() => moveProfilesToNewUid(oldUid, res.uid, res.code))
          .then(() => moveTuitionToNewUid(oldUid, res.uid))
          .then(() => res.code)
      );
    })
    .then((newCode) => {
      // Xoá bản ghi cũ (tài khoản đăng nhập cũ trong Firebase Auth sẽ mồ côi, không dùng được nữa nhưng không xoá hết được từ trình duyệt)
      return deleteStudentsByUids([oldUid]).then(() => newCode);
    })
    .then((newCode) => {
      statusEl.textContent = "";
      alert(
        `Đã reset xong cho ${student.fullName}!\n\n` +
          `Mã đăng nhập mới: ${newCode}\n` +
          `Mật khẩu: 123abc\n\n` +
          `Thầy báo lại mã đăng nhập mới này cho học sinh nhé.`
      );
      loadDeleteList();
      loadStudentPicker(document.getElementById("pick-class").value);
    })
    .catch((err) => {
      console.error(err);
      statusEl.textContent = "Lỗi khi reset: " + err.message;
    });
}

// Học phí / khoản thu 1 lần gắn theo uid đăng nhập (tuition/<uid>_<tháng hoặc feeId>, studentId = uid) —
// chép sang uid mới (giữ nguyên trạng thái đã đóng, số tiền, QR đang chờ) rồi xoá bản ghi cũ.
async function moveTuitionToNewUid(oldUid, newUid) {
  const snap = await db.collection("tuition").where("studentId", "==", oldUid).get();
  if (snap.empty) return;
  const batch = db.batch();
  snap.docs.forEach((d) => {
    batch.set(db.collection("tuition").doc(newUid + d.id.slice(oldUid.length)), Object.assign({}, d.data(), { studentId: newUid }));
    batch.delete(d.ref);
  });
  await batch.commit();
}

// Tài khoản học nhiều lớp: các hồ sơ lớp phụ (roster/<uid cũ>~<lớp>) phải chuyển sang uid mới,
// kèm điểm số, nhận xét, lượt chấm và tổng điểm rèn luyện của từng lớp đó. Xoá hồ sơ cũ sau khi chép xong.
async function moveProfilesToNewUid(oldUid, newUid, newCode) {
  const profiles = await db.collection("roster").where("authUid", "==", oldUid).get();
  for (const p of profiles.docs) {
    const data = p.data();
    const newPid = profileIdFor(newUid, data.classId);
    const [studentDoc, entries, tongDoc] = await Promise.all([
      db.collection("students").doc(p.id).get(),
      db.collection("students").doc(p.id).collection("renluyen").get(),
      db.collection("renluyenTong").doc(p.id).get(),
    ]);
    const writes = [
      db.collection("roster").doc(newPid).set(Object.assign({}, data, { authUid: newUid, code: newCode })),
      db.collection("students").doc(newPid).set(studentDoc.exists ? studentDoc.data() : { fullName: data.fullName, classId: data.classId, scores: [], comments: [] }),
      ...entries.docs.map((e) => db.collection("students").doc(newPid).collection("renluyen").doc(e.id).set(e.data())),
    ];
    if (tongDoc.exists) writes.push(db.collection("renluyenTong").doc(newPid).set(tongDoc.data()));
    await Promise.all(writes);
    await deleteStudentsByUids([p.id]);
  }
}

// Khôi phục điểm rèn luyện cho học sinh đã bị reset mật khẩu trước khi có tính năng tự chép dữ liệu.
// Chép các lượt chấm (students/<uid cũ>/renluyen) + tổng điểm (renluyenTong/<uid cũ>) sang uid hiện tại.
// uid cũ xem ở Firebase Console > Authentication (tài khoản cũ có cùng mã đăng nhập).
async function restoreRenLuyenFromOldUid(newUid) {
  const statusEl = document.getElementById("delete-status");
  const student = deleteRosterCache.find((s) => s.uid === newUid);
  if (!student) return;
  const oldUid = (prompt(`Khôi phục điểm rèn luyện cho "${student.fullName}".

Dán UID CŨ của em (Firebase Console > Authentication):`) || "").trim();
  if (!oldUid) return;
  if (oldUid === newUid) {
    alert("UID cũ trùng với UID hiện tại của em.");
    return;
  }
  try {
    statusEl.textContent = "Đang kiểm tra dữ liệu cũ...";
    const [oldEntries, oldTong, newEntries, oldRoster] = await Promise.all([
      db.collection("students").doc(oldUid).collection("renluyen").get(),
      db.collection("renluyenTong").doc(oldUid).get(),
      db.collection("students").doc(newUid).collection("renluyen").limit(1).get(),
      db.collection("roster").doc(oldUid).get(),
    ]);
    if (oldRoster.exists) {
      throw new Error("UID này vẫn đang là một học sinh trong danh sách (" + (oldRoster.data().fullName || "?") + "), không phải tài khoản cũ.");
    }
    if (oldEntries.empty && !oldTong.exists) throw new Error("Không tìm thấy điểm rèn luyện nào ở UID cũ này.");
    if (!newEntries.empty) {
      throw new Error("Tài khoản hiện tại của em đã có lượt chấm rèn luyện, không chép đè để tránh cộng trùng.");
    }
    if (
      !confirm(
        `Tìm thấy ${oldEntries.size} lượt chấm rèn luyện${oldTong.exists ? " và tổng điểm " + JSON.stringify(oldTong.data()) : ""}.

Chép sang "${student.fullName}"?`
      )
    ) {
      statusEl.textContent = "";
      return;
    }
    const batch = db.batch();
    oldEntries.forEach((d) => batch.set(db.collection("students").doc(newUid).collection("renluyen").doc(d.id), d.data()));
    if (oldTong.exists) batch.set(db.collection("renluyenTong").doc(newUid), oldTong.data());
    await batch.commit();
    statusEl.textContent = `Đã khôi phục ${oldEntries.size} lượt chấm cho ${student.fullName}.`;
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Lỗi khi khôi phục: " + err.message;
  }
}

// Thử tạo tài khoản mới với mã dựa trên baseCode, tự thêm số nếu bị trùng (email đã tồn tại)
// carry: dữ liệu gắn với uid cũ cần chép sang uid mới ({renluyen:[{id,data}], tong, avatar}). Trả về {code, uid}.
function tryCreateWithFreeCode(baseCode, classId, fullName, oldStudentData, carry, attempt) {
  carry = carry || {};
  attempt = attempt || 1;
  const candidateCode = attempt === 1 ? baseCode : baseCode + "-" + attempt;
  const email = candidateCode + "@" + LOGIN_EMAIL_DOMAIN;

  return secondaryAuth
    .createUserWithEmailAndPassword(email, "123abc")
    .then((cred) => {
      const uid = cred.user.uid;
      const order = Date.now();
      return Promise.all([
        db.collection("roster").doc(uid).set({ fullName, classId, code: candidateCode, order }),
        db
          .collection("students")
          .doc(uid)
          .set({
            fullName,
            classId,
            scores: oldStudentData.scores || [],
            comments: oldStudentData.comments || [],
          }),
        ...(carry.renluyen || []).map((e) =>
          db.collection("students").doc(uid).collection("renluyen").doc(e.id).set(e.data)
        ),
        carry.tong ? db.collection("renluyenTong").doc(uid).set(carry.tong) : null,
        carry.avatar ? db.collection("studentAvatars").doc(uid).set(carry.avatar) : null,
      ])
        .then(() => secondaryAuth.signOut())
        .then(() => ({ code: candidateCode, uid }));
    })
    .catch((err) => {
      try {
        secondaryAuth.signOut();
      } catch (e) {}
      if (err.code === "auth/email-already-in-use" && attempt < 20) {
        return tryCreateWithFreeCode(baseCode, classId, fullName, oldStudentData, carry, attempt + 1);
      }
      throw err;
    });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ==========================================================
// QUẢN LÝ NỘI DUNG: Bài giảng / Tài liệu / Khóa học / Azota
// ==========================================================
const CONTENT_CATEGORY_LABELS = {
  baigiang: "Bài giảng",
  tailieu: "Tài liệu",
  khoahoc: "Khóa học online",
  azota: "Bài tập Azota",
};

let currentContentCategory = "baigiang";
let currentEditingContentId = null;

function initContentManager() {
  document.querySelectorAll("#content-tabs .filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#content-tabs .filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentContentCategory = btn.dataset.cat;
      resetContentForm();
      loadContentList();
    });
  });
  resetContentForm();
  loadContentList();
}

function resetContentForm() {
  currentEditingContentId = null;
  document.getElementById("content-form-title").textContent = "Thêm mới — " + CONTENT_CATEGORY_LABELS[currentContentCategory];
  document.getElementById("content-title").value = "";
  document.getElementById("content-desc").value = "";
  document.getElementById("content-price").value = "";
  document.getElementById("content-amount").value = "";
  document.getElementById("content-tag").value = "";
  document.getElementById("content-link-url").value = "";
  document.getElementById("content-link-label").value = "";
  document.getElementById("content-extra-links").value = "";
  document.getElementById("content-zalo-link").value = "";
  document.getElementById("content-zalo-row").hidden = currentContentCategory !== "khoahoc";
  document.getElementById("content-error").textContent = "";
  document.getElementById("btn-content-save").textContent = "Thêm mới";
  document.getElementById("btn-content-cancel-edit").hidden = true;
}

document.getElementById("btn-content-cancel-edit").addEventListener("click", resetContentForm);

function loadContentList() {
  const body = document.getElementById("content-list-body");
  const emptyNote = document.getElementById("content-list-empty");
  body.innerHTML = "";
  emptyNote.hidden = true;

  db.collection("products")
    .where("category", "==", currentContentCategory)
    .orderBy("order", "desc")
    .get()
    .then((snap) => {
      if (snap.empty) {
        emptyNote.hidden = false;
        return;
      }
      snap.forEach((doc) => {
        const d = doc.data();
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>${escapeHtml(d.title || "")}</td>
          <td>${escapeHtml(d.price || "")}</td>
          <td>${escapeHtml(d.tag || "")}</td>
          <td style="white-space:nowrap;">
            <button class="mini-btn" data-action="edit">Sửa</button>
            &nbsp;
            <button class="mini-btn" data-action="delete" style="color:var(--muted);">Xoá</button>
          </td>
        `;
        tr.querySelector('[data-action="edit"]').addEventListener("click", () => editContentItem(doc.id, d));
        tr.querySelector('[data-action="delete"]').addEventListener("click", () => deleteContentItem(doc.id, d.title));
        body.appendChild(tr);
      });
    })
    .catch((err) => {
      console.error(err);
      emptyNote.hidden = false;
      emptyNote.textContent = "Không tải được danh sách: " + err.message;
    });
}

function editContentItem(id, data) {
  currentEditingContentId = id;
  document.getElementById("content-form-title").textContent = "Đang sửa: " + data.title;
  document.getElementById("content-title").value = data.title || "";
  document.getElementById("content-desc").value = data.description || "";
  document.getElementById("content-price").value = data.price || "";
  document.getElementById("content-amount").value =
    data.amountVnd === undefined || data.amountVnd === null ? "" : data.amountVnd;
  document.getElementById("content-tag").value = data.tag || "";
  document.getElementById("content-link-url").value = "";
  document.getElementById("content-link-label").value = "";
  document.getElementById("content-extra-links").value = "";
  document.getElementById("content-zalo-link").value = "";
  document.getElementById("content-zalo-row").hidden = currentContentCategory !== "khoahoc";
  document.getElementById("content-error").textContent = "";
  document.getElementById("btn-content-save").textContent = "Cập nhật";
  document.getElementById("btn-content-cancel-edit").hidden = false;
  window.scrollTo({ top: document.getElementById("content-title").getBoundingClientRect().top + window.scrollY - 100, behavior: "smooth" });

  // Link nội dung nằm ở subcollection riêng (products/{id}/private/content) — tải thêm để hiện lên form sửa
  db.collection("products")
    .doc(id)
    .collection("private")
    .doc("content")
    .get()
    .then((snap) => {
      if (snap.exists && currentEditingContentId === id) {
        document.getElementById("content-link-url").value = snap.data().linkUrl || "";
        document.getElementById("content-link-label").value = snap.data().linkLabel || "";
        document.getElementById("content-extra-links").value = (snap.data().extraLinks || [])
          .map((l) => l.label + " | " + l.url)
          .join("\n");
        document.getElementById("content-zalo-link").value = snap.data().zaloGroupLink || "";
      }
    })
    .catch((err) => console.error(err));
}

function deleteContentItem(id, title) {
  if (!confirm(`Xoá "${title}"? Không thể hoàn tác.`)) return;
  db.collection("products")
    .doc(id)
    .collection("private")
    .doc("content")
    .delete()
    .catch(() => {})
    .then(() => db.collection("products").doc(id).delete())
    .then(() => loadContentList())
    .catch((err) => alert("Lỗi khi xoá: " + err.message));
}

document.getElementById("btn-content-save").addEventListener("click", () => {
  const title = document.getElementById("content-title").value.trim();
  const description = document.getElementById("content-desc").value.trim();
  const price = document.getElementById("content-price").value.trim();
  const amountRaw = document.getElementById("content-amount").value.trim();
  const tag = document.getElementById("content-tag").value.trim();
  const linkUrl = document.getElementById("content-link-url").value.trim();
  const linkLabel = document.getElementById("content-link-label").value.trim();
  const zaloGroupLink = document.getElementById("content-zalo-link").value.trim();
  const errorEl = document.getElementById("content-error");
  errorEl.textContent = "";

  if (!title) {
    errorEl.textContent = "Thầy nhập tiêu đề đã nhé.";
    return;
  }
  if (amountRaw !== "" && (isNaN(Number(amountRaw)) || Number(amountRaw) < 0)) {
    errorEl.textContent = "Số tiền phải là số không âm, hoặc để trống nếu giá Liên hệ.";
    return;
  }

  // Link thêm: mỗi dòng "Tên nút | https://..." — thẻ sẽ hiện mỗi link một nút
  const extraLines = document.getElementById("content-extra-links").value.split("\n").map((s) => s.trim()).filter(Boolean);
  const extraLinks = [];
  for (const line of extraLines) {
    const cut = line.indexOf("|");
    const label = line.slice(0, cut).trim();
    const url = line.slice(cut + 1).trim();
    if (cut < 0 || !label || !/^https?:\/\//i.test(url)) {
      errorEl.textContent = 'Mỗi dòng link thêm viết dạng "Tên nút | https://..."';
      return;
    }
    extraLinks.push({ label, url });
  }
  if (extraLinks.length && !linkUrl) {
    errorEl.textContent = "Thầy điền Link nội dung (nút đầu tiên) trước khi thêm link khác.";
    return;
  }

  const data = {
    category: currentContentCategory,
    title,
    description,
    price,
    tag,
    amountVnd: amountRaw === "" ? null : Number(amountRaw),
    // Chỉ tên nút nằm ở doc công khai, link thật vẫn nằm trong private/content
    linkNames: extraLinks.length ? [linkLabel || "Xem nội dung", ...extraLinks.map((l) => l.label)] : [],
  };

  // Link nội dung thật lưu riêng ở subcollection private — chỉ ai đã mua mới đọc được (xem firestore-rules.txt)
  function savePrivateContent(productId) {
    return db
      .collection("products")
      .doc(productId)
      .collection("private")
      .doc("content")
      .set({ linkUrl, linkLabel, zaloGroupLink, extraLinks });
  }

  errorEl.textContent = "Đang lưu...";

  if (currentEditingContentId) {
    const productId = currentEditingContentId;
    db.collection("products")
      .doc(productId)
      .update(data)
      .then(() => savePrivateContent(productId))
      .then(() => {
        errorEl.textContent = "";
        resetContentForm();
        loadContentList();
      })
      .catch((err) => (errorEl.textContent = "Lỗi: " + err.message));
  } else {
    data.order = Date.now();
    db.collection("products")
      .add(data)
      .then((docRef) => savePrivateContent(docRef.id))
      .then(() => {
        errorEl.textContent = "";
        resetContentForm();
        loadContentList();
      })
      .catch((err) => (errorEl.textContent = "Lỗi: " + err.message));
  }
});

// ==========================================================
// QUẢN LÝ THÀNH VIÊN
// ==========================================================
function loadMembersList() {
  const body = document.getElementById("members-list-body");
  const emptyNote = document.getElementById("members-list-empty");
  body.innerHTML = "";
  emptyNote.hidden = true;
  document.getElementById("member-detail-panel").hidden = true;

  db.collection("members")
    .orderBy("lastLoginAt", "desc")
    .get()
    .then((snap) => {
      const rows = snap.docs.filter((doc) => doc.id !== ADMIN_UID);
      if (!rows.length) {
        emptyNote.hidden = false;
        return;
      }
      rows.forEach((doc) => {
        const d = doc.data();
        const typeLabel = d.accountType === "student" ? "Học sinh" : "Khách hàng";
        const lastLogin = d.lastLoginAt && d.lastLoginAt.toDate ? formatDateTimeVN(d.lastLoginAt.toDate()) : "—";
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>${escapeHtml(d.email || "")}</td>
          <td>${escapeHtml(typeLabel)}</td>
          <td>${escapeHtml(String(d.loginCount || 0))}</td>
          <td>${escapeHtml(lastLogin)}</td>
          <td><button class="mini-btn" data-action="detail">Xem đã mua</button></td>
        `;
        tr.querySelector('[data-action="detail"]').addEventListener("click", () => showMemberDetail(doc.id, d));
        body.appendChild(tr);
      });
    })
    .catch((err) => {
      console.error(err);
      emptyNote.hidden = false;
      emptyNote.textContent = "Không tải được danh sách: " + err.message;
    });
}

function formatDateTimeVN(date) {
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function showMemberDetail(uid, memberData) {
  const panel = document.getElementById("member-detail-panel");
  const body = document.getElementById("member-purchases-body");
  const emptyNote = document.getElementById("member-purchases-empty");
  document.getElementById("member-detail-title").textContent = "Đã mua/dùng — " + (memberData.email || uid);
  body.innerHTML = "";
  emptyNote.hidden = true;
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });

  db.collection("members")
    .doc(uid)
    .collection("purchases")
    .get()
    .then((snap) => {
      if (snap.empty) {
        emptyNote.hidden = false;
        return;
      }
      snap.forEach((doc) => {
        const d = doc.data();
        const when = d.purchasedAt && d.purchasedAt.toDate ? formatDateTimeVN(d.purchasedAt.toDate()) : "—";
        const amountLabel =
          d.method === "free" || d.method === "admin" ? "Miễn phí" : Number(d.amountVnd || 0).toLocaleString("vi-VN") + "đ";
        const methodLabel =
          d.method === "free" ? "Dùng miễn phí" : d.method === "admin" ? "Giáo viên (miễn phí)" : "Chuyển khoản (payOS)";
        const categoryLabel = CONTENT_CATEGORY_LABELS[d.category] || d.category || "";
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>${escapeHtml(d.title || doc.id)}</td>
          <td>${escapeHtml(categoryLabel)}</td>
          <td>${escapeHtml(amountLabel)}</td>
          <td>${escapeHtml(methodLabel)}</td>
          <td>${escapeHtml(when)}</td>
        `;
        body.appendChild(tr);
      });
    })
    .catch((err) => {
      console.error(err);
      emptyNote.hidden = false;
      emptyNote.textContent = "Không tải được: " + err.message;
    });
}

document.getElementById("btn-member-detail-close").addEventListener("click", () => {
  document.getElementById("member-detail-panel").hidden = true;
});

// ==========================================================
// HỌC PHÍ TỰ ĐỘNG — 3 lớp Thầy Thọ vs 2k9/2k10/2k11
// ==========================================================
const TUITION_CLASS_IDS = ["tho-2k9", "tho-2k10", "tho-2k11"];
let currentTuitionClassId = TUITION_CLASS_IDS[0];
let tuitionManualTarget = null;

function tuitionMonthLabelAdmin(month) {
  const parts = (month || "").split("-");
  if (parts.length !== 2) return month || "";
  return Number(parts[1]) + "/" + parts[0];
}

function currentMonthKeyAdmin() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

function initTuitionPanel() {
  const tabsEl = document.getElementById("tuition-tabs");
  tabsEl.innerHTML = "";
  CLASS_LIST.filter((c) => TUITION_CLASS_IDS.indexOf(c.id) !== -1).forEach((c, idx) => {
    const btn = document.createElement("button");
    btn.className = "filter-btn" + (idx === 0 ? " active" : "");
    btn.textContent = c.name;
    btn.addEventListener("click", () => {
      tabsEl.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentTuitionClassId = c.id;
      loadTuitionTable(c.id);
    });
    tabsEl.appendChild(btn);
  });
  currentTuitionClassId = TUITION_CLASS_IDS[0];
  loadTuitionTable(currentTuitionClassId);
  document.getElementById("tuition-bulk-month").value = currentMonthKeyAdmin();
  const bulkClassEl = document.getElementById("tuition-bulk-class");
  CLASS_LIST.filter((c) => TUITION_CLASS_IDS.indexOf(c.id) !== -1).forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.name;
    bulkClassEl.appendChild(opt);
  });
  initOnceFeePanel();
}

// Đổi số tiền cho mọi khoản chưa đóng của 1 tháng (3 lớp). Học sinh có fixedTuitionAmount = 0
// được ghi miễn (đã đóng). QR cũ bị cho hết hạn để lần bấm "Đóng học phí" sau tạo QR đúng số tiền mới —
// giữ nguyên currentOrderCode để nếu phụ huynh đang quét dở QR cũ thì webhook vẫn khớp được.
document.getElementById("btn-tuition-bulk").addEventListener("click", () => {
  const statusEl = document.getElementById("tuition-bulk-status");
  const month = document.getElementById("tuition-bulk-month").value;
  const rawAmount = document.getElementById("tuition-bulk-amount").value.trim();
  const note = document.getElementById("tuition-bulk-note").value.trim();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    statusEl.textContent = "Chọn tháng.";
    return;
  }
  if (rawAmount === "" || isNaN(Number(rawAmount)) || Number(rawAmount) < 0) {
    statusEl.textContent = "Số tiền phải là số không âm.";
    return;
  }
  const amount = Number(rawAmount);
  const bulkClassId = document.getElementById("tuition-bulk-class").value;
  const targetClassIds = bulkClassId ? [bulkClassId] : TUITION_CLASS_IDS;
  const targetLabel = bulkClassId ? "lớp đã chọn" : "3 lớp";
  if (
    !confirm(
      `Đặt học phí tháng ${tuitionMonthLabelAdmin(month)} = ${amount.toLocaleString("vi-VN")}đ cho mọi khoản chưa đóng của ${targetLabel}?`
    )
  )
    return;
  statusEl.textContent = "Đang cập nhật...";

  Promise.all([
    db.collection("tuition").where("month", "==", month).get(),
    db.collection("roster").where("classId", "in", TUITION_CLASS_IDS).get(),
  ])
    .then(([tuitionSnap, rosterSnap]) => {
      const names = {};
      rosterSnap.forEach((d) => (names[d.id] = d.data().fullName));
      const docs = tuitionSnap.docs.filter((d) => targetClassIds.indexOf(d.data().classId) !== -1);
      return Promise.all(
        docs.map((d) =>
          db.collection("students").doc(d.data().studentId).get().then((s) => ({ doc: d, student: s.exists ? s.data() : {} }))
        )
      ).then((rows) => ({ rows, names }));
    })
    .then(({ rows, names }) => {
      const batch = db.batch();
      let changed = 0;
      let skippedPaid = 0;
      const freeNames = [];
      rows.forEach(({ doc, student }) => {
        const d = doc.data();
        const isFree = student.fixedTuitionAmount === 0;
        if (d.status === "đã đóng") {
          if (!(isFree && d.paidMethod === "free")) skippedPaid++;
          return;
        }
        if (isFree) {
          batch.update(doc.ref, {
            amount: 0,
            status: "đã đóng",
            paidAt: firebase.firestore.FieldValue.serverTimestamp(),
            paidMethod: "free",
            paidNote: "Miễn học phí",
            qrExpiredAt: null,
          });
          freeNames.push(names[d.studentId] || d.studentId);
        } else {
          batch.update(doc.ref, { amount, note: note || null, qrExpiredAt: null });
        }
        changed++;
      });
      return batch.commit().then(() => ({ changed, skippedPaid, freeNames }));
    })
    .then(({ changed, skippedPaid, freeNames }) => {
      statusEl.textContent =
        `✓ Đã cập nhật ${changed} khoản.` +
        (freeNames.length ? ` Miễn học phí: ${freeNames.join(", ")}.` : "") +
        (skippedPaid ? ` ${skippedPaid} khoản đã đóng trước đó — không đổi (kiểm tra nếu cần hoàn tiền chênh lệch).` : "");
      loadTuitionTable(currentTuitionClassId);
    })
    .catch((err) => {
      console.error(err);
      statusEl.textContent = "Lỗi: " + err.message;
    });
});

// Dùng trước ngày 27 (khi học phí tháng chưa được tạo): đặt "học phí riêng" 1 lần cho từng học sinh
// của lớp đã chọn. Học sinh được miễn (fixedTuitionAmount = 0) bị bỏ qua để vẫn giữ miễn.
document.getElementById("btn-tuition-preset").addEventListener("click", () => {
  const statusEl = document.getElementById("tuition-bulk-status");
  const classId = document.getElementById("tuition-bulk-class").value;
  const rawAmount = document.getElementById("tuition-bulk-amount").value.trim();
  const note = document.getElementById("tuition-bulk-note").value.trim();
  if (!classId) {
    statusEl.textContent = "Chọn 1 lớp cụ thể.";
    return;
  }
  if (rawAmount === "" || isNaN(Number(rawAmount)) || Number(rawAmount) <= 0) {
    statusEl.textContent = "Số tiền phải lớn hơn 0.";
    return;
  }
  const amount = Number(rawAmount);
  if (
    !confirm(
      `Đặt học phí riêng ${amount.toLocaleString("vi-VN")}đ (chỉ lần tính tiếp theo) cho mọi học sinh của lớp đã chọn? Ghi đè học phí riêng đã đặt trước đó.`
    )
  )
    return;
  statusEl.textContent = "Đang cập nhật...";

  db.collection("roster")
    .where("classId", "==", classId)
    .get()
    .then((rosterSnap) =>
      Promise.all(
        rosterSnap.docs.map((r) =>
          db.collection("students").doc(r.id).get().then((s) => ({ uid: r.id, name: r.data().fullName, student: s.exists ? s.data() : {} }))
        )
      )
    )
    .then((rows) => {
      const batch = db.batch();
      const done = [];
      const skipped = [];
      rows.forEach(({ uid, name, student }) => {
        if (student.fixedTuitionAmount === 0) {
          skipped.push(name || uid);
          return;
        }
        batch.set(
          db.collection("students").doc(uid),
          {
            nextMonthTuitionOverride: amount,
            nextMonthTuitionNote: note || firebase.firestore.FieldValue.delete(),
          },
          { merge: true }
        );
        done.push(name || uid);
      });
      return batch.commit().then(() => ({ done, skipped }));
    })
    .then(({ done, skipped }) => {
      statusEl.textContent =
        `✓ Đã đặt trước cho ${done.length} học sinh.` + (skipped.length ? ` Bỏ qua (được miễn): ${skipped.join(", ")}.` : "");
    })
    .catch((err) => {
      console.error(err);
      statusEl.textContent = "Lỗi: " + err.message;
    });
});

function loadTuitionTable(classId) {
  const summaryEl = document.getElementById("tuition-summary");
  const headRow = document.getElementById("tuition-table-head");
  const body = document.getElementById("tuition-table-body");
  const emptyNote = document.getElementById("tuition-table-empty");
  summaryEl.textContent = "Đang tải...";
  body.innerHTML = "";
  emptyNote.hidden = true;

  Promise.all([
    db.collection("roster").where("classId", "==", classId).orderBy("order").get(),
    db.collection("tuition").where("classId", "==", classId).get(),
  ])
    .then(([rosterSnap, tuitionSnap]) => {
      const students = rosterSnap.docs.map((d) => ({ uid: d.id, fullName: d.data().fullName }));
      const byStudentMonth = {}; // uid -> month -> {id, ...data}
      const months = new Set();
      tuitionSnap.forEach((doc) => {
        const d = doc.data();
        months.add(d.month);
        byStudentMonth[d.studentId] = byStudentMonth[d.studentId] || {};
        byStudentMonth[d.studentId][d.month] = Object.assign({ id: doc.id }, d);
      });
      const sortedMonths = Array.from(months).sort();

      if (!students.length || !sortedMonths.length) {
        emptyNote.hidden = false;
        summaryEl.textContent = "";
        headRow.innerHTML = "<th>Học sinh</th>";
        return;
      }
      emptyNote.hidden = true;

      headRow.innerHTML = "<th>Học sinh</th>" + sortedMonths.map((m) => `<th>${escapeHtml(tuitionMonthLabelAdmin(m))}</th>`).join("");

      const nowMonth = currentMonthKeyAdmin();
      let paidCount = 0;
      let unpaidCount = 0;
      let totalCollected = 0;
      students.forEach((s) => {
        const rec = (byStudentMonth[s.uid] || {})[nowMonth];
        if (rec) {
          if (rec.status === "đã đóng") {
            paidCount++;
            totalCollected += Number(rec.amount || 0);
          } else {
            unpaidCount++;
          }
        }
      });
      summaryEl.innerHTML =
        `Tháng ${escapeHtml(tuitionMonthLabelAdmin(nowMonth))}: <strong>${paidCount}</strong> đã đóng / ` +
        `<strong>${unpaidCount}</strong> chưa đóng — Tổng đã thu: <strong>${escapeHtml(Number(totalCollected).toLocaleString("vi-VN"))}đ</strong>`;

      body.innerHTML = "";
      students.forEach((s) => {
        const tr = document.createElement("tr");
        let rowHtml = `<td>${escapeHtml(s.fullName)}</td>`;
        sortedMonths.forEach((m) => {
          const rec = (byStudentMonth[s.uid] || {})[m];
          if (!rec) {
            rowHtml += `<td style="text-align:center;color:var(--muted);">—</td>`;
          } else if (rec.status === "đã đóng") {
            const warn = rec.possibleDuplicate
              ? ' <span title="Có thể nhận trùng tiền cho tháng này, kiểm tra lại!">⚠️</span>'
              : "";
            const mark = rec.paidMethod === "free" ? "miễn" : "✓";
            rowHtml += `<td style="text-align:center;color:var(--chalk);">${mark}${warn}</td>`;
          } else {
            rowHtml += `<td style="text-align:center;"><button class="mini-btn" data-uid="${s.uid}" data-month="${m}">chưa đóng</button></td>`;
          }
        });
        tr.innerHTML = rowHtml;
        body.appendChild(tr);
      });

      body.querySelectorAll("button[data-uid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const uid = btn.dataset.uid;
          const month = btn.dataset.month;
          const rec = (byStudentMonth[uid] || {})[month];
          const student = students.find((s) => s.uid === uid);
          if (rec) openTuitionManualModal(rec.id, student ? student.fullName : uid, month);
        });
      });
    })
    .catch((err) => {
      console.error(err);
      summaryEl.textContent = "Không tải được: " + err.message;
    });
}

function openTuitionManualModal(tuitionDocId, studentName, month, onceRec) {
  tuitionManualTarget = tuitionDocId;
  document.getElementById("tuition-manual-title").textContent =
    studentName + " — " + (onceRec ? onceRec.title : "tháng " + tuitionMonthLabelAdmin(month));
  document.getElementById("tuition-manual-amount-wrap").hidden = !onceRec;
  document.getElementById("tuition-manual-amount").value = onceRec ? onceRec.amount : "";
  document.getElementById("tuition-manual-note").value = "";
  document.getElementById("tuition-manual-error").textContent = "";
  document.getElementById("tuition-manual-modal").classList.add("open");
}

document.getElementById("tuition-manual-modal-close").addEventListener("click", () => {
  document.getElementById("tuition-manual-modal").classList.remove("open");
});

document.getElementById("btn-tuition-manual-confirm").addEventListener("click", () => {
  if (!tuitionManualTarget) return;
  const note = document.getElementById("tuition-manual-note").value.trim();
  const errorEl = document.getElementById("tuition-manual-error");
  errorEl.textContent = "Đang lưu...";
  db.collection("tuition")
    .doc(tuitionManualTarget)
    .update({
      status: "đã đóng",
      paidAt: firebase.firestore.FieldValue.serverTimestamp(),
      paidMethod: "manual",
      paidNote: note,
    })
    .then(() => {
      document.getElementById("tuition-manual-modal").classList.remove("open");
      tuitionManualTarget = null;
      loadTuitionTable(currentTuitionClassId);
      loadOnceFeeTable();
    })
    .catch((err) => {
      errorEl.textContent = "Lỗi: " + err.message;
    });
});

// Đổi số tiền 1 khoản thu một lần chưa đóng. QR cũ cho hết hạn để lần bấm đóng sau tạo QR đúng số tiền mới;
// số tiền 0 = miễn (ghi luôn đã đóng).
document.getElementById("btn-tuition-manual-amount").addEventListener("click", () => {
  if (!tuitionManualTarget) return;
  const errorEl = document.getElementById("tuition-manual-error");
  const raw = document.getElementById("tuition-manual-amount").value.trim();
  if (raw === "" || isNaN(Number(raw)) || Number(raw) < 0) {
    errorEl.textContent = "Số tiền phải là số không âm.";
    return;
  }
  const amount = Number(raw);
  const update =
    amount === 0
      ? {
          amount: 0,
          status: "đã đóng",
          paidAt: firebase.firestore.FieldValue.serverTimestamp(),
          paidMethod: "free",
          paidNote: "Miễn",
          qrExpiredAt: null,
        }
      : { amount, qrExpiredAt: null };
  errorEl.textContent = "Đang lưu...";
  db.collection("tuition")
    .doc(tuitionManualTarget)
    .update(update)
    .then(() => {
      document.getElementById("tuition-manual-modal").classList.remove("open");
      tuitionManualTarget = null;
      loadOnceFeeTable();
    })
    .catch((err) => {
      errorEl.textContent = "Lỗi: " + err.message;
    });
});

// ==========================================================
// KHOẢN THU MỘT LẦN — chỉ lớp 10C5 LQĐ. Dùng chung collection tuition (QR payOS + webhook như học phí tháng):
// id tuition/<uid đăng nhập>_<feeId>, kind = "once", title = tên khoản thu. Học sinh học nhiều lớp
// chỉ thấy nhắc khi đang xem lớp 10C5 (xem tuition.js).
// ==========================================================
const ONCE_FEE_CLASS_ID = "10c-lqd";
let onceFeeStudents = []; // [{uid (tài khoản đăng nhập), fullName}]

function initOnceFeePanel() {
  db.collection("roster")
    .where("classId", "==", ONCE_FEE_CLASS_ID)
    .orderBy("order")
    .get()
    .then((snap) => {
      onceFeeStudents = snap.docs.map((d) => ({ uid: authUidOfProfile(d.id), fullName: d.data().fullName || d.id }));
      const body = document.getElementById("once-student-body");
      body.innerHTML = "";
      onceFeeStudents.forEach((s) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${escapeHtml(s.fullName)}</td><td><input type="number" min="0" step="1000" data-uid="${escapeHtml(s.uid)}" style="width:130px;" placeholder="theo số chung" /></td>`;
        body.appendChild(tr);
      });
      loadOnceFeeTable();
    })
    .catch((err) => {
      console.error(err);
      document.getElementById("once-summary").textContent = "Không tải được danh sách lớp: " + err.message;
    });
}

// Bản ghi tuition của 1 học sinh cho 1 khoản thu một lần (số tiền 0 = miễn, ghi luôn đã đóng).
function onceFeeData(uid, fee) {
  const isFree = fee.amount === 0;
  return {
    classId: ONCE_FEE_CLASS_ID,
    studentId: uid,
    month: fee.month,
    kind: "once",
    feeId: fee.feeId,
    title: fee.title,
    amount: fee.amount,
    status: isFree ? "đã đóng" : "chưa đóng",
    note: fee.note || null,
    currentOrderCode: null,
    currentQrCode: null,
    currentCheckoutUrl: null,
    qrExpiredAt: null,
    paidAt: isFree ? firebase.firestore.FieldValue.serverTimestamp() : null,
    paidMethod: isFree ? "free" : null,
    paidOrderCode: null,
    paidNote: isFree ? "Miễn" : null,
    possibleDuplicate: false,
    duplicatePayments: [],
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
  };
}

document.getElementById("btn-once-create").addEventListener("click", () => {
  const statusEl = document.getElementById("once-create-status");
  const title = document.getElementById("once-title").value.trim();
  const rawAmount = document.getElementById("once-amount").value.trim();
  const note = document.getElementById("once-note").value.trim();
  if (!title) {
    statusEl.textContent = "Nhập tên khoản thu.";
    return;
  }
  if (rawAmount === "" || isNaN(Number(rawAmount)) || Number(rawAmount) < 0) {
    statusEl.textContent = "Số tiền chung phải là số không âm.";
    return;
  }
  if (!onceFeeStudents.length) {
    statusEl.textContent = "Lớp 10C5 chưa có học sinh.";
    return;
  }
  const defaultAmount = Number(rawAmount);
  const amounts = {};
  let invalid = false;
  document.querySelectorAll("#once-student-body input[data-uid]").forEach((inp) => {
    const raw = inp.value.trim();
    if (raw === "") return;
    if (isNaN(Number(raw)) || Number(raw) < 0) invalid = true;
    else amounts[inp.dataset.uid] = Number(raw);
  });
  if (invalid) {
    statusEl.textContent = "Số tiền riêng phải là số không âm.";
    return;
  }
  if (!confirm(`Tạo khoản thu "${title}" (${defaultAmount.toLocaleString("vi-VN")}đ) cho ${onceFeeStudents.length} học sinh 10C5?`)) return;

  const feeId = "once-" + Date.now();
  const month = currentMonthKeyAdmin();
  statusEl.textContent = "Đang tạo...";
  const batch = db.batch();
  let freeCount = 0;
  onceFeeStudents.forEach((s) => {
    const amount = Object.prototype.hasOwnProperty.call(amounts, s.uid) ? amounts[s.uid] : defaultAmount;
    const isFree = amount === 0;
    if (isFree) freeCount++;
    batch.set(db.collection("tuition").doc(`${s.uid}_${feeId}`), onceFeeData(s.uid, { feeId, title, amount, note, month }));
  });
  batch
    .commit()
    .then(() => {
      statusEl.textContent = `✓ Đã tạo khoản thu cho ${onceFeeStudents.length} học sinh` + (freeCount ? ` (${freeCount} em miễn).` : ".");
      document.getElementById("once-title").value = "";
      document.getElementById("once-amount").value = "";
      document.getElementById("once-note").value = "";
      document.querySelectorAll("#once-student-body input[data-uid]").forEach((inp) => (inp.value = ""));
      loadOnceFeeTable();
    })
    .catch((err) => {
      console.error(err);
      statusEl.textContent = "Lỗi: " + err.message;
    });
});

function loadOnceFeeTable() {
  const summaryEl = document.getElementById("once-summary");
  const headRow = document.getElementById("once-table-head");
  const body = document.getElementById("once-table-body");
  const emptyNote = document.getElementById("once-table-empty");
  body.innerHTML = "";
  emptyNote.hidden = true;

  db.collection("tuition")
    .where("classId", "==", ONCE_FEE_CLASS_ID)
    .get()
    .then((snap) => {
      const fees = {}; // feeId -> {title, paid, unpaid, collected}
      const byStudent = {}; // uid -> feeId -> {id, ...data}
      snap.forEach((doc) => {
        const d = doc.data();
        if (d.kind !== "once") return;
        fees[d.feeId] =
          fees[d.feeId] ||
          { feeId: d.feeId, title: d.title, amount: d.amount, note: d.note, month: d.month, paid: 0, unpaid: 0, collected: 0 };
        if (d.status === "đã đóng") {
          fees[d.feeId].paid++;
          fees[d.feeId].collected += Number(d.amount || 0);
        } else {
          fees[d.feeId].unpaid++;
        }
        byStudent[d.studentId] = byStudent[d.studentId] || {};
        byStudent[d.studentId][d.feeId] = Object.assign({ id: doc.id }, d);
      });
      const feeIds = Object.keys(fees).sort();
      if (!feeIds.length) {
        emptyNote.hidden = false;
        summaryEl.textContent = "";
        headRow.innerHTML = "<th>Học sinh</th>";
        return;
      }
      headRow.innerHTML = "<th>Học sinh</th>" + feeIds.map((f) => `<th>${escapeHtml(fees[f].title)}</th>`).join("");
      summaryEl.innerHTML = feeIds
        .map(
          (f) =>
            `${escapeHtml(fees[f].title)}: <strong>${fees[f].paid}</strong> đã đóng / <strong>${fees[f].unpaid}</strong> chưa đóng — đã thu <strong>${escapeHtml(
              fees[f].collected.toLocaleString("vi-VN")
            )}đ</strong> <button type="button" class="mini-btn" data-del-fee="${escapeHtml(f)}" style="color:var(--muted);">Xoá khoản này</button>`
        )
        .join("<br>");

      summaryEl.querySelectorAll("button[data-del-fee]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const fee = fees[btn.dataset.delFee];
          if (!fee) return;
          const warnPaid = fee.paid ? `\n⚠️ Đã có ${fee.paid} em đóng (${fee.collected.toLocaleString("vi-VN")}đ) — bản ghi đóng tiền cũng sẽ mất.` : "";
          if (!confirm(`Xoá khoản thu "${fee.title}" của cả lớp 10C5? Không thể hoàn tác.${warnPaid}`)) return;
          btn.disabled = true;
          db.collection("tuition")
            .where("classId", "==", ONCE_FEE_CLASS_ID)
            .where("feeId", "==", fee.feeId)
            .get()
            .then((qs) => {
              const batch = db.batch();
              qs.forEach((d) => batch.delete(d.ref));
              return batch.commit();
            })
            .then(() => loadOnceFeeTable())
            .catch((err) => {
              btn.disabled = false;
              alert("Lỗi: " + err.message);
            });
        });
      });

      onceFeeStudents.forEach((s) => {
        const tr = document.createElement("tr");
        let rowHtml = `<td>${escapeHtml(s.fullName)}</td>`;
        feeIds.forEach((f) => {
          const rec = (byStudent[s.uid] || {})[f];
          if (!rec) {
            // chưa có bản ghi (em vào lớp sau khi tạo khoản thu, hoặc bị reset mật khẩu trước khi có tính năng tự chép) — bấm để thêm
            rowHtml += `<td style="text-align:center;"><button class="mini-btn" data-add-uid="${escapeHtml(s.uid)}" data-add-fee="${escapeHtml(f)}" title="Thêm khoản này cho em">＋ thêm</button></td>`;
          } else if (rec.status === "đã đóng") {
            const warn = rec.possibleDuplicate ? ' <span title="Có thể nhận trùng tiền, kiểm tra lại!">⚠️</span>' : "";
            rowHtml += `<td style="text-align:center;color:var(--chalk);">${rec.paidMethod === "free" ? "miễn" : "✓"}${warn}</td>`;
          } else {
            rowHtml += `<td style="text-align:center;"><button class="mini-btn" data-uid="${escapeHtml(s.uid)}" data-fee="${escapeHtml(f)}">${escapeHtml(
              Number(rec.amount || 0).toLocaleString("vi-VN")
            )}đ — chưa đóng</button></td>`;
          }
        });
        tr.innerHTML = rowHtml;
        body.appendChild(tr);
      });

      body.querySelectorAll("button[data-uid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rec = (byStudent[btn.dataset.uid] || {})[btn.dataset.fee];
          const student = onceFeeStudents.find((s) => s.uid === btn.dataset.uid);
          if (rec) openTuitionManualModal(rec.id, student ? student.fullName : btn.dataset.uid, rec.month, rec);
        });
      });

      body.querySelectorAll("button[data-add-uid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const fee = fees[btn.dataset.addFee];
          const student = onceFeeStudents.find((s) => s.uid === btn.dataset.addUid);
          if (!fee || !student) return;
          const raw = prompt(`Thêm "${fee.title}" cho ${student.fullName}.\nSố tiền (VNĐ, 0 = miễn):`, fee.amount);
          if (raw === null) return;
          if (raw.trim() === "" || isNaN(Number(raw)) || Number(raw) < 0) {
            alert("Số tiền phải là số không âm.");
            return;
          }
          db.collection("tuition")
            .doc(`${student.uid}_${fee.feeId}`)
            .set(onceFeeData(student.uid, Object.assign({}, fee, { amount: Number(raw) })))
            .then(() => loadOnceFeeTable())
            .catch((err) => alert("Lỗi: " + err.message));
        });
      });
    })
    .catch((err) => {
      console.error(err);
      summaryEl.textContent = "Không tải được: " + err.message;
    });
}

// ==========================================================
// Ý KIẾN PHẢN HỒI — collection phan_anh (form "Phản ánh - Yêu cầu"
// trong khu vực lớp học / khu vực khóa học trên website)
// ==========================================================
let phanAnhAll = [];
let phanAnhFilter = "moi";
let phanAnhUnsub = null;

function initPhanAnhPanel() {
  if (phanAnhUnsub) return; // đã có listener realtime chạy rồi, không gắn lại

  phanAnhUnsub = db
    .collection("phan_anh")
    .orderBy("thoiGianGui", "desc")
    .onSnapshot(
      (snap) => {
        phanAnhAll = [];
        snap.forEach((doc) => phanAnhAll.push(Object.assign({ id: doc.id }, doc.data())));
        updatePhanAnhBadge();
        renderPhanAnhList();
      },
      (err) => {
        console.error("Không tải được ý kiến phản hồi:", err);
      }
    );

  document.querySelectorAll("#phan-anh-filter .filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#phan-anh-filter .filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      phanAnhFilter = btn.dataset.filter;
      renderPhanAnhList();
    });
  });
}

// Đếm số phản hồi có trạng thái "Mới" và hiện badge cạnh mục sidebar + nút hamburger mobile
function updatePhanAnhBadge() {
  const count = phanAnhAll.filter((p) => p.trangThai === "Mới").length;
  [document.getElementById("phan-anh-badge"), document.getElementById("admin-toggle-badge")].forEach((el) => {
    if (!el) return;
    el.textContent = String(count);
    el.hidden = count === 0;
  });
}

function renderPhanAnhList() {
  const wrap = document.getElementById("phan-anh-list");
  const emptyNote = document.getElementById("phan-anh-empty");
  if (!wrap) return;

  const items = phanAnhFilter === "moi" ? phanAnhAll.filter((p) => p.trangThai === "Mới") : phanAnhAll;
  wrap.innerHTML = "";

  if (!items.length) {
    emptyNote.hidden = false;
    return;
  }
  emptyNote.hidden = true;

  items.forEach((p) => {
    const when = p.thoiGianGui && p.thoiGianGui.toDate ? formatDateTimeVN(p.thoiGianGui.toDate()) : "—";
    const isNew = p.trangThai === "Mới";
    const card = document.createElement("div");
    card.className = "panel";
    card.style.cssText = "margin-bottom:12px;padding:16px 18px;";
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
        <div>
          <span class="mono" style="font-size:0.75rem;color:var(--muted);">${escapeHtml(when)}</span>
          <h4 style="margin:4px 0 2px;font-size:0.98rem;">${escapeHtml(p.loai || "Khác")} — ${escapeHtml(p.tenHocSinh || "")}</h4>
          <p style="margin:0;color:var(--muted);font-size:0.85rem;">Phụ huynh: ${escapeHtml(p.tenPhuHuynh || "")} · Lớp: ${escapeHtml(p.lop || "")} · SĐT: ${escapeHtml(p.soDienThoai || "")}</p>
        </div>
        <span style="font-size:0.75rem;font-weight:700;padding:3px 9px;border-radius:999px;white-space:nowrap;${
          isNew ? "background:#fbeaea;color:var(--pen-red-dark);" : "background:var(--paper);color:var(--muted);"
        }">${escapeHtml(p.trangThai || "")}</span>
      </div>
      <p style="margin:10px 0 0;white-space:pre-wrap;">${escapeHtml(p.noiDung || "")}</p>
    `;
    if (isNew) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-outline btn-small";
      btn.style.marginTop = "12px";
      btn.textContent = "Đánh dấu đã xem";
      btn.addEventListener("click", () => markPhanAnhSeen(p.id));
      card.appendChild(btn);
    }
    wrap.appendChild(card);
  });
}

function markPhanAnhSeen(id) {
  db.collection("phan_anh")
    .doc(id)
    .update({ trangThai: "Đã xem" })
    .catch((err) => {
      console.error("Lỗi khi đánh dấu đã xem:", err);
      alert("Có lỗi khi cập nhật, thầy thử lại nhé.");
    });
}

// ==========================================================
// ĐIỂM RÈN LUYỆN (các lớp trong RENLUYEN_CLASS_IDS, mỗi lớp tách riêng) — panel trong "Quản lý danh sách học sinh"
// ==========================================================
let renLuyenPanelHocKy = "";

function loadRenLuyenAdminPanel(uid) {
  const statusEl = document.getElementById("renluyen-status");
  statusEl.textContent = "";
  document.getElementById("renluyen-diem-input").value = "";
  document.getElementById("renluyen-lydo-input").value = "";
  document.getElementById("renluyen-diem-lon").textContent = "…";
  document.getElementById("renluyen-hocky-label").textContent = "";
  document.getElementById("renluyen-quick-buttons").innerHTML = "";
  document.getElementById("renluyen-history-body").innerHTML = "";
  document.getElementById("renluyen-history-empty").hidden = true;

  getRenLuyenConfig(currentStudentClassId).then((cfg) => {
    if (uid !== currentStudentUid) return; // đã chuyển sang học sinh khác trong lúc chờ tải
    renLuyenPanelHocKy = cfg.hocKyHienTai;
    document.getElementById("renluyen-hocky-label").textContent = cfg.hocKyHienTai || "(chưa đặt học kỳ hiện tại)";
    renderRenLuyenQuickButtons(document.getElementById("renluyen-quick-buttons"), cfg.nutNhanh, (diem, label) => {
      document.getElementById("renluyen-diem-input").value = diem;
      document.getElementById("renluyen-lydo-input").value = label;
    });

    if (!cfg.hocKyHienTai) {
      document.getElementById("renluyen-diem-lon").textContent = "0";
      statusEl.textContent = 'Chưa đặt "Học kỳ hiện tại" — vào mục Cài đặt điểm rèn luyện để đặt trước khi chấm.';
      return;
    }

    Promise.all([
      db.collection("renluyenTong").doc(uid).get(),
      db.collection("students").doc(uid).collection("renluyen").where("hocKy", "==", cfg.hocKyHienTai).get(),
    ])
      .then(([tongDoc, historySnap]) => {
        if (uid !== currentStudentUid) return;
        const tong = tongDoc.exists ? tongDoc.data() || {} : {};
        const diemHienTai = typeof tong[cfg.hocKyHienTai] === "number" ? tong[cfg.hocKyHienTai] : 0;
        const diemEl = document.getElementById("renluyen-diem-lon");
        diemEl.textContent = formatDiemRenLuyen(diemHienTai);
        diemEl.style.color = diemHienTai > 0 ? "var(--chalk)" : diemHienTai < 0 ? "var(--pen-red)" : "var(--muted)";

        renderRenLuyenHistory(uid, sapXepLuotChamMoiNhat(historySnap.docs), true);
      })
      .catch((err) => {
        console.error("Không tải được điểm rèn luyện:", err);
        if (uid !== currentStudentUid) return;
        document.getElementById("renluyen-diem-lon").textContent = "?";
        statusEl.textContent = "Không tải được điểm rèn luyện: " + err.message;
      });
  });
}

function renderRenLuyenQuickButtons(container, list, onPick) {
  container.innerHTML = "";
  (list || []).forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-outline btn-small";
    btn.textContent = formatDiemRenLuyen(item.diem) + " " + item.label;
    btn.addEventListener("click", () => onPick(item.diem, item.label));
    container.appendChild(btn);
  });
}

function renderRenLuyenHistory(uid, docs, allowCancel) {
  const body = document.getElementById("renluyen-history-body");
  const emptyEl = document.getElementById("renluyen-history-empty");
  body.innerHTML = "";
  if (!docs.length) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;
  docs.forEach((doc) => {
    const d = doc.data();
    const tr = document.createElement("tr");
    if (d.huy) tr.style.opacity = "0.55";
    const timeStr = d.thoiGian ? new Date(d.thoiGian.toMillis()).toLocaleString("vi-VN") : "—";
    const diemStr = formatDiemRenLuyen(d.diem);
    const huyNote = d.huy
      ? ' <span style="text-decoration:line-through;color:var(--muted);">(đã huỷ' + (d.huyLyDo ? ": " + escapeHtml(d.huyLyDo) : "") + ")</span>"
      : "";
    const tdTime = document.createElement("td");
    tdTime.textContent = timeStr;
    const tdDiem = document.createElement("td");
    tdDiem.textContent = diemStr;
    tdDiem.style.fontFamily = "'JetBrains Mono', monospace";
    tdDiem.style.fontWeight = "700";
    tdDiem.style.color = d.diem > 0 ? "var(--chalk)" : "var(--pen-red)";
    const tdLyDo = document.createElement("td");
    tdLyDo.innerHTML = escapeHtml(d.lyDo || "") + huyNote;
    const tdNguoi = document.createElement("td");
    tdNguoi.textContent = d.nguoiChamTen || "";
    const tdAction = document.createElement("td");
    tr.appendChild(tdTime);
    tr.appendChild(tdDiem);
    tr.appendChild(tdLyDo);
    tr.appendChild(tdNguoi);
    tr.appendChild(tdAction);
    if (allowCancel && !d.huy) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mini-btn";
      btn.textContent = "Huỷ lượt này";
      btn.addEventListener("click", () => onHuyLuotCham(uid, doc.id));
      tdAction.appendChild(btn);
    }
    body.appendChild(tr);
  });
}

function onHuyLuotCham(uid, entryId) {
  const lyDo = window.prompt("Lý do huỷ lượt chấm này (có thể để trống):", "") || "";
  if (!window.confirm("Xác nhận huỷ lượt chấm này? Điểm sẽ được trừ lại khỏi tổng.")) return;
  huyLuotChamRenLuyen(uid, entryId, ADMIN_UID, lyDo)
    .then(() => loadRenLuyenAdminPanel(uid))
    .catch((err) => {
      console.error(err);
      alert("Lỗi khi huỷ: " + err.message);
    });
}

document.getElementById("btn-renluyen-save").addEventListener("click", () => {
  const statusEl = document.getElementById("renluyen-status");
  if (!currentStudentUid) return;
  if (!renLuyenPanelHocKy) {
    statusEl.textContent = 'Chưa đặt "Học kỳ hiện tại" trong Cài đặt điểm rèn luyện.';
    return;
  }
  const diemRaw = document.getElementById("renluyen-diem-input").value.trim();
  const lyDo = document.getElementById("renluyen-lydo-input").value.trim();
  const diem = Number(diemRaw);
  if (diemRaw === "" || isNaN(diem) || diem === 0) {
    statusEl.textContent = "Điểm phải là số khác 0 (vd: -1 hoặc 2).";
    return;
  }
  if (!lyDo) {
    statusEl.textContent = "Nhập lý do.";
    return;
  }
  statusEl.textContent = "Đang lưu...";
  themLuotChamRenLuyen(currentStudentUid, diem, lyDo, renLuyenPanelHocKy, ADMIN_UID, "Giáo viên")
    .then(() => {
      document.getElementById("renluyen-diem-input").value = "";
      document.getElementById("renluyen-lydo-input").value = "";
      statusEl.textContent = "✓ Đã lưu.";
      loadRenLuyenAdminPanel(currentStudentUid);
    })
    .catch((err) => {
      console.error(err);
      statusEl.textContent = "Lỗi: " + err.message;
    });
});

// ==========================================================
// CÀI ĐẶT ĐIỂM RÈN LUYỆN — học kỳ hiện tại / người được giao quyền / nút chấm nhanh
// ==========================================================
// Lớp đang được cài đặt rèn luyện (ô chọn lớp ở đầu mục Cài đặt điểm rèn luyện)
function renLuyenCfgClassId() {
  return document.getElementById("renluyen-cfg-class").value || RENLUYEN_CLASS_ID;
}

function initRenLuyenSettings() {
  const classSelect = document.getElementById("renluyen-cfg-class");
  RENLUYEN_CLASS_IDS.forEach((id) => {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = (CLASS_LIST.find((c) => c.id === id) || {}).name || id;
    classSelect.appendChild(opt);
  });
  classSelect.addEventListener("change", loadRenLuyenSettingsPanel);
  loadRenLuyenSettingsPanel();
  document.getElementById("btn-renluyen-cfg-hocky-save").addEventListener("click", saveRenLuyenHocKyHienTai);
  document.getElementById("btn-renluyen-cfg-add-grader").addEventListener("click", addRenLuyenGrader);
  document.getElementById("btn-renluyen-cfg-quick-add").addEventListener("click", addRenLuyenQuickButton);
}

function loadRenLuyenSettingsPanel() {
  Promise.all([renLuyenConfigRef(renLuyenCfgClassId()).get(), db.collection("roster").where("classId", "==", renLuyenCfgClassId()).orderBy("order").get()]).then(
    ([cfgDoc, rosterSnap]) => {
      // nguoiDuocCham lưu uid ĐĂNG NHẬP (không phải id hồ sơ lớp phụ "uid~classId")
      const roster10c5 = rosterSnap.docs.map((d) => ({ uid: authUidOfProfile(d.id), fullName: d.data().fullName }));

      if (!cfgDoc.exists) {
        const defaults = {
          hocKyHienTai: "",
          nguoiDuocCham: [],
          nutNhanh: [
            { label: "Đi muộn", diem: -1 },
            { label: "Mất trật tự", diem: -2 },
            { label: "Phát biểu tốt", diem: 1 },
          ],
        };
        renLuyenConfigRef(renLuyenCfgClassId())
          .set(defaults)
          .then(() => {
            document.getElementById("renluyen-cfg-hocky").value = "";
            renderRenLuyenGraderTable([], roster10c5);
            renderRenLuyenGraderSelect([], roster10c5);
            renderRenLuyenQuickConfigList(defaults.nutNhanh);
          })
          .catch((err) => {
            console.error("Không khởi tạo được config/renluyen:", err);
            document.getElementById("renluyen-cfg-grader-status").textContent = "Lỗi khi khởi tạo cài đặt: " + err.message;
          });
        return;
      }

      const data = cfgDoc.data() || {};
      const cfg = {
        hocKyHienTai: data.hocKyHienTai || "",
        nguoiDuocCham: Array.isArray(data.nguoiDuocCham) ? data.nguoiDuocCham : [],
        nutNhanh: Array.isArray(data.nutNhanh) ? data.nutNhanh : [],
      };
      document.getElementById("renluyen-cfg-hocky").value = cfg.hocKyHienTai;
      renderRenLuyenGraderTable(cfg.nguoiDuocCham, roster10c5);
      renderRenLuyenGraderSelect(cfg.nguoiDuocCham, roster10c5);
      renderRenLuyenQuickConfigList(cfg.nutNhanh);
    }
  ).catch((err) => {
    console.error("Không tải được Cài đặt điểm rèn luyện:", err);
  });
}

function renderRenLuyenGraderTable(graderUids, roster10c5) {
  const body = document.getElementById("renluyen-cfg-grader-body");
  const emptyEl = document.getElementById("renluyen-cfg-grader-empty");
  body.innerHTML = "";
  const byUid = {};
  roster10c5.forEach((s) => (byUid[s.uid] = s.fullName));
  if (!graderUids.length) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;
  graderUids.forEach((uid) => {
    const tr = document.createElement("tr");
    const tdName = document.createElement("td");
    tdName.textContent = byUid[uid] || "(học sinh không còn trong lớp này)";
    const tdBtn = document.createElement("td");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-btn";
    btn.textContent = "Xoá quyền";
    btn.addEventListener("click", () => removeRenLuyenGrader(uid));
    tdBtn.appendChild(btn);
    tr.appendChild(tdName);
    tr.appendChild(tdBtn);
    body.appendChild(tr);
  });
}

function renderRenLuyenGraderSelect(graderUids, roster10c5) {
  const select = document.getElementById("renluyen-cfg-add-grader");
  const remaining = roster10c5.filter((s) => graderUids.indexOf(s.uid) === -1);
  if (!remaining.length) {
    select.innerHTML = '<option value="">— Tất cả đã được giao quyền —</option>';
    return;
  }
  select.innerHTML = '<option value="">— Chọn học sinh —</option>';
  remaining.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.uid;
    opt.textContent = s.fullName;
    select.appendChild(opt);
  });
}

function addRenLuyenGrader() {
  const select = document.getElementById("renluyen-cfg-add-grader");
  const statusEl = document.getElementById("renluyen-cfg-grader-status");
  const uid = select.value;
  if (!uid) {
    statusEl.textContent = "Chọn 1 học sinh trước.";
    return;
  }
  statusEl.textContent = "Đang lưu...";
  renLuyenConfigRef(renLuyenCfgClassId())
    .set({ nguoiDuocCham: firebase.firestore.FieldValue.arrayUnion(uid) }, { merge: true })
    .then(() => {
      statusEl.textContent = "✓ Đã thêm.";
      loadRenLuyenSettingsPanel();
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
}

function removeRenLuyenGrader(uid) {
  const statusEl = document.getElementById("renluyen-cfg-grader-status");
  statusEl.textContent = "Đang lưu...";
  renLuyenConfigRef(renLuyenCfgClassId())
    .set({ nguoiDuocCham: firebase.firestore.FieldValue.arrayRemove(uid) }, { merge: true })
    .then(() => {
      statusEl.textContent = "✓ Đã xoá quyền.";
      loadRenLuyenSettingsPanel();
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
}

function saveRenLuyenHocKyHienTai() {
  const statusEl = document.getElementById("renluyen-cfg-hocky-status");
  const value = document.getElementById("renluyen-cfg-hocky").value.trim();
  if (!value) {
    statusEl.textContent = "Nhập mã học kỳ.";
    return;
  }
  statusEl.textContent = "Đang lưu...";
  renLuyenConfigRef(renLuyenCfgClassId())
    .set({ hocKyHienTai: value }, { merge: true })
    .then(() => {
      statusEl.textContent = "✓ Đã lưu.";
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
}

function renderRenLuyenQuickConfigList(nutNhanh) {
  const wrap = document.getElementById("renluyen-cfg-quick-list");
  wrap.innerHTML = "";
  (nutNhanh || []).forEach((item, idx) => {
    const chip = document.createElement("span");
    chip.style.cssText =
      "display:inline-flex;align-items:center;gap:6px;background:var(--paper);border:1px solid var(--card-border);border-radius:999px;padding:5px 6px 5px 12px;font-size:0.85rem;";
    const label = document.createElement("span");
    label.textContent = formatDiemRenLuyen(item.diem) + " " + item.label;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-btn";
    btn.style.color = "var(--muted)";
    btn.textContent = "×";
    btn.addEventListener("click", () => removeRenLuyenQuickButton(idx));
    chip.appendChild(label);
    chip.appendChild(btn);
    wrap.appendChild(chip);
  });
}

function addRenLuyenQuickButton() {
  const statusEl = document.getElementById("renluyen-cfg-quick-status");
  const label = document.getElementById("renluyen-cfg-quick-label").value.trim();
  const diemRaw = document.getElementById("renluyen-cfg-quick-diem").value.trim();
  const diem = Number(diemRaw);
  if (!label) {
    statusEl.textContent = "Nhập nhãn.";
    return;
  }
  if (diemRaw === "" || isNaN(diem) || diem === 0) {
    statusEl.textContent = "Điểm phải là số khác 0.";
    return;
  }
  statusEl.textContent = "Đang lưu...";
  renLuyenConfigRef(renLuyenCfgClassId())
    .get()
    .then((doc) => {
      const current = doc.exists && Array.isArray(doc.data().nutNhanh) ? doc.data().nutNhanh : [];
      const nutNhanh = current.concat([{ label, diem }]);
      return renLuyenConfigRef(renLuyenCfgClassId()).set({ nutNhanh }, { merge: true });
    })
    .then(() => {
      statusEl.textContent = "✓ Đã thêm.";
      document.getElementById("renluyen-cfg-quick-label").value = "";
      document.getElementById("renluyen-cfg-quick-diem").value = "";
      loadRenLuyenSettingsPanel();
    })
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
}

function removeRenLuyenQuickButton(idx) {
  const statusEl = document.getElementById("renluyen-cfg-quick-status");
  renLuyenConfigRef(renLuyenCfgClassId())
    .get()
    .then((doc) => {
      const current = doc.exists && Array.isArray(doc.data().nutNhanh) ? doc.data().nutNhanh : [];
      const nutNhanh = current.slice();
      nutNhanh.splice(idx, 1);
      return renLuyenConfigRef(renLuyenCfgClassId()).set({ nutNhanh }, { merge: true });
    })
    .then(() => loadRenLuyenSettingsPanel())
    .catch((err) => {
      statusEl.textContent = "Lỗi: " + err.message;
    });
}

// ==========================================================
// BẢNG TỔNG HỢP ĐIỂM RÈN LUYỆN CẢ LỚP (hiện khi chưa chọn học sinh nào)
// ==========================================================
let renLuyenBtStudents = [];
let renLuyenBtToken = 0; // bỏ kết quả tải cũ nếu admin đã đổi lớp/chọn học sinh trong lúc chờ

// Mốc 00:00 thứ Hai gần nhất (giờ Asia/Ho_Chi_Minh, UTC+7, không có giờ mùa hè) — trả về mili-giây UTC.
function dauTuanVNMillis(now) {
  const VN_OFFSET = 7 * 3600 * 1000;
  const vn = new Date((now === undefined ? Date.now() : now) + VN_OFFSET); // đọc bằng getUTC* sẽ ra giờ VN
  const dayFromMonday = (vn.getUTCDay() + 6) % 7; // T2=0 ... CN=6
  const midnightVN = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  return midnightVN - dayFromMonday * 86400000 - VN_OFFSET;
}

// Xếp hạng kiểu 1,2,2,4: rows đã có .tong, trả về mảng sắp xếp giảm dần kèm .hang
function xepHangRenLuyenClient(rows) {
  const sorted = rows.slice().sort((a, b) => b.tong - a.tong || a.fullName.localeCompare(b.fullName, "vi"));
  let hang = 0;
  sorted.forEach((r, i) => {
    if (i === 0 || r.tong !== sorted[i - 1].tong) hang = i + 1;
    r.hang = hang;
  });
  return sorted;
}

function loadRenLuyenBangTong(students) {
  renLuyenBtStudents = students || [];
  const wrap = document.getElementById("renluyen-bang-tong");
  const body = document.getElementById("renluyen-bt-body");
  const emptyEl = document.getElementById("renluyen-bt-empty");
  const token = ++renLuyenBtToken;
  wrap.hidden = false;
  body.innerHTML = "";
  renLuyenBtRows = [];
  emptyEl.hidden = true;
  document.getElementById("renluyen-bt-hocky").textContent = "";
  document.getElementById("renluyen-bt-class").textContent =
    (CLASS_LIST.find((c) => c.id === currentStudentClassId) || {}).name || "";

  getRenLuyenConfig(currentStudentClassId).then((cfg) => {
    if (token !== renLuyenBtToken) return;
    document.getElementById("renluyen-bt-hocky").textContent = cfg.hocKyHienTai || "";
    if (!cfg.hocKyHienTai) {
      emptyEl.textContent = 'Chưa đặt "Học kỳ hiện tại" — vào mục Cài đặt điểm rèn luyện để đặt.';
      emptyEl.hidden = false;
      return;
    }
    if (!renLuyenBtStudents.length) {
      emptyEl.textContent = "Lớp này chưa có học sinh nào.";
      emptyEl.hidden = false;
      return;
    }
    emptyEl.textContent = "Đang tải...";
    emptyEl.hidden = false;
    const tuanBatDau = dauTuanVNMillis();
    // Tổng = cộng các lượt chấm CHƯA huỷ của học kỳ hiện tại (cùng cách Cloud Function tính bảng xếp hạng)
    Promise.all(
      renLuyenBtStudents.map((s) =>
        db
          .collection("students")
          .doc(s.uid)
          .collection("renluyen")
          .where("hocKy", "==", cfg.hocKyHienTai)
          .get()
          .then((snap) => {
            let tong = 0;
            let tuan = 0;
            snap.forEach((doc) => {
              const d = doc.data();
              if (d.huy === true || typeof d.diem !== "number") return;
              tong += d.diem;
              if (d.thoiGian && d.thoiGian.toMillis() >= tuanBatDau) tuan += d.diem;
            });
            return { uid: s.uid, fullName: s.fullName || "", tong, tuan };
          })
      )
    )
      .then((rows) => {
        if (token !== renLuyenBtToken) return;
        emptyEl.hidden = true;
        renderRenLuyenBangTong(xepHangRenLuyenClient(rows));
      })
      .catch((err) => {
        console.error("Không tải được bảng điểm rèn luyện:", err);
        if (token !== renLuyenBtToken) return;
        emptyEl.textContent = "Không tải được bảng tổng hợp: " + err.message;
        emptyEl.hidden = false;
      });
  });
}

let renLuyenBtRows = [];

// Vẽ bảng từ toàn bộ rows (đã xếp hạng), áp dụng ô tìm tên + bộ lọc "có thay đổi trong tuần".
// Hạng luôn là hạng thật trong cả lớp, không đánh số lại khi lọc.
function renderRenLuyenBangTong(rows) {
  if (rows) renLuyenBtRows = rows;
  const body = document.getElementById("renluyen-bt-body");
  const emptyEl = document.getElementById("renluyen-bt-empty");
  body.innerHTML = "";
  const keyword = removeDiacritics(document.getElementById("renluyen-bt-search").value.trim()).toLowerCase();
  const onlyWeek = document.getElementById("renluyen-bt-only-week").checked;
  const shown = renLuyenBtRows.filter(
    (r) => (!keyword || removeDiacritics(r.fullName).toLowerCase().includes(keyword)) && (!onlyWeek || r.tuan !== 0)
  );
  emptyEl.hidden = shown.length > 0 || !renLuyenBtRows.length;
  if (!emptyEl.hidden) emptyEl.textContent = "Không có học sinh nào khớp bộ lọc.";
  const mau = (n) => (n > 0 ? "var(--chalk)" : n < 0 ? "var(--pen-red)" : "var(--muted)");
  shown.forEach((r) => {
    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";
    const mono = "'JetBrains Mono', monospace";
    const cells = [
      [String(r.hang), {}],
      [r.fullName, {}],
      [formatDiemRenLuyen(r.tong), { textAlign: "right", fontWeight: "700", fontFamily: mono, color: mau(r.tong) }],
      [formatDiemRenLuyen(r.tuan), { textAlign: "right", fontFamily: mono, color: mau(r.tuan) }],
    ];
    cells.forEach(([text, style]) => {
      const td = document.createElement("td");
      td.textContent = text;
      Object.assign(td.style, style);
      tr.appendChild(td);
    });
    tr.addEventListener("click", () => {
      const sel = document.getElementById("pick-student");
      sel.value = r.uid;
      sel.dispatchEvent(new Event("change"));
      sel.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    body.appendChild(tr);
  });
}

document.getElementById("renluyen-bt-search").addEventListener("input", () => renderRenLuyenBangTong());
document.getElementById("renluyen-bt-only-week").addEventListener("change", () => renderRenLuyenBangTong());

document.getElementById("btn-renluyen-back-bt").addEventListener("click", () => {
  const sel = document.getElementById("pick-student");
  sel.value = "";
  sel.dispatchEvent(new Event("change"));
});

// ==========================================================
// THÊM DANH SÁCH VÀO LỚP — dùng lại tài khoản có sẵn
// Em đã có tài khoản ở lớp nguồn: tạo hồ sơ phụ roster/<uid>~<lớp> + students/<uid>~<lớp> (cùng đăng nhập,
// điểm số / nhận xét / rèn luyện của lớp mới tách riêng). Em chưa có tài khoản: tạo tài khoản mới.
// ==========================================================
let linkPlan = [];

function linkCleanName(name) {
  return String(name || "").replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
}

function linkNameKey(name) {
  return removeDiacritics(linkCleanName(name)).toLowerCase();
}

document.getElementById("btn-link-check").addEventListener("click", async () => {
  const statusEl = document.getElementById("link-status");
  const target = document.getElementById("link-target-class").value;
  const source = document.getElementById("link-source-class").value;
  const previewEl = document.getElementById("link-preview");
  previewEl.hidden = true;
  linkPlan = [];
  if (target === source) {
    statusEl.textContent = "Lớp nguồn và lớp cần thêm vào phải khác nhau.";
    return;
  }
  const names = document
    .getElementById("link-names")
    .value.split(/\r?\n/)
    .map(linkCleanName)
    .filter((n) => n.length >= 2);
  if (!names.length) {
    statusEl.textContent = "Dán danh sách họ tên (mỗi dòng một em) trước.";
    return;
  }
  statusEl.textContent = "Đang đối chiếu với tài khoản có sẵn...";
  try {
    const [srcSnap, tgtSnap] = await Promise.all([
      db.collection("roster").where("classId", "==", source).get(),
      db.collection("roster").where("classId", "==", target).get(),
    ]);
    const srcByName = new Map();
    srcSnap.forEach((d) => {
      const data = d.data();
      const key = linkNameKey(data.fullName);
      const item = { uid: data.authUid || d.id, code: data.code, fullName: data.fullName };
      srcByName.set(key, (srcByName.get(key) || []).concat([item]));
    });
    const tgtUids = new Set();
    const tgtNames = new Set();
    tgtSnap.forEach((d) => {
      tgtUids.add(d.data().authUid || d.id);
      tgtNames.add(linkNameKey(d.data().fullName));
    });

    const seen = new Set();
    names.forEach((name) => {
      const key = linkNameKey(name);
      if (seen.has(key)) {
        linkPlan.push({ name, action: "skip", note: "Trùng tên trong danh sách, bỏ qua" });
        return;
      }
      seen.add(key);
      const found = srcByName.get(key) || [];
      if (found.length > 1) {
        linkPlan.push({ name, action: "skip", note: "Lớp nguồn có " + found.length + " em trùng tên — thêm tay" });
      } else if (found.length === 1) {
        if (tgtUids.has(found[0].uid)) {
          linkPlan.push({ name, action: "skip", note: "Đã có trong lớp này" });
        } else {
          linkPlan.push({ name, action: "link", uid: found[0].uid, code: found[0].code, fullName: found[0].fullName, note: "Dùng lại tài khoản " + found[0].code });
        }
      } else if (tgtNames.has(key)) {
        linkPlan.push({ name, action: "skip", note: "Đã có em trùng tên trong lớp này" });
      } else {
        linkPlan.push({ name, action: "new", note: "Chưa có tài khoản — sẽ tạo mới" });
      }
    });

    const count = (a) => linkPlan.filter((p) => p.action === a).length;
    document.getElementById("link-summary").textContent =
      "Dùng lại tài khoản: " + count("link") + " · Tạo mới: " + count("new") + " · Bỏ qua: " + count("skip");
    const body = document.getElementById("link-preview-body");
    body.innerHTML = "";
    linkPlan.forEach((p) => {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = p.name;
      const tdNote = document.createElement("td");
      tdNote.textContent = p.note;
      if (p.action === "skip") tdNote.style.color = "var(--pen-red)";
      tr.appendChild(tdName);
      tr.appendChild(tdNote);
      body.appendChild(tr);
    });
    document.getElementById("btn-link-confirm").disabled = count("link") + count("new") === 0;
    previewEl.hidden = false;
    statusEl.textContent = "";
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Lỗi: " + err.message;
  }
});

document.getElementById("btn-link-confirm").addEventListener("click", async () => {
  const statusEl = document.getElementById("link-status");
  const confirmBtn = document.getElementById("btn-link-confirm");
  const target = document.getElementById("link-target-class").value;
  const targetName = (CLASS_LIST.find((c) => c.id === target) || {}).name || target;
  const todo = linkPlan.filter((p) => p.action === "link" || p.action === "new");
  if (!todo.length) return;
  if (!confirm("Thêm " + todo.length + " học sinh vào lớp \"" + targetName + "\"?")) return;

  confirmBtn.disabled = true;
  const baseOrder = Date.now();
  const created = [];
  const failed = [];
  let linked = 0;
  for (let i = 0; i < todo.length; i++) {
    const p = todo[i];
    statusEl.textContent = "Đang xử lý " + (i + 1) + "/" + todo.length + ": " + p.name + "...";
    try {
      if (p.action === "link") {
        const pid = profileIdFor(p.uid, target);
        const batch = db.batch();
        batch.set(db.collection("roster").doc(pid), {
          fullName: p.fullName,
          classId: target,
          code: p.code,
          authUid: p.uid,
          order: baseOrder + i,
        });
        batch.set(db.collection("students").doc(pid), { fullName: p.fullName, classId: target, scores: [], comments: [] });
        await batch.commit();
        linked++;
      } else {
        const res = await tryCreateWithFreeCode(
          target + "-" + (slugifyName(p.name) || "hocsinh"),
          target,
          p.name,
          { scores: [], comments: [] },
          {}
        );
        created.push({ "Họ tên học sinh": p.name, "Mã học sinh": res.code, "Mật khẩu ban đầu": "123abc" });
      }
    } catch (err) {
      console.error(err);
      failed.push(p.name + " (" + (err.code || err.message) + ")");
    }
  }

  if (created.length) {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(created), "Tai khoan");
    XLSX.writeFile(wb, "TaiKhoan_" + targetName.replace(/\s+/g, "") + "_" + new Date().toISOString().slice(0, 10) + ".xlsx");
  }
  statusEl.textContent =
    "Xong: dùng lại tài khoản " + linked + ", tạo mới " + created.length + "." +
    (failed.length ? " Lỗi: " + failed.join(", ") : "");
  linkPlan = [];
  document.getElementById("link-preview").hidden = true;
  confirmBtn.disabled = false;
  loadDeleteList();
  loadStudentPicker(document.getElementById("pick-class").value);
});

// ==========================================================
// SĨ SỐ HIỆN TẠI — thẻ đầu mục "Quản lý danh sách học sinh"
// Mỗi bản ghi roster = một học sinh của một lớp (kể cả hồ sơ lớp phụ), nên đếm theo classId.
// ==========================================================
function refreshClassCounts() {
  const numberEl = document.getElementById("class-count-number");
  const chipsEl = document.getElementById("class-count-chips");
  const selected = currentStudentClassId || document.getElementById("pick-class").value;
  document.getElementById("class-count-name").textContent = (CLASS_LIST.find((c) => c.id === selected) || {}).name || "";
  db.collection("roster")
    .get()
    .then((snap) => {
      const counts = {};
      snap.forEach((doc) => {
        const id = doc.data().classId;
        counts[id] = (counts[id] || 0) + 1;
      });
      numberEl.textContent = counts[selected] || 0;
      chipsEl.innerHTML = "";
      CLASS_LIST.forEach((c) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "btn btn-outline btn-small";
        chip.style.cssText = c.id === selected ? "font-weight:800;border-width:2px;" : "";
        chip.textContent = c.name + ": " + (counts[c.id] || 0);
        chip.addEventListener("click", () => {
          const sel = document.getElementById("pick-class");
          sel.value = c.id;
          loadStudentPicker(c.id);
        });
        chipsEl.appendChild(chip);
      });
    })
    .catch((err) => {
      console.error("Không đếm được sĩ số:", err);
      numberEl.textContent = "?";
    });
}
