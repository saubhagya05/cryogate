"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Shipment } from "@/lib/types";
import { fmtC, hhmm } from "@/lib/format";

const H = 280;
const PAD = { l: 44, r: 16, t: 18, b: 30 };

/** Logger timestamps carry their offset ("…+05:30"); Open-Meteo hours are naive IST ("2026-12-07T02:00"). */
const toMs = (iso: string) => new Date(/([+-]\d\d:\d\d|Z)$/.test(iso) ? iso : `${iso.length === 16 ? iso + ":00" : iso}+05:30`).getTime();
const ambientMs = toMs;

export default function ThermalChart({ ship }: { ship: Shipment }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(860);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.floor(e.contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const model = useMemo(() => {
    const pts = (ship.series ?? []).map((p) => ({ t: toMs(p.ts), v: p.temp_c, ts: p.ts }));
    if (!pts.length) return null;
    const matchedName = ship.investigator?.correlation?.matched?.name;
    const hub = (ship.weather ?? []).find((p) => p.name === matchedName) ?? null;
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t;
    const amb = (hub?.hourly ?? [])
      .map((r) => ({ t: ambientMs(r.ts), v: r.temp_c }))
      .filter((r) => r.t >= t0 - 3600e3 && r.t <= t1 + 3600e3);
    const vals = [...pts.map((p) => p.v), ...amb.map((a) => a.v)];
    const lo = Math.floor(Math.min(-4, ...vals) - 1);
    const hi = Math.ceil(Math.max(10, ...vals) + 1);
    return { pts, amb, hub, t0, t1, lo, hi };
  }, [ship]);

  if (!model) return <div className="skeleton" style={{ height: H }} />;
  const { pts, amb, hub, t0, t1, lo, hi } = model;
  const iw = w - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0 || 1)) * iw;
  const y = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * ih;
  const y0 = y(0);

  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const area = `${line}L${x(t1).toFixed(1)},${y0.toFixed(1)}L${x(t0).toFixed(1)},${y0.toFixed(1)}Z`;
  const ambLine = amb.map((p, i) => `${i ? "L" : "M"}${x(Math.max(t0, Math.min(t1, p.t))).toFixed(1)},${y(p.v).toFixed(1)}`).join("");

  const win = ship.thermal?.longest_subzero;
  const minPt = pts.reduce((a, b) => (b.v < a.v ? b : a), pts[0]);
  const ticksY: number[] = [];
  for (let v = Math.ceil(lo / 2) * 2; v <= hi; v += 2) ticksY.push(v);
  const hourMs = 3600e3;
  const span = (t1 - t0) / hourMs;
  const step = span > 18 ? 3 : span > 8 ? 2 : 1;
  const ticksX: number[] = [];
  for (let t = Math.ceil(t0 / (step * hourMs)) * step * hourMs; t <= t1; t += step * hourMs) ticksX.push(t);
  const istLabel = (t: number) => new Date(t + 5.5 * hourMs).toISOString().slice(11, 16);

  const hp = hover == null ? null : pts[hover];
  const hAmb = hp && amb.length ? amb.reduce((a, b) => (Math.abs(b.t - hp.t) < Math.abs(a.t - hp.t) ? b : a)) : null;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - r.left - PAD.l) / iw) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(pts[best].t - t)) best = i;
    setHover(best);
  };

  return (
    <div className="chart-wrap" ref={wrap}>
      <svg width={w} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
        aria-label={`Logger temperature from ${hhmm(pts[0].ts)} to ${hhmm(pts[pts.length - 1].ts)}, minimum ${fmtC(minPt.v)}`}>
        <defs>
          <linearGradient id="tg" x1="0" x2="0" y1={PAD.t} y2={PAD.t + ih} gradientUnits="userSpaceOnUse">
            <stop offset={(y0 - PAD.t) / ih} stopColor="#8be9ff" />
            <stop offset={(y0 - PAD.t) / ih} stopColor="#ff7a8a" />
          </linearGradient>
          <linearGradient id="ta" x1="0" x2="0" y1={PAD.t} y2={PAD.t + ih} gradientUnits="userSpaceOnUse">
            <stop offset={0} stopColor="#8be9ff" stopOpacity={0.22} />
            <stop offset={(y0 - PAD.t) / ih} stopColor="#8be9ff" stopOpacity={0.02} />
            <stop offset={(y0 - PAD.t) / ih} stopColor="#ff7a8a" stopOpacity={0.04} />
            <stop offset={1} stopColor="#ff7a8a" stopOpacity={0.35} />
          </linearGradient>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        {/* recommended 2-8 °C band */}
        <rect x={PAD.l} y={y(8)} width={iw} height={y(2) - y(8)} fill="rgba(52,211,153,0.045)" />
        <text x={PAD.l + iw - 4} y={y(8) + 13} textAnchor="end" fontSize="10.5" fill="rgba(52,211,153,0.6)">2–8 °C cold chain</text>

        {/* sub-zero window */}
        {win && (
          <g>
            <rect x={x(toMs(win.start))} y={PAD.t} width={Math.max(2, x(toMs(win.end)) - x(toMs(win.start)))} height={ih}
              fill="rgba(251,113,133,0.09)" stroke="rgba(251,113,133,0.35)" strokeDasharray="3 3" />
            <text x={x(toMs(win.start)) + 6} y={PAD.t + 13} fontSize="10.5" fill="#ffb3bd" fontWeight={600}>
              Freeze window {hhmm(win.start)}–{hhmm(win.end)}
            </text>
          </g>
        )}

        {ticksY.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={PAD.l + iw} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,0.08)" />
            <text x={PAD.l - 8} y={y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="#8794a8" className="num">{v}°</text>
          </g>
        ))}
        {ticksX.map((t) => (
          <text key={t} x={x(t)} y={H - 10} textAnchor="middle" fontSize="10.5" fill="#8794a8" className="num">{istLabel(t)}</text>
        ))}

        <line x1={PAD.l} x2={PAD.l + iw} y1={y0} y2={y0} stroke="#8be9ff" strokeOpacity={0.55} strokeDasharray="5 4" />
        <text x={PAD.l + 4} y={y0 - 5} fontSize="10.5" fill="#8be9ff" fontWeight={600}>0 °C</text>
        <line x1={PAD.l} x2={PAD.l + iw} y1={y(8)} y2={y(8)} stroke="#fbbf24" strokeOpacity={0.4} strokeDasharray="2 4" />

        {amb.length > 1 && <path d={ambLine} fill="none" stroke="#c9b6ff" strokeWidth={1.6} strokeDasharray="5 4" strokeOpacity={0.85} />}
        <path d={area} fill="url(#ta)" />
        <path d={line} fill="none" stroke="url(#tg)" strokeWidth={2.4} strokeLinejoin="round" filter="url(#glow)" />

        <g>
          <circle cx={x(minPt.t)} cy={y(minPt.v)} r={5} fill="#ff7a8a" stroke="#0b1220" strokeWidth={2} />
          <text x={x(minPt.t)} y={y(minPt.v) + 19} textAnchor="middle" fontSize="11" fontWeight={700} fill="#ffb3bd" className="num">
            {fmtC(minPt.v)}
          </text>
        </g>

        {hp && (
          <g pointerEvents="none">
            <line x1={x(hp.t)} x2={x(hp.t)} y1={PAD.t} y2={PAD.t + ih} stroke="rgba(232,238,246,0.25)" />
            <circle cx={x(hp.t)} cy={y(hp.v)} r={4} fill={hp.v <= 0 ? "#ff7a8a" : "#8be9ff"} stroke="#0b1220" strokeWidth={2} />
            {hAmb && <circle cx={x(hp.t)} cy={y(hAmb.v)} r={3} fill="#c9b6ff" />}
          </g>
        )}
      </svg>
      {hp && (
        <div className="chart-tip" style={{ left: x(hp.t), top: y(hp.v) }}>
          <div className="mono faint" style={{ fontSize: 11 }}>{hhmm(hp.ts)} IST</div>
          <div>Logger <b className="num" style={{ color: hp.v <= 0 ? "var(--danger)" : "var(--frost)" }}>{fmtC(hp.v)}</b></div>
          {hAmb && <div>Outside air <b className="num" style={{ color: "#c9b6ff" }}>{fmtC(hAmb.v)}</b></div>}
        </div>
      )}
      <div className="chart-legend" style={{ paddingLeft: PAD.l, marginTop: 6 }}>
        <span><i className="lg-line" /> Inside the cold box</span>
        {hub && amb.length > 1 && <span><i className="lg-dash" /> Outside air at {hub.name} (Open-Meteo)</span>}
        {win && <span><i className="lg-band" /> Time below 0 °C</span>}
      </div>
    </div>
  );
}
