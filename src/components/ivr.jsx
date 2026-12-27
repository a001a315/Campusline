import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Phone,
  PhoneOff,
  Volume2,
  VolumeX,
  RotateCcw,
  CheckCircle2,
  Clock,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "../router.jsx";
import { api, useData, Load, Avatar } from "./shared.jsx";

const DTMF_FREQS = {
  "1": [697, 1209],
  "2": [697, 1336],
  "3": [697, 1477],
};

function playDtmf(key) {
  try {
    const pair = DTMF_FREQS[key];
    if (!pair) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const gain = ctx.createGain();
    gain.gain.value = 0.08;
    gain.connect(ctx.destination);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.frequency.value = pair[0];
    osc2.frequency.value = pair[1];
    osc1.connect(gain);
    osc2.connect(gain);
    osc1.start();
    osc2.start();
    setTimeout(() => {
      osc1.stop();
      osc2.stop();
      void ctx.close();
    }, 180);
  } catch {
    // Ignore audio context restrictions
  }
}

const HOLD_PROMPT =
  "Please stay on the line. We will connect you to the next available representative shortly.";

let activeUtterance = null;
let speakTimer = null;

function pickBestVoice() {
  if (typeof window === "undefined" || !("speechSynthesis" in window))
    return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const preferred = [
    /neerja/i,
    /aria/i,
    /jenny/i,
    /google.*english/i,
    /samantha/i,
    /serena/i,
    /zira/i,
    /heera/i,
    /natural/i,
    /neural/i,
  ];
  for (const re of preferred) {
    const match = voices.find((v) => re.test(v.name) && /^en/i.test(v.lang));
    if (match) return match;
  }
  return (
    voices.find((v) => /^en-IN/i.test(v.lang)) ||
    voices.find((v) => /^en-(GB|US)/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    voices[0]
  );
}

function stopVoice() {
  if (speakTimer) {
    clearTimeout(speakTimer);
    speakTimer = null;
  }
  activeUtterance = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

function speakPrompt(text, enabled) {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window))
    return;
  const synth = window.speechSynthesis;
  const wasActive = synth.speaking || synth.pending;
  stopVoice();

  const run = () => {
    try {
      if (synth.paused) synth.resume();
      const utter = new SpeechSynthesisUtterance(text);
      const voice = pickBestVoice();
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
      } else {
        utter.lang = "en-IN";
      }
      utter.rate = 1.05;
      utter.pitch = 1;
      utter.volume = 1;
      utter.onend = () => {
        if (activeUtterance === utter) activeUtterance = null;
      };
      utter.onerror = () => {
        if (activeUtterance === utter) activeUtterance = null;
      };
      // Hold a module reference so Chromium doesn't GC the utterance mid-sentence
      activeUtterance = utter;
      synth.speak(utter);
    } catch {
      // Ignore speech synthesis restrictions
    }
  };

  if (wasActive) {
    speakTimer = setTimeout(run, 120);
  } else {
    run();
  }
}

