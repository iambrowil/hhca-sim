import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AvatarEyeStyle } from '../../types/campus';

export function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function createStudioRenderer(container: HTMLElement): {
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  applyEnvironment: (scene: THREE.Scene) => void;
} {
  const isSoftwareGl = detectSoftwareWebGL();
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

  const applyEnvironment = (scene: THREE.Scene) => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();
  };

  return { renderer, isSoftwareGl, maxAnisotropy, applyEnvironment };
}

/** Smoothly beveled rectangular prism centered in X/Z with bottom at y=0 (or centered if centerY=true) */
export function createBeveledBoxGeometry(
  w: number,
  h: number,
  d: number,
  radius = 0.06,
  centerY = false,
): THREE.BufferGeometry {
  const r = Math.min(radius, Math.min(w, h, d) * 0.25);
  const iw = Math.max(0.02, w - r * 2);
  const id = Math.max(0.02, d - r * 2);
  const hw = iw / 2;
  const hd = id / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd - r);
  shape.lineTo(hw, -hd - r);
  shape.quadraticCurveTo(hw + r, -hd - r, hw + r, -hd);
  shape.lineTo(hw + r, hd);
  shape.quadraticCurveTo(hw + r, hd + r, hw, hd + r);
  shape.lineTo(-hw, hd + r);
  shape.quadraticCurveTo(-hw - r, hd + r, -hw - r, hd);
  shape.lineTo(-hw - r, -hd);
  shape.quadraticCurveTo(-hw - r, -hd - r, -hw, -hd - r);

  const extrudeH = Math.max(0.01, h - r * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeH,
    bevelEnabled: r > 0.005,
    bevelThickness: r,
    bevelSize: r * 0.65,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (bb) {
    const shiftY = centerY ? -(bb.min.y + bb.max.y) / 2 : -bb.min.y;
    geo.translate(0, shiftY, 0);
  }
  return geo;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  anisotropy = 4,
  repeat?: [number, number],
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

export class StudioAssetCache {
  private textures = new Map<string, THREE.Texture>();
  private materials = new Map<string, THREE.Material>();
  private geometries = new Map<string, THREE.BufferGeometry>();
  private anisotropy: number;

  constructor(anisotropy = 4) {
    this.anisotropy = anisotropy;
  }

  getTexture(key: string, builder: () => THREE.Texture): THREE.Texture {
    let t = this.textures.get(key);
    if (!t) {
      t = builder();
      this.textures.set(key, t);
    }
    return t;
  }

  getMaterial<T extends THREE.Material>(key: string, builder: () => T): T {
    let m = this.materials.get(key) as T | undefined;
    if (!m) {
      m = builder();
      this.materials.set(key, m);
    }
    return m;
  }

  getGeometry<T extends THREE.BufferGeometry>(key: string, builder: () => T): T {
    let g = this.geometries.get(key) as T | undefined;
    if (!g) {
      g = builder();
      this.geometries.set(key, g);
    }
    return g;
  }

  getWoodFloorTexture(tint = '#D8B384', repeatX = 4, repeatY = 3): THREE.Texture {
    return this.getTexture(`wood_${tint}_${repeatX}_${repeatY}`, () =>
      makeCanvasTexture(
        256,
        256,
        (ctx, w, h) => {
          ctx.fillStyle = tint;
          ctx.fillRect(0, 0, w, h);
          const rows = 8;
          const rowH = h / rows;
          for (let r = 0; r < rows; r++) {
            const shade = r % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(120,53,15,0.08)';
            ctx.fillStyle = shade;
            ctx.fillRect(0, r * rowH, w, rowH);
            ctx.fillStyle = 'rgba(92, 52, 20, 0.22)';
            ctx.fillRect(0, r * rowH, w, 1.5);
            const jointX = ((r * 83) % (w - 40)) + 20;
            ctx.fillRect(jointX, r * rowH, 1.5, rowH);
          }
        },
        this.anisotropy,
        [repeatX, repeatY],
      ),
    );
  }

  getTileFloorTexture(baseColor = '#F3ECE2', altColor = '#E7DDD0', repeatX = 8, repeatY = 5): THREE.Texture {
    return this.getTexture(`tile_${baseColor}_${altColor}_${repeatX}_${repeatY}`, () =>
      makeCanvasTexture(
        256,
        256,
        (ctx, w, h) => {
          ctx.fillStyle = baseColor;
          ctx.fillRect(0, 0, w, h);
          const cell = 64;
          for (let y = 0; y < h; y += cell) {
            for (let x = 0; x < w; x += cell) {
              if (((x / cell) + (y / cell)) % 2 === 0) {
                ctx.fillStyle = altColor;
                ctx.fillRect(x, y, cell, cell);
              }
            }
          }
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
          ctx.lineWidth = 2;
          for (let p = 0; p <= w; p += cell) {
            ctx.beginPath();
            ctx.moveTo(p, 0);
            ctx.lineTo(p, h);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, p);
            ctx.lineTo(w, p);
            ctx.stroke();
          }
        },
        this.anisotropy,
        [repeatX, repeatY],
      ),
    );
  }

  getGrassPlankTexture(snowy = false): THREE.Texture {
    return this.getTexture(`grass_${snowy ? 'snow' : 'sun'}`, () =>
      makeCanvasTexture(
        256,
        256,
        (ctx, w, h) => {
          ctx.fillStyle = snowy ? '#CBE6F5' : '#96D49B';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 90; i++) {
            const x = (i * 47) % w;
            const y = (i * 89) % h;
            ctx.fillStyle = snowy ? 'rgba(255,255,255,0.45)' : 'rgba(22,163,74,0.16)';
            ctx.fillRect(x, y, 6, 3);
          }
        },
        this.anisotropy,
        [6, 4],
      ),
    );
  }

  getHazardStripeTexture(): THREE.Texture {
    return this.getTexture('hazard_stripes', () =>
      makeCanvasTexture(
        128,
        128,
        (ctx, w, h) => {
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#1E293B';
          for (let i = -w; i < w * 2; i += 32) {
            ctx.beginPath();
            ctx.moveTo(i, 0);
            ctx.lineTo(i + 16, 0);
            ctx.lineTo(i - h + 16, h);
            ctx.lineTo(i - h, h);
            ctx.closePath();
            ctx.fill();
          }
        },
        this.anisotropy,
        [3, 1],
      ),
    );
  }

  getWindowSkylineTexture(phase: 'morning' | 'afternoon' | 'evening' | 'night'): THREE.Texture {
    return this.getTexture(`window_sky_${phase}`, () =>
      makeCanvasTexture(
        256,
        256,
        (ctx, w, h) => {
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          if (phase === 'night') {
            grad.addColorStop(0, '#0F172A');
            grad.addColorStop(1, '#312E81');
          } else if (phase === 'evening') {
            grad.addColorStop(0, '#FDBA74');
            grad.addColorStop(1, '#7C3AED');
          } else {
            grad.addColorStop(0, '#7DD3FC');
            grad.addColorStop(1, '#E0F2FE');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);

          // Soft distant city skyline silhouettes like Image 1
          const buildings = [
            { x: 10, w: 38, h: 120, c: phase === 'night' ? '#1E293B' : '#94A3B8' },
            { x: 52, w: 46, h: 155, c: phase === 'night' ? '#334155' : '#64748B' },
            { x: 102, w: 36, h: 105, c: phase === 'night' ? '#1E293B' : '#94A3B8' },
            { x: 144, w: 54, h: 170, c: phase === 'night' ? '#0F172A' : '#475569' },
            { x: 204, w: 44, h: 130, c: phase === 'night' ? '#334155' : '#64748B' },
          ];
          for (const b of buildings) {
            ctx.fillStyle = b.c;
            ctx.fillRect(b.x, h - b.h, b.w, b.h);
            ctx.fillStyle = phase === 'night' ? '#FDE047' : 'rgba(255,255,255,0.65)';
            for (let wy = h - b.h + 12; wy < h - 18; wy += 18) {
              for (let wx = b.x + 6; wx < b.x + b.w - 10; wx += 12) {
                ctx.fillRect(wx, wy, 6, 8);
              }
            }
          }
        },
        this.anisotropy,
      ),
    );
  }

  getWhiteboardTexture(roomTitle: string): THREE.Texture {
    return this.getTexture(`wb_${roomTitle.slice(0, 20)}`, () =>
      makeCanvasTexture(
        512,
        256,
        (ctx, w, h) => {
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#0F2547';
          ctx.font = 'bold 28px "Public Sans", sans-serif';
          ctx.fillText(roomTitle.slice(0, 28), 28, 56);
          ctx.fillStyle = '#2563EB';
          ctx.fillRect(28, 76, 260, 7);
          ctx.fillStyle = '#10B981';
          ctx.fillRect(28, 102, 340, 7);
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(28, 128, 210, 7);
          // Sticky notes
          ctx.fillStyle = '#FEF08A';
          ctx.fillRect(380, 96, 92, 82);
          ctx.fillStyle = '#BAE6FD';
          ctx.fillRect(270, 152, 92, 68);
        },
        this.anisotropy,
      ),
    );
  }

  getCourtFloorTexture(): THREE.Texture {
    return this.getTexture('court_floor', () =>
      makeCanvasTexture(
        512,
        320,
        (ctx, w, h) => {
          ctx.fillStyle = '#D97706';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#B45309';
          for (let y = 0; y < h; y += 20) {
            ctx.fillRect(0, y, w, 1.5);
          }
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 6;
          ctx.strokeRect(24, 24, w - 48, h - 48);
          ctx.beginPath();
          ctx.moveTo(w / 2, 24);
          ctx.lineTo(w / 2, h - 24);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(w / 2, h / 2, 48, 0, Math.PI * 2);
          ctx.stroke();
        },
        this.anisotropy,
      ),
    );
  }

  getChibiFaceTexture(skinTone: string, eyeStyle: AvatarEyeStyle, blinking: boolean): THREE.Texture {
    return this.getTexture(`face_${skinTone}_${eyeStyle}_${blinking ? 'b' : 'o'}`, () =>
      makeCanvasTexture(
        256,
        256,
        (ctx, w, h) => {
          ctx.fillStyle = skinTone || '#F1C27D';
          ctx.fillRect(0, 0, w, h);

          // Soft blush
          ctx.fillStyle = 'rgba(244, 114, 182, 0.34)';
          ctx.beginPath();
          ctx.ellipse(66, 156, 20, 11, 0, 0, Math.PI * 2);
          ctx.ellipse(190, 156, 20, 11, 0, 0, Math.PI * 2);
          ctx.fill();

          if (blinking) {
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(64, 128);
            ctx.lineTo(98, 128);
            ctx.moveTo(158, 128);
            ctx.lineTo(192, 128);
            ctx.stroke();
          } else if (eyeStyle === 'cheerful') {
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 9;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(82, 134, 18, Math.PI * 1.12, Math.PI * 1.88);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(174, 134, 18, Math.PI * 1.12, Math.PI * 1.88);
            ctx.stroke();
          } else if (eyeStyle === 'cool') {
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(62, 118, 38, 18);
            ctx.fillRect(156, 118, 38, 18);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(68, 121, 10, 6);
            ctx.fillRect(162, 121, 10, 6);
          } else {
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.ellipse(82, 126, 15, 20, 0, 0, Math.PI * 2);
            ctx.ellipse(174, 126, 15, 20, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(76, 118, 6.5, 0, Math.PI * 2);
            ctx.arc(168, 118, 6.5, 0, Math.PI * 2);
            ctx.fill();
            if (eyeStyle === 'starry') {
              ctx.fillStyle = '#FDE047';
              ctx.beginPath();
              ctx.arc(87, 134, 4.5, 0, Math.PI * 2);
              ctx.arc(179, 134, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Cozy smile
          ctx.strokeStyle = '#7C2D12';
          ctx.lineWidth = 6.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(128, 162, 17, 0.16 * Math.PI, 0.84 * Math.PI);
          ctx.stroke();
        },
        this.anisotropy,
      ),
    );
  }

  getContactShadowTexture(): THREE.Texture {
    return this.getTexture('contact_shadow', () =>
      makeCanvasTexture(
        128,
        128,
        (ctx, w, h) => {
          const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
          g.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
          g.addColorStop(0.55, 'rgba(15, 23, 42, 0.20)');
          g.addColorStop(1, 'rgba(15, 23, 42, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        },
        1,
      ),
    );
  }

  stdMaterial(color: string | number, roughness = 0.65, metalness = 0.05, map?: THREE.Texture): THREE.MeshStandardMaterial {
    const key = `std_${color}_${roughness}_${metalness}_${map ? map.uuid : 'nomap'}`;
    return this.getMaterial(
      key,
      () =>
        new THREE.MeshStandardMaterial({
          color,
          roughness,
          metalness,
          map,
        }),
    );
  }

  dispose() {
    this.textures.forEach((t) => t.dispose());
    this.materials.forEach((m) => m.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.textures.clear();
    this.materials.clear();
    this.geometries.clear();
  }
}
