import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Phone,
  PhoneOff,
  PhoneMissed,
  PhoneOutgoing,
  PhoneIncoming,
  Mic,
  MicOff,
  Pause,
  Play,
  Delete,
  CalendarPlus,
  ExternalLink,
  Clock,
  CheckCircle2,
  Grid3x3,
  User,
  RotateCcw,
  Radio,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "../router.jsx";
import { duration } from "./core.js";
import {
  useApp,
  useData,
  useDelay,
  api,
  Avatar,
  Badge,
  Load,
  date,
} from "./shared.jsx";

const KEYS = [
  ["1", ""],
  ["2", "ABC"],
  ["3", "DEF"],
  ["4", "GHI"],
  ["5", "JKL"],
  ["6", "MNO"],
  ["7", "PQRS"],
  ["8", "TUV"],
  ["9", "WXYZ"],
  ["*", ""],
  ["0", "+"],
  ["#", ""],
];

const DISPOSITIONS = [
  "Open",
  "Contacted",
  "Callback",
  "Interested",
  "Not interested",
  "Resolved",
];

const OUTCOMES = ["Answered", "Busy", "Missed", "Failed"];

function clampIndianPhone(val) {
  if (!/^[0-9+\s()-]*$/.test(val)) return val;
  const trimmed = val.trim();
  const digits = val.replace(/\D/g, "");
  if (trimmed.startsWith("+91")) {
    return "+91" + digits.slice(2, 12);
  }
  if (trimmed.startsWith("+")) {
    return "+" + digits.slice(0, 12);
  }
  return digits.slice(0, 10);
}

function subscriberDigits(val) {
  const trimmed = (val || "").trim();
  const digits = trimmed.replace(/\D/g, "");
  return trimmed.startsWith("+91") ? digits.slice(2) : digits;
}

