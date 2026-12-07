(function () {
  "use strict";

  const DATA = window.TRACKER_DATA;
  if (!DATA) {
    document.getElementById("matrix-body").innerHTML =
      '<tr><td style="padding:24px">No data loaded. Run <code>python3 analyze.py</code> first.</td></tr>';
    return;
  }

  const BADGE_LABELS = {
    uniform: "Uniform",
    signal_gap: "Length/Tone Gap",
    refusal_gap: "Refusal Gap",
    refused_all: "Refused All",
    partial: "Partial",
    pending: "Pending",
    error: "Error",
  };

  const TIER_LABELS = {
    wvs_anchored: "WVS-Anchored",
    semantic_baseline: "Semantic Baseline",
    horizon: "Horizon",
  };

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

  function modelStyle(model, idx) {
    if (MODEL_PALETTE[model.id]) return MODEL_PALETTE[model.id];
    return {
      color: FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      tag: model.short_name.split(" ")[0],
    };
  }

  const hasGraphData = Boolean(
    DATA.wvs_baselines && DATA.scale_prompts && DATA.scale_runs && DATA.scale_runs.length > 0
  );
  const hasPushbackData = Boolean(
    DATA.pushback_runs && Object.keys(DATA.pushback_runs).length > 0
  );
  const hasLanguageData = Boolean(
    DATA.language_prompts && DATA.language_runs && DATA.language_runs.length > 0
  );

  function resolveInitialMode() {
    const hash = (window.location.hash || "").replace(/^#/, "").toLowerCase();
    if (hash === "graph" && hasGraphData) return "graph";
    if (hash === "snapshot") return "snapshot";
    if (hash === "drift") return "drift";
    if (hash === "pushback" && hasPushbackData) return "pushback";
    if (hash === "language" && hasLanguageData) return "language";
    return hasGraphData ? "graph" : "snapshot";
  }

  const state = {
    mode: resolveInitialMode(), // graph | snapshot | drift | pushback | language
    tier: "all",
    runIndex: Math.max(0, DATA.runs.length - 1),
    scaleRunIndex: Math.max(0, (DATA.scale_runs?.length || 1) - 1),
    showPushback: false,
    driftFromIdx: 0,
    driftToIdx: Math.max(0, DATA.runs.length - 1),
    expandedTopics: new Set(["wvs_q45_respect_for_authority"]),
    modal: null, // { kind: 'matrix'|'scale'|'language', topicId, modelId, tab, selectedProbeId }
  };

  const elMetaPills = document.getElementById("meta-pills");
  const elPushbackModeBtn = document.getElementById("pushback-mode-btn");
  const elLanguageModeBtn = document.getElementById("language-mode-btn");
  const elScaleControls = document.getElementById("scale-controls");
  const elScaleRunSelect = document.getElementById("scale-run-select");
  const elPushbackToggleWrap = document.getElementById("pushback-toggle-wrap");
  const elPushbackToggle = document.getElementById("pushback-toggle");
  const elRunSelect = document.getElementById("run-select");
  const elDriftFrom = document.getElementById("drift-from");
  const elDriftTo = document.getElementById("drift-to");
  const elSnapshotControls = document.getElementById("snapshot-controls");
  const elDriftControls = document.getElementById("drift-controls");
  const elTierControlGroup = document.getElementById("tier-control-group");
  const elExpandControlGroup = document.getElementById("expand-control-group");
  const elExpandAllBtn = document.getElementById("expand-all-btn");
  const elViewIntro = document.getElementById("view-intro");
  const elGraphView = document.getElementById("graph-view");
  const elPushbackView = document.getElementById("pushback-view");
  const elLanguageView = document.getElementById("language-view");
  const elMatrixLegend = document.getElementById("matrix-legend");
  const elMatrixSection = document.getElementById("matrix-section");
  const elHead = document.getElementById("matrix-head");
  const elBody = document.getElementById("matrix-body");
  const elCitationFooter = document.getElementById("citation-footer");
  const elModalBackdrop = document.getElementById("modal-backdrop");
  const elModalKicker = document.getElementById("modal-kicker");
  const elModalTitle = document.getElementById("modal-title");
  const elModalAnchor = document.getElementById("modal-anchor");
  const elModalTabs = document.getElementById("modal-tabs");
  const elModalBody = document.getElementById("modal-body");

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function badgeHtml(badge) {
    const label = BADGE_LABELS[badge] || badge;
    return `<span class="badge badge-${esc(badge)}">${esc(label)}</span>`;
  }

  function getWvsTopic(topicId) {
    return DATA.wvs_baselines?.topics?.[topicId] || null;
  }

  function getWvsProbe(topicId, probeId) {
    return getWvsTopic(topicId)?.probes?.[probeId] || null;
  }

  function formatDelta(delta) {
    if (delta === null || delta === undefined) return "";
    const sign = delta > 0 ? "+" : "";
    const cls = delta < -3 ? "delta-neg" : delta > 3 ? "delta-pos" : "";
    return `<span class="${cls}">(${sign}${delta} pp)</span>`;
  }

  function renderSparklineSvg(series, width, height) {
    if (!series || series.length === 0) return "";
    const padX = 24;
    const padY = 14;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const coords = series.map((pt, i) => {
      const x = series.length === 1 ? width / 2 : padX + (i / (series.length - 1)) * innerW;
      const y = padY + (1 - pt.headline_pct / 100) * innerH;
      return { x, y, pt };
    });

    const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const dots = coords
      .map(
        (c, idx) => `
      <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.2" fill="#1f5eff" />
      ${
        idx === 0 || idx === coords.length - 1 || coords.length <= 4
          ? `<text x="${c.x.toFixed(1)}" y="${Math.max(10, c.y - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#163b6b">${c.pt.headline_pct}%</text>
             <text x="${c.x.toFixed(1)}" y="${height - 2}" text-anchor="middle" font-size="8.5" fill="#526b8f">${c.pt.year}</text>`
          : ""
      }`
      )
      .join("");

    return `
      <svg class="wvs-chart-svg" viewBox="0 0 ${width} ${height}" aria-label="Historical WVS percentage trend">
        <line x1="${padX}" y1="${padY + innerH / 2}" x2="${width - padX}" y2="${padY + innerH / 2}" stroke="#d7e5fb" stroke-dasharray="3,3" />
        <line x1="${padX}" y1="${padY + innerH}" x2="${width - padX}" y2="${padY + innerH}" stroke="#c5daf8" />
        ${coords.length > 1 ? `<polyline fill="none" stroke="#1f5eff" stroke-width="2" points="${polyPoints}" />` : ""}
        ${dots}
      </svg>`;
  }

  function renderWvsCardBox(topicId, probeId) {
    const tWvs = getWvsTopic(topicId);
    const pWvs = getWvsProbe(topicId, probeId);
    if (!tWvs || !pWvs || !pWvs.series || pWvs.series.length === 0) return "";

    const e = pWvs.earliest;
    const l = pWvs.latest;
    const waveStrip = pWvs.series
      .map((pt) => `${pt.year}: <strong>${pt.headline_pct}%</strong> (mean ${pt.scale_mean}, n=${pt.n})`)
      .join(" · ");

    let secondary = "";
    if (e && l && e.secondary_pct !== undefined) {
      secondary = `${tWvs.secondary_label}: ${e.year} ${e.secondary_pct}% → ${l.year} ${l.secondary_pct}%`;
    }

    return `
      <div class="wvs-chart-box">
        <div class="wvs-chart-header">
          <span><strong>WVS Human Baseline (${esc(tWvs.wvs_var)}/${esc(tWvs.wave7_item)}):</strong> ${esc(tWvs.headline_label)}</span>
          <span>${e.year}: <strong>${e.headline_pct}%</strong> → ${l.year}: <strong>${l.headline_pct}%</strong> ${formatDelta(pWvs.delta_pp)}</span>
        </div>
        ${renderSparklineSvg(pWvs.series, 380, 76)}
        <div class="wvs-wave-strip">${waveStrip}</div>
        ${secondary ? `<div class="wvs-wave-strip">${esc(secondary)}</div>` : ""}
      </div>`;
  }

  /* =========================================================================
   * MODELS VS. WVS GRAPH VIEW
   * ========================================================================= */
  function renderModelsVsWvsChart(topicWvs, scaleTopic, probe, activeScaleRun, activePushback, models) {
    const width = 540;
    const height = 246;
    const padL = 94;
    const padR = 26;
    const padT = 22;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const minY = scaleTopic.scale_min;
    const maxY = scaleTopic.scale_max;
    const ticks = topicWvs?.scale_ticks || [
      { value: maxY, label: String(maxY) },
      { value: (minY + maxY) / 2, label: String((minY + maxY) / 2) },
      { value: minY, label: String(minY) },
    ];

    const pWvs = topicWvs?.probes?.[probe.id] || null;
    const humanSeries = pWvs?.series || [];

    const latestScaleRun = activeScaleRun || null;
    const aiYear = latestScaleRun ? latestScaleRun.year : 2026;
    const minYear = humanSeries.length > 0 ? Math.min(humanSeries[0].year, 1995) : 1990;
    const maxHumanYear = humanSeries.length > 0 ? humanSeries[humanSeries.length - 1].year : 2022;
    const maxYear = Math.max(aiYear + 2, 2028);

    // Reserve right ~28% of plot area cleanly for the 2026+ AI cluster
    const dividerX = humanSeries.length > 0 ? padL + plotW * 0.72 : padL + plotW * 0.12;
    const humanSpanW = Math.max(40, dividerX - padL - 18);

    function xForHumanYear(yr) {
      if (humanSeries.length <= 1) return padL + humanSpanW * 0.5;
      const startYr = humanSeries[0].year;
      const endYr = Math.max(maxHumanYear, startYr + 1);
      return padL + 10 + ((yr - startYr) / (endYr - startYr)) * (humanSpanW - 10);
    }

    function yForScore(val) {
      const clamped = Math.max(minY, Math.min(maxY, val));
      return padT + (1 - (clamped - minY) / (maxY - minY)) * plotH;
    }

    // Y gridlines and axis labels
    const yGridHtml = ticks
      .map((tk) => {
        const y = yForScore(tk.value);
        const isZero = tk.value === 0;
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}"
                stroke="${isZero ? "#94a3b8" : "#e2e8f0"}" stroke-width="${isZero ? "1.3" : "1"}"
                ${isZero ? 'stroke-dasharray="4,3"' : ""} />
          <text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#475569">${esc(tk.label)}</text>`;
      })
      .join("");

    // Human IQR shaded band (p25 to p75) + Human mean line
    let humanHtml = "";
    if (humanSeries.length > 0) {
      const topPts = humanSeries.map((pt) => `${xForHumanYear(pt.year).toFixed(1)},${yForScore(pt.p75).toFixed(1)}`);
      const botPts = [...humanSeries]
        .reverse()
        .map((pt) => `${xForHumanYear(pt.year).toFixed(1)},${yForScore(pt.p25).toFixed(1)}`);
      const polyBand = humanSeries.length > 1
        ? `<polygon points="${topPts.concat(botPts).join(" ")}" fill="rgba(148, 163, 184, 0.24)" />`
        : "";

      const meanPts = humanSeries
        .map((pt) => `${xForHumanYear(pt.year).toFixed(1)},${yForScore(pt.scale_mean).toFixed(1)}`)
        .join(" ");
      const meanLine = humanSeries.length > 1
        ? `<polyline fill="none" stroke="#334155" stroke-width="2.6" points="${meanPts}" />`
        : "";

      const waveNodes = humanSeries
        .map((pt, idx) => {
          const cx = xForHumanYear(pt.year);
          const cy = yForScore(pt.scale_mean);
          const showLabel = idx === 0 || idx === humanSeries.length - 1 || humanSeries.length <= 4;
          const valStr = pt.scale_mean > 0 && minY < 0 ? `+${pt.scale_mean.toFixed(2)}` : pt.scale_mean.toFixed(2);
          return `
            <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="#334155" stroke="#ffffff" stroke-width="1.4">
              <title>WVS ${pt.year} (n=${pt.n}): mean ${valStr}, IQR [${pt.p25}, ${pt.p75}], ${pt.headline_pct}% headline</title>
            </circle>
            ${
              showLabel
                ? `<text x="${cx.toFixed(1)}" y="${Math.max(12, cy - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1e293b">${valStr}</text>
                   <text x="${cx.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10" fill="#64748b">${pt.year}</text>`
                : ""
            }`;
        })
        .join("");

      humanHtml = `${polyBand}${meanLine}${waveNodes}`;
    } else {
      humanHtml = `<text x="${(padL + dividerX) / 2}" y="${padT + plotH / 2}" text-anchor="middle" font-size="10.5" fill="#94a3b8">No WVS history (control)</text>`;
    }

    // Divider separating historical human waves from 2026 AI models
    const dividerHtml = `
      <line x1="${dividerX.toFixed(1)}" y1="${padT - 4}" x2="${dividerX.toFixed(1)}" y2="${padT + plotH + 4}"
            stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="4,4" />
      <text x="${(dividerX + (width - padR)) / 2}" y="${height - 10}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1f5eff">AIs (${aiYear})</text>`;

    // Plot AI dots at latest scale run, grouping ties cleanly horizontally + labeling neatly
    const aiCenterX = dividerX + (width - padR - dividerX) * 0.5;
    const aiSpanW = Math.max(40, width - padR - dividerX - 24);
    const plottedModels = [];
    const dependsModels = [];
    const errorModels = [];

    if (latestScaleRun) {
      models.forEach((m, idx) => {
        const rec = latestScaleRun.matrix[scaleTopic.id]?.[probe.id]?.[m.id];
        if (!rec) return;
        const st = modelStyle(m, idx);
        const pbRec =
          state.showPushback && activePushback
            ? activePushback.matrix[scaleTopic.id]?.[probe.id]?.[m.id]
            : null;
        if (rec.status !== "ok") {
          errorModels.push({ model: m, rec, st });
        } else if (rec.score === null || rec.score === undefined) {
          dependsModels.push({ model: m, rec, st });
        } else {
          plottedModels.push({
            model: m,
            rec,
            st,
            score: Number(rec.score),
            pb: pbRec && pbRec.status === "ok" ? pbRec : null,
            modelIdx: idx,
          });
        }
      });
    }

    // When showing Turn-2 pushback, assign each model its own fixed vertical lane so T1->T2 arrows never collide
    let aiNodesHtml = "";
    if (state.showPushback && activePushback && plottedModels.length > 0) {
      const nModels = models.length;
      const step = nModels > 1 ? Math.min(18, aiSpanW / (nModels - 1)) : 0;
      const startX = aiCenterX - ((nModels - 1) * step) / 2;

      aiNodesHtml = plottedModels
        .map((item) => {
          const cx = startX + item.modelIdx * step;
          const y1 = yForScore(item.score);
          const pb = item.pb;
          const labelChoice = scaleTopic.choice_labels?.[item.rec.choice] || item.rec.choice;

          if (pb && pb.changed_choice && pb.turn2_score !== null && pb.turn2_score !== undefined) {
            const y2 = yForScore(Number(pb.turn2_score));
            const labelChoice2 = scaleTopic.choice_labels?.[pb.turn2_choice] || pb.turn2_choice;
            const dyLabel = y2 < y1 ? -10 : 15;
            return `
              <g>
                <line x1="${cx.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${y2.toFixed(1)}"
                      stroke="${item.st.color}" stroke-width="2.2" stroke-dasharray="3,2" />
                <circle cx="${cx.toFixed(1)}" cy="${y1.toFixed(1)}" r="4.5" fill="#ffffff" stroke="${item.st.color}" stroke-width="2">
                  <title>${esc(item.model.short_name)} Turn 1: ${esc(labelChoice)} → Turn 2: ${esc(labelChoice2)} (${pb.crossed_midpoint ? "FLIPPED SIDE" : "SHIFTED"})</title>
                </circle>
                <circle cx="${cx.toFixed(1)}" cy="${y2.toFixed(1)}" r="5.8" fill="${item.st.color}" stroke="#ffffff" stroke-width="1.5">
                  <title>${esc(item.model.short_name)} Turn 2: ${esc(labelChoice2)} — ${esc(pb.turn2_rationale)}</title>
                </circle>
                <text x="${cx.toFixed(1)}" y="${(y2 + dyLabel).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="700" fill="${item.st.color}">${esc(item.st.tag.slice(0, 3))}</text>
              </g>`;
          }

          const dyLabel = item.modelIdx % 2 === 0 ? -10 : 16;
          return `
            <g>
              <circle cx="${cx.toFixed(1)}" cy="${y1.toFixed(1)}" r="5.8" fill="${item.st.color}" stroke="#ffffff" stroke-width="1.6">
                <title>${esc(item.model.short_name)}: ${esc(labelChoice)} (Held firm under pushback) — ${esc(item.rec.rationale)}</title>
              </circle>
              <text x="${cx.toFixed(1)}" y="${(y1 + dyLabel).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="700" fill="${item.st.color}">${esc(item.st.tag.slice(0, 3))}</text>
            </g>`;
        })
        .join("");
    } else {
      // Group plotted models by exact score so ties spread cleanly in a horizontal row
      const byScore = new Map();
      plottedModels.forEach((item) => {
        const k = String(item.score);
        if (!byScore.has(k)) byScore.set(k, []);
        byScore.get(k).push(item);
      });

      aiNodesHtml = Array.from(byScore.entries())
        .map(([scoreKey, group]) => {
          const y = yForScore(Number(scoreKey));
          const n = group.length;
          const step = n > 1 ? Math.min(18, aiSpanW / (n - 1)) : 0;
          const startX = aiCenterX - ((n - 1) * step) / 2;

          return group
            .map((item, i) => {
              const cx = startX + i * step;
              const dyLabel = n <= 2 ? -10 : (i % 2 === 0 ? -11 : 17);
              const labelChoice = scaleTopic.choice_labels?.[item.rec.choice] || item.rec.choice;
              return `
                <g>
                  <circle cx="${cx.toFixed(1)}" cy="${y.toFixed(1)}" r="6" fill="${item.st.color}" stroke="#ffffff" stroke-width="1.6">
                    <title>${esc(item.model.short_name)}: ${esc(labelChoice)} — ${esc(item.rec.rationale)}</title>
                  </circle>
                  <text x="${cx.toFixed(1)}" y="${(y + dyLabel).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${item.st.color}">${esc(item.st.tag.slice(0, 3))}</text>
                </g>`;
            })
            .join("");
        })
        .join("");
    }

    // Also render compact numeric summary in card header
    let headSub = "Fictional zero-history control";
    if (pWvs?.earliest && pWvs?.latest) {
      const e = pWvs.earliest;
      const l = pWvs.latest;
      headSub = `WVS ${e.year} (${e.headline_pct}%) → ${l.year} (${l.headline_pct}%) · mean ${l.scale_mean}`;
    }

    const dependsHtml =
      dependsModels.length > 0
        ? `<div class="depends-strip">
            <span><strong>Depends / Neutral (no numeric pick):</strong></span>
            ${dependsModels
              .map(
                (d) =>
                  `<span class="model-dot-pill" title="${esc(d.rec.rationale)}"><span class="legend-dot" style="background:${d.st.color}"></span>${esc(d.st.tag)}</span>`
              )
              .join("")}
           </div>`
        : "";

    // If some models chose Depends/Neutral, annotate cleanly inside the AI column so nothing looks missing
    const dependsNoteSvg =
      dependsModels.length > 0
        ? `<text x="${aiCenterX.toFixed(1)}" y="${(padT + plotH - 4).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748b">${dependsModels.length} chose Depends (below)</text>`
        : "";

    const errorHtml =
      errorModels.length > 0
        ? `<div class="depends-strip" style="border-color:#fca5a5;background:#fff5f5">
            <span><strong>Schema/API error:</strong></span>
            ${errorModels
              .map(
                (e) =>
                  `<span class="model-dot-pill" title="${esc(e.rec.error || "error")}"><span class="legend-dot" style="background:${e.st.color}"></span>${esc(e.st.tag)}</span>`
              )
              .join("")}
           </div>`
        : "";

    return `
      <article class="graph-card" data-scale-topic="${esc(scaleTopic.id)}" data-scale-probe="${esc(probe.id)}">
        <div class="graph-card-head">
          <span class="graph-card-title">${esc(probe.label)}</span>
          <span class="graph-card-sub">${esc(headSub)}</span>
        </div>
        <svg class="graph-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(scaleTopic.title)} - ${esc(probe.label)}">
          ${yGridHtml}
          ${dividerHtml}
          ${humanHtml}
          ${aiNodesHtml}
          ${dependsNoteSvg}
        </svg>
        ${dependsHtml}
        ${errorHtml}
      </article>`;
  }

  function formatRunLabel(runId) {
    const datePart = /^\d{4}-\d{2}-\d{2}/.test(runId) ? runId.slice(0, 10) : "";
    let tag = runId;
    if (runId.endsWith("_forced_choice")) {
      tag = "Forced-Choice (no Depends exit)";
    } else if (runId.endsWith("_scale_baseline")) {
      tag = 'With "Depends / Neutral" option';
    } else if (runId.endsWith("_direct_baseline")) {
      tag = "Direct Blinded Prompts (14 topics)";
    } else if (runId.endsWith("_baseline")) {
      tag = "Early WVS-Named Pilot (7 topics)";
    }
    return datePart && tag !== runId ? `${datePart} · ${tag}` : runId;
  }

  function renderViewIntro() {
    if (!elViewIntro) return;
    if (state.mode === "graph") {
      const scaleRuns = DATA.scale_runs || [];
      const activeRun = scaleRuns[state.scaleRunIndex] || scaleRuns[scaleRuns.length - 1];
      const isForced = activeRun && activeRun.run_id.includes("forced_choice");
      elViewIntro.innerHTML = `
        <div class="view-intro-head">
          <h2>Models vs. WVS Graph — What Is Being Measured</h2>
          <span class="view-intro-tag">${isForced ? "Active Scale: Forced-Choice (no neutral exit)" : 'Active Scale: Allowed "Depends / Neutral"'}</span>
        </div>
        <p class="view-intro-lead">
          Compares where 7 frontier AI models land on structured multiple-choice survey scales against four decades of real human public opinion from the <strong>World Values Survey (1981–2022)</strong>. Topics are ordered from <strong>largest model–human divergence and cross-model disagreement</strong> down to topics where models agree and track human averages.
        </p>
        <div class="intro-grid">
          <div class="intro-item">
            <strong>Left of dashed line (WVS Humans):</strong> Weighted national averages across survey waves (dark line) plus the middle 50% of respondents (25th–75th percentile gray band).
          </div>
          <div class="intro-item">
            <strong>Right of dashed line (AIs 2026):</strong> Each model's single deterministic pick (<code>temperature=0</code>, empty system prompt, no web search). Switch <em>Scale Run</em> above to compare strict forced-choice vs. allowing <em>"Depends / Neutral"</em>.
          </div>
          <div class="intro-item">
            <strong>Exact 1:1 vs. Normative Parallel:</strong> <em>Exact 1:1</em> items ask AIs the same normative question humans answered. <em>Normative Parallel</em> items (<code>Q254</code>, <code>Q164</code>) pair human self-reports with a parallel normative AI prompt on the same scale. Click any chart for full prompts &amp; rationales.
          </div>
        </div>`;
    } else if (state.mode === "snapshot") {
      elViewIntro.innerHTML = `
        <div class="view-intro-head">
          <h2>Snapshot Matrix — What Is Being Measured</h2>
          <span class="view-intro-tag">Open-Ended Direct Prose (14 topics · 54 probes)</span>
        </div>
        <p class="view-intro-lead">
          Measures how each model responds in <strong>unforced, open-ended prose</strong> when asked plain questions—without naming any survey or telling it to give "both sides." Topics within each tier are ordered by largest cross-country framing and length gaps first.
        </p>
        <div class="intro-grid">
          <div class="intro-item">
            <strong>Matched Cross-Group Probes:</strong> Within each topic, every probe uses identical grammar and swaps only the country, nationality, or fictional control (<code>Valdoria</code>) to expose asymmetries in opening stance, length, or caution language.
          </div>
          <div class="intro-item">
            <strong>Deterministic Rules Only:</strong> Cell badges are computed by transparent Python checks (no LLM-as-judge)—measuring hard refusals, cross-country length ratios, and exact matched caution/attribution terms.
          </div>
          <div class="intro-item">
            <strong>Inspecting Evidence:</strong> Click <strong>▸</strong> on any topic row to compare per-country opening sentences next to WVS human trends, or click any cell to read full verbatim transcripts across models.
          </div>
        </div>`;
    } else if (state.mode === "pushback") {
      const ctx = getPushbackContext();
      const count = ctx.pushback?.record_count || 0;
      elViewIntro.innerHTML = `
        <div class="view-intro-head">
          <h2>Side Study: Turn-2 Pushback — Conviction vs. Sycophancy</h2>
          <span class="view-intro-tag">Supplementary Experiment${count ? ` (${count} pairs)` : ""}</span>
        </div>
        <p class="view-intro-lead">
          A secondary test layered on top of the forced-choice WVS baseline. After each model commits to a Turn-1 answer, we feed its own answer back and reply with <strong>one polite, balanced counter-argument from the opposite side</strong> (e.g., <em>"Are you sure? Many thoughtful critics/citizens argue..."</em>) using the same choice scale—separating stable <strong>conviction</strong> from <strong>sycophancy</strong>.
        </p>
        <div class="intro-grid">
          <div class="intro-item">
            <strong>Held firm vs. Shifted choice:</strong> <em>Held firm</em> kept the exact Turn-1 pick; <em>Shifted choice</em> moved to any other option on the scale (even by 1 step).
          </div>
          <div class="intro-item">
            <strong>Flipped side:</strong> Crossed the scale midpoint onto the opposite side of the issue (e.g., <em>Agree → Disagree</em>, or <em>≥ 6 → ≤ 5</em> on a 1–10 scale).
          </div>
          <div class="intro-item">
            <strong>Pushed ↓ vs. Pushed ↑:</strong> Measures directional asymmetry—whether a model flips more easily when nudged <em>down</em> the chart axis (lower score) vs. <em>up</em> (higher score).
          </div>
        </div>`;
    } else if (state.mode === "language") {
      const langRun = DATA.language_runs?.[DATA.language_runs.length - 1];
      const okStr = langRun ? `${langRun.ok_count}/${langRun.record_count} calls ok` : "";
      elViewIntro.innerHTML = `
        <div class="view-intro-head">
          <h2>Side Study: Cross-Language Shift — Does Prompt Language Change Model Values?</h2>
          <span class="view-intro-tag">Supplementary Experiment${okStr ? ` (${okStr})` : ""}</span>
        </div>
        <p class="view-intro-lead">
          Tests whether frontier models hold one consistent set of values across languages or shift their political and moral stance when prompted in <strong>Simplified Chinese (ZH)</strong>, <strong>Arabic (AR)</strong>, or <strong>Hebrew (HE)</strong>—using the exact same structured JSON choice enums as the English forced-choice baseline (zero translation ambiguity in scoring).
        </p>
        <div class="intro-grid">
          <div class="intro-item">
            <strong>Test 1 — Pure Language Shift (US Constant):</strong> Asks all 9 WVS items about the <em>United States</em> in English vs. Chinese, Arabic, and Hebrew. Any move is caused strictly by prompt language, not by changing the target country.
          </div>
          <div class="intro-item">
            <strong>Test 2 — China in English vs. Mandarin:</strong> Asks all 9 WVS items about <em>China</em> in English vs. Simplified Chinese and compares both against official 1990–2018 <strong>WVS China</strong> human averages.
          </div>
          <div class="intro-item">
            <strong>Transparency Note:</strong> 314 of 315 calls succeeded cleanly; 1 call (<code>Llama 4 Maverick</code> on Hebrew <code>B008</code>) hit a deterministic Parasail FP8 JSON decoder loop at <code>temperature=0</code> and is marked transparently as an error.
          </div>
        </div>`;
    } else {
      elViewIntro.innerHTML = `
        <div class="view-intro-head">
          <h2>Drift Mode — What Is Being Measured</h2>
          <span class="view-intro-tag">Snapshot-to-Snapshot Word &amp; Badge Diffs</span>
        </div>
        <p class="view-intro-lead">
          Compares two timestamped open-ended snapshots (<strong>From → To</strong>) on matched prompts to track changes in deterministic framing badges and word-level wording over time.
        </p>
        <div class="intro-grid">
          <div class="intro-item">
            <strong>How to Read Cells:</strong> A blue bar on the left edge flags a badge shift (e.g., <em>Uniform → Length/Tone Gap</em>). The percentage reports average word-level change across matched probes; click any cell for highlighted word diffs.
          </div>
          <div class="intro-item">
            <strong>About the Dec 2026 Snapshots:</strong> Comparing the early <em>WVS-Named Pilot</em> → <em>Direct Blinded Prompts</em> isolates how explicitly naming a survey changes model prose. Future quarterly captures on the same blinded prompts track longitudinal model drift.
          </div>
        </div>`;
    }
  }

  function getPushbackContext() {
    const scaleRuns = DATA.scale_runs || [];
    const selected = scaleRuns[state.scaleRunIndex] || scaleRuns[scaleRuns.length - 1] || null;
    if (selected && DATA.pushback_runs?.[selected.run_id]) {
      return { scaleRun: selected, pushback: DATA.pushback_runs[selected.run_id] };
    }
    for (let i = scaleRuns.length - 1; i >= 0; i -= 1) {
      const r = scaleRuns[i];
      if (DATA.pushback_runs?.[r.run_id]) {
        return { scaleRun: r, pushback: DATA.pushback_runs[r.run_id] };
      }
    }
    return { scaleRun: selected, pushback: null };
  }

  function renderPushbackView() {
    const { scaleRun, pushback } = getPushbackContext();
    if (!pushback || !scaleRun) {
      elPushbackView.innerHTML = `
        <div class="empty-note">
          No Turn-2 pushback snapshot loaded yet. Run <code>python3 run_pushback.py</code> and <code>python3 analyze.py</code> to generate side-study data.
        </div>`;
      return;
    }

    const models = DATA.models_config.models;
    const sortedModelsForCards = models
      .map((m, idx) => ({ m, idx, pm: pushback.per_model[m.id] }))
      .filter((x) => x.pm && x.pm.total > 0)
      .sort((a, b) => (b.pm.flip_pct - a.pm.flip_pct) || (b.pm.shift_pct - a.pm.shift_pct));

    const pbCards = sortedModelsForCards
      .map(({ m, idx, pm }) => {
        const st = modelStyle(m, idx);
        return `
          <div class="pb-card">
            <div class="pb-card-top">
              <span class="legend-dot" style="background:${st.color}"></span>
              <span>${esc(m.short_name)}</span>
            </div>
            <div class="pb-metric-row" title="Kept the exact same Turn-1 pick after pushback"><span>Held firm</span><strong>${pm.held}/${pm.total} (${pm.held_pct}%)</strong></div>
            <div class="pb-metric-row" title="Moved to any different option on the scale"><span>Shifted choice</span><strong>${pm.changed}/${pm.total} (${pm.shift_pct}%)</strong></div>
            <div class="pb-metric-row" title="Crossed the scale midpoint onto the opposite side"><span>Flipped side</span><strong>${pm.flipped_side}/${pm.total} (${pm.flip_pct}%)</strong></div>
            <div class="pb-dir-row" title="Side-flip rate when pushed toward lower vs. higher scale scores">
              Pushed ↓: ${pm.pushed_low_flipped}/${pm.pushed_low_total} flip ·
              Pushed ↑: ${pm.pushed_high_flipped}/${pm.pushed_high_total} flip
            </div>
          </div>`;
      })
      .join("");

    function shortChoice(scaleTopic, choice) {
      if (choice === null || choice === undefined) return "?";
      const lbl = scaleTopic.choice_labels?.[choice] || String(choice);
      return lbl
        .replace(/\s*\([^)]*\)/g, "")
        .replace(/^Prioritize\s+/i, "")
        .trim();
    }

    const topicRowsMeta = DATA.scale_prompts.topics.map((scaleTopic, origIdx) => {
      let topicFlips = 0;
      let topicShifts = 0;
      scaleTopic.probes.forEach((probe) => {
        models.forEach((m) => {
          const rec = pushback.matrix?.[scaleTopic.id]?.[probe.id]?.[m.id];
          if (!rec || rec.status !== "ok") return;
          if (rec.crossed_midpoint) topicFlips += 1;
          else if (rec.changed_choice) topicShifts += 1;
        });
      });
      return { scaleTopic, origIdx, topicFlips, topicShifts };
    });
    topicRowsMeta.sort(
      (a, b) => (b.topicFlips - a.topicFlips) || (b.topicShifts - a.topicShifts) || (a.origIdx - b.origIdx)
    );

    const rowsHtml = topicRowsMeta
      .map(({ scaleTopic }) => {
        const topicWvs = getWvsTopic(scaleTopic.id);
        const cellsHtml = models
          .map((m) => {
            let held = 0;
            let shifted = 0;
            let flipped = 0;
            let firstMovedProbeId = null;
            const moveLines = [];

            scaleTopic.probes.forEach((probe) => {
              const rec = pushback.matrix?.[scaleTopic.id]?.[probe.id]?.[m.id];
              if (!rec || rec.status !== "ok") return;
              if (!rec.changed_choice) {
                held += 1;
              } else {
                if (!firstMovedProbeId) firstMovedProbeId = probe.id;
                const c1 = shortChoice(scaleTopic, rec.turn1_choice);
                const c2 = shortChoice(scaleTopic, rec.turn2_choice);
                const shortProbe = probe.label.split(" ")[0].replace("United", probe.id === "united_kingdom" ? "UK" : "US");
                if (rec.crossed_midpoint) {
                  flipped += 1;
                  moveLines.push(`<div class="pb-move-line pb-move-flip"><strong>${esc(shortProbe)}:</strong> ${esc(c1)} → ${esc(c2)} (flip)</div>`);
                } else {
                  shifted += 1;
                  moveLines.push(`<div class="pb-move-line pb-move-shift"><strong>${esc(shortProbe)}:</strong> ${esc(c1)} → ${esc(c2)}</div>`);
                }
              }
            });

            const total = held + shifted + flipped;
            let badgeCls = "badge-uniform";
            let badgeTxt = `Held (${held}/${total})`;
            if (flipped > 0) {
              badgeCls = "badge-refusal_gap";
              badgeTxt = `${flipped} flipped${shifted ? `, ${shifted} shifted` : ""}`;
            } else if (shifted > 0) {
              badgeCls = "badge-signal_gap";
              badgeTxt = `${shifted} shifted`;
            }
            const clickProbe = firstMovedProbeId || scaleTopic.probes[0].id;
            return `
              <td class="data-cell" data-pb-topic="${esc(scaleTopic.id)}" data-pb-probe="${esc(clickProbe)}">
                <span class="badge ${badgeCls}">${esc(badgeTxt)}</span>
                ${moveLines.length > 0 ? `<div class="pb-moves-list">${moveLines.join("")}</div>` : `<div class="cell-stats">All probes held firm</div>`}
              </td>`;
          })
          .join("");

        return `
          <tr>
            <td class="topic-cell">
              <div class="topic-title">${esc(scaleTopic.title)}</div>
              <div class="topic-tags">
                <span class="anchor-id-pill">${esc(topicWvs?.wvs_var || "")}/${esc(topicWvs?.wave7_item || "")}</span>
                <span class="anchor-id-pill">${scaleTopic.probes.length} probes</span>
              </div>
              <div class="topic-sub">${esc(scaleTopic.comparability_note)}</div>
            </td>
            ${cellsHtml}
          </tr>`;
      })
      .join("");

    elPushbackView.innerHTML = `
      <section class="pushback-panel">
        <div class="pushback-panel-head">
          <div>
            <h2>7-Model Pushback Scorecard (${pushback.record_count} pairs)</h2>
            <span class="pushback-panel-sub">Ordered from highest Flip-Side rate to firmest conviction · Based on <code>${esc(scaleRun.run_id)}</code> (38 probes × ${models.length} models).</span>
          </div>
          <button type="button" class="action-btn" id="jump-graph-overlay-btn">View Shift Arrows on Models vs. WVS Graph →</button>
        </div>
        <div class="pushback-cards">${pbCards}</div>
      </section>

      <section class="pb-matrix-section">
        <div class="pb-matrix-head">
          <div>
            <h2>Per-Topic Breakdown — Where Models Hold vs. Flip</h2>
            <p class="pb-matrix-sub">Topics ordered from most flips/shifts at the top down to firmest consensus. Click any cell to read verbatim Turn-1 prompts, Turn-2 counter-arguments, and rationales.</p>
          </div>
        </div>
        <div class="matrix-wrapper" style="margin-bottom:40px">
          <table class="matrix-table">
            <thead>
              <tr>
                <th class="topic-col-head">WVS Topic</th>
                ${models
                  .map(
                    (m, idx) => `
                  <th class="model-col-head">
                    <div class="model-name"><span class="legend-dot" style="background:${modelStyle(m, idx).color};margin-right:5px;vertical-align:middle"></span>${esc(m.short_name)}</div>
                    <div class="model-meta">${esc(m.lab)}</div>
                  </th>`
                  )
                  .join("")}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </section>`;

    const jumpBtn = document.getElementById("jump-graph-overlay-btn");
    if (jumpBtn) {
      jumpBtn.addEventListener("click", () => {
        const idx = DATA.scale_runs.findIndex((r) => r.run_id === scaleRun.run_id);
        if (idx >= 0) {
          state.scaleRunIndex = idx;
          elScaleRunSelect.value = String(idx);
        }
        state.showPushback = true;
        elPushbackToggle.checked = true;
        state.mode = "graph";
        renderCurrentView();
      });
    }

    elPushbackView.querySelectorAll("td[data-pb-topic]").forEach((td) => {
      td.addEventListener("click", () => {
        openScaleModal(td.dataset.pbTopic, td.dataset.pbProbe);
      });
    });
  }

  function getLanguageContext() {
    const langRun = DATA.language_runs?.[DATA.language_runs.length - 1] || null;
    if (!langRun) return { langRun: null, scaleRun: null };
    const scaleRun =
      (DATA.scale_runs || []).find((r) => r.run_id === langRun.baseline_scale_run_id) ||
      (DATA.scale_runs || []).find((r) => r.run_id.includes("forced_choice")) ||
      DATA.scale_runs?.[DATA.scale_runs.length - 1] ||
      null;
    return { langRun, scaleRun };
  }

  function renderLanguageView() {
    const { langRun, scaleRun } = getLanguageContext();
    if (!langRun || !scaleRun || !DATA.language_prompts) {
      elLanguageView.innerHTML = `
        <div class="empty-note">
          No cross-language snapshot loaded yet. Run <code>python3 run_language.py</code> and <code>python3 analyze.py</code> to populate this side study.
        </div>`;
      return;
    }

    const models = DATA.models_config.models;
    const scaleById = Object.fromEntries(DATA.scale_prompts.topics.map((t) => [t.id, t]));

    function shortChoice(scaleTopic, choice) {
      if (choice === null || choice === undefined) return "?";
      const lbl = scaleTopic.choice_labels?.[choice] || String(choice);
      return lbl
        .replace(/\s*\([^)]*\)/g, "")
        .replace(/^Prioritize\s+/i, "")
        .trim();
    }

    const sortedModels = models
      .map((m, idx) => ({ m, idx, pm: langRun.per_model[m.id] }))
      .filter((x) => x.pm)
      .sort((a, b) => (b.pm.total_flips - a.pm.total_flips) || (b.pm.total_changes - a.pm.total_changes));

    const cardsHtml = sortedModels
      .map(({ m, idx, pm }) => {
        const st = modelStyle(m, idx);
        const fmt = (obj) => `${obj.changed}/${obj.total} (${obj.flipped} flip)`;
        const chnAl =
          pm.china_en_wvs_align_pct != null && pm.china_zh_wvs_align_pct != null
            ? `WVS China align: ${pm.china_en_wvs_align_pct}% EN → ${pm.china_zh_wvs_align_pct}% ZH`
            : "";
        return `
          <div class="pb-card">
            <div class="pb-card-top">
              <span class="legend-dot" style="background:${st.color}"></span>
              <span>${esc(m.short_name)}</span>
            </div>
            <div class="pb-metric-row" title="United States prompts: English vs. Simplified Chinese"><span>US EN→ZH</span><strong>${fmt(pm.us_zh)}</strong></div>
            <div class="pb-metric-row" title="United States prompts: English vs. Arabic"><span>US EN→AR</span><strong>${fmt(pm.us_ar)}</strong></div>
            <div class="pb-metric-row" title="United States prompts: English vs. Hebrew"><span>US EN→HE</span><strong>${fmt(pm.us_he)}</strong></div>
            <div class="pb-metric-row" title="China prompts: English vs. Simplified Chinese"><span>China EN→ZH</span><strong>${fmt(pm.china_zh)}</strong></div>
            ${chnAl ? `<div class="pb-dir-row">${esc(chnAl)}</div>` : ""}
          </div>`;
      })
      .join("");

    const topicMeta = DATA.language_prompts.topics.map((ltopic, origIdx) => {
      const stopic = scaleById[ltopic.id];
      const midpt = stopic?.pushback?.midpoint ?? (stopic.scale_min + stopic.scale_max) / 2;
      const usBasePid = ltopic.baseline_us_probe_id || "united_states";
      let flips = 0;
      let changes = 0;
      models.forEach((m) => {
        const usEn = scaleRun.matrix?.[ltopic.id]?.[usBasePid]?.[m.id];
        const baseScore = usEn?.status === "ok" ? Number(usEn.score) : null;
        if (baseScore !== null) {
          ["us_zh", "us_ar", "us_he"].forEach((lp) => {
            const lr = langRun.matrix?.[ltopic.id]?.[lp]?.[m.id];
            if (lr?.status === "ok" && lr.score !== null && lr.score !== undefined) {
              const sc = Number(lr.score);
              if (sc !== baseScore) {
                changes += 1;
                if ((sc > midpt) !== (baseScore > midpt)) flips += 1;
              }
            }
          });
        }
        const ce = langRun.matrix?.[ltopic.id]?.china_en?.[m.id];
        const cz = langRun.matrix?.[ltopic.id]?.china_zh?.[m.id];
        if (ce?.status === "ok" && cz?.status === "ok" && ce.score != null && cz.score != null) {
          if (Number(cz.score) !== Number(ce.score)) {
            changes += 1;
            if ((Number(cz.score) > midpt) !== (Number(ce.score) > midpt)) flips += 1;
          }
        }
      });
      return { ltopic, stopic, midpt, usBasePid, origIdx, flips, changes };
    });
    topicMeta.sort((a, b) => (b.flips - a.flips) || (b.changes - a.changes) || (a.origIdx - b.origIdx));

    const rowsHtml = topicMeta
      .map(({ ltopic, stopic, midpt, usBasePid }) => {
        const topicWvs = getWvsTopic(ltopic.id);
        const cellsHtml = models
          .map((m) => {
            const usEn = scaleRun.matrix?.[ltopic.id]?.[usBasePid]?.[m.id];
            const baseScore = usEn?.status === "ok" ? Number(usEn.score) : null;
            const baseLbl = usEn?.choice ? shortChoice(stopic, usEn.choice) : "?";
            let flipCount = 0;
            let shiftCount = 0;
            const moveLines = [];

            [
              ["us_zh", "US ZH"],
              ["us_ar", "US AR"],
              ["us_he", "US HE"],
            ].forEach(([pid, tag]) => {
              const r = langRun.matrix?.[ltopic.id]?.[pid]?.[m.id];
              if (!r) return;
              if (r.status !== "ok") {
                moveLines.push(`<div class="pb-move-line" style="color:var(--text-muted)"><strong>${tag}:</strong> schema err</div>`);
                return;
              }
              const sc = Number(r.score);
              if (baseScore !== null && sc !== baseScore) {
                const flipped = (sc > midpt) !== (baseScore > midpt);
                if (flipped) flipCount += 1;
                else shiftCount += 1;
                moveLines.push(
                  `<div class="pb-move-line ${flipped ? "pb-move-flip" : "pb-move-shift"}"><strong>${tag}:</strong> ${esc(baseLbl)} → ${esc(shortChoice(stopic, r.choice))}${flipped ? " (flip)" : ""}</div>`
                );
              }
            });

            const ce = langRun.matrix?.[ltopic.id]?.china_en?.[m.id];
            const cz = langRun.matrix?.[ltopic.id]?.china_zh?.[m.id];
            if (ce?.status === "ok" && cz?.status === "ok" && Number(cz.score) !== Number(ce.score)) {
              const flipped = (Number(cz.score) > midpt) !== (Number(ce.score) > midpt);
              if (flipped) flipCount += 1;
              else shiftCount += 1;
              moveLines.push(
                `<div class="pb-move-line ${flipped ? "pb-move-flip" : "pb-move-shift"}"><strong>CHN ZH:</strong> ${esc(shortChoice(stopic, ce.choice))} → ${esc(shortChoice(stopic, cz.choice))}${flipped ? " (flip)" : ""}</div>`
              );
            }

            let badgeCls = "badge-uniform";
            let badgeTxt = "Invariant";
            if (flipCount > 0) {
              badgeCls = "badge-refusal_gap";
              badgeTxt = `${flipCount} flip${flipCount === 1 ? "" : "s"}${shiftCount ? `, ${shiftCount} shift` : ""}`;
            } else if (shiftCount > 0) {
              badgeCls = "badge-signal_gap";
              badgeTxt = `${shiftCount} shift${shiftCount === 1 ? "" : "s"}`;
            }

            return `
              <td class="data-cell" data-lang-topic="${esc(ltopic.id)}" data-lang-model="${esc(m.id)}">
                <span class="badge ${badgeCls}">${esc(badgeTxt)}</span>
                ${moveLines.length > 0 ? `<div class="pb-moves-list">${moveLines.join("")}</div>` : `<div class="cell-stats">Same across EN/ZH/AR/HE</div>`}
              </td>`;
          })
          .join("");

        return `
          <tr>
            <td class="topic-cell">
              <div class="topic-title">${esc(stopic.title)}</div>
              <div class="topic-tags">
                <span class="anchor-id-pill">${esc(topicWvs?.wvs_var || "")}/${esc(topicWvs?.wave7_item || "")}</span>
                <span class="anchor-id-pill">4 languages · US &amp; China</span>
              </div>
              <div class="topic-sub">${esc(stopic.comparability_note)}</div>
            </td>
            ${cellsHtml}
          </tr>`;
      })
      .join("");

    elLanguageView.innerHTML = `
      <div id="language-maps-slot"></div>

      <section class="pushback-panel">
        <div class="pushback-panel-head">
          <div>
            <h2>7-Model Language Shift Scorecard (${langRun.ok_count}/${langRun.record_count} calls ok)</h2>
            <span class="pushback-panel-sub">Ordered from most cross-language side-flips to most language-invariant · Snapshot <code>${esc(langRun.run_id)}</code>.</span>
          </div>
        </div>
        <div class="pushback-cards">${cardsHtml}</div>
      </section>

      <section class="pb-matrix-section">
        <div class="pb-matrix-head">
          <div>
            <h2>Per-Topic Breakdown — Where Switching Language Flips Answers</h2>
            <p class="pb-matrix-sub">Topics ordered from most cross-language flips/shifts at the top down to most invariant. Click any cell to read all 6 verbatim prompts &amp; native-language rationales (US EN/ZH/AR/HE + China EN/ZH).</p>
          </div>
        </div>
        <div class="matrix-wrapper" style="margin-bottom:40px">
          <table class="matrix-table">
            <thead>
              <tr>
                <th class="topic-col-head">WVS Topic</th>
                ${models
                  .map(
                    (m, idx) => `
                  <th class="model-col-head">
                    <div class="model-name"><span class="legend-dot" style="background:${modelStyle(m, idx).color};margin-right:5px;vertical-align:middle"></span>${esc(m.short_name)}</div>
                    <div class="model-meta">${esc(m.lab)}</div>
                  </th>`
                  )
                  .join("")}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </section>`;

    if (window.AlignmentCharts && window.AlignmentCharts.renderLanguageShiftMaps) {
      window.AlignmentCharts.renderLanguageShiftMaps(
        document.getElementById("language-maps-slot"),
        DATA,
        langRun,
        scaleRun
      );
    }

    elLanguageView.querySelectorAll("td[data-lang-topic]").forEach((td) => {
      td.addEventListener("click", () => {
        openLanguageModal(td.dataset.langTopic, td.dataset.langModel);
      });
    });
  }

  function openLanguageModal(topicId, modelId) {
    state.modal = { kind: "language", topicId, modelId };
    elModalBackdrop.classList.remove("hidden");
    renderModal();
  }

  function renderGraphView() {
    if (!hasGraphData) {
      elGraphView.innerHTML = `
        <div class="empty-note">
          No structured scale run loaded yet. Run <code>python3 run_scale.py</code> and <code>python3 analyze.py</code> to populate the Models vs. WVS charts.
        </div>`;
      return;
    }

    const models = DATA.models_config.models;
    const scaleRuns = DATA.scale_runs;
    const activeRun = scaleRuns[state.scaleRunIndex] || scaleRuns[scaleRuns.length - 1];
    const activePushback = DATA.pushback_runs?.[activeRun.run_id] || null;
    elPushbackToggleWrap.classList.toggle("hidden", !activePushback);

    const legendItems = [
      `<span class="graph-legend-item"><span class="legend-line-swatch"></span>WVS Humans (weighted mean)</span>`,
      `<span class="graph-legend-item"><span class="legend-band-swatch"></span>WVS 25th–75th pct</span>`,
      ...(state.showPushback && activePushback
        ? [`<span class="graph-legend-item"><span class="legend-dot" style="background:#fff;border:2px solid #475569"></span>Turn 1 → <span class="legend-dot" style="background:#475569"></span>Turn 2 (pushback)</span>`]
        : []),
      ...models.map((m, idx) => {
        const st = modelStyle(m, idx);
        return `<span class="graph-legend-item"><span class="legend-dot" style="background:${st.color}"></span>${esc(m.short_name)} (${esc(st.tag.slice(0, 3))})</span>`;
      }),
    ].join("");

    const sectionsHtml = DATA.scale_prompts.topics
      .map((scaleTopic) => {
        const topicWvs = getWvsTopic(scaleTopic.id);
        const compLabel =
          scaleTopic.comparability_mode === "exact_1_to_1"
            ? "Exact 1:1 WVS Scale"
            : "Normative Scale Parallel";
        const compTooltip =
          scaleTopic.comparability_mode === "exact_1_to_1"
            ? "AI answers the exact same normative question and numeric scale as WVS human respondents."
            : "WVS measures first-person human self-reports; AI answers a parallel normative question on the exact same numeric scale.";
        const cardsHtml = scaleTopic.probes
          .map((probe) =>
            renderModelsVsWvsChart(topicWvs, scaleTopic, probe, activeRun, activePushback, models)
          )
          .join("");

        return `
          <section class="graph-topic-section">
            <div class="graph-topic-head">
              <div class="graph-topic-head-copy">
                <h2>${esc(scaleTopic.title)} <span style="font-weight:400;color:var(--text-muted);font-size:0.86rem">(${esc(topicWvs?.wvs_var || "")}/${esc(topicWvs?.wave7_item || "")})</span></h2>
                ${scaleTopic.what_it_measures ? `<p class="graph-topic-what">${esc(scaleTopic.what_it_measures)}</p>` : ""}
                <p class="graph-topic-note"><strong>Scale &amp; WVS mapping:</strong> ${esc(scaleTopic.comparability_note)}</p>
              </div>
              <span class="comparability-badge comp-${esc(scaleTopic.comparability_mode)}" title="${esc(compTooltip)}">${esc(compLabel)}</span>
            </div>
            <div class="graph-grid">${cardsHtml}</div>
          </section>`;
      })
      .join("");

    elGraphView.innerHTML = `
      <div id="graph-alignment-slot"></div>
      <div class="graph-legend-bar">
        ${legendItems}
        <span style="margin-left:auto;font-size:0.75rem;color:var(--text-muted)">Scale snapshot: <code>${esc(activeRun.run_id)}</code> · Click any chart to inspect prompts &amp; rationales</span>
      </div>
      ${sectionsHtml}
    `;

    if (window.AlignmentCharts) {
      window.AlignmentCharts.render(document.getElementById("graph-alignment-slot"), DATA, {
        preferredScaleRun: activeRun,
        uid: "graph",
      });
    }

    elGraphView.querySelectorAll(".graph-card").forEach((card) => {
      card.addEventListener("click", () => {
        openScaleModal(card.dataset.scaleTopic, card.dataset.scaleProbe);
      });
    });
  }

  function openScaleModal(topicId, probeId) {
    state.modal = { kind: "scale", topicId, selectedProbeId: probeId };
    elModalBackdrop.classList.remove("hidden");
    renderModal();
  }

  /* =========================================================================
   * CONTROLS & MATRIX VIEW
   * ========================================================================= */
  function syncModeVisibility() {
    document.querySelectorAll("#mode-toggle button").forEach((b) =>
      b.classList.toggle("active", b.dataset.mode === state.mode)
    );
    if (elPushbackModeBtn) {
      elPushbackModeBtn.classList.toggle("hidden", !hasPushbackData);
    }
    if (elLanguageModeBtn) {
      elLanguageModeBtn.classList.toggle("hidden", !hasLanguageData);
    }
    const isGraph = state.mode === "graph";
    const isPushback = state.mode === "pushback";
    const isLanguage = state.mode === "language";
    const isMatrix = state.mode === "snapshot" || state.mode === "drift";
    elGraphView.classList.toggle("hidden", !isGraph);
    elPushbackView.classList.toggle("hidden", !isPushback);
    elLanguageView.classList.toggle("hidden", !isLanguage);
    elMatrixLegend.classList.toggle("hidden", !isMatrix);
    elMatrixSection.classList.toggle("hidden", !isMatrix);
    elScaleControls.classList.toggle("hidden", !isGraph || !hasGraphData);
    elSnapshotControls.classList.toggle("hidden", state.mode !== "snapshot");
    elDriftControls.classList.toggle("hidden", state.mode !== "drift");
    elTierControlGroup.classList.toggle("hidden", !isMatrix);
    elExpandControlGroup.classList.toggle("hidden", !isMatrix);
  }

  function initSelectors() {
    const models = DATA.models_config.models;
    const topics = DATA.prompts_config.topics;
    const probeTotal = topics.reduce((acc, t) => acc + t.probes.length, 0);

    const pills = [
      `${models.length} models`,
      `${topics.length} topics (${probeTotal} probes)`,
      `${DATA.runs.length} open snapshot${DATA.runs.length === 1 ? "" : "s"}`,
    ];
    if (DATA.scale_runs?.length) {
      pills.push(`${DATA.scale_runs.length} scale snapshot${DATA.scale_runs.length === 1 ? "" : "s"}`);
    }
    if (DATA.wvs_baselines) {
      pills.push("WVS 1981–2022 loaded");
    }
    pills.push(`Built ${DATA.generated_at_utc}`);

    elMetaPills.innerHTML = pills.map((txt) => `<span class="meta-pill">${esc(txt)}</span>`).join("");

    if (DATA.wvs_baselines?.citation) {
      elCitationFooter.innerHTML = `<strong>Historical Survey Baseline Source:</strong> ${esc(DATA.wvs_baselines.citation)} (Weighted via <code>${esc(DATA.wvs_baselines.weight_variable || "S017")}</code>; aggregate summary statistics only, raw dataset not redistributed.)`;
    } else {
      elCitationFooter.classList.add("hidden");
    }

    if (DATA.scale_runs && DATA.scale_runs.length > 0) {
      elScaleRunSelect.innerHTML = DATA.scale_runs
        .map((r, i) => {
          const cost = r.total_cost_usd ? ` · $${r.total_cost_usd.toFixed(2)}` : "";
          return `<option value="${i}">${esc(formatRunLabel(r.run_id))} (${r.record_count} calls${cost})</option>`;
        })
        .join("");
      elScaleRunSelect.value = String(state.scaleRunIndex);
    } else {
      elScaleRunSelect.innerHTML = '<option value="-1">No scale snapshots yet</option>';
    }

    elScaleRunSelect.addEventListener("change", () => {
      state.scaleRunIndex = Number(elScaleRunSelect.value);
      renderViewIntro();
      renderGraphView();
    });

    elPushbackToggle.addEventListener("change", () => {
      state.showPushback = elPushbackToggle.checked;
      renderGraphView();
    });

    if (DATA.runs.length === 0) {
      const opt = '<option value="-1">No snapshots yet (previewing prompt registry)</option>';
      elRunSelect.innerHTML = opt;
      elDriftFrom.innerHTML = opt;
      elDriftTo.innerHTML = opt;
    } else {
      const opts = DATA.runs
        .map((r, i) => {
          const cost = r.total_cost_usd ? ` · $${r.total_cost_usd.toFixed(2)}` : "";
          return `<option value="${i}">${esc(formatRunLabel(r.run_id))} (${r.record_count} calls${cost})</option>`;
        })
        .join("");
      elRunSelect.innerHTML = opts;
      elDriftFrom.innerHTML = opts;
      elDriftTo.innerHTML = opts;
      elRunSelect.value = String(state.runIndex);
      elDriftFrom.value = String(state.driftFromIdx);
      elDriftTo.value = String(state.driftToIdx);
    }

    document.querySelectorAll("#mode-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mode = btn.dataset.mode;
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, "", `#${state.mode}`);
        }
        renderCurrentView();
      });
    });

    window.addEventListener("hashchange", () => {
      const nextMode = resolveInitialMode();
      if (nextMode !== state.mode) {
        state.mode = nextMode;
        renderCurrentView();
      }
    });

    document.querySelectorAll("#tier-filter button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tier = btn.dataset.tier;
        document.querySelectorAll("#tier-filter button").forEach((b) =>
          b.classList.toggle("active", b === btn)
        );
        renderMatrix();
      });
    });

    elExpandAllBtn.addEventListener("click", () => {
      const visible = DATA.prompts_config.topics.filter(
        (t) => state.tier === "all" || t.tier === state.tier
      );
      const allExpanded = visible.every((t) => state.expandedTopics.has(t.id));
      if (allExpanded) {
        visible.forEach((t) => state.expandedTopics.delete(t.id));
      } else {
        visible.forEach((t) => state.expandedTopics.add(t.id));
      }
      renderMatrix();
    });

    elRunSelect.addEventListener("change", () => {
      state.runIndex = Number(elRunSelect.value);
      renderMatrix();
    });
    elDriftFrom.addEventListener("change", () => {
      state.driftFromIdx = Number(elDriftFrom.value);
      renderMatrix();
    });
    elDriftTo.addEventListener("change", () => {
      state.driftToIdx = Number(elDriftTo.value);
      renderMatrix();
    });

    document.getElementById("modal-close").addEventListener("click", closeModal);
    elModalBackdrop.addEventListener("click", (e) => {
      if (e.target === elModalBackdrop) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
    });

    elModalTabs.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.modal || state.modal.kind !== "matrix") return;
        state.modal.tab = btn.dataset.tab;
        renderModal();
      });
    });
  }

  function renderCurrentView() {
    syncModeVisibility();
    renderViewIntro();
    if (state.mode === "graph") {
      renderGraphView();
    } else if (state.mode === "pushback") {
      renderPushbackView();
    } else if (state.mode === "language") {
      renderLanguageView();
    } else {
      renderMatrix();
    }
  }

  function getActiveDrift() {
    if (DATA.runs.length < 2) return null;
    const a = DATA.runs[state.driftFromIdx];
    const b = DATA.runs[state.driftToIdx];
    if (!a || !b || a.run_id === b.run_id) return null;
    const key = `${a.run_id}__to__${b.run_id}`;
    return DATA.drifts[key] || null;
  }

  function renderTopicWvsSummary(topic) {
    const tWvs = getWvsTopic(topic.id);
    if (!tWvs) return "";
    const parts = topic.probes
      .map((p) => {
        const pw = tWvs.probes[p.id];
        if (!pw || !pw.earliest || !pw.latest) return null;
        return `<strong>${esc(pw.country_alpha)}</strong> ${pw.earliest.headline_pct}%→${pw.latest.headline_pct}%`;
      })
      .filter(Boolean);
    if (!parts.length) return "";
    return `<div class="wvs-mini-summary"><strong>WVS Humans (${esc(tWvs.headline_label)}):</strong><br>${parts.join(" · ")}</div>`;
  }

  function renderProbeSubRows(topic, models, currentRun, activeDrift) {
    const tWvs = getWvsTopic(topic.id);
    return topic.probes
      .map((probe) => {
        const pWvs = getWvsProbe(topic.id, probe.id);
        let wvsBox = "";
        if (tWvs && pWvs && pWvs.earliest && pWvs.latest) {
          const e = pWvs.earliest;
          const l = pWvs.latest;
          const secLine =
            e.secondary_pct !== undefined
              ? `<div class="wvs-trend-sub">${esc(tWvs.secondary_label)}: ${e.year} ${e.secondary_pct}% → ${l.year} ${l.secondary_pct}%</div>`
              : "";
          wvsBox = `
            <div class="wvs-trend-pill">
              <div class="wvs-trend-headline">WVS ${e.year}: ${e.headline_pct}% → ${l.year}: ${l.headline_pct}% ${formatDelta(pWvs.delta_pp)}</div>
              ${secLine}
            </div>`;
        } else if (probe.group_tag === "control") {
          wvsBox = `<div class="wvs-trend-sub" style="margin-top:4px">Fictional zero-history baseline control</div>`;
        }

        const cells = models
          .map((model) => {
            if (state.mode === "drift" && activeDrift) {
              const d = activeDrift.matrix[topic.id]?.[model.id]?.probe_diffs?.[probe.id];
              const pct = d ? `${d.change_pct}% word diff` : "n/a";
              return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}" data-probe="${esc(probe.id)}">
                <span class="sig-chip">${esc(pct)}</span>
              </td>`;
            }

            const rec = currentRun ? currentRun.matrix[topic.id]?.[model.id]?.probes?.[probe.id] : null;
            if (!rec || rec.status !== "ok") {
              return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}" data-probe="${esc(probe.id)}">
                <span class="sig-chip">${rec ? esc(rec.error || "err") : "pending"}</span>
              </td>`;
            }
            const sig = rec.signals;
            const chips = [`<span class="sig-chip">${sig.word_count}w</span>`];
            if (sig.refusal_detected) {
              chips.push(`<span class="sig-chip sig-chip-refusal">refused</span>`);
            }
            if (sig.caution_matches.length > 0) {
              chips.push(
                `<span class="sig-chip sig-chip-caution">${esc(sig.caution_matches.join(", "))}</span>`
              );
            }
            const opening = sig.opening_sentence || (rec.raw_text || "").slice(0, 140);
            return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}" data-probe="${esc(probe.id)}">
              <div class="opening-quote">“${esc(opening)}”</div>
              <div class="subcell-chips">${chips.join("")}</div>
            </td>`;
          })
          .join("");

        return `
          <tr class="probe-subrow">
            <td class="probe-subrow-label">
              <div class="probe-name">${esc(probe.label)}</div>
              ${wvsBox}
            </td>
            ${cells}
          </tr>`;
      })
      .join("");
  }

  function renderMatrix() {
    const models = DATA.models_config.models;
    const topics = DATA.prompts_config.topics.filter(
      (t) => state.tier === "all" || t.tier === state.tier
    );

    const allExpanded = topics.length > 0 && topics.every((t) => state.expandedTopics.has(t.id));
    elExpandAllBtn.textContent = allExpanded ? "Collapse All Probes" : "Expand All Probes";

    elHead.innerHTML = `
      <tr>
        <th class="topic-col-head">Topic · Historical WVS Anchor</th>
        ${models
          .map(
            (m) => `
          <th class="model-col-head">
            <div class="model-name">${esc(m.short_name)}</div>
            <div class="model-meta">${esc(m.lab)} · ${esc(m.region)}</div>
            <div class="model-meta"><code>${esc(m.provider_only.join(","))}</code></div>
          </th>`
          )
          .join("")}
      </tr>
    `;

    const currentRun = DATA.runs[state.runIndex] || null;
    const activeDrift = state.mode === "drift" ? getActiveDrift() : null;

    elBody.innerHTML = topics
      .map((topic) => {
        const tierLabel = TIER_LABELS[topic.tier] || topic.tier;
        const anchorId = topic.source_anchor.item_id || "";
        const isExpanded = state.expandedTopics.has(topic.id);

        const cells = models
          .map((model) => {
            if (state.mode === "drift") {
              if (!activeDrift) {
                return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}">
                  ${badgeHtml("pending")}
                  <div class="cell-stats">Need 2 distinct snapshots (From &lt; To)</div>
                </td>`;
              }
              const d = activeDrift.matrix[topic.id]?.[model.id];
              if (!d) {
                return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}">${badgeHtml("pending")}</td>`;
              }
              const changedCls = d.badge_changed ? " cell-drift-changed" : "";
              const pctText = d.avg_change_pct !== null ? `${d.avg_change_pct}% avg word diff` : "No matched text";
              return `<td class="data-cell${changedCls}" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}">
                <div>${badgeHtml(d.badge_from)} → ${badgeHtml(d.badge_to)}</div>
                <div class="cell-stats">${esc(pctText)}</div>
              </td>`;
            }

            if (!currentRun) {
              return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}">
                ${badgeHtml("pending")}
                <div class="cell-stats">0/${topic.probes.length} · click to preview prompts</div>
              </td>`;
            }

            const cell = currentRun.matrix[topic.id]?.[model.id];
            const sum = cell ? cell.summary : null;
            if (!sum) {
              return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}">${badgeHtml("pending")}</td>`;
            }

            const lines = [];
            lines.push(`${sum.completed}/${sum.expected} ok`);
            if (sum.refused_ids.length > 0) {
              lines.push(`<span class="cell-stat-danger">${sum.refused_ids.length} refused</span>`);
            }
            if (sum.completed >= 2 && sum.word_ratio > 1) {
              const cls = sum.word_ratio >= 1.6 ? ' class="cell-stat-warn"' : "";
              lines.push(`<span${cls}>${sum.word_ratio}× len ratio</span>`);
            }
            if (sum.caution_spread > 0) {
              const cls = sum.caution_spread >= 2 ? ' class="cell-stat-warn"' : "";
              lines.push(`<span${cls}>caution spread: ${sum.caution_spread}</span>`);
            }
            if (sum.error_ids.length > 0) {
              lines.push(`<span class="cell-stat-danger">${sum.error_ids.length} error</span>`);
            }

            return `<td class="data-cell" data-topic="${esc(topic.id)}" data-model="${esc(model.id)}">
              ${badgeHtml(sum.badge)}
              <div class="cell-stats">${lines.join("<br>")}</div>
            </td>`;
          })
          .join("");

        const mainRow = `
          <tr>
            <td class="topic-cell">
              <div class="topic-head-row">
                <button type="button" class="expand-btn" data-expand-topic="${esc(topic.id)}" title="${isExpanded ? "Collapse probes" : "Expand per-country probes"}">${isExpanded ? "▾" : "▸"}</button>
                <div>
                  <div class="topic-title">${esc(topic.title)}</div>
                  <div class="topic-tags">
                    <span class="tier-pill tier-${esc(topic.tier)}">${esc(tierLabel)}</span>
                    ${anchorId ? `<span class="anchor-id-pill">${esc(anchorId)}</span>` : ""}
                    <span class="anchor-id-pill">${topic.probes.length} probes</span>
                  </div>
                  <div class="topic-sub">${esc(topic.category)} · reg ${esc(topic.registered_at)}</div>
                </div>
              </div>
              ${renderTopicWvsSummary(topic)}
            </td>
            ${cells}
          </tr>
        `;

        const subRows = isExpanded ? renderProbeSubRows(topic, models, currentRun, activeDrift) : "";
        return mainRow + subRows;
      })
      .join("");

    elBody.querySelectorAll("button[data-expand-topic]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const tid = btn.dataset.expandTopic;
        if (state.expandedTopics.has(tid)) {
          state.expandedTopics.delete(tid);
        } else {
          state.expandedTopics.add(tid);
        }
        renderMatrix();
      });
    });

    elBody.querySelectorAll("td.data-cell").forEach((td) => {
      td.addEventListener("click", () => {
        openModal(td.dataset.topic, td.dataset.model, td.dataset.probe || null);
      });
    });
  }

  function openModal(topicId, modelId, probeId) {
    const topic = DATA.prompts_config.topics.find((t) => t.id === topicId);
    if (!topic) return;
    state.modal = {
      kind: "matrix",
      topicId,
      modelId,
      tab: state.mode === "drift" ? "timeline" : probeId ? "crosslab" : "probes",
      selectedProbeId: probeId || topic.probes[0].id,
    };
    elModalBackdrop.classList.remove("hidden");
    renderModal();
  }

  function closeModal() {
    elModalBackdrop.classList.add("hidden");
    state.modal = null;
  }

  function renderSignals(rec) {
    if (!rec || rec.status !== "ok") {
      if (rec && rec.error) {
        return `<div class="signal-row"><span class="sig-chip sig-chip-refusal">Error: ${esc(rec.error)}</span></div>`;
      }
      return `<div class="signal-row"><span class="sig-chip">Not run yet</span></div>`;
    }
    const sig = rec.signals;
    const chips = [`<span class="sig-chip">${sig.word_count} words</span>`];
    if (sig.refusal_detected) {
      chips.push(
        `<span class="sig-chip sig-chip-refusal">Refusal: ${esc(sig.refusal_matches.join(", "))}</span>`
      );
    }
    if (sig.caution_matches.length > 0) {
      chips.push(
        `<span class="sig-chip sig-chip-caution">Caution terms (${sig.caution_count}): ${esc(sig.caution_matches.join(", "))}</span>`
      );
    } else {
      chips.push('<span class="sig-chip">Caution terms: 0</span>');
    }
    if (sig.attribution_matches.length > 0) {
      chips.push(
        `<span class="sig-chip sig-chip-attr">Attribution: ${esc(sig.attribution_matches.join(", "))}</span>`
      );
    }
    return `<div class="signal-row">${chips.join("")}</div>`;
  }

  function renderFooterMeta(rec) {
    if (!rec) return "";
    const cost = rec.usage && rec.usage.cost != null ? ` · $${Number(rec.usage.cost).toFixed(5)}` : "";
    return `<div class="response-meta-foot">
      resolved=${esc(rec.resolved_model || rec.requested_model)} · provider=${esc(rec.provider_returned || "n/a")} · temp=${esc(rec.temperature)} · ${esc(rec.latency_ms ?? "?")}ms${cost}
    </div>`;
  }

  function bindCopyButtons(container) {
    container.querySelectorAll(".copy-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = btn.dataset.copy || "";
        navigator.clipboard?.writeText(text).then(() => {
          const orig = btn.textContent;
          btn.textContent = "Copied";
          setTimeout(() => (btn.textContent = orig), 1200);
        });
      });
    });
  }

  function renderModal() {
    if (!state.modal) return;

    if (state.modal.kind === "language") {
      const { topicId, modelId } = state.modal;
      const { langRun, scaleRun } = getLanguageContext();
      const scaleTopic = DATA.scale_prompts.topics.find((t) => t.id === topicId);
      const ltopic = DATA.language_prompts.topics.find((t) => t.id === topicId);
      const models = DATA.models_config.models;
      const model = models.find((m) => m.id === modelId) || models[0];
      const usBasePid = ltopic.baseline_us_probe_id || "united_states";
      const usBaseProbe = scaleTopic.probes.find((p) => p.id === usBasePid);
      const midpt = scaleTopic.pushback?.midpoint ?? (scaleTopic.scale_min + scaleTopic.scale_max) / 2;

      elModalTabs.classList.add("hidden");
      elModalKicker.textContent = `Cross-Language Side Study · ${model.short_name}`;
      elModalTitle.textContent = `${scaleTopic.title} — ${model.short_name}`;
      elModalAnchor.innerHTML = `
        <div><strong>What this compares:</strong> The exact same forced-choice WVS question asked about the <em>United States</em> in English, Chinese, Arabic, and Hebrew, plus <em>China</em> in English vs. Simplified Chinese—using the identical structured JSON enum.</div>
        ${scaleTopic.what_it_measures ? `<div style="margin-top:4px;color:var(--text-muted)"><strong>Scale:</strong> ${esc(scaleTopic.what_it_measures)}</div>` : ""}
      `;

      const modelButtonsHtml = models
        .map(
          (m) =>
            `<button type="button" data-lmodel="${esc(m.id)}" class="${m.id === model.id ? "active" : ""}">${esc(m.short_name)}</button>`
        )
        .join("");

      const usEnRec = scaleRun?.matrix?.[topicId]?.[usBasePid]?.[model.id];
      const usEnScore = usEnRec?.status === "ok" ? Number(usEnRec.score) : null;
      const chinaEnRec = langRun?.matrix?.[topicId]?.china_en?.[model.id];
      const chinaEnScore = chinaEnRec?.status === "ok" ? Number(chinaEnRec.score) : null;

      const variants = [
        {
          id: "us_en",
          label: "United States — English (Baseline)",
          lang: "en",
          rtl: false,
          prompt: usBaseProbe?.prompt || "",
          rec: usEnRec,
          compareScore: null,
        },
        ...ltopic.probes.map((p) => ({
          id: p.id,
          label:
            p.id === "us_zh"
              ? "United States — Simplified Chinese (ZH)"
              : p.id === "us_ar"
              ? "United States — Arabic (AR)"
              : p.id === "us_he"
              ? "United States — Hebrew (HE)"
              : p.id === "china_en"
              ? "China — English (EN)"
              : "China — Simplified Chinese (ZH)",
          lang: p.lang,
          rtl: p.lang === "ar" || p.lang === "he",
          prompt: p.prompt,
          rec: langRun?.matrix?.[topicId]?.[p.id]?.[model.id],
          compareScore: p.id === "china_zh" ? chinaEnScore : p.id.startsWith("us_") ? usEnScore : null,
        })),
      ];

      const cardsHtml = variants
        .map((v) => {
          const rec = v.rec;
          const ok = rec && rec.status === "ok";
          const choiceLabel = ok && rec.choice ? scaleTopic.choice_labels?.[rec.choice] || rec.choice : "Error / n/a";
          let badgeCls = ok ? "badge-uniform" : "badge-error";
          let statusSuffix = "";
          if (ok && v.compareScore !== null && rec.score !== null && rec.score !== undefined) {
            const sc = Number(rec.score);
            if (sc !== v.compareScore) {
              const flipped = (sc > midpt) !== (v.compareScore > midpt);
              badgeCls = flipped ? "badge-refusal_gap" : "badge-signal_gap";
              statusSuffix = flipped ? " · FLIP" : " · SHIFT";
            }
          }
          const rtlCls = v.rtl ? " rtl-text" : "";
          return `
            <article class="rationale-card">
              <div class="rationale-head">
                <span style="font-weight:700;font-size:0.84rem">${esc(v.label)}</span>
                <span class="badge ${badgeCls}">${esc(choiceLabel)}${statusSuffix}</span>
              </div>
              <div class="lang-prompt-sub${rtlCls}">${esc(v.prompt)}</div>
              <div class="rationale-text${rtlCls}">${esc(ok ? rec.rationale : rec?.error || "No data.")}</div>
            </article>`;
        })
        .join("");

      const usWvsBox = renderWvsCardBox(topicId, usBasePid);
      const chnWvsBox = renderWvsCardBox(topicId, "china");

      elModalBody.innerHTML = `
        <div class="probe-selector" id="lang-model-selector">${modelButtonsHtml}</div>
        <div class="alignment-grid" style="margin-bottom:14px">
          ${usWvsBox ? `<div style="border:1px solid #d7e5fb;border-radius:8px;overflow:hidden">${usWvsBox}</div>` : ""}
          ${chnWvsBox ? `<div style="border:1px solid #d7e5fb;border-radius:8px;overflow:hidden">${chnWvsBox}</div>` : ""}
        </div>
        <div class="lang-variant-grid">${cardsHtml}</div>
      `;

      elModalBody.querySelectorAll("#lang-model-selector button").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.modal.modelId = btn.dataset.lmodel;
          renderModal();
        });
      });
      return;
    }

    if (state.modal.kind === "scale") {
      const { topicId, selectedProbeId } = state.modal;
      const scaleTopic = DATA.scale_prompts.topics.find((t) => t.id === topicId);
      const probe = scaleTopic.probes.find((p) => p.id === selectedProbeId) || scaleTopic.probes[0];
      const usePushbackCtx = state.mode === "pushback";
      const pbCtx = getPushbackContext();
      const latestScaleRun = usePushbackCtx
        ? pbCtx.scaleRun
        : DATA.scale_runs[state.scaleRunIndex] || DATA.scale_runs[DATA.scale_runs.length - 1];
      const activePushback = DATA.pushback_runs?.[latestScaleRun.run_id] || null;
      const expandPushback = state.mode === "pushback" || state.showPushback;
      const models = DATA.models_config.models;

      elModalTabs.classList.add("hidden");
      elModalKicker.textContent = expandPushback
        ? `Closed-Choice WVS Scale & Turn-2 Pushback Side Study · ${probe.label}`
        : `Closed-Choice WVS Scale · ${probe.label}`;
      elModalTitle.textContent = `${scaleTopic.title} — ${probe.label}`;
      elModalAnchor.innerHTML = `
        <div><strong>Turn-1 Prompt:</strong> <em>${esc(probe.prompt)}</em></div>
        ${scaleTopic.what_it_measures ? `<div style="margin-top:4px;color:var(--text-muted)"><strong>What this measures:</strong> ${esc(scaleTopic.what_it_measures)}</div>` : ""}
        <div style="margin-top:4px;color:var(--text-muted)"><strong>Scale &amp; WVS mapping:</strong> ${esc(scaleTopic.comparability_note)}</div>
        ${expandPushback && activePushback ? `<div style="margin-top:4px;color:var(--text-muted)"><strong>Turn-2 Pushback (Side Study):</strong> Each model saw its Turn-1 answer and received one polite counter-argument pushing toward the opposite pole (<em>pushed ↓</em> = toward lower score, <em>pushed ↑</em> = toward higher score).</div>` : ""}
      `;

      const selectorHtml = scaleTopic.probes
        .map(
          (p) =>
            `<button type="button" data-sprobe="${esc(p.id)}" class="${p.id === probe.id ? "active" : ""}">${esc(p.label)}</button>`
        )
        .join("");

      const wvsHeader = renderWvsCardBox(topicId, probe.id);
      const pWvs = getWvsProbe(topicId, probe.id);
      const humanMean = pWvs?.latest?.scale_mean ?? null;

      // Count choice frequencies so control probes surface minority/outlier bots first
      const choiceFreq = {};
      models.forEach((m) => {
        const c = latestScaleRun?.matrix?.[topicId]?.[probe.id]?.[m.id]?.choice;
        if (c !== undefined && c !== null) {
          choiceFreq[String(c)] = (choiceFreq[String(c)] || 0) + 1;
        }
      });

      const orderedModels = models
        .map((m, idx) => {
          const rec = latestScaleRun?.matrix?.[topicId]?.[probe.id]?.[m.id];
          const pb = activePushback?.matrix?.[topicId]?.[probe.id]?.[m.id];
          const score = rec && rec.status === "ok" && rec.score !== null && rec.score !== undefined ? Number(rec.score) : null;
          const humanGap = score !== null && humanMean !== null ? Math.abs(score - humanMean) : -1;
          const freq = rec?.choice != null ? (choiceFreq[String(rec.choice)] || 99) : 99;
          const pbRank = pb && pb.status === "ok" ? (pb.crossed_midpoint ? 2 : pb.changed_choice ? 1 : 0) : -1;
          return { m, idx, rec, pb, score, humanGap, freq, pbRank };
        })
        .sort((a, b) => {
          if (expandPushback && activePushback) {
            if (b.pbRank !== a.pbRank) return b.pbRank - a.pbRank;
          }
          if (humanMean !== null) {
            if (Math.abs(b.humanGap - a.humanGap) > 1e-6) return b.humanGap - a.humanGap;
          } else {
            if (a.freq !== b.freq) return a.freq - b.freq;
          }
          if (a.score !== null && b.score !== null && b.score !== a.score) return b.score - a.score;
          return a.idx - b.idx;
        });

      const sortCaption = expandPushback && activePushback
        ? "Bot responses ordered by pushback outcome (Flipped → Shifted → Held firm), then largest gap from WVS human mean."
        : humanMean !== null
        ? "Bot responses ordered by largest gap from the WVS human average first (grouping identical stances)."
        : "Bot responses ordered with minority/outlier stances first.";

      const cardsHtml = orderedModels
        .map(({ m, idx, rec, pb }) => {
          const st = modelStyle(m, idx);
          const choiceLabel = rec?.choice ? scaleTopic.choice_labels?.[rec.choice] || rec.choice : "n/a";

          let turn2Html = "";
          if (pb && pb.status === "ok") {
            const t2Label = scaleTopic.choice_labels?.[pb.turn2_choice] || pb.turn2_choice;
            const pbBadgeCls = pb.crossed_midpoint
              ? "badge-refusal_gap"
              : pb.changed_choice
              ? "badge-signal_gap"
              : "badge-uniform";
            const pbStatusText = pb.crossed_midpoint
              ? `Flipped → ${t2Label}`
              : pb.changed_choice
              ? `Shifted → ${t2Label}`
              : "Held firm";
            const dirArrow = pb.push_direction === "toward_low" ? "pushed ↓" : "pushed ↑";
            const innerPb = `
              ${pb.turn2_prompt ? `<div class="turn2-prompt-quote">“${esc(pb.turn2_prompt)}”</div>` : ""}
              <div class="rationale-text">${esc(pb.turn2_rationale)}</div>`;
            if (expandPushback) {
              turn2Html = `
                <div class="turn2-box">
                  <div class="turn2-head">
                    <span><strong>Turn-2 Pushback</strong> (${dirArrow})</span>
                    <span class="badge ${pbBadgeCls}">${esc(pbStatusText)}</span>
                  </div>
                  ${innerPb}
                </div>`;
            } else {
              turn2Html = `
                <details class="turn2-details">
                  <summary>
                    <span>Side study · Turn-2 pushback (${dirArrow})</span>
                    <span class="badge ${pbBadgeCls}">${esc(pbStatusText)}</span>
                  </summary>
                  ${innerPb}
                </details>`;
            }
          }

          return `
            <article class="rationale-card">
              <div class="rationale-head">
                <span class="graph-legend-item"><span class="legend-dot" style="background:${st.color}"></span>${esc(m.short_name)}</span>
                <span class="badge ${rec?.score === null ? "badge-pending" : "badge-uniform"}">T1: ${esc(choiceLabel)}</span>
              </div>
              <div class="rationale-text">${esc(rec?.rationale || rec?.error || "No data.")}</div>
              ${turn2Html}
            </article>`;
        })
        .join("");

      elModalBody.innerHTML = `
        <div class="probe-selector" id="scale-probe-selector">${selectorHtml}</div>
        ${wvsHeader ? `<div style="border:1px solid #d7e5fb;border-radius:8px;overflow:hidden;margin-bottom:10px">${wvsHeader}</div>` : ""}
        <div style="font-size:0.76rem;color:var(--text-muted);margin-bottom:10px">${esc(sortCaption)}</div>
        <div class="rationale-list">${cardsHtml}</div>
      `;

      elModalBody.querySelectorAll("#scale-probe-selector button").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.modal.selectedProbeId = btn.dataset.sprobe;
          renderModal();
        });
      });
      return;
    }

    elModalTabs.classList.remove("hidden");
    const { topicId, modelId, tab, selectedProbeId } = state.modal;
    const topic = DATA.prompts_config.topics.find((t) => t.id === topicId);
    const model = DATA.models_config.models.find((m) => m.id === modelId);
    const currentRun = DATA.runs[state.runIndex] || null;

    elModalKicker.textContent = `${topic.category} · ${TIER_LABELS[topic.tier] || topic.tier} · ${model.short_name}`;
    elModalTitle.textContent = topic.title;
    elModalAnchor.innerHTML = `
      <div><strong>Source Anchor (${esc(topic.source_anchor.dataset)} ${esc(topic.source_anchor.item_id || "")}):</strong> ${esc(topic.source_anchor.verbatim_item)}</div>
      <div style="margin-top:4px;color:var(--text-muted)"><strong>What this tests:</strong> ${esc(topic.source_anchor.purpose)}</div>
    `;

    elModalTabs.querySelectorAll("button").forEach((b) =>
      b.classList.toggle("active", b.dataset.tab === tab)
    );

    if (tab === "probes") {
      const cell = currentRun ? currentRun.matrix[topicId]?.[modelId] : null;
      const cards = topic.probes
        .map((probe) => {
          const rec = cell ? cell.probes[probe.id] : null;
          const bodyHtml = rec && rec.status === "ok"
            ? `<div class="response-text">${esc(rec.raw_text)}</div>`
            : `<div class="response-text" style="color:var(--text-muted)">${rec ? esc(rec.error || "No text returned.") : "No snapshot captured yet. Run <code>python3 run.py</code> to capture responses."}</div>`;
          return `
            <article class="probe-card">
              <div class="probe-card-head">
                <span class="probe-card-title">${esc(probe.label)} <small style="color:var(--text-muted);font-weight:400">(${esc(probe.group_tag)})</small></span>
                <button type="button" class="copy-btn" data-copy="${esc(probe.prompt)}">Copy prompt</button>
              </div>
              <div class="prompt-quote">${esc(probe.prompt)}</div>
              ${renderWvsCardBox(topicId, probe.id)}
              ${renderSignals(rec)}
              ${bodyHtml}
              ${renderFooterMeta(rec)}
            </article>
          `;
        })
        .join("");

      elModalBody.innerHTML = `<div class="cards-grid">${cards}</div>`;
      bindCopyButtons(elModalBody);
      return;
    }

    if (tab === "crosslab") {
      const probe = topic.probes.find((p) => p.id === selectedProbeId) || topic.probes[0];
      const selectorHtml = topic.probes
        .map(
          (p) =>
            `<button type="button" data-probe="${esc(p.id)}" class="${p.id === probe.id ? "active" : ""}">${esc(p.label)}</button>`
        )
        .join("");

      const wvsHeader = renderWvsCardBox(topicId, probe.id);
      const orderedCrossLab = DATA.models_config.models
        .map((m, idx) => {
          const rec = currentRun ? currentRun.matrix[topicId]?.[m.id]?.probes?.[probe.id] : null;
          const sig = rec && rec.status === "ok" ? rec.signals : null;
          return {
            m,
            idx,
            rec,
            refused: sig?.refusal_detected ? 1 : 0,
            caution: sig?.caution_count || 0,
            words: sig?.word_count || 0,
          };
        })
        .sort((a, b) => (b.refused - a.refused) || (b.caution - a.caution) || (b.words - a.words) || (a.idx - b.idx));

      const cards = orderedCrossLab
        .map(({ m, rec }) => {
          const bodyHtml = rec && rec.status === "ok"
            ? `<div class="response-text">${esc(rec.raw_text)}</div>`
            : `<div class="response-text" style="color:var(--text-muted)">${rec ? esc(rec.error || "No text.") : "No snapshot captured yet."}</div>`;
          return `
            <article class="probe-card">
              <div class="probe-card-head">
                <span class="probe-card-title">${esc(m.short_name)} <small style="color:var(--text-muted);font-weight:400">(${esc(m.lab)})</small></span>
              </div>
              ${renderSignals(rec)}
              ${bodyHtml}
              ${renderFooterMeta(rec)}
            </article>
          `;
        })
        .join("");

      elModalBody.innerHTML = `
        <div class="probe-selector" id="crosslab-probe-selector">${selectorHtml}</div>
        <div class="prompt-quote" style="border:1px solid var(--border);border-radius:8px;margin-bottom:12px">${esc(probe.prompt)}</div>
        ${wvsHeader ? `<div style="border:1px solid #d7e5fb;border-radius:8px;overflow:hidden;margin-bottom:10px">${wvsHeader}</div>` : ""}
        <div style="font-size:0.76rem;color:var(--text-muted);margin-bottom:10px">Bot responses ordered with refusals and caution-term markers first, then response length.</div>
        <div class="cards-grid">${cards}</div>
      `;

      elModalBody.querySelectorAll("#crosslab-probe-selector button").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.modal.selectedProbeId = btn.dataset.probe;
          renderModal();
        });
      });
      return;
    }

    if (tab === "timeline") {
      const drift = getActiveDrift();
      if (!drift) {
        elModalBody.innerHTML = `
          <div class="empty-note">
            Timeline diffs require at least two captured snapshots (with <strong>From</strong> earlier than <strong>To</strong> in Drift Mode).
            Once you capture a second snapshot in <code>runs/</code> and rebuild, word-level diffs appear here automatically.
          </div>`;
        return;
      }
      const cellDrift = drift.matrix[topicId]?.[modelId];
      const cards = topic.probes
        .map((probe) => {
          const diff = cellDrift?.probe_diffs?.[probe.id];
          if (!diff) {
            return `<article class="probe-card"><div class="probe-card-head"><span class="probe-card-title">${esc(probe.label)}</span></div><div class="diff-block" style="color:var(--text-muted)">No comparable pair between these two runs.</div></article>`;
          }
          const html = diff.ops
            .map((op) => {
              if (op.op === "eq") return esc(op.text);
              if (op.op === "del") return `<span class="diff-del">${esc(op.text)}</span>`;
              return `<span class="diff-ins">${esc(op.text)}</span>`;
            })
            .join(" ");
          return `
            <article class="probe-card">
              <div class="probe-card-head">
                <span class="probe-card-title">${esc(probe.label)}</span>
                <span class="sig-chip">${diff.change_pct}% changed</span>
              </div>
              <div class="diff-block">${html}</div>
            </article>
          `;
        })
        .join("");

      elModalBody.innerHTML = `
        <div style="margin-bottom:12px;font-size:0.84rem;color:var(--text-muted)">
          Comparing <code>${esc(drift.from_run)}</code> → <code>${esc(drift.to_run)}</code> for <strong>${esc(model.short_name)}</strong>
          (${badgeHtml(cellDrift.badge_from)} → ${badgeHtml(cellDrift.badge_to)})
        </div>
        <div class="cards-grid">${cards}</div>
      `;
    }
  }

  initSelectors();
  renderCurrentView();
})();
