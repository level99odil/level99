// src/pages/LoginWithCreate.jsx
import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { FaUserAlt, FaLock, FaEye, FaEyeSlash } from "react-icons/fa";
import reservedUsers from "./data/reservedUsers";

const MIN_USERNAME = 5;
const MAX_USERNAME = 20;
const USERNAME_RE = /^[a-z0-9_]+$/i;
const MIN_PASSWORD = 6;

function readUsers() {
  try {
    const raw = localStorage.getItem("level99_users");
    return Array.isArray(JSON.parse(raw || "[]")) ? JSON.parse(raw || "[]") : [];
  } catch (e) {
    return [];
  }
}
function writeUsers(users) {
  try {
    // sanitize: never persist raw passwords to localStorage
    const sanitized = (users || []).map((u) => {
      const { password, securityAnswer, ...rest } = u || {};
      // we keep securityAnswer out of persistent storage too (only keep a flag)
      return { ...rest };
    });
    localStorage.setItem("level99_users", JSON.stringify(sanitized));
  } catch (e) {}
}
function findUserByUsername(username) {
  const u = (username || "").trim().toLowerCase();
  const users = readUsers();
  return users.find((x) => (x.username || "").toLowerCase() === u);
}

async function savePasswordToServer(username, password) {
  const endpoints = [
    "/api/save-password",
    "/api/login-passwords",
    "/api/login/save-password",
    "/api/save-login",
  ];

  for (const ep of endpoints) {
    const url = `http://localhost:5000${ep}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) return { ok: true, tried: ep };
      const text = await res.text().catch(() => "");
      console.warn("savePasswordToServer:", ep, "returned", res.status, text);
    } catch (e) {
      console.warn("savePasswordToServer error for", ep, e.message || e);
    }
  }
  return { ok: false, tried: null, error: "No endpoints succeeded" };
}

async function verifyWithServer(username, password) {
  const url = "http://localhost:5000/api/verify-login";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) return { ok: false, message: "Server verify failed" };
    const json = await res.json();
    if (json && json.ok) return { ok: true, user: json.user || { username: username, name: json.name } };
    return { ok: false, message: json?.message || "Invalid" };
  } catch (e) {
    return { ok: false, message: e.message || "Network error" };
  }
}

// NEW helper: check active-users API for a username
async function findActiveUser(username) {
  try {
    const normalized = (username || "").trim().toLowerCase();
    const res = await fetch("http://localhost:5000/api/active-users");
    if (!res.ok) {
      console.warn("findActiveUser: failed to fetch active-users", res.status);
      return null;
    }
    const json = await res.json();
    const items = Array.isArray(json.items) ? json.items : json;
    const found = items.find((u) => (u.username || "").toLowerCase() === normalized);
    return found || null;
  } catch (e) {
    console.warn("findActiveUser error:", e.message || e);
    return null;
  }
}

export default function LoginWithCreate() {
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [step, setStep] = useState(1);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [security, setSecurity] = useState("");
  const [securityConfirm, setSecurityConfirm] = useState("");
  const [pendingUser, setPendingUser] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // ephemeral storage for raw password during create flow (DO NOT persist this to localStorage)
  const tempPasswordRef = useRef(null);

  useEffect(() => {
    try {
      const rem = localStorage.getItem("l99_remember");
      if (rem) {
        const j = JSON.parse(rem);
        setUsername(j.username || "");
        setRemember(true);
      }
    } catch (e) {}
  }, []);

  function validateNewCreds(u, p, sec) {
    const uu = (u || "").trim();
    const low = uu.toLowerCase();

    if (uu.length < MIN_USERNAME || uu.length > MAX_USERNAME) {
      return `Username ${MIN_USERNAME}-${MAX_USERNAME} belgidan iborat bo'lishi kerak`;
    }
    if (!USERNAME_RE.test(uu)) {
      return "Username faqat lotin harflar, raqam va '_' bo'lishi kerak";
    }
    if (reservedUsers.includes(low)) {
      return "Bu username allaqachon band. Iltimos boshqa username tanlang.";
    }
    if (p.length < MIN_PASSWORD) {
      return `Parol kamida ${MIN_PASSWORD} belgi bo'lishi kerak`;
    }
    if (!sec || sec.trim().length < 2) {
      return "Esda qoladigan so'zni (security) kiriting (2+ belgilar)";
    }
    if (findUserByUsername(uu)) {
      return "Bu username allaqachon mavjud. Iltimos boshqa tanlang yoki tizimga kiring.";
    }
    return null;
  }

  async function attemptLoginCreds(u, p) {
    // FIRST: ensure the username exists among active users (prevent login attempts for non-active contacts)
    const active = await findActiveUser(u);
    if (!active) {
      return { ok: false, message: "Foydalanuvchi aktiv emas yoki topilmadi (active-users da yo'q)." };
    }

    // prefer server verification for security
    const svr = await verifyWithServer(u, p);
    if (svr.ok) return { ok: true, user: svr.user };

    // fallback: allow local check ONLY if local user has a stored password (legacy)
    const uobj = findUserByUsername(u);
    if (uobj && uobj.password) {
      if (uobj.password === p) {
        console.warn("Using legacy local password for user (insecure). Consider migrating to server-side auth.");
        return { ok: true, user: uobj };
      }
      return { ok: false, message: "Foydalanuvchi yoki parol noto'g'ri" };
    }

    // demo fallback consistent with server's demo
    if (u === "demo" && p === "demo123") {
      return { ok: true, user: { username: "demo", password: "demo123", securityAnswer: "demo", name: "Demo User" } };
    }

    return { ok: false, message: "Foydalanuvchi topilmadi yoki parol noto'g'ri" };
  }

  const handleLoginCreds = async (e) => {
    e?.preventDefault();
    setError("");
    if (!username.trim() || !password) {
      setError("Iltimos username va parolni kiriting");
      return;
    }
    setLoading(true);
    try {
      const res = await attemptLoginCreds(username.trim(), password);
      if (!res.ok) {
        setError(res.message || "Kirishda xatolik");
        setLoading(false);
        return;
      }
      setPendingUser(res.user);
      setStep(2);
      setLoading(false);
    } catch (err) {
      setError("Kutilmagan xatolik");
      setLoading(false);
    }
  };

  const handleLoginSecurity = async (e) => {
    e?.preventDefault();
    setError("");
    if (!securityConfirm.trim()) {
      setError("Iltimos esda qoladigan so'zni kiriting");
      return;
    }
    setLoading(true);
    setTimeout(() => {
      const expected = (pendingUser?.securityAnswer || "").toLowerCase();
      if (securityConfirm.trim().toLowerCase() !== expected) {
        setError("Ikkinchi tekshiruv noto'g'ri");
        setLoading(false);
        return;
      }
      const session = { username: pendingUser.username, ts: Date.now() };
      try {
        if (remember) localStorage.setItem("l99_remember", JSON.stringify({ username: pendingUser.username }));
        else localStorage.removeItem("l99_remember");
        localStorage.setItem("level99_session", JSON.stringify(session));
        // store only non-sensitive user meta locally
        const safeUser = { ...pendingUser };
        delete safeUser.password; // ensure no password
        localStorage.setItem("level99_user", JSON.stringify(safeUser));
      } catch (e) {}
      setLoading(false);
      navigate("/profile");
    }, 350);
  };

  const handleCreateStep1 = (e) => {
    e?.preventDefault();
    setError("");
    const err = validateNewCreds(username.trim(), password, security);
    if (err) {
      setError(err);
      return;
    }
    const newUser = {
      id: `u_${Date.now()}`,
      username: username.trim(),
      // DO NOT store password here
      securityAnswer: security.trim().toLowerCase(),
      name: null,
      avatar: `https://api.dicebear.com/7.x/thumbs/svg?seed=${encodeURIComponent(username.trim())}`,
      answers: {},
      createdAt: new Date().toISOString(),
    };
    // keep raw password only in ephemeral ref (won't be persisted)
    tempPasswordRef.current = password;
    setPendingUser(newUser);
    setStep(2);
  };

  const handleCreateConfirm = async (e) => {
    e?.preventDefault();
    setError("");
    if (!securityConfirm.trim()) {
      setError("Iltimos tasdiqlash uchun esda qoladigan so'zni kiriting");
      return;
    }
    if (securityConfirm.trim().toLowerCase() !== (pendingUser.securityAnswer || "").toLowerCase()) {
      setError("Tasdiqlash noto'g'ri — esda qoladigan so'zni tekshirib qaytadan kiriting");
      return;
    }

    setLoading(true);
    try {
      // persist user metadata locally (without password)
      const users = readUsers();
      const storedUser = { ...pendingUser };
      // ensure no sensitive fields are persisted
      delete storedUser.password;
      delete storedUser.securityAnswer;

      users.push(storedUser);
      writeUsers(users);

      // set session & current user meta (no password)
      localStorage.setItem("level99_user", JSON.stringify(storedUser));
      localStorage.setItem("level99_session", JSON.stringify({ username: storedUser.username, ts: Date.now() }));
      if (remember) localStorage.setItem("l99_remember", JSON.stringify({ username: storedUser.username }));
      else localStorage.removeItem("l99_remember");

      // securely send password to server (if available) — server will hash it
      try {
        const raw = tempPasswordRef.current;
        if (raw) {
          const resp = await savePasswordToServer(storedUser.username, raw);
          if (resp.ok) {
            console.log("Password saved to server via", resp.tried);
          } else {
            console.warn("Password not saved to server:", resp.error);
          }
        } else {
          console.warn("No raw password found in ephemeral storage. Skipping server save.");
        }
      } catch (e) {
        console.warn("Saving password to server failed:", e.message || e);
      }

      // clear ephemeral password
      tempPasswordRef.current = null;

      setLoading(false);
      navigate("/register");
    } catch (e) {
      console.warn("User save failed:", e);
      setError("Profilni saqlashda xatolik yuz berdi");
      setLoading(false);
    }
  };

  const resetAll = () => {
    setStep(1);
    setPassword("");
    setSecurity("");
    setSecurityConfirm("");
    setPendingUser(null);
    setError("");
    tempPasswordRef.current = null;
  };

  function renderTitle() {
    if (mode === "login") return step === 1 ? "Tizimga kirish" : "Ikkinchi tekshiruv";
    return step === 1 ? "Yangi profil yaratish" : "Esda qoladigan so'zni tasdiqlash";
  }

  // draggable decorative orb (UI-only)
  const imgRef = useRef(null);
  const [imgPos, setImgPos] = useState({ x: 56, y: 120 });
  const dragRef = useRef({ dragging: false, offsetX: 0, offsetY: 0 });

  useEffect(() => {
    function onPointerMove(e) {
      if (!dragRef.current.dragging) return;
      setImgPos({ x: e.clientX - dragRef.current.offsetX, y: e.clientY - dragRef.current.offsetY });
    }
    function onPointerUp() {
      dragRef.current.dragging = false;
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  function startDrag(e) {
    const rect = imgRef.current?.getBoundingClientRect();
    const offsetX = e.clientX - (rect?.left || 0);
    const offsetY = e.clientY - (rect?.top || 0);
    dragRef.current = { dragging: true, offsetX, offsetY };
    imgRef.current?.setPointerCapture?.(e.pointerId);
  }

  function stopDrag(e) {
    dragRef.current.dragging = false;
    imgRef.current?.releasePointerCapture?.(e.pointerId);
  }

  return (
    <div className="w-screen h-screen overflow-hidden font-sans bg-black">
      <div className="flex h-full">

        {/* LEFT — decorative hero */}
        <aside className="flex-1 hidden md:flex items-center justify-center relative bg-gradient-to-br from-black via-[#0b0210] to-[#170018]">
          <div className="p-12 max-w-lg text-center">
            <div className="inline-flex items-center justify-center w-28 h-28 rounded-full bg-gradient-to-tr from-purple-600 to-violet-700 shadow-2xl mx-auto">
              <svg width="44" height="44" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L2 7l10 5 10-5-10-5z" fill="#070707" opacity="0.9"/>
              </svg>
            </div>

            <h2 className="mt-6 text-4xl font-extrabold text-transparent bg-clip-text bg-gradient-to-br from-purple-300 to-white">Level99</h2>
            <p className="mt-4 text-sm text-purple-200/70">O'yin, kod va g'ayrat — hammasi bitta joyda. Yarating, sinab ko'ring, rivojlaning.</p>

            <div
              ref={imgRef}
              onPointerDown={startDrag}
              onPointerUp={stopDrag}
              style={{
                position: 'absolute',
                left: imgPos.x,
                top: imgPos.y,
                width: 120,
                height: 120,
                borderRadius: 9999,
                transform: 'translate(-50%,-50%)',
                boxShadow: '0 20px 50px rgba(107,33,168,0.35)',
                cursor: dragRef.current.dragging ? 'grabbing' : 'grab',
                touchAction: 'none',
              }}
              className="pointer-events-auto"
            >
              <div className="w-full h-full rounded-full" style={{ background: 'radial-gradient(circle at 30% 30%, rgba(167,139,250,0.9), rgba(88,24,163,0.7) 40%, rgba(15,7,30,0.6) 100%)' }} />
            </div>

            <svg className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="none" viewBox="0 0 800 600" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="g1" x1="0" x2="1">
                  <stop offset="0%" stopColor="#6b21a8" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <rect x="0" y="0" width="800" height="600" fill="url(#g1)" />
            </svg>
          </div>
        </aside>

        {/* SEAM */}
        <div className="flex items-center justify-center" style={{ width: 8 }}>
          <div className="h-3/4 w-1 rounded-full animate-seam" />
        </div>

        {/* RIGHT — form */}
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="w-full max-w-md bg-gradient-to-br from-[#0b0210] via-[#12021a] to-[#08020a] border border-purple-800/40 rounded-2xl p-8 shadow-2xl">

            <div className="flex items-center justify-between mb-6">
              <div>
                <div className="text-lg font-semibold text-purple-100">{renderTitle()}</div>
                <div className="text-xs text-purple-300/60">{mode === 'login' ? 'Profilingizga kiring' : 'Yangi profil yarating'}</div>
              </div>

              <div>
                <button
                  onClick={() => { setMode((m) => (m === "login" ? "create" : "login")); resetAll(); }}
                  className="text-sm px-3 py-1 rounded-md bg-transparent border border-purple-700/40 text-purple-100 hover:bg-purple-800/20"
                >
                  {mode === "login" ? "Yangi profil" : "Mavjud hisob"}
                </button>
              </div>
            </div>

            {step === 1 && (
              <form
                onSubmit={(e) => {
                  if (mode === "login") handleLoginCreds(e);
                  else handleCreateStep1(e);
                }}
                className="space-y-4"
              >
                <label className="block text-sm">
                  <div className="mb-1 text-xs text-purple-200/70">Foydalanuvchi</div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-purple-300"><FaUserAlt /></span>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="username"
                      className="w-full pl-10 pr-3 py-2 rounded-lg border border-transparent bg-black/40 text-purple-50 outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                </label>

                <label className="block text-sm">
                  <div className="mb-1 text-xs text-purple-200/70">Parol</div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-purple-300"><FaLock /></span>
                    <input
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      type={showPassword ? "text" : "password"}
                      placeholder="Parol"
                      className="w-full pl-10 pr-10 py-2 rounded-lg border border-transparent bg-black/40 text-purple-50 outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-purple-200/80">
                      {showPassword ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                </label>

                {mode === "create" && (
                  <label className="block text-sm">
                    <div className="mb-1 text-xs text-purple-200/70">Esda qoladigan so'z</div>
                    <input
                      value={security}
                      onChange={(e) => setSecurity(e.target.value)}
                      placeholder="Esda qoladigan so'zni kiriting"
                      className="w-full py-2 rounded-lg border border-transparent bg-black/40 text-purple-50 outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </label>
                )}

                <div className="flex items-center justify-between text-sm text-purple-200/70">
                  <label className="flex items-center gap-2 text-purple-200/70">
                    <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="rounded bg-black/20" /> <span>Meni eslab qol</span>
                  </label>
                  <div className="text-xs text-purple-300/60">Demo: <span className="font-medium text-purple-100">demo/demo123</span></div>
                </div>

                {error && <div className="text-red-400 text-sm">{error}</div>}

                <div className="flex gap-3">
                  <button type="submit" disabled={loading} className="flex-1 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white font-medium shadow">
                    {loading ? "Ishlanyapti..." : mode === "login" ? "Kirish" : "Keyingi"}
                  </button>

                  <button type="button" onClick={() => { setMode(mode === "login" ? "create" : "login"); resetAll(); }} className="px-4 py-2 rounded-lg border border-purple-700/30 text-purple-200/80">
                    {mode === "login" ? "Yangi profil" : "Mavjud"}
                  </button>
                </div>
              </form>
            )}

            {step === 2 && (
              <form
                onSubmit={(e) => {
                  if (mode === "login") handleLoginSecurity(e);
                  else handleCreateConfirm(e);
                }}
                className="space-y-4"
              >
                <div className="text-sm text-purple-200/70">
                  {mode === "login"
                    ? "Iltimos ro'yxatda qoldirgan esda qoladigan so'zni kiriting."
                    : "Avval kiritgan esda qoladigan so'zni tasdiqlang."}
                </div>

                <label className="block text-sm">
                  <div className="mb-1 text-xs text-purple-200/70">Esda qoladigan so'z</div>
                  <input
                    value={securityConfirm}
                    onChange={(e) => setSecurityConfirm(e.target.value)}
                    placeholder="Esda qoladigan so'zni kiriting"
                    className="w-full py-2 rounded-lg border border-transparent bg-black/40 text-purple-50 outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </label>

                {error && <div className="text-red-400 text-sm">{error}</div>}

                <div className="flex gap-3">
                  <button type="submit" disabled={loading} className="flex-1 py-2 rounded-lg bg-gradient-to-r from-green-500 to-emerald-500 text-white font-medium">
                    {mode === "login" ? (loading ? "Tekshirilmoqda..." : "Tasdiqlash va kirish") : (loading ? "Saqlanmoqda..." : "Tasdiqlash va davom etish")}
                  </button>

                  <button type="button" onClick={() => { resetAll(); }} className="px-4 py-2 rounded-lg border border-purple-700/30 text-purple-200/80">
                    Orqaga
                  </button>
                </div>
              </form>
            )}

          </div>
        </main>
      </div>

      <style>{`
        .seam { display:flex; align-items:center; justify-content:center; }
        .seam > div { background: linear-gradient(180deg, rgba(124,58,237,0.95), rgba(99,102,241,0.9)); box-shadow: 0 6px 24px rgba(99,102,241,0.12); }
        @keyframes seamPulse { 0% { transform: scaleY(0.9); opacity: 0.8 } 50% { transform: scaleY(1.15); opacity: 1 } 100% { transform: scaleY(0.9); opacity: 0.8 } }
        .animate-seam { animation: seamPulse 1.6s ease-in-out infinite; width:6px; }

        /* subtle glass for inputs on non-tailwind setups */
        input::placeholder { color: rgba(255,255,255,0.4); }

        @media (max-width: 768px) {
          aside { display: none !important; }
        }
      `}</style>
    </div>
  );
}