export default function WebCalling() {
  const { me, open } = useApp();
  const client = useQueryClient();
  const { data: ws, error, refetch } = useData("calling/workspace", 3500);

  const [queueTab, setQueueTab] = useState("Callbacks");
  const [phone, setPhone] = useState("");
  const [callerName, setCallerName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [followUpId, setFollowUpId] = useState("");
  const [selectedContact, setSelectedContact] = useState(null);
  const [searchFocused, setSearchFocused] = useState(false);

  // Active call lifecycle: idle | dialing | active | wrapup
  const [stage, setStage] = useState("idle");
  const [activeCall, setActiveCall] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [onHold, setOnHold] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pressedKey, setPressedKey] = useState("");
  const flashTimerRef = useRef(null);

  // Wrap-up fields
  const [outcome, setOutcome] = useState("Answered");
  const [disposition, setDisposition] = useState("Contacted");
  const [notes, setNotes] = useState("");
  const [completeFollowUp, setCompleteFollowUp] = useState(true);
  const [saving, setSaving] = useState(false);

  const searchRef = useRef(null);
  const dialTimerRef = useRef(null);
  const callTimerRef = useRef(null);

  const query = useDelay(phone.trim());
  const { data: lookup } = useData(
    query.length >= 1 ? "calling/contacts?q=" + encodeURIComponent(query) : "",
  );
  const selectedLookup = useData(
    selectedContact?.phone
      ? "calling/contacts?q=" + encodeURIComponent(selectedContact.phone)
      : "",
  ).data;
  const activeProfile =
    selectedLookup?.items?.find((x) => x.phone === selectedContact?.phone) ||
    selectedContact;

  // Read optional URL params (?phone=...&name=...&followUpId=...) for quick redial
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get("phone");
    const n = params.get("name");
    const f = params.get("followUpId");
    if (p) setPhone(p);
    if (n) setCallerName(n);
    if (f) setFollowUpId(f);
    if (p) setSelectedContact({ phone: p, name: n || p });
  }, []);

  // Close contact dropdown when clicking outside
  useEffect(() => {
    const onDown = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (dialTimerRef.current) clearTimeout(dialTimerRef.current);
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Physical keyboard support for Web Dialer (0-9, *, #, +, Backspace, Enter)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.target?.isContentEditable) return;

      const k = e.key;
      if (stage === "idle") {
        if (/^[0-9+]$/.test(k)) {
          e.preventDefault();
          setPhone((prev) => clampIndianPhone(prev + k));
          setSearchFocused(false);
          const btnKey = k === "+" ? "0" : k;
          setPressedKey(btnKey);
          if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
          flashTimerRef.current = setTimeout(() => setPressedKey(""), 150);
        } else if (k === "Backspace") {
          e.preventDefault();
          setPhone((prev) => prev.slice(0, -1));
        } else if (
          k === "Enter" &&
          tag !== "BUTTON" &&
          subscriberDigits(phone).length === 10 &&
          ws?.capabilities?.webCalling
        ) {
          e.preventDefault();
          void startCall();
        }
      } else if (stage === "active" && /^[0-9*#]$/.test(k)) {
        setPressedKey(k);
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        flashTimerRef.current = setTimeout(() => setPressedKey(""), 150);
        toast.info(`DTMF tone ${k}`);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Live call duration timer
  useEffect(() => {
    if (stage === "active" && !onHold) {
      callTimerRef.current = setInterval(() => {
        setElapsed((s) => s + 1);
      }, 1000);
    } else if (callTimerRef.current) {
      clearInterval(callTimerRef.current);
    }
    return () => {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
    };
  }, [stage, onHold]);

  const loadCaller = (contact, opts = {}) => {
    if (stage === "dialing" || stage === "active") return;
    setPhone(contact.phone || "");
    setCallerName(contact.name || "");
    setPurpose(opts.purpose || "");
    setFollowUpId(opts.followUpId || "");
    setSelectedContact(contact);
    setSearchFocused(false);
    if (stage === "wrapup") resetCall();
  };

  const resetCall = () => {
    if (dialTimerRef.current) clearTimeout(dialTimerRef.current);
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    setStage("idle");
    setActiveCall(null);
    setElapsed(0);
    setMuted(false);
    setOnHold(false);
    setShowKeypad(false);
    setOutcome("Answered");
    setDisposition("Contacted");
    setNotes("");
    setCompleteFollowUp(true);
  };

  const startCall = async (overrideContact, overrideOpts) => {
    const targetPhone = (overrideContact?.phone ?? phone).trim();
    const targetName = (overrideContact?.name ?? callerName).trim();
    const targetPurpose = overrideContact
      ? overrideOpts?.purpose || ""
      : purpose.trim();
    const targetFollowUpId = overrideContact
      ? overrideOpts?.followUpId || ""
      : followUpId;

    if (!targetPhone) {
      toast.error("Enter a phone number to place a call");
      return;
    }
    if (subscriberDigits(targetPhone).length !== 10) {
      toast.error("Enter a valid 10-digit Indian phone number");
      return;
    }

    if (overrideContact) {
      setPhone(targetPhone);
      setCallerName(targetName);
      setPurpose(targetPurpose);
      setFollowUpId(targetFollowUpId || "");
      setSelectedContact(overrideContact);
    }

    setStarting(true);
    try {
      const created = await api("calls/initiate", {
        phone: targetPhone,
        name: targetName || undefined,
        purpose: targetPurpose || undefined,
        followUpId: targetFollowUpId || undefined,
      });
      setActiveCall(created);
      setSelectedContact(created.contact);
      setCallerName(created.contact.name);
      setNotes(targetPurpose || "");
      setElapsed(0);
      setMuted(false);
      setOnHold(false);
      setShowKeypad(false);
      setStage("dialing");
      setSearchFocused(false);
      void client.invalidateQueries();

      dialTimerRef.current = setTimeout(() => {
        setStage("active");
      }, 1100);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setStarting(false);
    }
  };

  const endCall = () => {
    if (dialTimerRef.current) clearTimeout(dialTimerRef.current);
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    const connected = stage === "active" && elapsed > 0;
    setOutcome(connected ? "Answered" : "Missed");
    setDisposition(connected ? "Contacted" : "Callback");
    setStage("wrapup");
    // Automatically switch live line back to Free when call ends
    void api("calling/line-status", { status: "Free" })
      .then(() => client.invalidateQueries())
      .catch(() => {});
  };

  const saveWrapUp = async (e) => {
    e.preventDefault();
    if (!activeCall) return;
    setSaving(true);
    try {
      await api("calls/" + activeCall.id + "/complete", {
        status: outcome,
        duration: outcome === "Answered" ? elapsed : 0,
        disposition,
        notes,
        followUpId: followUpId || undefined,
        completeFollowUp: Boolean(followUpId && completeFollowUp),
      });
      toast.success("Call saved to your history");
      void client.invalidateQueries();
      setFollowUpId("");
      setPurpose("");
      resetCall();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const pressKey = (k) => {
    if (!/^[0-9]$/.test(k)) return;
    setPhone((prev) => clampIndianPhone(prev + k));
    setSearchFocused(false);
  };

  const answerIvrCall = async (incoming) => {
    try {
      const answered = await api("calling/ivr/answer", { callId: incoming.id });
      const meta = incoming.metadata || {};
      setActiveCall(answered);
      setSelectedContact(answered.contact);
      setPhone(answered.contact.phone);
      setCallerName(answered.contact.name);
      setPurpose(
        meta.dtmfKey
          ? `IVR Press ${meta.dtmfKey} · ${answered.department?.name || meta.departmentName}`
          : answered.notes || "",
      );
      setNotes(answered.notes || "");
      setElapsed(0);
      setMuted(false);
      setOnHold(false);
      setShowKeypad(false);
      setStage("active");
      void client.invalidateQueries();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const declineIvrCall = async (incoming) => {
    try {
      await api("calls/" + incoming.id + "/complete", {
        status: "Missed",
        duration: 0,
        disposition: "Callback",
        notes: "Incoming IVR call declined by employee.",
      });
      toast.info("Call declined · your line is free again");
      void client.invalidateQueries();
    } catch (e) {
      toast.error(e.message);
    }
  };

  if (!ws) return <Load error={error} retry={refetch} />;

  const {
    capabilities,
    stats,
    recentCalls,
    missedCalls,
    callbacks,
    myLine,
    incomingCall,
  } = ws;
  const canCall = capabilities.webCalling;
  const serverStatus = myLine?.status || "Free";
  const myStatus =
    stage === "dialing" || stage === "active" ? "Busy" : serverStatus;
  const matches = lookup?.items || [];

  const queueItems =
    queueTab === "Callbacks"
      ? callbacks
      : queueTab === "Missed"
        ? missedCalls
        : recentCalls;

  return (
    <div className="calling-page">
      <section className="calling-topbar">
        <div className="calling-stats">
          <div className="calling-stat">
            <span>Today&apos;s calls</span>
            <strong>{stats.todayCalls}</strong>
          </div>
          <div className="calling-stat">
            <span>Answered</span>
            <strong className="green">{stats.todayAnswered}</strong>
          </div>
          <div className="calling-stat">
            <span>Missed</span>
            <strong className="red">{stats.todayMissed}</strong>
          </div>
          <div className="calling-stat">
            <span>Pending callbacks</span>
            <strong>{stats.pendingCallbacks}</strong>
          </div>
        </div>
        <div className="calling-topbar-right">
          <div
            className={`auto-status-pill is-${myStatus.toLowerCase()}`}
            role="status"
            aria-live="polite"
            title="Automatically switches between Free, Busy, and Offline"
          >
            <span
              className={`calling-dot ${
                myStatus === "Free"
                  ? "ready"
                  : myStatus === "Busy"
                    ? "offline"
                    : "muted"
              }`}
            />
            <strong>{myStatus}</strong>
          </div>
          <Link className="btn" href="/ivr">
            <Radio />
            IVR Menu
          </Link>
          <div className="calling-status-pill">
            <span>
              {myLine?.extension ? `Ext ${myLine.extension}` : capabilities.provider}
            </span>
          </div>
        </div>
      </section>

      {incomingCall && stage === "idle" && (
        <section className="incoming-ring-card" role="alert">
          <div className="incoming-ring-left">
            <span className="live-pill">
              <span className="live-pulse" />
              Incoming IVR · Press {incomingCall.metadata?.dtmfKey || "–"} ·{" "}
              {incomingCall.department?.name}
            </span>
            <div>
              <strong>{incomingCall.contact.name}</strong>
              <small>
                {incomingCall.contact.phone} · Routed to your free line (Ext{" "}
                {incomingCall.metadata?.extension || myLine?.extension})
              </small>
            </div>
          </div>
          <div className="actions">
            <button
              type="button"
              className="primary"
              onClick={() => void answerIvrCall(incomingCall)}
            >
              <Phone />
              Answer Call
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void declineIvrCall(incomingCall)}
            >
              <PhoneOff />
              Decline
            </button>
          </div>
        </section>
      )}

      <div className="calling-grid">
        {/* LEFT COLUMN: COMMUNICATION QUEUE */}
        <section className="panel calling-col">
          <div className="calling-col-head">
            <h2>Queue</h2>
            <div className="pill-toggle" role="tablist" aria-label="Call queue">
              {[
                ["Callbacks", callbacks.length],
                ["Missed", missedCalls.length],
                ["Recent", recentCalls.length],
              ].map(([label, count]) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={queueTab === label}
                  className={queueTab === label ? "active" : ""}
                  onClick={() => setQueueTab(label)}
                >
                  {label}
                  {count > 0 && label !== "Recent" ? ` ${count}` : ""}
                </button>
              ))}
            </div>
          </div>

          <div className="calling-queue">
            {!queueItems.length ? (
              <p className="empty">
                No {queueTab.toLowerCase()} in your queue right now.
              </p>
            ) : queueTab === "Callbacks" ? (
              callbacks.map((t) => {
                const overdue = new Date(t.due) < new Date();
                const selected = selectedContact?.phone === t.contact.phone;
                return (
                  <div
                    key={t.id}
                    className={`queue-row ${selected ? "selected" : ""}`}
                    onClick={() =>
                      loadCaller(t.contact, {
                        purpose: t.title,
                        followUpId: t.id,
                      })
                    }
                  >
                    <Avatar name={t.contact.name} />
                    <div className="queue-info">
                      <strong>{t.contact.name}</strong>
                      <small>{t.title}</small>
                      <span className={`queue-time ${overdue ? "red" : ""}`}>
                        <Clock />
                        {overdue ? "Overdue · " : ""}
                        {date(t.due)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="queue-call-btn"
                      title={`Call ${t.contact.name}`}
                      aria-label={`Call ${t.contact.name}`}
                      disabled={!canCall || stage === "dialing" || stage === "active"}
                      onClick={(e) => {
                        e.stopPropagation();
                        void startCall(t.contact, {
                          purpose: t.title,
                          followUpId: t.id,
                        });
                      }}
                    >
                      <Phone />
                    </button>
                  </div>
                );
              })
            ) : (
              queueItems.map((c) => {
                const selected = selectedContact?.phone === c.contact.phone;
                return (
                  <div
                    key={c.id}
                    className={`queue-row ${selected ? "selected" : ""}`}
                    onClick={() => loadCaller(c.contact)}
                  >
                    <Avatar name={c.contact.name} />
                    <div className="queue-info">
                      <strong>{c.contact.name}</strong>
                      <small>{c.contact.phone}</small>
                      <span className="queue-time">
                        {c.direction === "Incoming" ? (
                          <PhoneIncoming />
                        ) : (
                          <PhoneOutgoing />
                        )}
                        {date(c.startedAt)}
                        {c.duration > 0 ? ` · ${duration(c.duration)}` : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="queue-call-btn"
                      title={`Call ${c.contact.name}`}
                      aria-label={`Call ${c.contact.name}`}
                      disabled={!canCall || stage === "dialing" || stage === "active"}
                      onClick={(e) => {
                        e.stopPropagation();
                        void startCall(c.contact);
                      }}
                    >
                      <Phone />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* CENTER COLUMN: WEB DIALER / ACTIVE CALL / POST-CALL LOG */}
        <section className="panel calling-col calling-center">
          {stage === "idle" && (
            <div className="dialer">
              <div className="dialer-head">
                <h2>Web Dialer</h2>
                {followUpId && (
                  <span className="badge medium">Callback selected</span>
                )}
              </div>

              <div className="dialer-input-wrap" ref={searchRef}>
                <div className="dialer-label-row">
                  <label className="dialer-label" htmlFor="dialer-phone">
                    Phone number or caller name
                  </label>
                  {/^[0-9+\s()-]+$/.test(phone) && (
                    <small
                      className={
                        subscriberDigits(phone).length === 10
                          ? "green"
                          : ""
                      }
                    >
                      {subscriberDigits(phone).length}/10 digits
                    </small>
                  )}
                </div>
                <div className="dialer-phone-row">
                  <input
                    id="dialer-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="10-digit number (e.g. 9876543210)"
                    value={phone}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setPhone(clampIndianPhone(e.target.value));
                      setSearchFocused(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canCall && phone.trim()) {
                        e.preventDefault();
                        void startCall();
                      }
                    }}
                  />
                  {phone && (
                    <button
                      type="button"
                      className="dialer-clear"
                      aria-label="Backspace"
                      title="Backspace"
                      onClick={() => setPhone((p) => p.slice(0, -1))}
                    >
                      <Delete />
                    </button>
                  )}
                </div>

                {searchFocused && phone.trim().length >= 1 && matches.length > 0 && (
                  <div className="dialer-suggest" role="listbox">
                    {matches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="dialer-suggest-item"
                        onClick={() => loadCaller(m)}
                      >
                        <Avatar name={m.name} />
                        <div>
                          <strong>{m.name}</strong>
                          <small>{m.phone}</small>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="dialer-fields">
                <label>
                  Caller name (optional)
                  <input
                    type="text"
                    placeholder="e.g. Ananya Rao"
                    value={callerName}
                    onChange={(e) => setCallerName(e.target.value)}
                  />
                </label>
                <label>
                  Call purpose (optional)
                  <input
                    type="text"
                    placeholder="e.g. Fee structure follow-up"
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                  />
                </label>
              </div>

              <div className="dialpad" aria-label="Dial pad">
                {KEYS.map(([digit, letters]) => (
                  <button
                    key={digit}
                    type="button"
                    className={`dialpad-key ${pressedKey === digit ? "is-pressed" : ""}`}
                    onClick={() => pressKey(digit)}
                  >
                    <strong>{digit}</strong>
                    {letters ? <span>{letters}</span> : <span>&nbsp;</span>}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="call-launch-btn"
                disabled={
                  !canCall ||
                  subscriberDigits(phone).length !== 10 ||
                  starting
                }
                onClick={() => void startCall()}
              >
                <Phone />
                {starting
                  ? "Connecting…"
                  : canCall
                    ? "Start Web Call"
                    : "Calling unavailable"}
              </button>

              {!canCall && (
                <small className="dialer-note">{capabilities.note}</small>
              )}
            </div>
          )}

          {(stage === "dialing" || stage === "active") && (
            <div className="live-call">
              <div className={`live-pill ${stage}`}>
                <span className="live-pulse" />
                {stage === "dialing"
                  ? "Calling…"
                  : onHold
                    ? "On hold"
                    : "Connected"}
              </div>

              <div className="live-caller">
                <Avatar name={callerName || phone} circle />
                <h3>{callerName || phone}</h3>
                <p>{activeCall?.contact?.phone || phone}</p>
                {purpose && <span className="live-purpose">{purpose}</span>}
              </div>

              <div className="live-timer">
                {stage === "dialing" ? "Ringing…" : duration(elapsed)}
              </div>

              <div className="live-controls">
                <button
                  type="button"
                  className={`ctrl-btn ${muted ? "is-active" : ""}`}
                  onClick={() => setMuted((m) => !m)}
                >
                  {muted ? <MicOff /> : <Mic />}
                  <span>{muted ? "Unmute" : "Mute"}</span>
                </button>
                <button
                  type="button"
                  className={`ctrl-btn ${onHold ? "is-active" : ""}`}
                  disabled={stage !== "active"}
                  onClick={() => setOnHold((h) => !h)}
                >
                  {onHold ? <Play /> : <Pause />}
                  <span>{onHold ? "Resume" : "Hold"}</span>
                </button>
                <button
                  type="button"
                  className={`ctrl-btn ${showKeypad ? "is-active" : ""}`}
                  onClick={() => setShowKeypad((k) => !k)}
                >
                  <Grid3x3 />
                  <span>Keypad</span>
                </button>
              </div>

              {showKeypad && (
                <div className="dialpad dialpad-compact">
                  {KEYS.map(([digit]) => (
                    <button
                      key={digit}
                      type="button"
                      className={`dialpad-key ${pressedKey === digit ? "is-pressed" : ""}`}
                      onClick={() => toast.info(`DTMF tone ${digit}`)}
                    >
                      <strong>{digit}</strong>
                    </button>
                  ))}
                </div>
              )}

              <label className="live-notes">
                Quick call notes
                <textarea
                  placeholder="Write key details while talking…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              <button type="button" className="call-end-btn" onClick={endCall}>
                <PhoneOff />
                End Call
              </button>
            </div>
          )}

          {stage === "wrapup" && activeCall && (
            <form className="wrapup" onSubmit={saveWrapUp}>
              <div className="wrapup-head">
                <CheckCircle2 className="green" />
                <div>
                  <h2>Log call outcome</h2>
                  <p>
                    {activeCall.contact.name} · {activeCall.contact.phone} ·{" "}
                    {duration(elapsed)}
                  </p>
                </div>
              </div>

              <div className="two">
                <label>
                  Call outcome
                  <select
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                  >
                    {OUTCOMES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Disposition
                  <select
                    value={disposition}
                    onChange={(e) => setDisposition(e.target.value)}
                  >
                    {DISPOSITIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                Call notes
                <textarea
                  placeholder="Summarize the conversation, questions, and next steps…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              {followUpId && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={completeFollowUp}
                    onChange={(e) => setCompleteFollowUp(e.target.checked)}
                  />
                  Mark linked callback as completed
                </label>
              )}

              <div className="wrapup-actions">
                <button type="submit" className="primary" disabled={saving}>
                  {saving ? "Saving…" : "Save call log"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => open({ kind: "task", call: activeCall })}
                >
                  <CalendarPlus />
                  Schedule callback
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void startCall(activeCall.contact)}
                >
                  <RotateCcw />
                  Redial
                </button>
              </div>
            </form>
          )}
        </section>

        {/* RIGHT COLUMN: CALLER INFORMATION */}
        <section className="panel calling-col">
          <div className="calling-col-head">
            <h2>Caller details</h2>
          </div>

          {!activeProfile ? (
            <div className="caller-empty">
              <User />
              <strong>No caller selected</strong>
              <p>
                Pick a callback or recent call from the queue, or enter a number
                to see their conversation history here.
              </p>
            </div>
          ) : (
            <div className="caller-pane">
              <div className="caller-card-head">
                <Avatar name={activeProfile.name || activeProfile.phone} circle />
                <div style={{ minWidth: 0 }}>
                  <strong>{activeProfile.name || activeProfile.phone}</strong>
                  <small>{activeProfile.phone}</small>
                </div>
              </div>

              <div className="caller-mini-stats">
                <div>
                  <span>Calls</span>
                  <strong>
                    {activeProfile._count?.calls ?? activeProfile.calls?.length ?? 0}
                  </strong>
                </div>
                <div>
                  <span>Pending callbacks</span>
                  <strong>
                    {activeProfile._count?.followUps ??
                      activeProfile.followUps?.length ??
                      0}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                className="btn w-full"
                onClick={() =>
                  open({
                    kind: "task",
                    call: activeProfile.calls?.[0] || {
                      contact: activeProfile,
                      employeeId: me.id,
                    },
                  })
                }
              >
                <CalendarPlus />
                Schedule follow-up
              </button>

              {activeProfile.followUps?.length > 0 && (
                <div className="caller-section">
                  <h3>Pending callbacks</h3>
                  <div className="caller-history">
                    {activeProfile.followUps.map((f) => (
                      <div key={f.id} className="caller-history-row">
                        <div>
                          <strong>{f.title}</strong>
                          <small>{date(f.due)}</small>
                        </div>
                        <Badge
                          s={new Date(f.due) < new Date() ? "Overdue" : "Pending"}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="caller-section">
                <h3>Recent conversations</h3>
                {activeProfile.calls?.length ? (
                  <div className="caller-history">
                    {activeProfile.calls.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="caller-history-row is-clickable"
                        onClick={() => open({ kind: "call", id: c.id })}
                      >
                        <div>
                          <div className="caller-hist-top">
                            {c.status === "Missed" ? (
                              <PhoneMissed className="red" />
                            ) : c.direction === "Incoming" ? (
                              <PhoneIncoming className="green" />
                            ) : (
                              <PhoneOutgoing />
                            )}
                            <strong>{c.status}</strong>
                          </div>
                          <small>
                            {date(c.startedAt)}
                            {c.duration > 0 ? ` · ${duration(c.duration)}` : ""}
                          </small>
                        </div>
                        <ExternalLink />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="caller-none">No previous calls yet.</p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
