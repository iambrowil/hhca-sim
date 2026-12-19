import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Coins, Footprints, Hand, RotateCw, Shirt, Sparkles, UserCheck } from 'lucide-react';
import * as THREE from 'three';
import { SHOP_CATALOG } from '../data/campusCatalog';
import { playCampusSfx, unlockCampusAudio } from '../lib/soundEngine';
import { createChibiRig, type ChibiRig } from '../lib/three/chibi3d';
import { createBeveledBoxGeometry, createStudioRenderer, StudioAssetCache } from '../lib/three/studioAssets';
import type {
  AvatarConfig,
  AvatarEyeStyle,
  AvatarHairStyle,
  AvatarOutfitStyle,
  UserAccount,
} from '../types/campus';

interface CharacterStudioModalProps {
  token: string;
  user: UserAccount;
  onUserUpdated: (nextUser: UserAccount) => void;
  onToast?: (msg: string) => void;
}

const SKIN_TONES = [
  { id: '#FFDBAC', label: 'Fair', tw: 'bg-[#FFDBAC]' },
  { id: '#F1C27D', label: 'Warm', tw: 'bg-[#F1C27D]' },
  { id: '#E0AC69', label: 'Golden', tw: 'bg-[#E0AC69]' },
  { id: '#C68642', label: 'Tan', tw: 'bg-[#C68642]' },
  { id: '#8D5524', label: 'Deep', tw: 'bg-[#8D5524]' },
  { id: '#5C3820', label: 'Espresso', tw: 'bg-[#5C3820]' },
];

const HAIR_STYLES: Array<{ id: AvatarHairStyle; label: string }> = [
  { id: 'short', label: 'Classic Crop' },
  { id: 'bob', label: 'Campus Bob' },
  { id: 'spiky', label: 'Spiky Dash' },
  { id: 'ponytail', label: 'Ponytail' },
  { id: 'curly', label: 'Fluffy Curls' },
  { id: 'wavy', label: 'Long Waves' },
  { id: 'twin_buns', label: 'Twin Buns' },
];

const HAIR_COLORS = [
  { hex: '#1E293B', tw: 'bg-[#1E293B]' },
  { hex: '#3B2314', tw: 'bg-[#3B2314]' },
  { hex: '#78350F', tw: 'bg-[#78350F]' },
  { hex: '#B45309', tw: 'bg-[#B45309]' },
  { hex: '#F59E0B', tw: 'bg-[#F59E0B]' },
  { hex: '#DC2626', tw: 'bg-[#DC2626]' },
  { hex: '#EC4899', tw: 'bg-[#EC4899]' },
  { hex: '#6366F1', tw: 'bg-[#6366F1]' },
  { hex: '#E2E8F0', tw: 'bg-[#E2E8F0]' },
];

const EYE_STYLES: Array<{ id: AvatarEyeStyle; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'cheerful', label: 'Cheerful' },
  { id: 'cool', label: 'Cool' },
  { id: 'starry', label: 'Starry' },
];

const OUTFIT_STYLES: Array<{ id: AvatarOutfitStyle; label: string; desc: string }> = [
  { id: 'uniform', label: 'HHCA Blazer', desc: 'Crisp collar & house tie' },
  { id: 'varsity', label: 'Varsity Jacket', desc: 'Sporty white-sleeve jacket' },
  { id: 'labcoat', label: 'STEM Lab Coat', desc: 'White lab coat & badge' },
  { id: 'hoodie', label: 'Campus Hoodie', desc: 'Cozy pocket hoodie' },
];

const OUTFIT_COLORS = [
  { hex: '#0F2547', tw: 'bg-[#0F2547]' },
  { hex: '#2563EB', tw: 'bg-[#2563EB]' },
  { hex: '#047857', tw: 'bg-[#047857]' },
  { hex: '#DC2626', tw: 'bg-[#DC2626]' },
  { hex: '#7C3AED', tw: 'bg-[#7C3AED]' },
  { hex: '#D97706', tw: 'bg-[#D97706]' },
  { hex: '#1E293B', tw: 'bg-[#1E293B]' },
  { hex: '#EC4899', tw: 'bg-[#EC4899]' },
];

