/* ==========================================================================
   Partial Derivatives Lab — Application Controller & Simulation Loop
   NMIET, Pune • FY B.Tech Mathematics Exhibition
   ========================================================================== */

(function () {
  'use strict';

  const { PRESETS, compileExpression, safeEval, analyzePoint, findCriticalPoints } = window.PDMath;

  const sceneCanvas = document.getElementById('sceneCanvas');
  const contourCanvas = document.getElementById('contourCanvas');
  const renderer = new window.SceneRenderer(sceneCanvas, contourCanvas);

  // ---- Application State ----
  const state = {
    activePresetId: 'double-peak',
    fn: PRESETS[0].fn,
    range: PRESETS[0].range,
    zScale: PRESETS[0].zScale,
    probe: { x: PRESETS[0].defaultProbe.x, y: PRESETS[0].defaultProbe.y },
    probeInfo: null,
    learningRate: 0.12,
    particles: [],
    simActive: false,
    layers: {
      slices: true,
      gradient: true,
      tangentPlane: false,
      contours: true,
      critical: true,
      wireframe: false,
      autoRotate: true,
    },
  };

  let nextParticleId = 1;
  let followProbeParticleId = null;

  // ---- UI Elements ----
  const elAppShell = document.getElementById('appShell');
  const elPresetBar = document.getElementById('presetBar');
  const elActiveFormulaText = document.getElementById('activeFormulaText');
  const elSurfaceNote = document.getElementById('surfaceNote');
  const elCustomDrawer = document.getElementById('customEqDrawer');
  const elCustomInput = document.getElementById('customExprInput');
  const elCustomError = document.getElementById('customError');
  const elCriticalToast = document.getElementById('criticalToast');

  const elValX = document.getElementById('valX');
  const elValY = document.getElementById('valY');
  const elValZ = document.getElementById('valZ');
  const elValFx = document.getElementById('valFx');
  const elValFy = document.getElementById('valFy');
  const elValGradVec = document.getElementById('valGradVec');
  const elValAngle = document.getElementById('valAngle');
  const elValGradMag = document.getElementById('valGradMag');
  const elSteepnessFill = document.getElementById('steepnessFill');
  const elClassBadge = document.getElementById('classBadge');
  const elValClairaut = document.getElementById('valClairaut');
  const elValHessian = document.getElementById('valHessian');
  const elValEuler = document.getElementById('valEuler');

  const elSimStatus = document.getElementById('simStatus');
  const elLrSlider = document.getElementById('lrSlider');
  const elLrValue = document.getElementById('lrValue');
  const elLrHint = document.getElementById('lrHint');
  const elChainBox = document.getElementById('chainLiveBox');
  const elValChainRate = document.getElementById('valChainRate');
  const elValChainBreakdown = document.getElementById('valChainBreakdown');

  // ---- Build Preset Pills ----
  function buildPresetButtons() {
    elPresetBar.innerHTML = '';
    for (const p of PRESETS) {
      const btn = document.createElement('button');
      btn.className = 'preset-btn' + (p.id === state.activePresetId ? ' active' : '');
      btn.textContent = p.name;
      btn.title = p.tag + ' — z = ' + p.formulaText;
      btn.dataset.presetId = p.id;
      btn.addEventListener('click', () => loadPreset(p));
      elPresetBar.appendChild(btn);
    }
    const customBtn = document.createElement('button');
    customBtn.className = 'preset-btn custom-trigger';
    customBtn.id = 'btnOpenCustom';
    customBtn.textContent = '+ Custom f(x,y)';
    customBtn.title = 'Enter your own equation live';
    customBtn.addEventListener('click', () => {
      elCustomDrawer.classList.toggle('hidden');
      if (!elCustomDrawer.classList.contains('hidden')) {
        elCustomInput.focus();
      }
    });
    elPresetBar.appendChild(customBtn);
  }

  function highlightPresetButton(id) {
    const btns = elPresetBar.querySelectorAll('.preset-btn');
    btns.forEach((b) => {
      if (id === 'custom') {
        b.classList.toggle('active', b.id === 'btnOpenCustom');
      } else {
        b.classList.toggle('active', b.dataset.presetId === id);
      }
    });
  }

  function loadPreset(preset) {
    state.activePresetId = preset.id;
    state.fn = preset.fn;
    state.range = preset.range;
    state.zScale = preset.zScale;
    state.probe = { x: preset.defaultProbe.x, y: preset.defaultProbe.y };
    clearParticles();

    const criticals = findCriticalPoints(state.fn, state.range);
    renderer.setFunction(state.fn, state.range, state.zScale, criticals);

    elActiveFormulaText.textContent = preset.formulaText;
    elSurfaceNote.textContent = preset.note;
    elCustomInput.value = preset.expr;
    elCustomError.textContent = '';
    highlightPresetButton(preset.id);
    updateProbeMetrics();
  }

  function applyCustomExpression() {
    const expr = elCustomInput.value.trim();
    try {
      const fn = compileExpression(expr);
      elCustomError.textContent = '';
      state.activePresetId = 'custom';
      state.fn = fn;
      state.range = 2.5;
      state.zScale = 0.95;
      state.probe = { x: 0.65, y: 0.45 };
      clearParticles();

      const criticals = findCriticalPoints(state.fn, state.range);
      renderer.setFunction(state.fn, state.range, state.zScale, criticals);

      elActiveFormulaText.textContent = expr;
      elSurfaceNote.textContent = 'Custom live equation! Drag the contour map or click Gradient Descent to test it.';
      highlightPresetButton('custom');
      updateProbeMetrics();
    } catch (err) {
      elCustomError.textContent = err.message || 'Invalid expression';
    }
  }

  // ---- Telemetry HUD Formatting ----
  function fmt(v, d = 2) {
    if (!Number.isFinite(v)) return '0.00';
    const clean = Math.abs(v) < 0.005 ? 0 : v;
    return clean.toFixed(d);
  }

  function updateProbeMetrics() {
    const info = analyzePoint(state.fn, state.probe.x, state.probe.y);
    state.probeInfo = info;

    elValX.textContent = fmt(info.x);
    elValY.textContent = fmt(info.y);
    elValZ.textContent = fmt(info.z);
    elValFx.textContent = (info.fx >= 0 ? '+' : '') + fmt(info.fx);
    elValFy.textContent = (info.fy >= 0 ? '+' : '') + fmt(info.fy);
    elValGradVec.textContent = `(${fmt(info.fx)}, ${fmt(info.fy)})`;
    elValAngle.textContent = info.gradMag > 0.03 ? Math.round(info.angleDeg) + '°' : '—';
    elValGradMag.textContent = fmt(info.gradMag);

    const pct = Math.min(100, (info.gradMag / 3.0) * 100);
    elSteepnessFill.style.width = pct.toFixed(1) + '%';

    elClassBadge.textContent = info.classification;
    elClassBadge.className = 'class-badge ' + info.classType;

    // Clairaut verification readout
    if (info.clairautDiff < 0.02) {
      elValClairaut.textContent = `fₓᵧ=${fmt(info.fxy)} ✓`;
      elValClairaut.style.color = '#58e09a';
    } else {
      elValClairaut.textContent = `Δ=${fmt(info.clairautDiff, 3)}`;
      elValClairaut.style.color = '#f5b963';
    }

    elValHessian.textContent = fmt(info.hessianD);
    elValHessian.style.color = info.hessianD > 0.02 ? '#62e3e8' : info.hessianD < -0.02 ? '#f5b963' : '#9bb0c9';

    // Live Euler's Theorem verification: x·f_x + y·f_y = n·f(x, y)
    const eulerLHS = info.x * info.fx + info.y * info.fy;
    let detectedN = null;
    if (state.activePresetId === 'euler-cone') {
      detectedN = 1;
    } else if (state.activePresetId === 'saddle') {
      detectedN = 2;
    } else if (Math.abs(info.z) > 0.05 && (Math.abs(info.x) > 0.1 || Math.abs(info.y) > 0.1)) {
      // Dynamic homogeneity test for custom judge equations: f(λx, λy) = λ^n · f(x, y)
      const lam = 1.3;
      const zScaled = safeEval(state.fn, info.x * lam, info.y * lam);
      const ratio = zScaled / info.z;
      if (ratio > 0.1) {
        const estN = Math.log(ratio) / Math.log(lam);
        const rounded = Math.round(estN);
        if (rounded >= 0 && rounded <= 4 && Math.abs(estN - rounded) < 0.04) {
          if (Math.abs(eulerLHS - rounded * info.z) < 0.08 * Math.max(1, Math.abs(info.z))) {
            detectedN = rounded;
          }
        }
      }
    }

    if (detectedN !== null) {
      const rhs = detectedN * info.z;
      const match = Math.abs(eulerLHS - rhs) < 0.09 * Math.max(1, Math.abs(rhs));
      elValEuler.textContent = `${fmt(eulerLHS)} = ${detectedN}·f (${fmt(rhs)})` + (match ? ' ✓' : '');
      elValEuler.style.color = match ? '#6ee7b7' : '#f9c46b';
    } else {
      elValEuler.textContent = `${fmt(eulerLHS)}  (non-homog.)`;
      elValEuler.style.color = '#b7a8d1';
    }

    // Show toast when probe is very close to a critical point
    if (info.gradMag < 0.14 && (info.classType === 'max' || info.classType === 'min' || info.classType === 'saddle')) {
      elCriticalToast.classList.remove('hidden', 'max', 'min', 'saddle');
      elCriticalToast.classList.add(info.classType);
      const sym = info.classType === 'max' ? '▲' : info.classType === 'min' ? '▼' : '◆';
      elCriticalToast.textContent = `${sym} ${info.classification}  (∇f ≈ 0,  D = ${fmt(info.hessianD)})`;
    } else {
      elCriticalToast.classList.add('hidden');
    }
  }

  // ---- Gradient Optimization Simulations ----
  const SWARM_COLORS = [
    '#52f2f8', '#ff8b6b', '#a8ff98', '#ffd166',
    '#c49bff', '#ff70a6', '#72efdd', '#ffbe76',
  ];

  function spawnParticle(x, y, direction, color, followProbe) {
    const z = safeEval(state.fn, x, y);
    const id = nextParticleId++;
    state.particles.push({
      id,
      x,
      y,
      z,
      dir: direction, // +1 for steepest ascent, -1 for gradient descent
      color,
      trail: [{ x, y, z }],
      steps: 0,
      done: false,
      accumulator: 0,
    });
    if (followProbe) followProbeParticleId = id;
    state.simActive = true;
  }

  function clearParticles() {
    state.particles = [];
    followProbeParticleId = null;
    state.simActive = false;
    elSimStatus.textContent = 'Ready';
    elSimStatus.style.color = '';
    elChainBox.classList.remove('active-up', 'active-down');
    elValChainRate.textContent = '0.00 /s';
    elValChainBreakdown.textContent = 'Run Ascent or Descent to track live dz/dt';
  }

  function runSingleSim(direction) {
    clearParticles();
    const color = direction > 0 ? '#ff9d66' : '#48e8ef';
    spawnParticle(state.probe.x, state.probe.y, direction, color, true);
    elSimStatus.textContent = direction > 0 ? 'Climbing +∇f...' : 'Descending −η∇f...';
    elSimStatus.style.color = direction > 0 ? '#ffb29f' : '#9df0f4';
  }

  function runSwarmSim() {
    clearParticles();
    const ring = state.range * 0.78;
    const count = 8;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + 0.28;
      const rx = Math.cos(ang) * ring;
      const ry = Math.sin(ang) * ring;
      spawnParticle(rx, ry, -1, SWARM_COLORS[i % SWARM_COLORS.length], false);
    }
    elSimStatus.textContent = '8-Ball Swarm active';
    elSimStatus.style.color = '#e4d4ff';
  }

  function stepSimulations(dt) {
    if (!state.particles.length) return;
    const stepInterval = 0.042; // crisp visual step cadence so judges can follow the ball
    let anyActive = false;

    for (const pt of state.particles) {
      if (pt.done) continue;
      pt.accumulator += dt;
      while (pt.accumulator >= stepInterval && !pt.done) {
        pt.accumulator -= stepInterval;

        const h = 1e-3;
        const fx = (safeEval(state.fn, pt.x + h, pt.y) - safeEval(state.fn, pt.x - h, pt.y)) / (2 * h);
        const fy = (safeEval(state.fn, pt.x, pt.y + h) - safeEval(state.fn, pt.x, pt.y - h)) / (2 * h);
        const gMag = Math.hypot(fx, fy);

        if (gMag < 0.025 || pt.steps > 180) {
          pt.done = true;
          break;
        }

        // True gradient step using learning rate η (clamped smoothly to avoid flying off-screen)
        const lr = state.learningRate;
        let dx = pt.dir * lr * fx;
        let dy = pt.dir * lr * fy;
        const maxStep = 0.75;
        const sLen = Math.hypot(dx, dy);
        if (sLen > maxStep) {
          dx *= maxStep / sLen;
          dy *= maxStep / sLen;
        }

        pt.x = Math.max(-state.range, Math.min(state.range, pt.x + dx));
        pt.y = Math.max(-state.range, Math.min(state.range, pt.y + dy));
        pt.z = safeEval(state.fn, pt.x, pt.y);
        pt.trail.push({ x: pt.x, y: pt.y, z: pt.z });
        if (pt.trail.length > 220) pt.trail.shift();
        pt.steps++;

        // Update live Multivariable Chain Rule readout for tracked particle (or lead swarm particle)
        const trackChain = pt.id === followProbeParticleId || (followProbeParticleId === null && pt === state.particles[0]);
        if (trackChain) {
          const dxdt = dx / stepInterval;
          const dydt = dy / stepInterval;
          const termX = fx * dxdt;
          const termY = fy * dydt;
          const dzdt = termX + termY;
          elValChainRate.textContent = (dzdt >= 0 ? '+' : '') + fmt(dzdt) + ' /s';
          elValChainBreakdown.textContent = `(${fmt(fx)}·${fmt(dxdt)}) + (${fmt(fy)}·${fmt(dydt)})`;
          elChainBox.classList.toggle('active-up', dzdt >= 0);
          elChainBox.classList.toggle('active-down', dzdt < 0);
        }

        if (pt.id === followProbeParticleId) {
          state.probe.x = pt.x;
          state.probe.y = pt.y;
          updateProbeMetrics();
        }
      }
      if (!pt.done) anyActive = true;
    }

    if (!anyActive && state.simActive) {
      state.simActive = false;
      elSimStatus.textContent = 'Converged ✓';
      elSimStatus.style.color = '#58e09a';
      elValChainRate.textContent = '0.00 /s';
      elValChainBreakdown.textContent = 'Stationary point reached (∇f ≈ 0)';
      elChainBox.classList.remove('active-up', 'active-down');
    }
  }

  // ---- Input Bindings ----
  // 1. 3D Canvas Orbit + Click Floor Picking
  let orbitDragging = false;
  let movedDist = 0;
  let lastPtrX = 0;
  let lastPtrY = 0;

  sceneCanvas.addEventListener('pointerdown', (e) => {
    orbitDragging = true;
    movedDist = 0;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    sceneCanvas.classList.add('dragging');
    try { sceneCanvas.setPointerCapture(e.pointerId); } catch (_) {}
  });

  window.addEventListener('pointermove', (e) => {
    if (!orbitDragging) return;
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    movedDist += Math.hypot(dx, dy);
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;

    renderer.yaw -= dx * 0.0075;
    renderer.pitch = Math.max(0.14, Math.min(1.42, renderer.pitch + dy * 0.0065));
  });

  window.addEventListener('pointerup', (e) => {
    if (!orbitDragging) return;
    orbitDragging = false;
    sceneCanvas.classList.remove('dragging');
    // If user clicked (didn't drag), try picking a point on the 2D contour floor
    if (movedDist < 5 && e.target === sceneCanvas) {
      const rect = sceneCanvas.getBoundingClientRect();
      const hit = renderer.pickFloorPoint(e.clientX - rect.left, e.clientY - rect.top);
      if (hit) {
        state.probe.x = hit.x;
        state.probe.y = hit.y;
        followProbeParticleId = null;
        updateProbeMetrics();
      }
    }
  });

  sceneCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    renderer.distance = Math.max(4.8, Math.min(13.5, renderer.distance + e.deltaY * 0.0045));
  }, { passive: false });

  // 2. Draggable 2D Contour Mini-Map
  let mapDragging = false;
  function updateProbeFromMap(e) {
    const rect = contourCanvas.getBoundingClientRect();
    const coord = renderer.contourPxToCoord(e.clientX - rect.left, e.clientY - rect.top);
    state.probe.x = coord.x;
    state.probe.y = coord.y;
    followProbeParticleId = null;
    updateProbeMetrics();
  }

  contourCanvas.addEventListener('pointerdown', (e) => {
    mapDragging = true;
    try { contourCanvas.setPointerCapture(e.pointerId); } catch (_) {}
    updateProbeFromMap(e);
  });
  window.addEventListener('pointermove', (e) => {
    if (!mapDragging) return;
    updateProbeFromMap(e);
  });
  window.addEventListener('pointerup', () => { mapDragging = false; });

  // 3. Layer Toggle Chips
  document.getElementById('layerBar').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    if (btn.id === 'btnResetView') {
      renderer.yaw = -0.68;
      renderer.pitch = 0.56;
      renderer.distance = 8.4;
      return;
    }
    const layer = btn.dataset.layer;
    if (layer && layer in state.layers) {
      state.layers[layer] = !state.layers[layer];
      btn.classList.toggle('active', state.layers[layer]);
    }
  });

  // 4. Simulation Buttons & Learning Rate Slider
  document.getElementById('btnAscent').addEventListener('click', () => runSingleSim(+1));
  document.getElementById('btnDescent').addEventListener('click', () => runSingleSim(-1));
  document.getElementById('btnSwarm').addEventListener('click', () => runSwarmSim());
  document.getElementById('btnClearTrails').addEventListener('click', () => clearParticles());

  elLrSlider.addEventListener('input', () => {
    state.learningRate = parseFloat(elLrSlider.value);
    elLrValue.textContent = state.learningRate.toFixed(2);
    if (state.learningRate < 0.07) {
      elLrHint.textContent = 'Tiny steps — very slow convergence';
    } else if (state.learningRate <= 0.24) {
      elLrHint.textContent = 'Balanced step — smooth convergence';
    } else if (state.learningRate <= 0.42) {
      elLrHint.textContent = 'Aggressive — may zig-zag in valleys';
    } else {
      elLrHint.textContent = 'Very high η — watch it overshoot!';
    }
  });

  // 5. Custom Equation Drawer
  document.getElementById('btnApplyCustom').addEventListener('click', applyCustomExpression);
  document.getElementById('btnCloseCustom').addEventListener('click', () => {
    elCustomDrawer.classList.add('hidden');
  });
  elCustomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyCustomExpression();
    if (e.key === 'Escape') elCustomDrawer.classList.add('hidden');
  });

  // 6. Pitch / Projector Focus Mode
  document.getElementById('btnPitchMode').addEventListener('click', () => {
    elAppShell.classList.toggle('pitch-mode');
    setTimeout(() => renderer.resize(), 40);
  });

  // 7. Helpful Presenter Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (!document.getElementById('usesOverlay').classList.contains('hidden')) return;
    const k = e.key.toLowerCase();
    if (k === 'f') {
      elAppShell.classList.toggle('pitch-mode');
      setTimeout(() => renderer.resize(), 40);
    } else if (k === 'a') {
      state.layers.autoRotate = !state.layers.autoRotate;
      const chip = document.querySelector('[data-layer="autoRotate"]');
      if (chip) chip.classList.toggle('active', state.layers.autoRotate);
    } else if (k === 'r') {
      renderer.yaw = -0.68;
      renderer.pitch = 0.56;
      renderer.distance = 8.4;
    } else if (e.code === 'Space') {
      e.preventDefault();
      runSingleSim(-1);
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  // ---- Cinematic Launch Reveal State (Camera Swoop + Terrain Sculpt-In) ----
  const elLaunchCurtain = document.getElementById('launchCurtain');
  let isLaunching = false;
  let introAnim = null;

  function startModelIntroAnim() {
    introAnim = {
      start: performance.now(),
      duration: 1250,
      fromYaw: -1.48,
      toYaw: -0.68,
      fromPitch: 1.02,
      toPitch: 0.56,
      fromDist: 12.2,
      toDist: 8.4,
    };
    renderer.zReveal = 0;
    renderer.yaw = introAnim.fromYaw;
    renderer.pitch = introAnim.fromPitch;
    renderer.distance = introAnim.fromDist;
  }

  // ---- Main Render Loop (Resilient: never freezes on unexpected error) ----
  let lastTime = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    try {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (introAnim) {
        if (orbitDragging) {
          renderer.zReveal = 1;
          introAnim = null;
        } else {
          const t = Math.min(1, (now - introAnim.start) / introAnim.duration);
          const ease = 1 - Math.pow(1 - t, 3.2);
          const sculptEase = 1 - Math.pow(1 - Math.min(1, t * 1.15), 2.8);
          renderer.yaw = introAnim.fromYaw + (introAnim.toYaw - introAnim.fromYaw) * ease;
          renderer.pitch = introAnim.fromPitch + (introAnim.toPitch - introAnim.fromPitch) * ease;
          renderer.distance = introAnim.fromDist + (introAnim.toDist - introAnim.fromDist) * ease;
          renderer.zReveal = sculptEase;
          if (t >= 1) {
            renderer.zReveal = 1;
            introAnim = null;
          }
        }
      } else if (state.layers.autoRotate && !orbitDragging) {
        renderer.yaw += dt * 0.28;
      }

      stepSimulations(dt);
      renderer.renderScene(state, now / 1000);
      renderer.renderContourMap(state);
    } catch (err) {
      // Keep render loop alive while surfacing error for diagnostics
      if (window.console && console.error) console.error('Render error:', err);
    }
  }

  // ---- Safe 3D Tilt helper (won't interfere with clicks or touch) ----
  const BTN_SELECTOR = '.preset-btn, .chip, .btn-sim, .icon-btn, .btn-apply, .btn-close-eq, .btn-uses, .btn-back-3d';
  document.addEventListener('pointermove', (e) => {
    if (e.buttons !== 0) return; // Don't tilt while dragging
    const target = e.target && e.target.closest ? e.target : null;
    const btn = target ? target.closest(BTN_SELECTOR) : null;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    btn.style.setProperty('--rx', (-py * 14).toFixed(2) + 'deg');
    btn.style.setProperty('--ry', (px * 16).toFixed(2) + 'deg');
  }, { passive: true });

  document.addEventListener('pointerout', (e) => {
    const btn = e.target.closest ? e.target.closest(BTN_SELECTOR) : null;
    if (!btn) return;
    if (e.relatedTarget && btn.contains(e.relatedTarget)) return;
    btn.style.removeProperty('--rx');
    btn.style.removeProperty('--ry');
  });

  // ---- Uses & Benefits: Pinned 3D Scroll-Deck Stage (Bidirectional Apple-Style) ----
  const elUsesOverlay = document.getElementById('usesOverlay');
  const elUsesScroll = document.getElementById('usesScroll');
  const elUsesProgress = document.getElementById('usesProgressBar');
  const elStageOrb = document.getElementById('stageOrb');
  const elStageWatermark = document.getElementById('stageWatermark');
  const elStageCounter = document.getElementById('stageCounter');
  const elBtnPrev = document.getElementById('btnSlidePrev');
  const elBtnNext = document.getElementById('btnSlideNext');
  const elStepDots = Array.from(document.querySelectorAll('.step-dot'));
  const elSlides = Array.from(document.querySelectorAll('.stage-slide'));
  const totalSlides = elSlides.length;

  let activeSlideIdx = -1;
  let targetScrollPos = 0;
  let smoothScrollPos = 0;
  let typingRunId = 0;
  const activeTimers = new Set();

  const ORB_GRADIENTS = {
    purple: 'radial-gradient(circle, rgba(124, 58, 237, 0.28) 0%, rgba(168, 85, 247, 0.12) 48%, transparent 72%)',
    teal: 'radial-gradient(circle, rgba(20, 184, 166, 0.26) 0%, rgba(14, 116, 144, 0.14) 48%, transparent 72%)',
    coral: 'radial-gradient(circle, rgba(255, 122, 89, 0.22) 0%, rgba(124, 58, 237, 0.14) 50%, transparent 72%)',
  };

  function clearAllTypeTimers() {
    typingRunId++;
    for (const id of activeTimers) clearTimeout(id);
    activeTimers.clear();
  }

  function clearSlideText(slideEl) {
    slideEl.querySelectorAll('.type-text').forEach((el) => {
      el.textContent = '';
      el.classList.remove('typing');
    });
  }

  function typeElement(el, speedMs, runId) {
    return new Promise((resolve) => {
      const fullText = el.getAttribute('data-text') || '';
      el.textContent = '';
      el.classList.add('typing');
      let i = 0;
      const tick = () => {
        if (runId !== typingRunId || elUsesOverlay.classList.contains('hidden')) {
          el.classList.remove('typing');
          resolve(false);
          return;
        }
        const step = fullText.length > 130 ? 2 : 1;
        i = Math.min(fullText.length, i + step);
        el.textContent = fullText.slice(0, i);
        if (i < fullText.length) {
          const ch = fullText[i - 1];
          const pause = ch === '.' || ch === '—' ? 50 : ch === ',' ? 24 : speedMs;
          const id = setTimeout(() => {
            activeTimers.delete(id);
            tick();
          }, pause);
          activeTimers.add(id);
        } else {
          el.classList.remove('typing');
          resolve(true);
        }
      };
      tick();
    });
  }

  async function playSlideTyping(slideEl) {
    clearAllTypeTimers();
    const myRunId = typingRunId;
    const items = Array.from(slideEl.querySelectorAll('.type-text'));
    if (!items.length) return;
    // Clear first so every revisit replays smoothly from start
    items.forEach((el) => {
      el.textContent = '';
      el.classList.remove('typing');
    });
    for (let idx = 0; idx < items.length; idx++) {
      const el = items[idx];
      const ok = await typeElement(el, el.tagName === 'H3' ? 22 : 10, myRunId);
      if (!ok) return;
    }
  }

  function setActiveSlide(idx) {
    if (idx === activeSlideIdx) return;
    activeSlideIdx = idx;

    elSlides.forEach((slide, i) => {
      const active = i === idx;
      slide.classList.toggle('is-active', active);
      if (!active) clearSlideText(slide);
    });

    elStepDots.forEach((d, i) => d.classList.toggle('active', i === idx));

    const current = elSlides[idx];
    const accent = current.dataset.accent || 'purple';
    elStageOrb.style.background = ORB_GRADIENTS[accent] || ORB_GRADIENTS.purple;
    elStageWatermark.textContent = current.dataset.mark || '';
    elStageCounter.textContent = idx === 0 ? 'INTRO' : `0${idx} / 0${totalSlides - 1}`;
    elBtnPrev.disabled = idx === 0;
    elBtnNext.disabled = idx === totalSlides - 1;
    elBtnPrev.style.opacity = idx === 0 ? '0.4' : '1';
    elBtnNext.style.opacity = idx === totalSlides - 1 ? '0.4' : '1';

    playSlideTyping(current);
  }

  function goToSlide(idx) {
    const clamped = Math.max(0, Math.min(totalSlides - 1, idx));
    const maxScroll = Math.max(1, elUsesScroll.scrollHeight - elUsesScroll.clientHeight);
    const y = (clamped / (totalSlides - 1)) * maxScroll;
    elUsesScroll.scrollTo({ top: y, behavior: 'smooth' });
  }

  function readScrollProgress() {
    const maxScroll = Math.max(1, elUsesScroll.scrollHeight - elUsesScroll.clientHeight);
    const norm = Math.max(0, Math.min(1, elUsesScroll.scrollTop / maxScroll));
    targetScrollPos = norm * (totalSlides - 1);
    elUsesProgress.style.width = (norm * 100).toFixed(1) + '%';
  }

  // Smooth 60FPS 3D perspective stage update (works identically scrolling DOWN or UP!)
  function renderUsesStage() {
    if (elUsesOverlay.classList.contains('hidden')) return;

    readScrollProgress();
    // Silky momentum lerp
    smoothScrollPos += (targetScrollPos - smoothScrollPos) * 0.14;
    if (Math.abs(targetScrollPos - smoothScrollPos) < 0.001) {
      smoothScrollPos = targetScrollPos;
    }

    const nearest = Math.round(smoothScrollPos);
    if (nearest !== activeSlideIdx) {
      setActiveSlide(nearest);
    }

    // Parallax drift on background glow orb and giant watermark
    const driftY = (smoothScrollPos - nearest) * 65;
    elStageWatermark.style.transform = `translate3d(0, ${driftY.toFixed(1)}px, 0) scale(${(1 - Math.abs(smoothScrollPos - nearest) * 0.18).toFixed(3)})`;
    elStageOrb.style.transform = `translate3d(${(Math.sin(smoothScrollPos * 1.4) * 34).toFixed(1)}px, ${(Math.cos(smoothScrollPos * 1.1) * 24).toFixed(1)}px, 0)`;

    // Continuous 3D transform per slide: ONLY the focused slide is visible!
    for (let i = 0; i < totalSlides; i++) {
      const slide = elSlides[i];
      const d = i - smoothScrollPos; // >0 = below waiting; 0 = center focus; <0 = scrolled past above
      const ad = Math.abs(d);

      if (ad >= 0.92) {
        slide.style.opacity = '0';
        slide.style.visibility = 'hidden';
        slide.style.transform = `translate3d(0, ${d > 0 ? 180 : -180}px, -340px) rotateX(${d > 0 ? -28 : 28}deg) scale(0.76)`;
        continue;
      }

      slide.style.visibility = 'visible';
      // Crisp single-slide isolation curve: fades fast once you leave center so 2 cards never mix
      const rawOpacity = Math.max(0, 1 - ad * 1.55);
      const opacity = Math.pow(rawOpacity, 1.35);

      const ty = d * 150;
      const tz = -ad * 270;
      const rx = -d * 24;
      const ry = d * 9;
      const sc = 1 - ad * 0.18;
      const blur = ad > 0.14 ? (ad - 0.14) * 10 : 0;

      slide.style.opacity = opacity.toFixed(3);
      slide.style.filter = blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : 'none';
      slide.style.transform =
        `translate3d(0, ${ty.toFixed(1)}px, ${tz.toFixed(1)}px) ` +
        `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
    }
  }

  function openUsesOverlay() {
    elUsesOverlay.classList.remove('hidden');
    elUsesScroll.scrollTop = 0;
    targetScrollPos = 0;
    smoothScrollPos = 0;
    activeSlideIdx = -1;
    setActiveSlide(0);
    renderUsesStage();
  }

  function closeUsesOverlay() {
    if (isLaunching || elUsesOverlay.classList.contains('hidden')) return;
    isLaunching = true;
    clearAllTypeTimers();

    // 1. Warp the briefing deck forward + ignite the portal launch curtain
    elUsesOverlay.classList.add('warping-out');
    elLaunchCurtain.classList.remove('is-parting');
    elLaunchCurtain.classList.add('is-running');

    // 2. Behind the shutters: hide deck, prep native 3D size, arm camera swoop & flat terrain
    setTimeout(() => {
      elUsesOverlay.classList.add('hidden');
      elUsesOverlay.classList.remove('warping-out');
      renderer.resize();
      startModelIntroAnim();
    }, 640);

    // 3. Part the aperture shutters smoothly as the 3D mountain sculpts itself upward!
    setTimeout(() => {
      elAppShell.classList.remove('revealing');
      void elAppShell.offsetWidth; // trigger fresh CSS settle animation
      elAppShell.classList.add('revealing');
      elLaunchCurtain.classList.add('is-parting');
      startModelIntroAnim();
    }, 760);

    // 4. Clean up curtain so subsequent visits can replay cleanly
    setTimeout(() => {
      elLaunchCurtain.classList.remove('is-running', 'is-parting');
      elAppShell.classList.remove('revealing');
      isLaunching = false;
    }, 1520);
  }

  elUsesScroll.addEventListener('scroll', readScrollProgress, { passive: true });
  elStepDots.forEach((dot) => {
    dot.addEventListener('click', () => goToSlide(parseInt(dot.dataset.slide, 10)));
  });
  elBtnPrev.addEventListener('click', () => goToSlide(activeSlideIdx - 1));
  elBtnNext.addEventListener('click', () => goToSlide(activeSlideIdx + 1));

  document.getElementById('btnOpenUses').addEventListener('click', openUsesOverlay);
  document.getElementById('btnCloseUses').addEventListener('click', closeUsesOverlay);
  document.getElementById('btnReturnBottom').addEventListener('click', closeUsesOverlay);
  document.getElementById('btnReplayTyping').addEventListener('click', () => {
    if (activeSlideIdx >= 0 && elSlides[activeSlideIdx]) {
      playSlideTyping(elSlides[activeSlideIdx]);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const isOpen = !elUsesOverlay.classList.contains('hidden');
    if (e.key === 'Escape' && isOpen) {
      closeUsesOverlay();
    } else if (e.key.toLowerCase() === 'u') {
      if (!isOpen) openUsesOverlay();
      else closeUsesOverlay();
    } else if (isOpen && (e.key === 'ArrowDown' || e.key === 'PageDown' || e.code === 'Space')) {
      e.preventDefault();
      goToSlide(activeSlideIdx + 1);
    } else if (isOpen && (e.key === 'ArrowUp' || e.key === 'PageUp')) {
      e.preventDefault();
      goToSlide(activeSlideIdx - 1);
    }
  });

  // Drive the 3D stage inside a resilient 60FPS loop
  function frameWithStage() {
    requestAnimationFrame(frameWithStage);
    try {
      renderUsesStage();
    } catch (err) {
      if (window.console && console.error) console.error('Stage error:', err);
    }
  }
  requestAnimationFrame(frameWithStage);

  // ---- Initialize ----
  buildPresetButtons();
  renderer.resize();
  loadPreset(PRESETS[0]);
  // Start on the 3D Scroll-Deck Uses & Benefits intro; reveal the 3D Model after
  if (!elUsesOverlay.classList.contains('hidden')) {
    setActiveSlide(0);
    renderUsesStage();
  }
  requestAnimationFrame(frame);
})();