export default function IvrLine() {
  const client = useQueryClient();
  const { data: ivr, error, refetch } = useData("calling/ivr", 4000);

  const [callerName, setCallerName] = useState("Riya Sharma");
  const [callerPhone, setCallerPhone] = useState("+919876500123");
  const [voiceOn, setVoiceOn] = useState(true);
  const [phase, setPhase] = useState("ready"); // ready | menu | routing | routed | busy
  const [pressedKey, setPressedKey] = useState("");
  const [result, setResult] = useState(null);
  const [callbackSaving, setCallbackSaving] = useState(false);

  const routeTimerRef = useRef(null);

  // Preload browser speech voices immediately so first prompt uses a clean voice
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", onVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", onVoices);
      if (routeTimerRef.current) clearTimeout(routeTimerRef.current);
      stopVoice();
    };
  }, []);

  // Physical keyboard support for IVR menu (press 1, 2, or 3)
  useEffect(() => {
    if (phase !== "menu") return;
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        e.preventDefault();
        void selectKey(e.key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!ivr) return <Load error={error} retry={refetch} />;

  const startIvr = () => {
    if (!callerPhone.trim()) {
      toast.error("Enter a caller phone number first");
      return;
    }
    setResult(null);
    setPressedKey("");
    setPhase("menu");
    speakPrompt(ivr.greeting, voiceOn);
  };

  const replayVoice = () => {
    speakPrompt(ivr.greeting, true);
  };

  const selectKey = async (key) => {
    if (phase !== "menu") return;
    playDtmf(key);
    setPressedKey(key);
    setPhase("routing");

    // Speak ONLY the clean hold message and never interrupt it while routing
    speakPrompt(HOLD_PROMPT, voiceOn);

    routeTimerRef.current = setTimeout(async () => {
      try {
        const res = await api("calling/ivr/route", {
          key,
          phone: callerPhone.trim(),
          name: callerName.trim() || undefined,
        });
        setResult(res);
        void client.invalidateQueries();
        setPhase(res.routed ? "routed" : "busy");
      } catch (e) {
        toast.error(e.message);
        setPhase("menu");
      }
    }, 900);
  };

  const requestCallback = async () => {
    if (!pressedKey) return;
    setCallbackSaving(true);
    try {
      const r = await api("calling/ivr/callback", {
        key: pressedKey,
        phone: callerPhone.trim(),
        name: callerName.trim() || undefined,
      });
      toast.success(`Callback queued for ${r.department} (${r.assignedTo})`);
      void client.invalidateQueries();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setCallbackSaving(false);
    }
  };

  const endIvr = async () => {
    if (result?.call?.id) {
      try {
        await api("calling/ivr/end", { callId: result.call.id });
        void client.invalidateQueries();
      } catch {
        // Ignore if employee already ended the call
      }
    }
    stopVoice();
    setPhase("ready");
    setResult(null);
    setPressedKey("");
  };

  return (
    <div className="calling-page">
      <div className="ivr-grid">
        {/* LEFT: AUTOMATED IVR CALLER SIMULATOR */}
        <section className="panel ivr-panel">
          <div className="ivr-head">
            <div>
              <h2>Automated IVR Menu</h2>
              <small>Press 1, 2, or 3 to route to a free employee line</small>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setVoiceOn((v) => {
                  if (v) stopVoice();
                  return !v;
                });
              }}
            >
              {voiceOn ? <Volume2 /> : <VolumeX />}
              {voiceOn ? "Voice on" : "Muted"}
            </button>
          </div>

          {phase === "ready" && (
            <div className="ivr-body">
              <div className="two">
                <label>
                  Caller name
                  <input
                    type="text"
                    value={callerName}
                    onChange={(e) => setCallerName(e.target.value)}
                    placeholder="e.g. Riya Sharma"
                  />
                </label>
                <label>
                  Caller phone
                  <input
                    type="tel"
                    value={callerPhone}
                    onChange={(e) => setCallerPhone(e.target.value)}
                    placeholder="+91 98765 00123"
                  />
                </label>
              </div>

              <div className="ivr-script-box">
                <small>Automated greeting script</small>
                <p>&ldquo;{ivr.greeting}&rdquo;</p>
              </div>

              <div className="ivr-menu-preview">
                {ivr.departments.map((d) => (
                  <div key={d.key} className="ivr-preview-row">
                    <span className="ivr-key-chip">{d.key}</span>
                    <strong>{d.label}</strong>
                    <span
                      className={`badge ${d.freeLines > 0 ? "answered" : "busy"}`}
                    >
                      {d.freeLines}/{d.totalLines} free
                    </span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="call-launch-btn"
                onClick={startIvr}
              >
                <Phone />
                Call IVR Desk
              </button>
            </div>
          )}

          {phase === "menu" && (
            <div className="ivr-body">
              <div className="live-pill">
                <span className="live-pulse" />
                IVR voice active · Waiting for key press
              </div>

              <div className="ivr-script-box">
                <div className="ivr-script-head">
                  <small>Speaking prompt</small>
                  <button type="button" className="link" onClick={replayVoice}>
                    <RotateCcw /> Replay voice
                  </button>
                </div>
                <p>&ldquo;{ivr.greeting}&rdquo;</p>
              </div>

              <div className="ivr-options">
                {ivr.departments.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    className="ivr-option-btn"
                    onClick={() => void selectKey(d.key)}
                  >
                    <span className="ivr-key-big">{d.key}</span>
                    <div className="ivr-option-text">
                      <strong>{d.label}</strong>
                      <small>{d.prompt}</small>
                    </div>
                    <span
                      className={`badge ${d.freeLines > 0 ? "answered" : "missed"}`}
                    >
                      {d.freeLines > 0 ? `${d.freeLines} free` : "All busy"}
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="call-end-btn"
                onClick={endIvr}
              >
                <PhoneOff />
                Cancel Call
              </button>
            </div>
          )}

          {phase === "routing" && (
            <div className="ivr-body ivr-center">
              <div className="live-pill dialing">
                <span className="live-pulse" />
                Routing Press {pressedKey}…
              </div>
              <h3>{HOLD_PROMPT}</h3>
            </div>
          )}

          {phase === "routed" && result?.routed && (
            <div className="ivr-body ivr-center">
              <div className="ivr-success-icon">
                <CheckCircle2 />
              </div>
              <span className="badge answered">
                Press {result.department.key} · {result.department.name}
              </span>
              <h3>Routed to {result.agent.name}</h3>
              <p>
                Automatically selected free line{" "}
                <strong>Ext {result.agent.extension}</strong> for caller{" "}
                <strong>{result.call.contact.name}</strong>.
              </p>
              <div className="ivr-routed-card">
                <Avatar name={result.agent.name} circle />
                <div>
                  <strong>{result.agent.name}</strong>
                  <small>
                    {result.department.name} · Ext {result.agent.extension} ·{" "}
                    {result.agent.email}
                  </small>
                </div>
              </div>
              <div className="wrapup-actions" style={{ justifyContent: "center" }}>
                <Link className="primary" href="/calling">
                  Open Web Calling <ArrowRight />
                </Link>
                <button type="button" className="btn" onClick={endIvr}>
                  <PhoneOff />
                  End &amp; free line
                </button>
              </div>
            </div>
          )}

          {phase === "busy" && result && (
            <div className="ivr-body ivr-center">
              <span className="badge missed">All lines busy</span>
              <h3>{result.department.name} lines are busy</h3>
              <p>{result.message}</p>
              <div className="wrapup-actions" style={{ justifyContent: "center" }}>
                <button
                  type="button"
                  className="primary"
                  disabled={callbackSaving}
                  onClick={requestCallback}
                >
                  <Clock />
                  {callbackSaving ? "Queuing…" : "Request callback"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPhase("menu")}
                >
                  Choose another section
                </button>
                <button type="button" className="btn" onClick={endIvr}>
                  Hang up
                </button>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT: LIVE DEPARTMENT FREE / BUSY LINES */}
        <section className="panel ivr-panel">
          <div className="ivr-head">
            <div>
              <h2>Live Department Lines</h2>
              <small>Automatic free-line selection skips busy employees</small>
            </div>
          </div>

          <div className="ivr-depts-stack">
            {ivr.departments.map((d) => (
              <div key={d.key} className="ivr-dept-card">
                <div className="ivr-dept-head">
                  <div className="ivr-dept-title">
                    <span className="ivr-key-chip">{d.key}</span>
                    <strong>{d.label}</strong>
                  </div>
                  <span
                    className={`badge ${d.freeLines > 0 ? "answered" : "missed"}`}
                  >
                    {d.freeLines} free of {d.totalLines}
                  </span>
                </div>
                <div className="ivr-line-list">
                  {d.lines.map((line) => (
                    <div key={line.userId} className="ivr-line-row">
                      <div className="ivr-line-person">
                        <span
                          className={`calling-dot ${
                            line.status === "Free"
                              ? "ready"
                              : line.status === "Busy"
                                ? "offline"
                                : "muted"
                          }`}
                        />
                        <div>
                          <strong>{line.name}</strong>
                          <small>
                            Ext {line.extension} · {line.email}
                          </small>
                        </div>
                      </div>
                      <span
                        className={`badge ${
                          line.status === "Free"
                            ? "answered"
                            : line.status === "Busy"
                              ? "pending"
                              : ""
                        }`}
                      >
                        {line.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