export const CharacterStudioModal: React.FC<CharacterStudioModalProps> = ({
  token,
  user,
  onUserUpdated,
  onToast,
}) => {
  const [draft, setDraft] = useState<AvatarConfig>(() => ({
    ...user.avatar,
    eyeStyle: user.avatar.eyeStyle || 'classic',
    outfitStyle: user.avatar.outfitStyle || 'uniform',
  }));
  const [activeTab, setActiveTab] = useState<'face' | 'hair' | 'outfit' | 'gear'>('face');
  const [poseMode, setPoseMode] = useState<'idle' | 'walk' | 'wave'>('idle');
  const [autoSpin, setAutoSpin] = useState(true);
  const [saving, setSaving] = useState(false);
  const [buyingId, setBuyingId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const draftRef = useRef(draft);
  const poseRef = useRef(poseMode);
  const spinRef = useRef(autoSpin);
  const houseRef = useRef(user.house);
  draftRef.current = draft;
  poseRef.current = poseMode;
  spinRef.current = autoSpin;
  houseRef.current = user.house;

  const gearItems = useMemo(
    () => SHOP_CATALOG.filter((i) => i.category === 'hat' || i.category === 'accessory' || i.category === 'pet'),
    [],
  );

  // Sync draft if user avatar changes externally
  useEffect(() => {
    setDraft({
      ...user.avatar,
      eyeStyle: user.avatar.eyeStyle || 'classic',
      outfitStyle: user.avatar.outfitStyle || 'uniform',
    });
  }, [user.avatar]);

  // Interactive 3D Chibi Turntable Viewport
  useEffect(() => {
    const mount = stageRef.current;
    if (!mount) return;

    const { renderer, isSoftwareGl, maxAnisotropy, applyEnvironment } = createStudioRenderer(mount);
    const assets = new StudioAssetCache(maxAnisotropy);
    const scene = new THREE.Scene();
    applyEnvironment(scene);

    const camera = new THREE.PerspectiveCamera(30, Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight), 0.1, 40);
    camera.position.set(0, 1.45, 3.85);
    camera.lookAt(0, 0.82, 0);

    const hemi = new THREE.HemisphereLight('#E0F2FE', '#1E1B4B', 0.78);
    const key = new THREE.DirectionalLight('#FFF5E1', 1.65);
    key.position.set(3, 5, 4);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    const rim = new THREE.DirectionalLight('#818CF8', 0.65);
    rim.position.set(-3, 3, -3);
    scene.add(hemi, key, rim);

    // Stylized Diorama Pedestal Plinth
    const plinth = new THREE.Mesh(
      createBeveledBoxGeometry(1.75, 0.28, 1.75, 0.08),
      assets.stdMaterial('#1E293B', 0.72, 0.12),
    );
    plinth.position.set(0, -0.28, 0);
    plinth.receiveShadow = true;
    const plinthTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.72, 0.04, 28),
      assets.stdMaterial('#FBBF24', 0.45, 0.2),
    );
    plinthTop.position.set(0, 0.02, 0);
    plinthTop.receiveShadow = true;
    scene.add(plinth, plinthTop);

    const rig: ChibiRig = createChibiRig(assets, draftRef.current, houseRef.current, false);
    rig.root.position.set(0, 0.04, 0);
    scene.add(rig.root);

    let lastSig = JSON.stringify({ av: draftRef.current, house: houseRef.current });
    let turntableAngle = 0.25;
    let dragging = false;
    let lastX = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      turntableAngle += dx * 0.015;
    };
    const onUp = () => {
      dragging = false;
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    const updateSize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    let rafId = 0;
    let lastTime = performance.now();
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext();
      const sync = gl instanceof WebGL2RenderingContext ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (sync && gl instanceof WebGL2RenderingContext) {
        gl.flush();
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const st = gl.clientWaitSync(sync, 0, 0);
          if (st === gl.TIMEOUT_EXPIRED) setTimeout(poll, 16);
          else {
            gl.deleteSync(sync);
            cb();
          }
        };
        setTimeout(poll, 80);
      } else {
        setTimeout(cb, 80);
      }
    };

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const curSig = JSON.stringify({ av: draftRef.current, house: houseRef.current });
      if (curSig !== lastSig) {
        lastSig = curSig;
        rig.updateAvatar(draftRef.current, houseRef.current, false);
      }

      if (spinRef.current && !dragging) {
        turntableAngle += dt * 0.55;
      }

      rig.animate(dt, now / 1000, {
        isMoving: poseRef.current === 'walk',
        isSitting: false,
        isWaving: poseRef.current === 'wave',
        lowGravity: false,
        facingRad: turntableAngle,
        scaleMultiplier: 1.15,
      });

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(() => { rafId = requestAnimationFrame(tick); });
      else rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      rig.dispose();
      assets.dispose();
      renderer.dispose();
      if (dom.parentNode === mount) mount.removeChild(dom);
    };
  }, []);

  const saveAvatar = async () => {
    unlockCampusAudio();
    setSaving(true);
    try {
      const res = await fetch('/api/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ avatar: draft }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        playCampusSfx('success');
        onUserUpdated(data.user);
        onToast?.('3D Character look saved!');
      } else {
        onToast?.(data.error || 'Could not save character.');
      }
    } finally {
      setSaving(false);
    }
  };

  const buyAndEquip = async (itemId: string, category: 'hat' | 'accessory' | 'pet') => {
    unlockCampusAudio();
    setBuyingId(itemId);
    try {
      const res = await fetch('/api/shop/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ itemId }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        playCampusSfx('coin');
        onUserUpdated(data.user);
        setDraft((prev) => ({ ...prev, [category]: itemId }));
        onToast?.('Unlocked & equipped! Remember to save your look.');
      } else {
        onToast?.(data.error || 'Not enough Campus Coins.');
      }
    } finally {
      setBuyingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: Interactive 3D Chibi Turntable Preview */}
      <div className="lg:col-span-5 flex flex-col gap-3">
        <div className="relative h-[320px] sm:h-[360px] rounded-2xl border border-slate-700/70 overflow-hidden bg-[radial-gradient(circle_at_50%_30%,#312E81_0%,#1E1B4B_55%,#0F172A_100%)] shadow-inner">
          <div ref={stageRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
          <div className="pointer-events-none absolute top-3 left-3 rounded-lg bg-slate-950/75 border border-white/10 px-2.5 py-1 text-[11px] font-bold text-amber-300">
            {user.displayName} · {user.house} House
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-slate-950/70 px-2 py-0.5 text-[10px] text-slate-300">
            Drag to rotate 3D character
          </div>
          <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-lg bg-slate-950/80 border border-white/15 p-1">
            <button
              type="button"
              onClick={() => {
                playCampusSfx('ui_click');
                setPoseMode((p) => (p === 'idle' ? 'walk' : 'idle'));
              }}
              className={`flex h-7 items-center gap-1 rounded px-2 text-[10px] font-bold ${
                poseMode === 'walk' ? 'bg-amber-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
              }`}
              title="Toggle Walk Animation"
            >
              <Footprints className="h-3.5 w-3.5" />
              <span>Walk</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playCampusSfx('ui_click');
                setPoseMode((p) => (p === 'wave' ? 'idle' : 'wave'));
              }}
              className={`flex h-7 items-center gap-1 rounded px-2 text-[10px] font-bold ${
                poseMode === 'wave' ? 'bg-amber-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
              }`}
              title="Wave Pose"
            >
              <Hand className="h-3.5 w-3.5" />
              <span>Wave</span>
            </button>
            <button
              type="button"
              onClick={() => setAutoSpin((s) => !s)}
              className={`flex h-7 w-7 items-center justify-center rounded ${
                autoSpin ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:bg-white/10'
              }`}
              title="Toggle Auto-Turntable"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            <Coins className="h-4 w-4" />
            <span>{user.coins} Campus Coins</span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveAvatar()}
            className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] hover:bg-[#163668] px-4 py-2 text-xs font-bold text-white shadow disabled:opacity-50"
          >
            <UserCheck className="h-3.5 w-3.5 text-amber-300" />
            <span>{saving ? 'Saving...' : 'Save 3D Look'}</span>
          </button>
        </div>
      </div>

      {/* Right: Studio Customization Controls */}
      <div className="lg:col-span-7 flex flex-col gap-3">
        <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
          {[
            { id: 'face', label: 'Face & Skin' },
            { id: 'hair', label: 'Hairstyle' },
            { id: 'outfit', label: 'Outfits' },
            { id: 'gear', label: 'Hats & Pets' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                playCampusSfx('ui_click');
                setActiveTab(t.id as typeof activeTab);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition-colors ${
                activeTab === t.id
                  ? 'bg-[#0F2547] text-white shadow'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          {activeTab === 'face' && (
            <>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Skin Tone</h4>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {SKIN_TONES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        playCampusSfx('ui_click');
                        setDraft((p) => ({ ...p, skinTone: st.id }));
                      }}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] font-semibold ${
                        draft.skinTone.toUpperCase() === st.id
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/15'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <span className={`h-7 w-7 rounded-full border border-black/15 shadow-inner ${st.tw}`} />
                      <span>{st.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Eye Expression</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {EYE_STYLES.map((eye) => (
                    <button
                      key={eye.id}
                      type="button"
                      onClick={() => {
                        playCampusSfx('ui_click');
                        setDraft((p) => ({ ...p, eyeStyle: eye.id }));
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold ${
                        (draft.eyeStyle || 'classic') === eye.id
                          ? 'border-amber-500 bg-amber-500 text-slate-950'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{eye.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'hair' && (
            <>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">3D Hairstyle</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {HAIR_STYLES.map((hs) => (
                    <button
                      key={hs.id}
                      type="button"
                      onClick={() => {
                        playCampusSfx('ui_click');
                        setDraft((p) => ({ ...p, hairStyle: hs.id }));
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-bold text-left ${
                        draft.hairStyle === hs.id
                          ? 'border-amber-500 bg-amber-500 text-slate-950'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {hs.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Hair Color</h4>
                <div className="flex flex-wrap gap-2">
                  {HAIR_COLORS.map((col) => (
                    <button
                      key={col.hex}
                      type="button"
                      onClick={() => {
                        playCampusSfx('ui_click');
                        setDraft((p) => ({ ...p, hairColor: col.hex }));
                      }}
                      className={`h-9 w-9 rounded-xl border-2 transition-transform ${col.tw} ${
                        draft.hairColor.toUpperCase() === col.hex
                          ? 'border-amber-500 scale-110 shadow'
                          : 'border-white dark:border-slate-700'
                      }`}
                      aria-label={`Hair color ${col.hex}`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'outfit' && (
            <>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Outfit Silhouette</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {OUTFIT_STYLES.map((of) => (
                    <button
                      key={of.id}
                      type="button"
                      onClick={() => {
                        playCampusSfx('ui_click');
                        setDraft((p) => ({ ...p, outfitStyle: of.id }));
                      }}
                      className={`rounded-xl border p-3 text-left ${
                        (draft.outfitStyle || 'uniform') === of.id
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/15'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Shirt className="h-3.5 w-3.5 text-amber-500" />
                        <span>{of.label}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{of.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Outfit Color</h4>
                <div className="flex flex-wrap gap-2">
                  {OUTFIT_COLORS.map((col) => (
                    <button
                      key={col.hex}
                      type="button"
                      onClick={() => {
                        playCampusSfx('ui_click');
                        setDraft((p) => ({ ...p, uniformColor: col.hex }));
                      }}
                      className={`h-9 w-9 rounded-xl border-2 transition-transform ${col.tw} ${
                        draft.uniformColor.toUpperCase() === col.hex
                          ? 'border-amber-500 scale-110 shadow'
                          : 'border-white dark:border-slate-700'
                      }`}
                      aria-label={`Outfit color ${col.hex}`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'gear' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, hat: null }))}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                    !draft.hat ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  No Hat
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, accessory: null }))}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                    !draft.accessory ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  No Accessory
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, pet: null }))}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                    !draft.pet ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  No Pet
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[260px] overflow-y-auto pr-1">
                {gearItems.map((item) => {
                  const cat = item.category as 'hat' | 'accessory' | 'pet';
                  const owned = (user.inventory?.[item.id] || 0) > 0 || user.role === 'admin';
                  const equipped = draft[cat] === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                        equipped
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/10'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{item.name}</p>
                        <p className="text-[10px] text-slate-500 truncate">{item.description}</p>
                      </div>
                      {owned ? (
                        <button
                          type="button"
                          onClick={() => {
                            playCampusSfx('ui_click');
                            setDraft((p) => ({ ...p, [cat]: equipped ? null : item.id }));
                          }}
                          className={`shrink-0 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                            equipped
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {equipped && <Check className="h-3 w-3" />}
                          <span>{equipped ? 'Equipped' : 'Equip'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={buyingId === item.id || user.coins < item.priceCoins}
                          onClick={() => void buyAndEquip(item.id, cat)}
                          className="shrink-0 flex items-center gap-1 rounded-lg bg-[#0F2547] px-2.5 py-1.5 text-[11px] font-bold text-amber-300 disabled:opacity-45"
                        >
                          <Coins className="h-3 w-3" />
                          <span>{buyingId === item.id ? '...' : item.priceCoins}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
