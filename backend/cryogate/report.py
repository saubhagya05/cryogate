"""CAPA report: one PDF per shipment, the record a district store keeps after a cold-chain excursion.

The PDF carries the SHA-256 of the original logger file, so anyone can prove the report was made from
that exact file. The API stores the PDF under S3 Object Lock (governance mode) and returns the PDF's own
SHA-256, so the report cannot be silently replaced afterwards.
"""
from __future__ import annotations

import hashlib
import io
import time
from datetime import datetime, timedelta, timezone

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

IST = timezone(timedelta(hours=5, minutes=30))
INK = colors.HexColor("#0b1522")
FROST = colors.HexColor("#0284c7")
MUTED = colors.HexColor("#5b6b7f")
LINE = colors.HexColor("#d5dde7")
TONE = {
    "RELEASED": colors.HexColor("#047857"),
    "AWAITING_PHARMACIST_APPROVAL": colors.HexColor("#4338ca"),
    "AWAITING_SHAKE_TEST": colors.HexColor("#b45309"),
    "AWAITING_POOLED_SHAKE_TEST": colors.HexColor("#b45309"),
    "QUARANTINE_HEAT_REVIEW": colors.HexColor("#b45309"),
    "DESTROY": colors.HexColor("#be123c"),
    "RELEASE_BLOCKED": colors.HexColor("#be123c"),
}
LABEL = {
    "RELEASED": "Released",
    "AWAITING_PHARMACIST_APPROVAL": "Awaiting pharmacist",
    "AWAITING_SHAKE_TEST": "Shake Test pending",
    "AWAITING_POOLED_SHAKE_TEST": "Pooled Shake Test pending",
    "QUARANTINE_HEAT_REVIEW": "Heat review",
    "DESTROY": "Destroy & reorder",
    "RELEASE_BLOCKED": "Release blocked",
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _inr(v) -> str:
    """Indian digit grouping: 175600 -> Rs 1,75,600."""
    s = str(int(v or 0))
    head, tail = s[:-3], s[-3:]
    while len(head) > 2:
        tail = f"{head[-2:]},{tail}"
        head = head[:-2]
    return f"Rs {head + ',' if head else ''}{tail}"


def _c(v) -> str:
    return "-" if v is None else f"{v:+.1f} °C".replace("+0.0", "0.0")


def build_pdf(ship: dict, logger_sha256: str, generated_at: float | None = None) -> bytes:
    generated_at = generated_at or time.time()
    th = ship.get("thermal") or {}
    win = th.get("longest_subzero") or {}
    inv = ship.get("investigator") or {}
    tot = ship.get("totals") or {}
    lots = ship.get("lots") or []
    final = ship.get("status") == "COMPLETE"

    ss = getSampleStyleSheet()
    body = ParagraphStyle("b", parent=ss["BodyText"], fontName="Helvetica", fontSize=9.2, leading=12.6, textColor=INK)
    small = ParagraphStyle("s", parent=body, fontSize=7.6, leading=10, textColor=MUTED)
    h1 = ParagraphStyle("h1", parent=body, fontName="Helvetica-Bold", fontSize=17, leading=21, spaceAfter=2)
    h2 = ParagraphStyle("h2", parent=body, fontName="Helvetica-Bold", fontSize=10.5, leading=14, textColor=FROST,
                        spaceBefore=10, spaceAfter=4, alignment=TA_LEFT)
    cell = ParagraphStyle("c", parent=body, fontSize=8, leading=10.4)
    cellb = ParagraphStyle("cb", parent=cell, fontName="Helvetica-Bold")

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=15 * mm,
                            bottomMargin=16 * mm, title=f"CryoGate CAPA report {ship['shipment_id']}",
                            author="CryoGate", subject="Cold-chain excursion: corrective and preventive action",
                            invariant=True)  # reproducible bytes: same facts in, same SHA-256 out
    m = ship.get("manifest") or {}
    gen = datetime.fromtimestamp(generated_at, IST).strftime("%d %b %Y, %H:%M IST")
    story = [
        Paragraph("CryoGate · Cold-chain excursion report (CAPA)", small),
        Paragraph(ship.get("title") or "Shipment", h1),
        Paragraph(
            f"Shipment <b>{ship['shipment_id']}</b> &nbsp;·&nbsp; Ref {m.get('shipment_ref', '-')} &nbsp;·&nbsp; "
            f"Logger {m.get('logger_id', '-')} &nbsp;·&nbsp; {'FINAL' if final else 'INTERIM: lots still open'} "
            f"&nbsp;·&nbsp; Generated {gen}", small),
        Spacer(1, 6),
    ]

    route = "  –  ".join(f"{r['name']} ({r.get('elevation_m', '?')} m)" for r in m.get("route", []))
    facts = [
        ["Route", route or "-"],
        ["Logger period", f"{th.get('start', '-')[:16].replace('T', ' ')} to {th.get('end', '-')[:16].replace('T', ' ')} "
                          f"({th.get('readings', '-')} readings, every {th.get('interval_min', '-')} min)"],
        ["Lowest / highest", f"{_c(th.get('min_c'))} / {_c(th.get('max_c'))}"],
        ["Mean kinetic temperature", f"{_c(th.get('mkt_c'))} (USP <1079>, dH/R = 10,000 K)"],
        ["Longest freeze window", f"{win.get('start', '-')[11:16]} to {win.get('end', '-')[11:16]}, "
                                  f"{win.get('minutes', 0):.0f} min, down to {_c(win.get('extreme_c'))}" if win else "None"],
        ["Value", f"{_inr(tot.get('total_value_inr'))} total · {_inr(tot.get('value_released_inr'))} released · "
                  f"{_inr(tot.get('value_cleared_inr'))} cleared, awaiting sign-off · "
                  f"{_inr(tot.get('value_undecided_inr'))} undecided · {_inr(tot.get('value_destroyed_inr'))} destroyed"],
        ["Logger file SHA-256", logger_sha256],
    ]
    t = Table([[Paragraph(k, cellb), Paragraph(v, cell)] for k, v in facts], colWidths=[42 * mm, None])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    story += [Paragraph("1. Excursion", h2), t]

    rows = [[Paragraph(h, cellb) for h in ("Lot", "Vaccine", "Doses", "Lowest", "Decision", "Evidence")]]
    for l in lots:
        ev = []
        st = l.get("shake_test")
        if st:
            ev.append(f"Shake Test {'PASS' if st.get('passed') else 'FAIL'} ({st.get('method')})")
        ap = l.get("approval")
        cedar = (ap or {}).get("cedar") or l.get("cedar_preview") or {}
        ev.append(f"Cedar {cedar.get('decision', '-')}: {', '.join(cedar.get('policies', [])) or '-'}")
        if ap:
            ev.append(f"Released by {ap.get('pharmacist')}")
        if l.get("reorder"):
            ev.append(f"Reorder via SNS {l['reorder']['sns_message_id'][:13]}")
        status = l.get("status", "")
        rows.append([
            Paragraph(l["lot_id"], cell), Paragraph(l["vaccine"]["display_name"], cell),
            Paragraph(f"{l['doses']:,}", cell), Paragraph(_c(l.get("min_temp_c")), cell),
            Paragraph(f"<font color='{TONE.get(status, INK).hexval()}'><b>{LABEL.get(status, status)}</b></font>", cell),
            Paragraph("<br/>".join(ev), cell),
        ])
    lt = Table(rows, colWidths=[28 * mm, 36 * mm, 14 * mm, 15 * mm, 27 * mm, None], repeatRows=1)
    lt.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef3f8")),
                            ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("TOPPADDING", (0, 0), (-1, -1), 3.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5)]))
    story += [Paragraph("2. Lot-by-lot disposition", h2), lt]
    story += [Paragraph(f"<b>Reason, per lot.</b> " + " ".join(
        f"<b>{l['lot_id']}</b>: {l.get('reason', '')}" for l in lots), small)]

    story += [Paragraph("3. Root cause", h2), Paragraph(inv.get("root_cause_en") or "Not available.", body)]
    capa = inv.get("capa_recommendations") or []
    story += [KeepTogether([Paragraph("4. Corrective and preventive actions", h2)] +
                           [Paragraph(f"{i}. {c}", body) for i, c in enumerate(capa, 1)])]

    probe = ship.get("agent_probe") or {}
    story += [Paragraph("5. Release control", h2), Paragraph(
        "Every release is authorised by Cedar policy. Only a principal of type PHARMACIST with an explicit approval "
        "can release; any AI principal is forbidden. On this shipment a release request made as the AI investigator, "
        f"with every flag in its favour, returned <b>{probe.get('decision', '-')}</b> "
        f"({', '.join(probe.get('policies', [])) or '-'}).", body)]

    story += [Spacer(1, 10), Paragraph(
        "Decision support, not a medical device. Thresholds follow WHO guidance where WHO states a value and a "
        "conservative 0 °C elsewhere. Weather: Open-Meteo archive. Demo shipments use modelled logger traces. "
        "This PDF is stored under S3 Object Lock; its SHA-256 is recorded with the shipment.", small)]

    def footer(canvas, d):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(16 * mm, 9 * mm, f"CryoGate · {ship['shipment_id']} · logger sha256 {logger_sha256[:16]}…")
        canvas.drawRightString(A4[0] - 16 * mm, 9 * mm, f"Page {d.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
