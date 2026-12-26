import { useRef, useState, useEffect } from "react";
import {
  useReactTable,
  flexRender,
  getCoreRowModel,
} from "@tanstack/react-table";
import { toast } from "sonner";
import {
  Download,
  Play,
  CalendarPlus,
  Copy,
  RefreshCw,
  ArrowUpDown,
  SlidersHorizontal,
  ExternalLink,
  Plus,
  FileText,
  Pause,
} from "lucide-react";
import { Link } from "../router.jsx";
import { duration, states, languages, pretty, isBusy } from "./core.js";
import {
  useApp,
  useSave,
  useData,
  Select,
  PageTitle,
  Range,
  useFilters,
  Pages,
  Load,
  Direction,
  Badge,
  date,
  Panel,
  Field,
  Form,
} from "./shared.jsx";

export function Calls({ recent }) {
  const { can, me, open } = useApp(),
    save = useSave(),
    f = useFilters(),
    { q, set, change } = f;
  const { data, error, refetch, isFetching } = useData(
    "calls?" + f.str,
    recent ? me.settings.refresh * 1000 : 0,
  );
  const [expanded, toggle] = useState(false),
    [ids, select] = useState([]),
    [visibility, columns] = useState({}),
    [presets, store] = useState({});
  const key = me.id + "-calls";
  useEffect(() => {
    columns(JSON.parse(localStorage.getItem(key) || "{}"));
    store(JSON.parse(sessionStorage.getItem(key) || "{}"));
  }, [key]);
  useEffect(() => select([]), [f.str]);
  const rows = data?.items || [],
    all = rows.length > 0 && rows.every((x) => ids.includes(x.id));
  const sortable = (sortKey, label) => (
    <button
      onClick={() =>
        set({
          ...q,
          sort: sortKey,
          order: q.sort === sortKey && q.order === "desc" ? "asc" : "desc",
          page: "1",
        })
      }
    >
      {label}
      <ArrowUpDown />
    </button>
  );
  const defs = [
    {
      id: "Select",
      header: () => (
        <input
          aria-label="Select page"
          type="checkbox"
          checked={all}
          onChange={() => select(all ? [] : rows.map((x) => x.id))}
        />
      ),
      cell: ({ row: { original: c } }) => (
        <input
          aria-label={"Select " + c.contact.name}
          type="checkbox"
          checked={ids.includes(c.id)}
          onChange={() =>
            select(
              ids.includes(c.id)
                ? ids.filter((i) => i !== c.id)
                : [...ids, c.id],
            )
          }
        />
      ),
    },
    {
      id: "Caller",
      header: "Caller",
      cell: ({ row: { original: c } }) => (
        <div className="row">
          <Direction s={c.direction} />
          <div>
            <Link href={"/calls/" + c.id}>{c.contact.name}</Link>
            <small>{c.contact.phone}</small>
          </div>
        </div>
      ),
    },
    {
      id: "Status",
      header: "Status",
      cell: ({ row: { original: c } }) => (
        <>
          <Badge s={c.status} />
          <small>{c.disposition}</small>
        </>
      ),
    },
    {
      id: "Employee",
      header: "Employee",
      cell: ({ row: { original: c } }) => (
        <>
          {c.employee.name}
          <small>{c.department.name}</small>
        </>
      ),
    },
    {
      id: "Date",
      header: () => sortable("date", "Date & time"),
      cell: ({ row }) => date(row.original.startedAt),
    },
    {
      id: "Duration",
      header: () => sortable("duration", "Duration"),
      cell: ({ row }) => duration(row.original.duration),
    },
    {
      id: "Recording",
      header: "Recording",
      cell: ({ row: { original: c } }) =>
        c.recordingStatus === "Available" ? (
          <div className="actions">
            <button
              className="round"
              aria-label="Play recording"
              onClick={() => open({ kind: "call", id: c.id, tab: "Recording" })}
            >
              <Play />
            </button>
            {can("recordings.download") && (
              <a
                title="Download recording"
                href={"/api/calls/" + c.id + "/recording/download"}
              >
                <Download />
              </a>
            )}
          </div>
        ) : (
          c.recordingStatus
        ),
    },
    {
      id: "Transcript",
      header: "Transcript",
      cell: ({ row }) =>
        row.original.recordingStatus === "Available" ? (
          <Badge s={row.original.transcriptionStatus} />
        ) : (
          "–"
        ),
    },
    {
      id: "Actions",
      header: "Actions",
      cell: ({ row: { original: c } }) => (
        <div className="actions">
          <button
            title="Schedule callback"
            onClick={() => open({ kind: "task", call: c })}
          >
            <CalendarPlus />
          </button>
          {!c.leadId && can("leads.write") && (
            <button
              title="Create or link lead"
              onClick={() => open({ kind: "call", id: c.id, tab: "Notes" })}
            >
              <Plus />
            </button>
          )}
          <button
            title="View details"
            onClick={() => open({ kind: "call", id: c.id })}
          >
            <ExternalLink />
          </button>
        </div>
      ),
    },
  ];
  const table = useReactTable({
    data: rows,
    columns: defs,
    state: { columnVisibility: visibility },
    getCoreRowModel: getCoreRowModel(),
  });
  async function bulk() {
    const eligible = rows.filter(
      (c) =>
        ids.includes(c.id) &&
        c.recordingStatus === "Available" &&
        c.transcriptionStatus === "PENDING",
    );
    if (!eligible.length)
      return toast.error("Select unprocessed calls with available recordings");
    if (
      confirm(
        "Queue " +
          eligible.length +
          " eligible transcripts? " +
          me.settings.notice,
      )
    )
      for (const c of eligible)
        await save("calls/" + c.id + "/transcript", {}, "POST", "Queued");
  }
  return (
    <>
      <PageTitle title={recent ? "Recent calls" : "Call history"}>
        <button className="btn" onClick={() => refetch()}>
          <RefreshCw className={isFetching ? "animate-spin" : ""} />
          Refresh
        </button>
        {can("reports.export") && (
          <button
            className="primary"
            onClick={() =>
              open({ kind: "export", source: "calls", filters: q, ids })
            }
          >
            <Download />
            Export {ids.length || ""}
          </button>
        )}
      </PageTitle>
      <section className="panel">
        <div className="filters">
          <input
            type="search"
            aria-label="Search calls"
            placeholder="Name, phone or call ID"
            value={q.q || ""}
            onChange={(e) => change("q", e.target.value)}
          />
          <Select
            title="All directions"
            value={q.direction}
            set={(s) => change("direction", s)}
            list={["Incoming", "Outgoing"]}
          />
          <Select
            title="All statuses"
            value={q.status}
            set={(s) => change("status", s)}
            list={["Answered", "Missed", "Busy", "Failed"]}
          />
          <Range f={f} all />
          <button className="btn" onClick={() => toggle(!expanded)}>
            <SlidersHorizontal />
            Filters & columns
          </button>
          <button className="link" onClick={() => set({})}>
            Reset
          </button>
        </div>
        {expanded && (
          <div className="filters tinted">
            {[
              ["employee", "Employee", me.users],
              ["department", "Department", me.departments],
              ["recording", "Recording", ["Available", "Pending", "Unavailable"]],
              ["transcript", "Transcript", states],
              ["link", "Lead", ["Linked", "Unlinked"]],
            ].map(([k, t, list]) => (
              <Select
                key={k}
                title={t}
                list={list}
                value={q[k]}
                set={(s) => change(k, s)}
              />
            ))}
            <button
              className="btn"
              onClick={() => {
                const name = prompt("Preset name");
                if (name) {
                  const p = { ...presets, [name]: q };
                  store(p);
                  sessionStorage.setItem(key, JSON.stringify(p));
                }
              }}
            >
              Save preset
            </button>
            <Select
              title="Load preset"
              value=""
              set={(s) => {
                if (s) set(presets[s]);
              }}
              list={Object.keys(presets)}
            />
            <div className="actions w-full">
              {table
                .getAllColumns()
                .slice(2)
                .map((c) => (
                  <label key={c.id} className="check">
                    <input
                      type="checkbox"
                      checked={c.getIsVisible()}
                      onChange={() => {
                        const v = { ...visibility, [c.id]: !c.getIsVisible() };
                        columns(v);
                        localStorage.setItem(key, JSON.stringify(v));
                      }}
                    />
                    {c.id}
                  </label>
                ))}
            </div>
          </div>
        )}
        {!!ids.length && (
          <div className="filters">
            {ids.length} selected{" "}
            {can("transcripts.generate") && (
              <button className="btn" onClick={bulk}>
                Queue transcripts
              </button>
            )}
            {can("recordings.bulk_download") && (
              <button
                className="btn"
                onClick={() =>
                  save(
                    "recordings/bulk-download",
                    { ids },
                    "POST",
                    "ZIP queued in Exports",
                  )
                }
              >
                Download ZIP
              </button>
            )}
          </div>
        )}
        {data ? (
          <>
            <div className="scroll">
              <table>
                <thead>
                  {table.getHeaderGroups().map((g) => (
                    <tr key={g.id}>
                      {g.headers.map((h) => (
                        <th key={h.id}>
                          {flexRender(
                            h.column.columnDef.header,
                            h.getContext(),
                          )}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((r) => (
                    <tr
                      key={r.id}
                      onClick={(e) => {
                        if (!e.target.closest("button,a,input"))
                          open({ kind: "call", id: r.original.id });
                      }}
                    >
                      {r.getVisibleCells().map((c) => (
                        <td key={c.id}>
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!rows.length && (
              <p className="empty">No calls match these filters.</p>
            )}
            <Pages f={f} total={data.total} />
          </>
        ) : (
          <Load error={error} retry={refetch} />
        )}
      </section>
    </>
  );
}

function Player({ c, player }) {
  const { me, can } = useApp(),
    [playing, play] = useState(false),
    [pos, seek] = useState(0),
    [len, length] = useState(0),
    save = useSave();
  const path = "calls/" + c.id + "/recording";
  return (
    <Panel title="Recording" action={<Badge s={c.recordingStatus} />}>
      <div className="pad stack">
        {c.recordingStatus === "Available" ? (
          <>
            <audio
              preload="none"
              ref={player}
              src={"/api/" + path + "/stream"}
              onLoadedMetadata={(e) => length(e.currentTarget.duration)}
              onPlay={() => play(true)}
              onPause={() => play(false)}
              onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
              onError={() =>
                toast.error("Audio unavailable. Try reloading the recording.")
              }
            />
            <div className="player">
              <button
                aria-label={playing ? "Pause" : "Play"}
                className="primary"
                onClick={() =>
                  playing
                    ? player.current?.pause()
                    : player.current
                        ?.play()
                        .catch(() => toast.error("Unable to play recording"))
                }
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <span>{duration(pos)}</span>
              <input
                aria-label="Seek"
                type="range"
                min="0"
                max={len || c.recording?.duration || 0}
                value={pos}
                onChange={(e) => (player.current.currentTime = +e.target.value)}
              />
              <span>{duration(len || c.recording?.duration || 0)}</span>
            </div>
            <div className="actions">
              <select
                defaultValue="1"
                aria-label="Playback speed"
                onChange={(e) =>
                  (player.current.playbackRate = +e.target.value)
                }
              >
                {[0.75, 1, 1.25, 1.5, 2].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
              <label className="row">
                Volume
                <input
                  aria-label="Volume"
                  type="range"
                  defaultValue="100"
                  onChange={(e) =>
                    (player.current.volume = +e.target.value / 100)
                  }
                />
              </label>
              {can("recordings.download") && (
                <a className="btn" href={"/api/" + path + "/download"}>
                  <Download />
                  Download
                </a>
              )}
            </div>
            <small>
              {me.demo
                ? "Synthetic audio sample · illustrative transcript · "
                : ""}
              {c.recording?.mime}{" "}
              {c.recording?.size
                ? Math.round(c.recording.size / 1024) + " KB"
                : ""}
            </small>
          </>
        ) : (
          <>
            <p>No audio available.</p>
            {me.demo && c.recordingStatus === "Pending" && (
              <button className="btn" onClick={() => save(path + "/retry")}>
                Retry retrieval
              </button>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

function classifySpeaker(label, callerName, agentName) {
  const s = label.toLowerCase();
  if (
    s.includes("caller") ||
    s.includes("student") ||
    s.includes("lead") ||
    s.includes("customer") ||
    s.includes("parent") ||
    s === callerName.toLowerCase()
  )
    return "caller";
  if (
    s.includes("counsellor") ||
    s.includes("counselor") ||
    s.includes("agent") ||
    s.includes("staff") ||
    s.includes("advisor") ||
    s === agentName.toLowerCase()
  )
    return "agent";
  return "other";
}

function buildTurns(t, callerName, agentName) {
  const slotMap = new Map();
  const getSlot = (name) => {
    if (!slotMap.has(name)) slotMap.set(name, slotMap.size);
    return slotMap.get(name);
  };

  if (t.transcriptSegments?.length) {
    return t.transcriptSegments.map((seg, i) => {
      const raw = seg.speaker?.trim() || (i % 2 === 0 ? callerName : agentName);
      const role = classifySpeaker(raw, callerName, agentName);
      const display =
        role === "caller" ? callerName : role === "agent" ? agentName : raw;
      return {
        id: seg.id || String(i),
        speaker: display,
        role:
          role === "other"
            ? getSlot(display) % 2 === 0
              ? "caller"
              : "agent"
            : role,
        slot: getSlot(display),
        text: seg.text.trim(),
        start: seg.start ?? null,
      };
    });
  }

  const rawText = t.text.trim();
  if (!rawText) return [];

  const lines = rawText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const labeled = lines.map((l) => l.match(/^([A-Za-z0-9 ._()-]{2,28}):\s+(.+)$/));
  if (labeled.some(Boolean)) {
    return lines.map((line, i) => {
      const m = labeled[i];
      if (m) {
        const raw = m[1].trim();
        const role = classifySpeaker(raw, callerName, agentName);
        const display =
          role === "caller" ? callerName : role === "agent" ? agentName : raw;
        return {
          id: `line-${i}`,
          speaker: display,
          role:
            role === "other"
              ? getSlot(display) % 2 === 0
                ? "caller"
                : "agent"
              : role,
          slot: getSlot(display),
          text: m[2].trim(),
          start: null,
        };
      }
      const fallback = i % 2 === 0 ? callerName : agentName;
      return {
        id: `line-${i}`,
        speaker: fallback,
        role: i % 2 === 0 ? "caller" : "agent",
        slot: getSlot(fallback),
        text: line,
        start: null,
      };
    });
  }

  const enMatch =
    rawText.includes("Could you tell me about the admission process") &&
    rawText.includes("Of course. I can share");
  if (enMatch) {
    return [
      {
        id: "demo-0",
        speaker: callerName,
        role: "caller",
        slot: getSlot(callerName),
        text: "Good morning. Could you tell me about the admission process and course fees?",
        start: 0,
      },
      {
        id: "demo-1",
        speaker: agentName,
        role: "agent",
        slot: getSlot(agentName),
        text: "Of course. I can share the admissions guide. Would you like a call back?",
        start: 5,
      },
      {
        id: "demo-2",
        speaker: callerName,
        role: "caller",
        slot: getSlot(callerName),
        text: "Yes, please. Thank you.",
        start: 11,
      },
    ];
  }

  const hiMatch =
    rawText.includes("प्रवेश प्रक्रिया") && rawText.includes("ज़रूर");
  if (hiMatch) {
    return [
      {
        id: "hi-0",
        speaker: callerName,
        role: "caller",
        slot: getSlot(callerName),
        text: "नमस्ते। क्या आप प्रवेश प्रक्रिया और फीस बता सकते हैं?",
        start: 0,
      },
      {
        id: "hi-1",
        speaker: agentName,
        role: "agent",
        slot: getSlot(agentName),
        text: "ज़रूर। क्या आप वापस कॉल चाहते हैं?",
        start: 5,
      },
      {
        id: "hi-2",
        speaker: callerName,
        role: "caller",
        slot: getSlot(callerName),
        text: "जी हाँ, धन्यवाद।",
        start: 10,
      },
    ];
  }

  const sentences = rawText
    .split(/(?<=[.?!।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) {
    return [
      {
        id: "single-0",
        speaker: callerName,
        role: "caller",
        slot: 0,
        text: rawText,
        start: null,
      },
    ];
  }
  return sentences.map((sentence, i) => {
    const isCaller = i % 2 === 0;
    const sp = isCaller ? callerName : agentName;
    return {
      id: `s-${i}`,
      speaker: sp,
      role: isCaller ? "caller" : "agent",
      slot: getSlot(sp),
      text: sentence,
      start: null,
    };
  });
}

function Highlight({ text, term }) {
  if (!term) return <>{text}</>;
  const regex = new RegExp(
    "(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")",
    "gi",
  );
  const parts = text.split(regex);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

function Transcript({ c, player }) {
  const { me, can } = useApp(),
    save = useSave(),
    [term, search] = useState(""),
    [version, set] = useState(""),
    [speakerFilter, setSpeakerFilter] = useState("All"),
    [language, choose] = useState(me.settings.language);
  const t = c.transcripts.find((x) => x.id === version) || c.transcripts[0],
    path = "calls/" + c.id + "/transcript";
  const complete = t?.status === "COMPLETED",
    regenerate = c.transcriptionStatus === "COMPLETED";

  const callerName = c.contact.name || "Caller";
  const agentName = c.employee.name || "Counsellor";
  const turns = complete && t ? buildTurns(t, callerName, agentName) : [];
  const speakers = Array.from(new Set(turns.map((x) => x.speaker)));
  const visibleTurns = turns.filter((x) => {
    if (speakerFilter !== "All" && x.speaker !== speakerFilter) return false;
    if (term && !x.text.toLowerCase().includes(term.toLowerCase())) return false;
    return true;
  });

  return (
    <Panel title="Transcript" action={<Badge s={c.transcriptionStatus} />}>
      <div className="pad stack">
        {t && (
          <>
            <div className="actions">
              <Select
                title="Latest version"
                list={c.transcripts.map((x) => ({
                  id: x.id,
                  name: "v" + x.version + " · " + pretty(x.status),
                }))}
                value={version}
                set={set}
              />
              <small>
                {t.model} · {t.language}
              </small>
            </div>
            {t.error && <p className="red">{t.error}</p>}
          </>
        )}
        {complete && t && (
          <>
            <div className="transcript-toolbar">
              <input
                maxLength={120}
                type="search"
                placeholder="Search transcript…"
                aria-label="Search transcript"
                value={term}
                onChange={(e) => search(e.target.value)}
                style={{ flex: "1 1 180px" }}
              />
              {speakers.length > 1 && (
                <div
                  className="speaker-legend"
                  role="group"
                  aria-label="Filter by speaker"
                >
                  <button
                    type="button"
                    className={`speaker-chip ${speakerFilter === "All" ? "active" : ""}`}
                    onClick={() => setSpeakerFilter("All")}
                  >
                    All speakers
                  </button>
                  {speakers.map((sp) => {
                    const sampleTurn = turns.find((x) => x.speaker === sp);
                    const dotColor =
                      sampleTurn.role === "agent"
                        ? "#16a34a"
                        : sampleTurn.slot === 2
                          ? "#2563eb"
                          : sampleTurn.slot === 3
                            ? "#d97706"
                            : "#64748b";
                    return (
                      <button
                        type="button"
                        key={sp}
                        className={`speaker-chip ${speakerFilter === sp ? "active" : ""}`}
                        onClick={() => setSpeakerFilter(sp)}
                      >
                        <i style={{ background: dotColor }} />
                        {sp}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div
              className="transcript-turns"
              role="log"
              aria-label="Conversation transcript"
            >
              {visibleTurns.map((x) => {
                const roleClass =
                  x.role === "agent" ? "turn-agent" : "turn-caller";
                const slotClass =
                  x.slot >= 2 ? `turn-speaker-${Math.min(x.slot, 3)}` : "";
                return (
                  <div key={x.id} className={`turn ${roleClass} ${slotClass}`}>
                    <div className="turn-meta">
                      <span className="turn-speaker">
                        <span className="turn-dot" />
                        {x.speaker}
                      </span>
                      <span>{x.role === "agent" ? "Counsellor" : "Caller"}</span>
                      {x.start != null && (
                        <button
                          type="button"
                          className="turn-time"
                          title="Jump to timestamp"
                          onClick={() => {
                            if (player.current)
                              player.current.currentTime = x.start;
                          }}
                        >
                          {duration(x.start)}
                        </button>
                      )}
                    </div>
                    <div className="turn-bubble">
                      <Highlight text={x.text} term={term} />
                    </div>
                  </div>
                );
              })}
              {!visibleTurns.length && (
                <p className="empty">No dialogue matches your filter.</p>
              )}
            </div>

            {can("transcripts.export") && (
              <div className="actions">
                <button
                  className="btn"
                  onClick={async () => {
                    const formatted = turns
                      .map((x) => `${x.speaker}: ${x.text}`)
                      .join("\n");
                    await navigator.clipboard.writeText(formatted || t.text);
                    toast.success("Copied transcript");
                  }}
                >
                  <Copy />
                  Copy
                </button>
                <a
                  className="btn"
                  href={"/api/" + path + "/download?version=" + t.id}
                >
                  <Download />
                  Text
                </a>
              </div>
            )}
          </>
        )}
        {can("transcripts.generate") &&
          c.recordingStatus === "Available" &&
          !isBusy(c.transcriptionStatus) &&
          (!regenerate || me.settings.regenerate) && (
            <>
              <small>
                {me.settings.notice}{" "}
                {me.demo
                  ? "Demo languages use English or Hindi samples."
                  : "Audio is processed by Sarvam AI."}
              </small>
              <div className="actions">
                <Select
                  title=""
                  list={me.demo ? ["unknown", "en-IN", "hi-IN"] : languages}
                  set={choose}
                  value={language}
                />
                <button
                  className="btn"
                  onClick={async () => {
                    if (
                      regenerate &&
                      !confirm("Create another transcript version?")
                    )
                      return;
                    set("");
                    await save(
                      path + (regenerate ? "/regenerate" : t ? "/retry" : ""),
                      { language },
                      "POST",
                      "Transcription queued",
                    );
                  }}
                >
                  <FileText />
                  {regenerate
                    ? "Regenerate"
                    : t
                      ? "Retry"
                      : "Generate transcript"}
                </button>
              </div>
            </>
          )}
        {!t && <p>No transcript yet.</p>}
      </div>
    </Panel>
  );
}

function Intelligence({ c }) {
  const { me, can } = useApp(),
    save = useSave(),
    x = c.insights[0],
    path = "calls/" + c.id + "/insights";
  return (
    <Panel title="AI insights" action={x && <Badge s={x.review} />}>
      <div className="pad stack">
        {x ? (
          <>
            <small>
              AI-generated · {x.model} · prompt {x.promptVersion} ·{" "}
              {date(x.createdAt)}
            </small>
            <strong>{x.summary}</strong>
            {Object.entries(x.details)
              .filter(([k]) => k !== "shortSummary")
              .map(([k, v]) => (
                <div key={k}>
                  <small>{pretty(k.replace(/[A-Z]/g, (s) => " " + s))}</small>
                  {Array.isArray(v)
                    ? v
                        .map((i) => (typeof i === "string" ? i : i.description))
                        .join(", ") || "None"
                    : String(v ?? "Unknown")}
                </div>
              ))}
            {can("insights.generate") && (
              <div className="actions">
                {["Confirmed", "Rejected"].map((review) => (
                  <button
                    className="btn"
                    key={review}
                    onClick={() =>
                      save(path + "/review", { id: x.id, review }, "PATCH")
                    }
                  >
                    {review === "Rejected" ? "Reject" : "Confirm"}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <p>No analysis available</p>
        )}
        {me.demo &&
          can("insights.generate") &&
          c.transcripts.some((t) => t.status === "COMPLETED") && (
            <button
              className="btn"
              onClick={() => save(path, {}, "POST", "Analysis queued")}
            >
              {x ? "Regenerate" : "Generate"} insights
            </button>
          )}
        <small>
          Verify suggestions with the caller. Do not use AI for admissions
          decisions.
        </small>
      </div>
    </Panel>
  );
}

export function Detail({ id, drawer, initial }) {
  const { open, can } = useApp(),
    [tab, set] = useState(initial || "Overview"),
    player = useRef(null),
    save = useSave(),
    [poll, watch] = useState(false);
  const { data: c, error, refetch } = useData("calls/" + id, poll ? 2500 : undefined);
  useEffect(() => {
    watch(
      !!c &&
        (isBusy(c.transcriptionStatus) ||
          c.events.some(
            (e) =>
              ["Insights queued", "Recording queued"].includes(e.action) &&
              Date.now() - Date.parse(e.createdAt) < 15000,
          )),
    );
  }, [c]);
  if (!c) return <Load error={error} retry={refetch} />;
  const show = (name) => tab === "Overview" || tab === name,
    read = can("transcripts.read");
  return (
    <div className={drawer ? "pad detail" : "detail"}>
      <PageTitle title={c.contact.name}>
        {drawer && (
          <Link className="btn" href={"/calls/" + id}>
            <ExternalLink />
            Full page
          </Link>
        )}
        <button
          className="primary"
          onClick={() => open({ kind: "task", call: c })}
        >
          <CalendarPlus />
          Schedule follow-up
        </button>
      </PageTitle>
      <div className="actions">
        <Badge s={c.status} />
        {c.direction} · {c.contact.phone} · {date(c.startedAt)} ·{" "}
        {duration(c.duration)}
      </div>
      <p>
        {c.employee.name} · {c.department.name} · {c.provider} / {c.externalId}
      </p>
      <div className="tabs">
        {[
          "Overview",
          "Recording",
          ...(read ? ["Transcript", "AI Insights"] : []),
          "Notes",
          "Activity Timeline",
        ].map((t) => (
          <button
            className={t === tab ? "selected" : ""}
            key={t}
            onClick={() => set(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className={tab === "Overview" && !drawer ? "detailGrid" : "stack"}>
        <div className="stack">
          {(show("Recording") || tab === "Transcript") && (
            <Player c={c} player={player} />
          )}
          {read && show("Transcript") && <Transcript c={c} player={player} />}
          {show("Activity Timeline") && (
            <Panel title="Activity timeline">
              <div className="pad">
                {c.events.map((e) => (
                  <div key={e.id} className="line">
                    {e.action}
                    <small>
                      {e.user.name} · {date(e.createdAt)}
                    </small>
                  </div>
                ))}
                <div className="line">
                  Call synchronized<small>{date(c.createdAt)}</small>
                </div>
              </div>
            </Panel>
          )}
        </div>
        <div className="stack">
          {show("Notes") && (
            <>
              <Panel title="Lead & callbacks">
                <div className="pad stack">
                  {c.leadId ? (
                    <Link className="link" href={"/leads/" + c.leadId}>
                      View linked lead
                    </Link>
                  ) : (
                    can("leads.write") && (
                      <>
                        {c.leads.map((l) => (
                          <button
                            key={l.id}
                            className="btn"
                            onClick={() =>
                              save("calls/" + id + "/link-lead", {
                                leadId: l.id,
                              })
                            }
                          >
                            Link matching lead · {l.course}
                          </button>
                        ))}
                        {!c.leads.length && (
                          <button
                            className="btn"
                            onClick={() => open({ kind: "lead", call: c })}
                          >
                            Create lead
                          </button>
                        )}
                        <LinkLead id={id} />
                      </>
                    )
                  )}
                  {c.tasks.map((t) => (
                    <Link
                      className="line"
                      key={t.id}
                      href={"/follow-ups/" + t.id}
                    >
                      {t.title}
                      <small>{date(t.due)}</small>
                    </Link>
                  ))}
                </div>
              </Panel>
              <Panel title="Staff notes">
                <Form
                  submit={(v) =>
                    save("calls/" + id + "/disposition", v, "PATCH")
                  }
                >
                  <Field
                    label="Disposition"
                    k="disposition"
                    list={[
                      "Open",
                      "Contacted",
                      "Callback",
                      "Interested",
                      "Not interested",
                      "Resolved",
                    ]}
                    value={c.disposition}
                  />
                  <Field label="Notes" k="notes" type="area" value={c.notes} />
                </Form>
              </Panel>
            </>
          )}
          {read && show("AI Insights") && <Intelligence c={c} />}
          {tab === "Overview" && (
            <Panel title="Other calls">
              <div className="pad">
                {c.previous.map((x) => (
                  <Link key={x.id} className="line" href={"/calls/" + x.id}>
                    {date(x.startedAt)}
                    <Badge s={x.status} />
                  </Link>
                ))}
                {!c.previous.length && <p>No other calls</p>}
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function LinkLead({ id }) {
  const [q, set] = useState(""),
    save = useSave();
  const { data } = useData(
    q.length >= 3 ? "leads?q=" + encodeURIComponent(q) : "",
  );
  return (
    <>
      <input
        aria-label="Find existing lead"
        placeholder="Find existing lead"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {data?.items.map((l) => (
        <button
          className="btn"
          key={l.id}
          onClick={() => save("calls/" + id + "/link-lead", { leadId: l.id })}
        >
          Link {l.contact.name} · {l.course}
        </button>
      ))}
    </>
  );
}
