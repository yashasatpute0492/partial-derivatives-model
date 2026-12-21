/* ==========================================================================
   Partial Derivatives Lab — High-DPI 3D Topography & 2D Contour Renderer
   Pure HTML5 Canvas • Zero Dependencies • Works 100% Offline
   ========================================================================== */

(function (global) {
  'use strict';

  const { safeEval, colormap, computeContours } = global.PDMath;

  class SceneRenderer {
    constructor(sceneCanvas, contourCanvas) {
      this.sceneCanvas = sceneCanvas;
      this.sceneCtx = sceneCanvas.getContext('2d');
      this.contourCanvas = contourCanvas;
      this.contourCtx = contourCanvas.getContext('2d');

      // Surface cache
      this.gridRes = 44; // 44x44 = 1849 shaded quads — ultra crisp & smooth 60 FPS
      this.contourRes = 64;
      this.range = 2.5;
      this.zMin = -1;
      this.zMax = 1;
      this.zFloor = -1.75;
      this.zDisplayScale = 0.92;
      this.gridZ = new Float32Array(this.gridRes * this.gridRes);
      this.contourGridZ = new Float32Array(this.contourRes * this.contourRes);
      this.contours = [];
      this.criticalPoints = [];
      this.fn = null;

      // Offscreen cached 2D heatmap for the mini-map
      this.heatmapCanvas = document.createElement('canvas');
      this.heatmapCanvas.width = 220;
      this.heatmapCanvas.height = 220;

      // Camera parameters (orbit around origin)
      this.yaw = -0.68;
      this.pitch = 0.56;
      this.distance = 8.4;
      this.fov = 760;

      // Viewport metrics
      this.w = 800;
      this.h = 600;
      this.cw = 300;
      this.ch = 250;
      this.dpr = 1;

      // Reusable projection result
      this._proj = { x: 0, y: 0, depth: 0 };
      this.cameraPos = { x: 0, y: 0, z: 0 };
      this.basisR = { x: 1, y: 0, z: 0 };
      this.basisU = { x: 0, y: 1, z: 0 };
      this.basisF = { x: 0, y: 0, z: 1 };
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      const sRect = this.sceneCanvas.getBoundingClientRect();
      this.w = Math.max(100, sRect.width);
      this.h = Math.max(100, sRect.height);
      this.sceneCanvas.width = Math.round(this.w * this.dpr);
      this.sceneCanvas.height = Math.round(this.h * this.dpr);
      this.sceneCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // Adjust FOV smoothly to viewport size
      const minDim = Math.min(this.w, this.h);
      this.fov = minDim * 1.18;

      const cRect = this.contourCanvas.getBoundingClientRect();
      this.cw = Math.max(80, cRect.width);
      this.ch = Math.max(80, cRect.height);
      this.contourCanvas.width = Math.round(this.cw * this.dpr);
      this.contourCanvas.height = Math.round(this.ch * this.dpr);
      this.contourCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    setFunction(fn, range, zDisplayScale, criticalPoints) {
      this.fn = fn;
      this.range = range || 2.5;
      this.zDisplayScale = zDisplayScale || 0.92;
      this.criticalPoints = criticalPoints || [];

      const n = this.gridRes;
      let zMin = Infinity;
      let zMax = -Infinity;

      for (let i = 0; i < n; i++) {
        const y = -this.range + (2 * this.range * i) / (n - 1);
        for (let j = 0; j < n; j++) {
          const x = -this.range + (2 * this.range * j) / (n - 1);
          const z = safeEval(fn, x, y);
          this.gridZ[i * n + j] = z;
          if (z < zMin) zMin = z;
          if (z > zMax) zMax = z;
        }
      }

      if (!Number.isFinite(zMin) || !Number.isFinite(zMax)) {
        zMin = -1;
        zMax = 1;
      }
      if (zMax - zMin < 0.05) {
        zMin -= 0.5;
        zMax += 0.5;
      }
      this.zMin = zMin;
      this.zMax = zMax;

      // High-res contour grid
      const cn = this.contourRes;
      for (let i = 0; i < cn; i++) {
        const y = -this.range + (2 * this.range * i) / (cn - 1);
        for (let j = 0; j < cn; j++) {
          const x = -this.range + (2 * this.range * j) / (cn - 1);
          this.contourGridZ[i * cn + j] = safeEval(fn, x, y);
        }
      }

      this.contours = computeContours(this.contourGridZ, cn, this.range, this.zMin, this.zMax, 13);

      // Compute normalized surface z midpoint and floor offset so the surface hovers gracefully above the contour map
      this.zMid = 0.5 * (this.zMin + this.zMax);
      const halfHeight = 1.15 * this.zDisplayScale;
      this.zNormScale = (2 * halfHeight) / (this.zMax - this.zMin);
      this.zOffset = 0.42; // lift surface above world origin
      this.zFloor = -1.62; // contour floor sits cleanly underneath, just like Chart 1
      this.zReveal = 1; // animated 0 -> 1 during cinematic launch sculpt-in

      this.bakeHeatmap();
    }

    worldZ(rawZ) {
      const target = (rawZ - this.zMid) * this.zNormScale + this.zOffset;
      const r = this.zReveal !== undefined ? this.zReveal : 1;
      if (r >= 0.999) return target;
      // Sculpt the 3D terrain smoothly upward from the flat contour level
      return this.zOffset + (target - this.zOffset) * r;
    }

    bakeHeatmap() {
      const hw = this.heatmapCanvas.width;
      const hh = this.heatmapCanvas.height;
      const ctx = this.heatmapCanvas.getContext('2d');
      const img = ctx.createImageData(hw, hh);
      const data = img.data;
      const span = this.zMax - this.zMin || 1;

      for (let py = 0; py < hh; py++) {
        // top of canvas = +y
        const y = this.range - (2 * this.range * py) / (hh - 1);
        for (let px = 0; px < hw; px++) {
          const x = -this.range + (2 * this.range * px) / (hw - 1);
          const z = safeEval(this.fn, x, y);
          const t = (z - this.zMin) / span;
          const [r, g, b] = colormap(t, 0.72);
          const idx = (py * hw + px) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    }

    updateCamera() {
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const cy = Math.cos(this.yaw);
      const sy = Math.sin(this.yaw);

      // Camera target slightly below surface center so floor & peak both frame cleanly
      const targetZ = -0.18;
      this.cameraPos.x = this.distance * cp * sy;
      this.cameraPos.y = -this.distance * cp * cy;
      this.cameraPos.z = this.distance * sp + targetZ;

      // Forward vector (from camera to target)
      let fx = -this.cameraPos.x;
      let fy = -this.cameraPos.y;
      let fz = targetZ - this.cameraPos.z;
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;

      // Right = normalize(forward x worldUp(0,0,1))
      let rx = fy * 1 - fz * 0;
      let ry = fz * 0 - fx * 1;
      let rz = 0;
      const rl = Math.hypot(rx, ry, rz) || 1;
      rx /= rl; ry /= rl;

      // Up = right x forward
      const ux = ry * fz - rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy - ry * fx;

      this.basisF.x = fx; this.basisF.y = fy; this.basisF.z = fz;
      this.basisR.x = rx; this.basisR.y = ry; this.basisR.z = rz;
      this.basisU.x = ux; this.basisU.y = uy; this.basisU.z = uz;
    }

    project(wx, wy, wz, out) {
      const dx = wx - this.cameraPos.x;
      const dy = wy - this.cameraPos.y;
      const dz = wz - this.cameraPos.z;

      const depth = dx * this.basisF.x + dy * this.basisF.y + dz * this.basisF.z;
      const cx = dx * this.basisR.x + dy * this.basisR.y + dz * this.basisR.z;
      const cy = dx * this.basisU.x + dy * this.basisU.y + dz * this.basisU.z;

      const safeDepth = Math.max(0.4, depth);
      const scale = this.fov / safeDepth;
      const res = out || this._proj;
      res.x = this.w * 0.5 + cx * scale;
      res.y = this.h * 0.51 - cy * scale;
      res.depth = depth;
      return res;
    }

    // Raycast screen click (sx, sy) onto the contour floor plane z = this.zFloor
    pickFloorPoint(sx, sy) {
      this.updateCamera();
      const nx = (sx - this.w * 0.5) / this.fov;
      const ny = -(sy - this.h * 0.51) / this.fov;

      const dirX = this.basisF.x + nx * this.basisR.x + ny * this.basisU.x;
      const dirY = this.basisF.y + nx * this.basisR.y + ny * this.basisU.y;
      const dirZ = this.basisF.z + nx * this.basisR.z + ny * this.basisU.z;

      if (Math.abs(dirZ) < 1e-4) return null;
      const t = (this.zFloor - this.cameraPos.z) / dirZ;
      if (t <= 0) return null;

      const hitX = this.cameraPos.x + dirX * t;
      const hitY = this.cameraPos.y + dirY * t;
      if (Math.abs(hitX) <= this.range && Math.abs(hitY) <= this.range) {
        return { x: hitX, y: hitY };
      }
      return null;
    }

    // Main 3D render entry
    renderScene(state, timeSec) {
      const ctx = this.sceneCtx;
      ctx.clearRect(0, 0, this.w, this.h);

      // Rich black-and-purple atmospheric studio glow behind the 3D terrain
      const glow = ctx.createRadialGradient(
        this.w * 0.48, this.h * 0.44, 18,
        this.w * 0.5, this.h * 0.48, Math.max(this.w, this.h) * 0.58
      );
      glow.addColorStop(0, 'rgba(168, 85, 247, 0.24)');
      glow.addColorStop(0.38, 'rgba(88, 28, 135, 0.16)');
      glow.addColorStop(0.72, 'rgba(24, 9, 44, 0.10)');
      glow.addColorStop(1, 'rgba(4, 2, 10, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, this.w, this.h);

      // Subtle floor rim highlight from the opposite side for depth
      const glow2 = ctx.createRadialGradient(
        this.w * 0.72, this.h * 0.74, 10,
        this.w * 0.72, this.h * 0.74, Math.max(this.w, this.h) * 0.34
      );
      glow2.addColorStop(0, 'rgba(255, 119, 87, 0.08)');
      glow2.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, this.w, this.h);

      this.updateCamera();

      const R = this.range;
      const zF = this.zFloor;

      // 1. Projected 2D Contour Floor Plate
      this.drawFloorAndAxes(ctx, R, zF, state.layers.contours);

      // 2. Projected Contour Lines + Floor Simulation Trails + Floor Gradient Arrow
      if (state.layers.contours) {
        this.drawFloorContours(ctx, zF);
      }

      // Floor trails (shadow of particle paths on contour map)
      this.drawFloorTrails(ctx, state.particles, zF);

      // Floor projection of probe & gradient vector
      if (state.probeInfo) {
        this.drawFloorProbeAndGrad(ctx, state.probeInfo, zF, state.layers.gradient);
      }

      // Vertical corner reference drop lines (subtle architectural box like Chart 1)
      this.drawCornerGuides(ctx, R, zF);

      // 3. 3D Surface Mesh (painter's sorted quads with lighting)
      this.drawSurfaceMesh(ctx, state.layers.wireframe);

      // 4. Optional Tangent Plane (Total Differential dz)
      if (state.layers.tangentPlane && state.probeInfo) {
        this.drawTangentPlane(ctx, state.probeInfo);
      }

      // 5. Optional X & Y Slice Curves + Tangent Slope Rods
      if (state.layers.slices && state.probeInfo) {
        this.drawSlicesAndTangents(ctx, state.probeInfo);
      }

      // 6. Auto-detected Critical Points (MAX / MIN / SADDLE)
      if (state.layers.critical) {
        this.drawCriticalPoints3D(ctx, timeSec);
      }

      // 7. 3D Live Simulation Trails & Glowing Balls
      this.drawParticles3D(ctx, state.particles, timeSec);

      // 8. Dashed Drop Line from Probe to Contour Floor + Glowing Probe + 3D Gradient Arrow
      if (state.probeInfo) {
        this.drawProbeAndGrad3D(ctx, state.probeInfo, zF, state.layers.gradient, timeSec);
      }
    }

    drawFloorAndAxes(ctx, R, zF, showContours) {
      const c0 = this.project(-R, -R, zF, {});
      const c1 = this.project(R, -R, zF, {});
      const c2 = this.project(R, R, zF, {});
      const c3 = this.project(-R, R, zF, {});

      // Floor base plane
      ctx.beginPath();
      ctx.moveTo(c0.x, c0.y);
      ctx.lineTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.closePath();
      ctx.fillStyle = showContours ? 'rgba(16, 8, 30, 0.80)' : 'rgba(12, 6, 22, 0.52)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.34)';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      // Subtle floor grid
      ctx.beginPath();
      const steps = 6;
      for (let i = 1; i < steps; i++) {
        const v = -R + (2 * R * i) / steps;
        const a = this.project(v, -R, zF, {});
        const b = this.project(v, R, zF, {});
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        const c = this.project(-R, v, zF, {});
        const d = this.project(R, v, zF, {});
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
      }
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.13)';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // Axis labels on outer floor edges
      ctx.font = '700 12px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const lx = this.project(R + 0.34, -R * 0.05, zF, {});
      ctx.fillStyle = '#ff9c84';
      ctx.fillText('X', lx.x, lx.y);

      const ly = this.project(-R * 0.05, R + 0.34, zF, {});
      ctx.fillStyle = '#6fe7ec';
      ctx.fillText('Y', ly.x, ly.y);

      // Vertical Z-axis along the back-left corner (-R, -R)
      const zBot = this.project(-R, -R, zF, {});
      const zTop = this.project(-R, -R, 1.95, {});
      ctx.beginPath();
      ctx.moveTo(zBot.x, zBot.y);
      ctx.lineTo(zTop.x, zTop.y);
      ctx.strokeStyle = 'rgba(205, 224, 245, 0.38)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Arrow tip
      ctx.beginPath();
      ctx.moveTo(zTop.x, zTop.y - 6);
      ctx.lineTo(zTop.x - 4, zTop.y + 3);
      ctx.lineTo(zTop.x + 4, zTop.y + 3);
      ctx.closePath();
      ctx.fillStyle = 'rgba(205, 224, 245, 0.55)';
      ctx.fill();

      ctx.fillStyle = '#d9e6f6';
      ctx.fillText('Z', zTop.x, zTop.y - 14);
    }

    drawFloorContours(ctx, zF) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const lv of this.contours) {
        const [r, g, b] = colormap(lv.t, 1.05);
        ctx.strokeStyle = `rgba(${r},${g},${b},0.78)`;
        ctx.lineWidth = Math.abs(lv.t - 0.5) < 0.08 || lv.t > 0.78 ? 1.55 : 1.15;
        ctx.beginPath();
        for (const s of lv.segments) {
          const p0 = this.project(s[0], s[1], zF, {});
          const p1 = this.project(s[2], s[3], zF, {});
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    drawCornerGuides(ctx, R, zF) {
      const corners = [
        [-R, -R],
        [R, -R],
        [R, R],
        [-R, R],
      ];
      ctx.save();
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = 'rgba(148, 179, 214, 0.14)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const [cx, cy] of corners) {
        const wz = this.worldZ(safeEval(this.fn, cx, cy));
        const b = this.project(cx, cy, zF, {});
        const t = this.project(cx, cy, wz, {});
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(t.x, t.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    drawSurfaceMesh(ctx, showWireframe) {
      const n = this.gridRes;
      const R = this.range;
      const span = this.zMax - this.zMin || 1;
      const step = (2 * R) / (n - 1);

      // Pre-project all vertices once per frame
      const projX = new Float32Array(n * n);
      const projY = new Float32Array(n * n);
      const depths = new Float32Array(n * n);
      const wZ = new Float32Array(n * n);

      for (let i = 0; i < n; i++) {
        const y = -R + i * step;
        for (let j = 0; j < n; j++) {
          const x = -R + j * step;
          const idx = i * n + j;
          const z = this.worldZ(this.gridZ[idx]);
          wZ[idx] = z;
          const p = this.project(x, y, z, this._proj);
          projX[idx] = p.x;
          projY[idx] = p.y;
          depths[idx] = p.depth;
        }
      }

      // Build sortable quad list
      const quads = [];
      for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < n - 1; j++) {
          const a = i * n + j;
          const b = a + 1;
          const c = a + n + 1;
          const d = a + n;
          quads.push({
            a, b, c, d,
            i, j,
            depth: 0.25 * (depths[a] + depths[b] + depths[c] + depths[d]),
          });
        }
      }
      // Painter's algorithm: farthest first
      quads.sort((p, q) => q.depth - p.depth);

      // Light direction (soft warm top-right key light)
      const lx = -0.45;
      const ly = -0.35;
      const lz = 0.82;

      for (let k = 0; k < quads.length; k++) {
        const q = quads[k];
        const a = q.a, b = q.b, c = q.c, d = q.d;

        const zAvg = 0.25 * (this.gridZ[a] + this.gridZ[b] + this.gridZ[c] + this.gridZ[d]);
        const t = (zAvg - this.zMin) / span;

        // Surface normal from finite differences on display height
        const dzdx = (wZ[b] - wZ[a] + wZ[c] - wZ[d]) * 0.5 / step;
        const dzdy = (wZ[d] - wZ[a] + wZ[c] - wZ[b]) * 0.5 / step;
        let nx = -dzdx, ny = -dzdy, nz = 1;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;

        const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
        // View specular highlight for a subtle sculptural sheen
        const spec = Math.pow(Math.max(0, nz * 0.8 + diff * 0.2), 14) * 0.14;
        const shade = 0.58 + 0.50 * diff + spec;

        const [r, g, bCol] = colormap(t, shade);

        ctx.beginPath();
        ctx.moveTo(projX[a], projY[a]);
        ctx.lineTo(projX[b], projY[b]);
        ctx.lineTo(projX[c], projY[c]);
        ctx.lineTo(projX[d], projY[d]);
        ctx.closePath();

        ctx.fillStyle = `rgba(${r},${g},${bCol},0.92)`;
        ctx.fill();

        if (showWireframe) {
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.lineWidth = 0.65;
          ctx.stroke();
        } else {
          // Ultra-subtle matching mesh edge hides anti-aliasing seams & matches Chart 1's delicate mesh
          ctx.strokeStyle = 'rgba(255,255,255,0.085)';
          ctx.lineWidth = 0.45;
          ctx.stroke();
        }
      }
    }

    drawTangentPlane(ctx, info) {
      // Scale patch slightly smaller on very steep slopes so it stays sleek and readable
      const slopeScale = 1 / Math.max(1, info.gradMag * 0.35);
      const s = Math.max(0.45, Math.min(0.88, 0.88 * slopeScale));
      const { x, y, z, fx, fy } = info;
      const clampZ = (rawZ) => Math.max(this.zFloor + 0.22, Math.min(2.4, this.worldZ(rawZ)));
      const pts = [
        [x - s, y - s],
        [x + s, y - s],
        [x + s, y + s],
        [x - s, y + s],
      ].map(([px, py]) => {
        const tz = z + fx * (px - x) + fy * (py - y);
        return this.project(px, py, clampZ(tz), {});
      });

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.lineTo(pts[3].x, pts[3].y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(130, 232, 245, 0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(165, 245, 255, 0.88)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Internal tangent grid lines (dx, dy visual)
      ctx.strokeStyle = 'rgba(165, 245, 255, 0.34)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const f of [-0.5, 0, 0.5]) {
        const d = f * s * 2;
        const a = this.project(x + d, y - s, clampZ(z + fx * d - fy * s), {});
        const b = this.project(x + d, y + s, clampZ(z + fx * d + fy * s), {});
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        const c = this.project(x - s, y + d, clampZ(z - fx * s + fy * d), {});
        const e = this.project(x + s, y + d, clampZ(z + fx * s + fy * d), {});
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(e.x, e.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    drawSlicesAndTangents(ctx, info) {
      const { x, y, z, fx, fy } = info;
      const R = this.range;
      const samples = 52;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // X-direction slice curve (y fixed = info.y) -> coral
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const sx = -R + (2 * R * i) / samples;
        const sz = this.worldZ(safeEval(this.fn, sx, y)) + 0.025;
        const p = this.project(sx, y, sz, {});
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = 'rgba(255, 119, 87, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Y-direction slice curve (x fixed = info.x) -> cyan
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const sy = -R + (2 * R * i) / samples;
        const sz = this.worldZ(safeEval(this.fn, x, sy)) + 0.025;
        const p = this.project(x, sy, sz, {});
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = 'rgba(72, 214, 220, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Tangent slope rods at probe point (clamped cleanly on steep slopes)
      const rodLen = Math.max(0.45, Math.min(0.8, 0.8 / Math.max(1, info.gradMag * 0.32)));
      const clampRodZ = (rawZ) => Math.max(this.zFloor + 0.2, Math.min(2.45, this.worldZ(rawZ) + 0.035));
      const xt0 = this.project(x - rodLen, y, clampRodZ(z - fx * rodLen), {});
      const xt1 = this.project(x + rodLen, y, clampRodZ(z + fx * rodLen), {});
      ctx.beginPath();
      ctx.moveTo(xt0.x, xt0.y);
      ctx.lineTo(xt1.x, xt1.y);
      ctx.strokeStyle = '#ffd5c4';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      const yt0 = this.project(x, y - rodLen, clampRodZ(z - fy * rodLen), {});
      const yt1 = this.project(x, y + rodLen, clampRodZ(z + fy * rodLen), {});
      ctx.beginPath();
      ctx.moveTo(yt0.x, yt0.y);
      ctx.lineTo(yt1.x, yt1.y);
      ctx.strokeStyle = '#c2fcff';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.restore();
    }

    drawCriticalPoints3D(ctx, timeSec) {
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4);
      for (const cp of this.criticalPoints) {
        const wz = this.worldZ(cp.z) + 0.06;
        const p = this.project(cp.x, cp.y, wz, {});
        const pf = this.project(cp.x, cp.y, this.zFloor, {});

        let col = '#ff7757';
        if (cp.type === 'min') col = '#48d6dc';
        else if (cp.type === 'saddle') col = '#f5b963';

        // Tiny floor ring
        ctx.beginPath();
        ctx.arc(pf.x, pf.y, 4, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Outer pulse halo
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7 + pulse * 5, 0, Math.PI * 2);
        ctx.fillStyle = cp.type === 'max'
          ? `rgba(255,119,87,${0.22 - pulse * 0.12})`
          : cp.type === 'min'
          ? `rgba(72,214,220,${0.22 - pulse * 0.12})`
          : `rgba(245,185,99,${0.22 - pulse * 0.12})`;
        ctx.fill();

        // Geometric symbol: triangle up (MAX), triangle down (MIN), diamond (SADDLE)
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.beginPath();
        if (cp.type === 'max') {
          ctx.moveTo(0, -6.5);
          ctx.lineTo(6, 5);
          ctx.lineTo(-6, 5);
        } else if (cp.type === 'min') {
          ctx.moveTo(0, 6.5);
          ctx.lineTo(6, -5);
          ctx.lineTo(-6, -5);
        } else {
          ctx.moveTo(0, -6.5);
          ctx.lineTo(6.5, 0);
          ctx.lineTo(0, 6.5);
          ctx.lineTo(-6.5, 0);
        }
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = '#070b12';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        // Crisp mini tag
        ctx.font = '700 9.5px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = col;
        ctx.fillText(cp.label, p.x, p.y - 12);
      }
    }

    drawFloorTrails(ctx, particles, zF) {
      if (!particles.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      for (const pt of particles) {
        if (pt.trail.length < 2) continue;
        ctx.beginPath();
        for (let i = 0; i < pt.trail.length; i++) {
          const p = this.project(pt.trail[i].x, pt.trail[i].y, zF + 0.01, {});
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = pt.color;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ctx.restore();
    }

    drawParticles3D(ctx, particles, timeSec) {
      if (!particles.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const pt of particles) {
        if (pt.trail.length >= 2) {
          ctx.beginPath();
          for (let i = 0; i < pt.trail.length; i++) {
            const tr = pt.trail[i];
            const p = this.project(tr.x, tr.y, this.worldZ(tr.z) + 0.055, {});
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.strokeStyle = pt.color;
          ctx.lineWidth = 2.8;
          ctx.shadowColor = pt.color;
          ctx.shadowBlur = 10;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }

        // Current ball sphere
        const head = this.project(pt.x, pt.y, this.worldZ(pt.z) + 0.09, {});
        const glowR = 9 + Math.sin(timeSec * 6 + pt.id) * 1.5;
        const grad = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, glowR);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.4, pt.color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(head.x, head.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(head.x, head.y, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawFloorProbeAndGrad(ctx, info, zF, showGrad) {
      const p = this.project(info.x, info.y, zF, {});

      if (showGrad && info.gradMag > 0.04) {
        const len = Math.min(1.15, Math.max(0.32, info.gradMag * 0.62));
        const ux = info.fx / info.gradMag;
        const uy = info.fy / info.gradMag;
        const tip = this.project(info.x + ux * len, info.y + uy * len, zF, {});
        this.drawArrow(ctx, p.x, p.y, tip.x, tip.y, '#ff986c', 2.6, '∇f');
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = '#ff986c';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    drawProbeAndGrad3D(ctx, info, zF, showGrad, timeSec) {
      const wz = this.worldZ(info.z) + 0.04;
      const pTop = this.project(info.x, info.y, wz, {});
      const pBot = this.project(info.x, info.y, zF, {});

      // Dashed vertical projection line connecting surface point to contour map
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 224, 185, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBot.x, pBot.y);
      ctx.stroke();
      ctx.restore();

      // 3D Gradient vector arrow pointing along steepest ascent ON the surface
      if (showGrad && info.gradMag > 0.04) {
        const len = Math.min(1.15, Math.max(0.35, info.gradMag * 0.62));
        const ux = info.fx / info.gradMag;
        const uy = info.fy / info.gradMag;
        const tx = info.x + ux * len;
        const ty = info.y + uy * len;
        const tz = info.z + (info.fx * ux + info.fy * uy) * len;
        const pTip = this.project(tx, ty, this.worldZ(tz) + 0.07, {});
        this.drawArrow(ctx, pTop.x, pTop.y, pTip.x, pTip.y, '#ffb36b', 3.4, '∇f');
      }

      // Glowing active probe sphere
      const halo = 13 + Math.sin(timeSec * 4) * 2;
      const rad = ctx.createRadialGradient(pTop.x, pTop.y, 1, pTop.x, pTop.y, halo);
      rad.addColorStop(0, 'rgba(255,255,255,0.95)');
      rad.addColorStop(0.35, 'rgba(255,155,105,0.8)');
      rad.addColorStop(1, 'rgba(255,119,87,0)');
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(pTop.x, pTop.y, halo, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pTop.x, pTop.y, 4.8, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = '#ff7757';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    drawArrow(ctx, x0, y0, x1, y1, color, width, label) {
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const head = 9 + width * 0.7;

      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - head * Math.cos(ang - 0.42), y1 - head * Math.sin(ang - 0.42));
      ctx.lineTo(x1 - head * Math.cos(ang + 0.42), y1 - head * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();

      if (label) {
        ctx.shadowBlur = 6;
        ctx.font = '800 12.5px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(label, x1 + Math.cos(ang) * 14, y1 + Math.sin(ang) * 14);
      }
      ctx.restore();
    }

    // ---- Synchronized 2D Interactive Contour Mini-Map ----
    renderContourMap(state) {
      const ctx = this.contourCtx;
      const w = this.cw;
      const h = this.ch;
      const R = this.range;

      const toPx = (x, y) => [
        ((x + R) / (2 * R)) * w,
        ((R - y) / (2 * R)) * h,
      ];

      ctx.clearRect(0, 0, w, h);
      // Draw cached heatmap
      ctx.drawImage(this.heatmapCanvas, 0, 0, w, h);

      // Subtle dark overlay for high contrast contours
      ctx.fillStyle = 'rgba(7, 12, 20, 0.22)';
      ctx.fillRect(0, 0, w, h);

      // Axis crosshairs at x=0, y=0
      const [zx, zy] = toPx(0, 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(zx, 0);
      ctx.lineTo(zx, h);
      ctx.moveTo(0, zy);
      ctx.lineTo(w, zy);
      ctx.stroke();

      // Contour lines
      for (const lv of this.contours) {
        ctx.beginPath();
        for (const s of lv.segments) {
          const [ax, ay] = toPx(s[0], s[1]);
          const [bx, by] = toPx(s[2], s[3]);
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }

      // Critical points
      if (state.layers.critical) {
        for (const cp of this.criticalPoints) {
          const [cx, cy] = toPx(cp.x, cp.y);
          ctx.fillStyle = cp.type === 'max' ? '#ff7757' : cp.type === 'min' ? '#48d6dc' : '#f5b963';
          ctx.strokeStyle = '#080c14';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Simulation trails
      for (const pt of state.particles) {
        if (pt.trail.length >= 2) {
          ctx.beginPath();
          for (let i = 0; i < pt.trail.length; i++) {
            const [tx, ty] = toPx(pt.trail[i].x, pt.trail[i].y);
            if (i === 0) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          }
          ctx.strokeStyle = pt.color;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        const [hx, hy] = toPx(pt.x, pt.y);
        ctx.beginPath();
        ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
      }

      // Probe crosshair & perpendicular gradient arrow
      if (state.probeInfo) {
        const info = state.probeInfo;
        const [px, py] = toPx(info.x, info.y);

        // Soft crosshair
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(px, 0); ctx.lineTo(px, h);
        ctx.moveTo(0, py); ctx.lineTo(w, py);
        ctx.stroke();
        ctx.setLineDash([]);

        if (state.layers.gradient && info.gradMag > 0.04) {
          const len = Math.min(0.95, Math.max(0.28, info.gradMag * 0.52));
          const ux = info.fx / info.gradMag;
          const uy = info.fy / info.gradMag;
          const [tx, ty] = toPx(info.x + ux * len, info.y + uy * len);
          this.drawArrow(ctx, px, py, tx, ty, '#ffb36b', 2.4, '');
        }

        ctx.beginPath();
        ctx.arc(px, py, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.strokeStyle = '#ff7757';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Crisp axis edge labels
      ctx.font = '700 10px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = '#ffb29f';
      ctx.textAlign = 'right';
      ctx.fillText('+X', w - 6, h - 6);
      ctx.fillStyle = '#9df0f4';
      ctx.textAlign = 'left';
      ctx.fillText('+Y', 6, 12);
    }

    contourPxToCoord(px, py) {
      const x = -this.range + (px / this.cw) * (2 * this.range);
      const y = this.range - (py / this.ch) * (2 * this.range);
      return {
        x: Math.max(-this.range, Math.min(this.range, x)),
        y: Math.max(-this.range, Math.min(this.range, y)),
      };
    }
  }

  global.SceneRenderer = SceneRenderer;
})(typeof window !== 'undefined' ? window : globalThis);
