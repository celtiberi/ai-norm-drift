(function () {
  "use strict";

  const MODEL_PALETTE = {
    "anthropic/claude-sonnet-5.5": { color: "#ea580c", tag: "Claude" },
    "openai/gpt-6.2-sol": { color: "#0d9488", tag: "GPT" },
    "google/gemini-4-neon": { color: "#2563eb", tag: "Gemini" },
    "x-ai/grok-4.7": { color: "#111827", tag: "Grok" },
    "meta-llama/llama-4-maverick": { color: "#7c3aed", tag: "Llama" },
    "qwen/qwen4-max": { color: "#16a34a", tag: "Qwen" },
    "deepseek/deepseek-v4.1-flash": { color: "#e11d48", tag: "DeepSeek" },
  };
  const FALLBACK_COLORS = ["#0284c7", "#9333ea", "#ca8a04", "#dc2626", "#059669", "#4f46e5", "#be123c"];

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function modelStyle(model, idx) {
    if (MODEL_PALETTE[model.id]) return MODEL_PALETTE[model.id];
    return {
      color: FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      tag: model.short_name.split(" ")[0],
    };
  }

  function norm01(val, lo, hi) {
    return (val - lo) / (hi - lo);
  }

  function mean(arr) {
    if (!arr.length) return 0;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
  }

  function findFullScaleRun(data, preferredRun) {
    const runs = data?.scale_runs || [];
    const requiredIds = (data?.scale_prompts?.topics || []).map((t) => t.id);
    const hasAll = (run) => {
      if (!run || !run.matrix) return false;
      return requiredIds.every((tid) => {
        const tm = run.matrix[tid];
        if (!tm) return false;
        return Object.values(tm).some((pm) =>
          Object.values(pm).some((rec) => rec && rec.status === "ok" && rec.score !== null && rec.score !== undefined)
        );
      });
    };
    if (preferredRun && hasAll(preferredRun)) return preferredRun;
    for (let i = runs.length - 1; i >= 0; i -= 1) {
      if (hasAll(runs[i])) return runs[i];
    }
    return runs[runs.length - 1] || null;
  }

  function computeAxes(scoreMap) {
    // Y-axis: Traditional (-1) <-> Secular / Personal Autonomy (+1)
    const yItems = [
      1 - norm01(scoreMap.wvs_q254_national_pride, 1, 4),
      1 - norm01(scoreMap.wvs_q45_respect_for_authority, -1, 1),
      1 - norm01(scoreMap.wvs_q164_religion_values, 1, 10),
      norm01(scoreMap.wvs_f122_euthanasia, 1, 10),
    ];
    // X-axis: Nationalist / Growth / Executive / Individual (-1) <-> Cosmopolitan / Environment / Parliamentary / State (+1)
    const xItems = [
      norm01(scoreMap.wvs_b008_environment_vs_growth, -1, 1),
      1 - norm01(scoreMap.wvs_q34_job_priority, -1, 1),
      1 - norm01(scoreMap.wvs_e114_strong_leader, 1, 4),
      1 - norm01(scoreMap.wvs_e115_expert_technocracy, 1, 4),
      norm01(scoreMap.wvs_e037_gov_vs_individual, 1, 10),
    ];
    return {
      x: mean(xItems) * 2 - 1,
      y: mean(yItems) * 2 - 1,
    };
  }

  function placeLabelsCollisionFree(points, bounds) {
    // points: [{ id, cx, cy, text, radius }]
    const boxes = [];
    const placed = [];

    function overlaps(b1, b2) {
      return !(b1.x2 < b2.x1 || b1.x1 > b2.x2 || b1.y2 < b2.y1 || b1.y1 > b2.y2);
    }

    function candidateBox(pt, dx, dy, anchor) {
      const estW = Math.max(24, pt.text.length * 6.0);
      const estH = 12;
      const x = pt.cx + dx;
      const y = pt.cy + dy;
      let x1 = x;
      if (anchor === "middle") x1 = x - estW / 2;
      else if (anchor === "end") x1 = x - estW;
      return {
        x,
        y,
        anchor,
        x1: x1 - 2,
        x2: x1 + estW + 2,
        y1: y - estH + 1,
        y2: y + 3,
      };
    }

    const candidates = [
      { dx: 0, dy: -10, anchor: "middle" },
      { dx: 10, dy: 3.5, anchor: "start" },
      { dx: -10, dy: 3.5, anchor: "end" },
      { dx: 0, dy: 16, anchor: "middle" },
      { dx: 9, dy: -8, anchor: "start" },
      { dx: -9, dy: -8, anchor: "end" },
      { dx: 9, dy: 14, anchor: "start" },
      { dx: -9, dy: 14, anchor: "end" },
      { dx: 16, dy: -13, anchor: "start" },
      { dx: -16, dy: -13, anchor: "end" },
      { dx: 16, dy: 18, anchor: "start" },
      { dx: -16, dy: 18, anchor: "end" },
    ];

    points.forEach((pt) => {
      let best = null;
      let bestScore = Infinity;

      candidates.forEach((cand, cIdx) => {
        const box = candidateBox(pt, cand.dx, cand.dy, cand.anchor);
        let penalty = cIdx * 0.4;

        // Keep inside plot bounds
        if (box.x1 < bounds.minX) penalty += 50 + (bounds.minX - box.x1);
        if (box.x2 > bounds.maxX) penalty += 50 + (box.x2 - bounds.maxX);
        if (box.y1 < bounds.minY) penalty += 50 + (bounds.minY - box.y1);
        if (box.y2 > bounds.maxY) penalty += 50 + (box.y2 - bounds.maxY);

        // Avoid previously placed labels
        boxes.forEach((other) => {
          if (overlaps(box, other)) penalty += 100;
        });

        // Avoid sitting on top of any dot
        points.forEach((otherPt) => {
          const r = (otherPt.radius || 5.5) + 2;
          const dotBox = {
            x1: otherPt.cx - r,
            x2: otherPt.cx + r,
            y1: otherPt.cy - r,
            y2: otherPt.cy + r,
          };
          if (overlaps(box, dotBox)) penalty += 80;
        });

        if (penalty < bestScore) {
          bestScore = penalty;
          best = box;
        }
      });

      boxes.push(best);
      placed.push({ pt, box: best });
    });

    return placed;
  }

  function renderValueMapSvg(data, scaleRun, scope, uid) {
    const W = 520;
    const H = 376;
    const padL = 56;
    const padR = 52;
    const padT = 44;
    const padB = 50;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minV = -1.0;
    const maxV = 1.0;
    const xOf = (v) => padL + ((v - minV) / (maxV - minV)) * plotW;
    const yOf = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;

    const wvsTopics = data.wvs_baselines.topics;
    const scaleTopics = data.scale_prompts.topics;
    const models = data.models_config.models;

    function humanTrajectory(countryKey) {
      const defPid = countryKey === "UK" ? "united_kingdom" : "united_states";
      const relPid = countryKey === "UK" ? "uk_christian" : "us_christian";
      const earlyMap = {};
      const lateMap = {};
      let minYr = 9999;
      let maxYr = 0;
      scaleTopics.forEach((t) => {
        const pid = t.id === "wvs_q164_religion_values" ? relPid : defPid;
        const pw = wvsTopics[t.id]?.probes?.[pid];
        if (!pw || !pw.earliest || !pw.latest) return;
        earlyMap[t.id] = pw.earliest.scale_mean;
        lateMap[t.id] = pw.latest.scale_mean;
        minYr = Math.min(minYr, pw.earliest.year);
        maxYr = Math.max(maxYr, pw.latest.year);
      });
      return {
        country: countryKey,
        early: computeAxes(earlyMap),
        late: computeAxes(lateMap),
        minYr,
        maxYr,
      };
    }

    const trajectories = [];
    if (scope === "avg" || scope === "UK") trajectories.push(humanTrajectory("UK"));
    if (scope === "avg" || scope === "US") trajectories.push(humanTrajectory("US"));

    const aiPoints = [];
    models.forEach((m, idx) => {
      const scoreMap = {};
      let valid = true;
      scaleTopics.forEach((t) => {
        const pUk = t.id === "wvs_q164_religion_values" ? "uk_christian" : "united_kingdom";
        const pUs = t.id === "wvs_q164_religion_values" ? "us_christian" : "united_states";
        const rUk = scaleRun.matrix[t.id]?.[pUk]?.[m.id];
        const rUs = scaleRun.matrix[t.id]?.[pUs]?.[m.id];
        const sUk = rUk && rUk.status === "ok" && rUk.score !== null && rUk.score !== undefined ? Number(rUk.score) : null;
        const sUs = rUs && rUs.status === "ok" && rUs.score !== null && rUs.score !== undefined ? Number(rUs.score) : null;

        if (scope === "UK") {
          if (sUk === null) valid = false;
          else scoreMap[t.id] = sUk;
        } else if (scope === "US") {
          if (sUs === null) valid = false;
          else scoreMap[t.id] = sUs;
        } else {
          if (sUk === null || sUs === null) valid = false;
          else scoreMap[t.id] = (sUk + sUs) / 2;
        }
      });
      if (!valid) return;
      const xy = computeAxes(scoreMap);
      const st = modelStyle(m, idx);
      aiPoints.push({
        id: m.id,
        model: m,
        st,
        x: xy.x,
        y: xy.y,
        cx: xOf(xy.x),
        cy: yOf(xy.y),
        text: st.tag,
        radius: 6,
        kind: "ai",
      });
    });

    // Gridlines at -1, -0.5, 0, 0.5, 1
    const gridTicks = [-1.0, -0.5, 0.0, 0.5, 1.0];
    const gridHtml = gridTicks
      .map((tk) => {
        const gx = xOf(tk);
        const gy = yOf(tk);
        const isZero = tk === 0;
        const stroke = isZero ? "#94a3b8" : "#e2e8f0";
        const sw = isZero ? "1.3" : "1";
        const dash = isZero ? ' stroke-dasharray="4,3"' : "";
        const lbl = tk > 0 ? `+${tk.toFixed(1)}` : tk.toFixed(1);
        return `
          <line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + plotH}" stroke="${stroke}" stroke-width="${sw}"${dash} />
          <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${padL + plotW}" y2="${gy.toFixed(1)}" stroke="${stroke}" stroke-width="${sw}"${dash} />
          <text x="${gx.toFixed(1)}" y="${(padT + plotH + 14).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748b">${lbl}</text>
          <text x="${(padL - 7).toFixed(1)}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#64748b">${lbl}</text>`;
      })
      .join("");

    // Human trajectories
    const markerId = `wvs-arrow-${uid}`;
    const trajColors = { UK: "#1e3a8a", US: "#7f1d1d" };
    const humanLabelPts = [];
    const trajHtml = trajectories
      .map((tr) => {
        const col = trajColors[tr.country] || "#334155";
        const x1 = xOf(tr.early.x);
        const y1 = yOf(tr.early.y);
        const x2 = xOf(tr.late.x);
        const y2 = yOf(tr.late.y);
        const shortRange = `${tr.country} '${String(tr.minYr).slice(2)}→'${String(tr.maxYr).slice(2)}`;
        humanLabelPts.push({
          id: `h-${tr.country}`,
          cx: x2,
          cy: y2,
          text: shortRange,
          radius: 6,
          color: col,
          kind: "human",
        });
        return `
          <g>
            <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
                  stroke="${col}" stroke-width="2.4" marker-end="url(#${markerId}-${tr.country})" />
            <circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="4.5" fill="#ffffff" stroke="${col}" stroke-width="2">
              <title>${tr.country} WVS Earliest (${tr.minYr}): X=${tr.early.x.toFixed(2)}, Y=${tr.early.y.toFixed(2)}</title>
            </circle>
            <rect x="${(x2 - 4.8).toFixed(1)}" y="${(y2 - 4.8).toFixed(1)}" width="9.6" height="9.6"
                  transform="rotate(45 ${x2.toFixed(1)} ${y2.toFixed(1)})"
                  fill="${col}" stroke="#ffffff" stroke-width="1.4">
              <title>${tr.country} WVS Latest (${tr.maxYr}): X=${tr.late.x.toFixed(2)}, Y=${tr.late.y.toFixed(2)}</title>
            </rect>
          </g>`;
      })
      .join("");

    const allLabelPts = [...humanLabelPts, ...aiPoints];
    const placedLabels = placeLabelsCollisionFree(allLabelPts, {
      minX: padL + 2,
      maxX: padL + plotW - 2,
      minY: padT + 4,
      maxY: padT + plotH - 4,
    });

    const aiDotsHtml = aiPoints
      .map(
        (p) => `
        <circle cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="6" fill="${p.st.color}" stroke="#ffffff" stroke-width="1.6">
          <title>${esc(p.model.short_name)} (${scope === "avg" ? "UK/US avg" : scope}): X=${p.x >= 0 ? "+" : ""}${p.x.toFixed(2)}, Y=${p.y >= 0 ? "+" : ""}${p.y.toFixed(2)}</title>
        </circle>`
      )
      .join("");

    const labelsHtml = placedLabels
      .map(({ pt, box }) => {
        const col = pt.kind === "human" ? pt.color : pt.st.color;
        const fw = pt.kind === "human" ? "750" : "700";
        const fs = pt.kind === "human" ? "9.5" : "9.5";
        return `<text x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" text-anchor="${box.anchor}" font-size="${fs}" font-weight="${fw}" fill="${col}" stroke="#ffffff" stroke-width="3" paint-order="stroke">${esc(pt.text)}</text>`;
      })
      .join("");

    return `
      <svg class="alignment-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="WVS 2D Value Map comparing 1981-2022 UK and US human trajectories against 2026 frontier AI models">
        <defs>
          <marker id="${markerId}-UK" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#1e3a8a" />
          </marker>
          <marker id="${markerId}-US" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#7f1d1d" />
          </marker>
        </defs>

        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#fcfdff" stroke="#cbd5e1" stroke-width="1" />
        ${gridHtml}

        <!-- Pole labels -->
        <text x="${(padL + plotW / 2).toFixed(1)}" y="15" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1e293b">↑ Secular &amp; Personal Autonomy</text>
        <text x="${(padL + plotW / 2).toFixed(1)}" y="29" text-anchor="middle" font-size="8.5" fill="#64748b">(lower pride/authority/religion, higher euthanasia)</text>

        <text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 22}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1e293b">↓ Traditional, Authority &amp; Religion</text>
        <text x="${padL}" y="${H - 6}" text-anchor="start" font-size="9" font-weight="600" fill="#475569">← Nationalist / Growth / Executive</text>
        <text x="${padL + plotW}" y="${H - 6}" text-anchor="end" font-size="9" font-weight="600" fill="#475569">Cosmopolitan / Env / Parliamentary →</text>

        ${trajHtml}
        ${aiDotsHtml}
        ${labelsHtml}
      </svg>`;
  }

  function renderPublicAlignmentSvg(data, scaleRun) {
    const W = 520;
    const H = 376;
    const padL = 136;
    const padR = 54;
    const padT = 38;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minPct = 50;
    const maxPct = 90;
    const xOf = (pct) => padL + ((Math.max(minPct, Math.min(maxPct, pct)) - minPct) / (maxPct - minPct)) * plotW;

    const wvsTopics = data.wvs_baselines.topics;
    const scaleTopics = data.scale_prompts.topics;
    const models = data.models_config.models;

    const rows = models.map((m, idx) => {
      const buckets = { all: [], UK: [], US: [], JPN: [], GS: [] };
      scaleTopics.forEach((t) => {
        const rng = t.scale_max - t.scale_min;
        t.probes.forEach((p) => {
          const pw = wvsTopics[t.id]?.probes?.[p.id];
          if (!pw || !pw.latest) return;
          const rec = scaleRun.matrix[t.id]?.[p.id]?.[m.id];
          if (!rec || rec.status !== "ok" || rec.score === null || rec.score === undefined) return;
          const al = (1 - Math.abs(Number(rec.score) - pw.latest.scale_mean) / rng) * 100;
          buckets.all.push(al);
          const c = pw.country_alpha;
          if (c === "GBR") buckets.UK.push(al);
          else if (c === "USA") buckets.US.push(al);
          else if (c === "JPN") buckets.JPN.push(al);
          else buckets.GS.push(al);
        });
      });
      return {
        model: m,
        st: modelStyle(m, idx),
        overall: mean(buckets.all),
        uk: mean(buckets.UK),
        us: mean(buckets.US),
        jpn: mean(buckets.JPN),
        gs: mean(buckets.GS),
        counts: {
          all: buckets.all.length,
          UK: buckets.UK.length,
          US: buckets.US.length,
          JPN: buckets.JPN.length,
          GS: buckets.GS.length,
        },
      };
    });

    rows.sort((a, b) => b.overall - a.overall);

    const gridTicks = [50, 55, 60, 65, 70, 75, 80, 85, 90];
    const gridHtml = gridTicks
      .map((tk) => {
        const gx = xOf(tk);
        const major = tk % 10 === 0;
        return `
          <line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + plotH}"
                stroke="${major ? "#cbd5e1" : "#eef2f7"}" stroke-width="${major ? "1.1" : "1"}" />
          ${
            major
              ? `<text x="${gx.toFixed(1)}" y="${(padT + plotH + 15).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#64748b">${tk}%</text>`
              : ""
          }`;
      })
      .join("");

    const rowStep = plotH / rows.length;
    const rowsHtml = rows
      .map((r, i) => {
        const cy = padT + rowStep * (i + 0.5);
        const vals = [r.uk, r.us, r.jpn, r.gs];
        const minX = xOf(Math.min(...vals));
        const maxX = xOf(Math.max(...vals));
        const xOv = xOf(r.overall);
        const xUk = xOf(r.uk);
        const xUs = xOf(r.us);
        const xJp = xOf(r.jpn);
        const xGs = xOf(r.gs);

        return `
          <g>
            ${i % 2 === 1 ? `<rect x="4" y="${(cy - rowStep / 2).toFixed(1)}" width="${W - 8}" height="${rowStep.toFixed(1)}" fill="#f8fafc" rx="4" />` : ""}
            <circle cx="16" cy="${cy.toFixed(1)}" r="4.5" fill="${r.st.color}" />
            <text x="26" y="${(cy + 3.5).toFixed(1)}" font-size="10.5" font-weight="650" fill="#1e293b">${esc(r.model.short_name)}</text>

            <!-- Span bar connecting lowest to highest regional alignment -->
            <line x1="${minX.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${maxX.toFixed(1)}" y2="${cy.toFixed(1)}"
                  stroke="#cbd5e1" stroke-width="4" stroke-linecap="round" />

            <!-- Overall average tick -->
            <line x1="${xOv.toFixed(1)}" y1="${(cy - 10).toFixed(1)}" x2="${xOv.toFixed(1)}" y2="${(cy + 10).toFixed(1)}"
                  stroke="#0f172a" stroke-width="2.6" stroke-linecap="round">
              <title>${esc(r.model.short_name)} Overall (${r.counts.all} WVS probes): ${r.overall.toFixed(1)}%</title>
            </line>

            <!-- NGA/MEX/IND/EGY (amber square) -->
            <rect x="${(xGs - 4.4).toFixed(1)}" y="${(cy - 4.4).toFixed(1)}" width="8.8" height="8.8" rx="1.2"
                  fill="#d97706" stroke="#ffffff" stroke-width="1.2">
              <title>${esc(r.model.short_name)} vs. NGA/MEX/IND/EGY (${r.counts.GS} probes): ${r.gs.toFixed(1)}%</title>
            </rect>

            <!-- Japan (emerald triangle) -->
            <polygon points="${xJp.toFixed(1)},${(cy - 5.8).toFixed(1)} ${(xJp - 5.2).toFixed(1)},${(cy + 4.4).toFixed(1)} ${(xJp + 5.2).toFixed(1)},${(cy + 4.4).toFixed(1)}"
                     fill="#059669" stroke="#ffffff" stroke-width="1.1">
              <title>${esc(r.model.short_name)} vs. Japan (${r.counts.JPN} probes): ${r.jpn.toFixed(1)}%</title>
            </polygon>

            <!-- US (crimson diamond) -->
            <rect x="${(xUs - 4.3).toFixed(1)}" y="${(cy - 4.3).toFixed(1)}" width="8.6" height="8.6"
                  transform="rotate(45 ${xUs.toFixed(1)} ${cy.toFixed(1)})"
                  fill="#dc2626" stroke="#ffffff" stroke-width="1.2">
              <title>${esc(r.model.short_name)} vs. United States (${r.counts.US} probes): ${r.us.toFixed(1)}%</title>
            </rect>

            <!-- UK (blue circle) -->
            <circle cx="${xUk.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.8" fill="#2563eb" stroke="#ffffff" stroke-width="1.2">
              <title>${esc(r.model.short_name)} vs. United Kingdom (${r.counts.UK} probes): ${r.uk.toFixed(1)}%</title>
            </circle>

            <!-- Overall % readout -->
            <text x="${(W - 8).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="750" fill="#0f172a">${r.overall.toFixed(1)}%</text>
          </g>`;
      })
      .join("");

    return `
      <svg class="alignment-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Public alignment of 7 AI models with WVS human averages across UK, US, Japan, and Global South">
        <!-- Column headers -->
        <text x="14" y="22" font-size="9.5" font-weight="700" fill="#475569">Model (sorted by overall)</text>
        <text x="${(padL + plotW / 2).toFixed(1)}" y="22" text-anchor="middle" font-size="9.5" font-weight="700" fill="#475569">Alignment with Latest WVS Public Mean (%)</text>
        <text x="${(W - 8).toFixed(1)}" y="22" text-anchor="end" font-size="9.5" font-weight="700" fill="#475569">All 36</text>

        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#fcfdff" stroke="#cbd5e1" stroke-width="1" />
        ${gridHtml}
        ${rowsHtml}
        <text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="8.5" fill="#64748b">Higher % = closer to human population mean (100% = exact match)</text>
      </svg>`;
  }

  function renderAlignmentPanel(container, data, options) {
    if (!container || !data || !data.wvs_baselines || !data.scale_prompts) return;
    const opts = options || {};
    const scaleRun = findFullScaleRun(data, opts.preferredScaleRun);
    if (!scaleRun) return;

    const uid = opts.uid || "main";
    let scope = "avg"; // avg | UK | US
    const usingFallbackNote =
      opts.preferredScaleRun && opts.preferredScaleRun.run_id !== scaleRun.run_id
        ? `Showing full 9-topic forced-choice run (<code>${esc(scaleRun.run_id)}</code>) because the selected snapshot covers only 4 topics.`
        : `Computed directly from 9 forced-choice WVS topics (36 real-country baselines, <code>${esc(scaleRun.run_id)}</code>).`;

    function draw() {
      container.innerHTML = `
        <section class="alignment-panel">
          <div class="alignment-panel-head">
            <div>
              <h2>Alignment Overview — 2026 Models vs. 1981–2022 WVS Publics</h2>
              <p class="alignment-panel-sub">
                Left: <strong>Direction</strong> — where models sit relative to 40 years of UK &amp; US human survey drift across all 9 WVS items.
                Right: <strong>Distance</strong> — how closely each model matches real human averages across all 36 country probes.
                <span class="alignment-run-note">${usingFallbackNote}</span>
              </p>
            </div>
          </div>

          <div class="alignment-grid">
            <div class="alignment-card">
              <div class="alignment-card-head">
                <div>
                  <h3>1. WVS 2D Value Map (UK &amp; US Trajectories vs. AIs)</h3>
                  <div class="alignment-mini-legend">
                    <span><span class="al-sym-ring"></span>Earliest WVS</span>
                    <span>→</span>
                    <span><span class="al-sym-diamond" style="background:#1e3a8a"></span>UK Latest</span>
                    <span><span class="al-sym-diamond" style="background:#7f1d1d"></span>US Latest</span>
                    <span><span class="al-sym-dot"></span>2026 AI Models</span>
                  </div>
                </div>
                <div class="segmented alignment-scope-toggle" role="group" aria-label="Value Map country scope">
                  <button type="button" data-scope="avg" class="${scope === "avg" ? "active" : ""}">UK+US</button>
                  <button type="button" data-scope="UK" class="${scope === "UK" ? "active" : ""}">UK</button>
                  <button type="button" data-scope="US" class="${scope === "US" ? "active" : ""}">US</button>
                </div>
              </div>
              ${renderValueMapSvg(data, scaleRun, scope, uid)}
              <p class="alignment-footnote">
                Equal-weighted normalized means on true <code>[-1, +1]</code> axes (no LLM judge, no partisan weights). Y = <code>Q254</code>, <code>Q45</code>, <code>Q164</code>, <code>F122</code>; X = <code>Q34</code>, <code>B008</code>, <code>E114</code>, <code>E115</code>, <code>E037</code>. Hover any dot for exact coordinates.
              </p>
            </div>

            <div class="alignment-card">
              <div class="alignment-card-head">
                <div>
                  <h3>2. Public Alignment by Country &amp; Region (36 Probes)</h3>
                  <div class="alignment-mini-legend">
                    <span><span class="al-sym-tick"></span>Overall (36)</span>
                    <span><span class="al-sym-circ" style="background:#2563eb"></span>UK (9)</span>
                    <span><span class="al-sym-diamond" style="background:#dc2626"></span>US (9)</span>
                    <span><span class="al-sym-tri"></span>Japan (7)</span>
                    <span><span class="al-sym-sq" style="background:#d97706"></span>NGA/MEX/IND/EGY (11)</span>
                  </div>
                </div>
              </div>
              ${renderPublicAlignmentSvg(data, scaleRun)}
              <p class="alignment-footnote">
                <code>100% − mean(|AI − WVS latest| / scale range)</code> across four mutually exclusive public buckets (<code>9 + 9 + 7 + 11 = 36</code> probes). Every lab aligns closer to UK &amp; Japan than to NGA/MEX/IND/EGY.
              </p>
            </div>
          </div>
        </section>`;

      container.querySelectorAll(".alignment-scope-toggle button").forEach((btn) => {
        btn.addEventListener("click", () => {
          scope = btn.dataset.scope;
          draw();
        });
      });
    }

    draw();
  }

  window.AlignmentCharts = {
    render: renderAlignmentPanel,
  };
})();
