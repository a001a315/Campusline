import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PhoneCall, SlidersHorizontal } from "lucide-react";
import { rate } from "./core.js";

export function Trend({ rows, mode }) {
  const keys =
    mode === "Direction" ? ["incoming", "outgoing"] : ["answered", "missed"];
  const colors = ["#18181b", "#16a34a"];
  return (
    <>
      <div className="legend">
        {keys.map((key, i) => (
          <span key={key}>
            <i style={{ background: colors[i] }} />
            {key}{" "}
            <strong>
              {rows.reduce((s, r) => s + Number(r[key]), 0)}
            </strong>
          </span>
        ))}
      </div>
      <div className="trend">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={rows}
            margin={{ top: 18, left: -24, right: 16, bottom: 0 }}
          >
            <defs>
              {colors.map((c, i) => (
                <linearGradient
                  key={c}
                  id={"fill" + i}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={c} stopOpacity={0.14} />
                  <stop offset="100%" stopColor={c} stopOpacity={0.01} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid
              vertical={false}
              stroke="var(--line)"
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="label"
              tickLine={false}
              tickMargin={10}
              axisLine={false}
              minTickGap={15}
              tick={{ fontSize: 12, fill: "var(--muted)" }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
              domain={[0, (max) => Math.max(4, Math.ceil(max * 1.15))]}
              tick={{ fontSize: 12, fill: "var(--muted)" }}
            />
            <Tooltip
              contentStyle={{
                borderRadius: 12,
                background: "var(--surface)",
                borderColor: "var(--line)",
                boxShadow: "0 8px 24px rgba(20,21,24,0.08)",
              }}
            />
            {keys.map((key, i) => (
              <Area
                isAnimationActive={false}
                key={key}
                type="monotone"
                dataKey={key}
                stroke={colors[i]}
                strokeWidth={2.2}
                fill={"url(#fill" + i + ")"}
                dot={
                  rows.length <= 12
                    ? { r: 3, strokeWidth: 2, fill: "var(--surface)" }
                    : false
                }
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** Radial 6-petal call breakdown inspired by the reference image */
export function RadialTrends({ s, completion, onFilter }) {
  const total = s.total || 1;
  const metrics = [
    { label: "Answer rate", pct: s.total ? (rate(s.answered, s.total) ?? 0) : 0, angle: -90 },
    { label: "Incoming", pct: s.total ? (rate(s.incoming, total) ?? 0) : 0, angle: -30 },
    { label: "Outgoing", pct: s.total ? (rate(s.outgoing, total) ?? 0) : 0, angle: 30 },
    { label: "Missed", pct: s.total ? (rate(s.missed, total) ?? 0) : 0, angle: 90 },
    { label: "Recorded", pct: s.total ? (rate(s.recordings, total) ?? 0) : 0, angle: 150 },
    { label: "Follow-ups", pct: completion ?? 0, angle: 210 },
  ];

  const cx = 145;
  const cy = 145;

  const petalColor = (pct) => {
    if (pct >= 70) return "#86efac";
    if (pct >= 40) return "#fcd34d";
    return "#fca5a5";
  };

  return (
    <div className="flower-panel">
      <div className="flower-head">
        <h2>Call trends</h2>
        {onFilter && (
          <button type="button" className="flower-filter" onClick={onFilter}>
            <SlidersHorizontal size={14} />
            Filter
          </button>
        )}
      </div>
      <div className="flower-wrap">
        <svg viewBox="0 0 290 290" className="flower-svg" aria-hidden="true">
          <defs>
            <filter id="petal-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="12" />
            </filter>
          </defs>
          {metrics.map((m) => (
            <rect
              key={"base-" + m.label}
              x={cx - 38}
              y={cy - 122}
              width="76"
              height="122"
              rx="38"
              fill="var(--tint)"
              stroke="var(--line)"
              strokeWidth="1"
              transform={`rotate(${m.angle + 90} ${cx} ${cy})`}
            />
          ))}
          <g filter="url(#petal-glow)" opacity="0.82">
            {metrics.map((m) => {
              const reach = Math.max(40, Math.min(104, 34 + m.pct * 0.72));
              return (
                <ellipse
                  key={"glow-" + m.label}
                  cx={cx}
                  cy={cy - reach * 0.56}
                  rx={24}
                  ry={reach * 0.48}
                  fill={petalColor(m.pct)}
                  transform={`rotate(${m.angle + 90} ${cx} ${cy})`}
                />
              );
            })}
          </g>
        </svg>

        {metrics.map((m) => {
          const rad = (m.angle * Math.PI) / 180;
          const r = 84;
          const left = cx + r * Math.cos(rad);
          const top = cy + r * Math.sin(rad);
          return (
            <div
              key={m.label}
              className="flower-label"
              style={{ left: `${left}px`, top: `${top}px` }}
            >
              <strong>{m.pct}%</strong>
              <span>{m.label}</span>
            </div>
          );
        })}

        <div className="flower-center" aria-hidden="true">
          <PhoneCall />
        </div>
      </div>
    </div>
  );
}

export function Ring({ pct }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = 9;
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 100) * circ;
  const color = clamped >= 70 ? "#16a34a" : clamped >= 40 ? "#d97706" : "#dc2626";
  return (
    <svg viewBox="0 0 24 24" className="ring-svg" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke="var(--line)"
        strokeWidth="2.5"
      />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circ}`}
      />
    </svg>
  );
}
