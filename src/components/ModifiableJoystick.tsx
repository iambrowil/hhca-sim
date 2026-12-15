import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Move, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { JoystickVector } from './PixelCampusCanvas';

export type JoystickMode = '360' | '8-way' | '4-way';
export type JoystickAnchor = 'bottom-left' | 'bottom-right' | 'custom';
export type JoystickTheme = 'navy' | 'amber' | 'charcoal' | 'emerald';

export interface JoystickPrefs {
  visible: boolean;
  anchor: JoystickAnchor;
  customX: number; // percentage 8..92
  customY: number; // percentage 12..88
  size: number; // px 84..172
  opacity: number; // 0.35..1
  deadzone: number; // 0.05..0.35
  speedMultiplier: number; // 0.6..1.6
  mode: JoystickMode;
  theme: JoystickTheme;
}

const DEFAULT_PREFS: JoystickPrefs = {
  visible: true,
  anchor: 'bottom-left',
  customX: 16,
  customY: 78,
  size: 116,
  opacity: 0.8,
  deadzone: 0.12,
  speedMultiplier: 1.0,
  mode: '360',
  theme: 'navy',
};

const STORAGE_KEY = 'hhca_joystick_prefs_v1';

const THEME_STYLES: Record<
  JoystickTheme,
  { ring: string; knob: string; glow: string; label: string }
> = {
  navy: {
    ring: 'bg-slate-900/65 border-slate-200/40',
    knob: 'bg-[#0F2547] border-amber-400',
    glow: 'text-amber-300',
    label: 'HHCA Navy',
  },
  amber: {
    ring: 'bg-amber-950/60 border-amber-300/50',
    knob: 'bg-amber-500 border-white',
    glow: 'text-amber-200',
    label: 'Amber Gold',
  },
  charcoal: {
    ring: 'bg-slate-950/70 border-slate-400/45',
    knob: 'bg-slate-700 border-slate-200',
    glow: 'text-slate-200',
    label: 'Gather Dark',
  },
  emerald: {
    ring: 'bg-emerald-950/65 border-emerald-300/45',
    knob: 'bg-emerald-600 border-white',
    glow: 'text-emerald-200',
    label: 'Campus Green',
  },
};

interface ModifiableJoystickProps {
  onChange: (vec: JoystickVector | null) => void;
  showCustomizer: boolean;
  onToggleCustomizer: () => void;
}

export function loadJoystickPrefs(): JoystickPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const ModifiableJoystick: React.FC<ModifiableJoystickProps> = ({
  onChange,
  showCustomizer,
  onToggleCustomizer,
}) => {
  const [prefs, setPrefs] = useState<JoystickPrefs>(() => loadJoystickPrefs());
  const [repositioning, setRepositioning] = useState(false);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingStick, setIsDraggingStick] = useState(false);

  const padRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota errors
    }
  }, [prefs]);

  // Clear vector when hidden or unmounted
  useEffect(() => {
    if (!prefs.visible) {
      onChange(null);
      setKnobOffset({ x: 0, y: 0 });
    }
  }, [prefs.visible, onChange]);

  const computeVector = (dxPx: number, dyPx: number, maxRadius: number) => {
    const dist = Math.hypot(dxPx, dyPx);
    const clampedDist = Math.min(dist, maxRadius);
    const angle = Math.atan2(dyPx, dxPx);
    const nx = dist > 0 ? Math.cos(angle) * clampedDist : 0;
    const ny = dist > 0 ? Math.sin(angle) * clampedDist : 0;

    setKnobOffset({ x: nx, y: ny });

    const norm = clampedDist / maxRadius;
    const p = prefsRef.current;
    if (norm < p.deadzone) {
      onChange(null);
      return;
    }

    const scaled = (norm - p.deadzone) / (1 - p.deadzone);
    let vx = Math.cos(angle) * scaled;
    let vy = Math.sin(angle) * scaled;

    if (p.mode === '4-way') {
      if (Math.abs(vx) > Math.abs(vy)) {
        vx = Math.sign(vx) * scaled;
        vy = 0;
      } else {
        vx = 0;
        vy = Math.sign(vy) * scaled;
      }
    } else if (p.mode === '8-way') {
      const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
      vx = Math.cos(snappedAngle) * scaled;
      vy = Math.sin(snappedAngle) * scaled;
    }

    onChange({
      dx: vx,
      dy: vy,
      speedMultiplier: p.speedMultiplier,
    });
  };

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (repositioning) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDraggingStick(true);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingStick(true);
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = rect.width * 0.36;
    computeVector(e.clientX - cx, e.clientY - cy, maxRadius);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingStick) return;
    e.stopPropagation();

    if (repositioning) {
      const parent = containerRef.current?.parentElement;
      if (!parent) return;
      const pRect = parent.getBoundingClientRect();
      const pctX = Math.max(8, Math.min(92, ((e.clientX - pRect.left) / pRect.width) * 100));
      const pctY = Math.max(12, Math.min(88, ((e.clientY - pRect.top) / pRect.height) * 100));
      setPrefs((prev) => ({
        ...prev,
        anchor: 'custom',
        customX: Math.round(pctX * 10) / 10,
        customY: Math.round(pctY * 10) / 10,
      }));
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = rect.width * 0.36;
    computeVector(e.clientX - cx, e.clientY - cy, maxRadius);
  };

  const releaseStick = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingStick(false);
    setKnobOffset({ x: 0, y: 0 });
    onChange(null);
  };

  const theme = THEME_STYLES[prefs.theme];
  const knobSize = Math.round(prefs.size * 0.42);

  const positionStyle: React.CSSProperties =
    prefs.anchor === 'bottom-left'
      ? { left: '18px', bottom: '92px' }
      : prefs.anchor === 'bottom-right'
        ? { right: '76px', bottom: '92px' }
        : {
            left: `${prefs.customX}%`,
            top: `${prefs.customY}%`,
            transform: 'translate(-50%, -50%)',
          };

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-20 select-none">
      {/* Modifiable Virtual Joystick Base */}
      {prefs.visible && (
        <div
          className="pointer-events-auto absolute flex flex-col items-center gap-1.5"
          style={{ ...positionStyle, opacity: repositioning ? 1 : prefs.opacity }}
        >
          {repositioning && (
            <button
              type="button"
              onClick={() => setRepositioning(false)}
              className="rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 shadow"
            >
              Lock Position
            </button>
          )}

          <div className="relative flex items-center justify-center">
            <div
              ref={padRef}
              onPointerDown={handleStickPointerDown}
              onPointerMove={handleStickPointerMove}
              onPointerUp={releaseStick}
              onPointerCancel={releaseStick}
              style={{ width: `${prefs.size}px`, height: `${prefs.size}px`, touchAction: 'none' }}
              className={`relative flex items-center justify-center rounded-full border-2 shadow-lg backdrop-blur-sm ${theme.ring} ${
                repositioning ? 'ring-2 ring-amber-400 cursor-move' : 'cursor-grab active:cursor-grabbing'
              }`}
              role="application"
              aria-label="Campus walking joystick"
            >
              {/* Directional tick indicators */}
              <span className={`absolute top-1.5 text-[9px] font-bold opacity-70 ${theme.glow}`}>▲</span>
              <span className={`absolute bottom-1.5 text-[9px] font-bold opacity-70 ${theme.glow}`}>▼</span>
              <span className={`absolute left-2 text-[9px] font-bold opacity-70 ${theme.glow}`}>◀</span>
              <span className={`absolute right-2 text-[9px] font-bold opacity-70 ${theme.glow}`}>▶</span>

              {/* Deadzone subtle inner ring */}
              <div
                style={{
                  width: `${Math.round(prefs.size * prefs.deadzone * 1.6)}px`,
                  height: `${Math.round(prefs.size * prefs.deadzone * 1.6)}px`,
                }}
                className="rounded-full border border-white/15"
              />

              {/* Draggable Thumbstick Knob */}
              <div
                style={{
                  width: `${knobSize}px`,
                  height: `${knobSize}px`,
                  transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
                }}
                className={`absolute rounded-full border-2 shadow-md ${
                  isDraggingStick ? 'transition-none scale-95' : 'transition-transform duration-150 ease-out'
                } ${theme.knob}`}
              />
            </div>

            {/* Quick gear & drag handles attached unobtrusively */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCustomizer();
              }}
              className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-800 shadow hover:bg-amber-50"
              title="Customize joystick"
              aria-label="Customize joystick"
            >
              <SlidersHorizontal className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Joystick Customizer Drawer / Popover */}
      {showCustomizer && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute right-16 top-14 z-40 w-72 max-h-[80dvh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 p-4 text-xs shadow-2xl backdrop-blur"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 mb-3">
            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
              Joystick Settings
            </span>
            <button
              type="button"
              onClick={onToggleCustomizer}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close joystick settings"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            {/* Show / Hide + Drag Placement */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, visible: !p.visible }))}
                className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold border ${
                  prefs.visible
                    ? 'bg-[#0F2547] text-white border-[#0F2547]'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {prefs.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                {prefs.visible ? 'Joystick On' : 'Joystick Hidden'}
              </button>
              <button
                type="button"
                disabled={!prefs.visible}
                onClick={() => setRepositioning((r) => !r)}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold border disabled:opacity-40 ${
                  repositioning
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Move className="h-3.5 w-3.5" />
                {repositioning ? 'Done' : 'Move'}
              </button>
            </div>

            {/* Anchor Presets */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Anchor Position
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['bottom-left', 'Left'],
                    ['bottom-right', 'Right'],
                    ['custom', 'Dragged'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setPrefs((p) => ({ ...p, anchor: val }));
                      if (val === 'custom') setRepositioning(true);
                    }}
                    className={`rounded-md py-1 font-semibold border ${
                      prefs.anchor === val
                        ? 'bg-[#0F2547] text-white border-[#0F2547]'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Steering Mode */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Steering Mode
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['360', '360° Free'],
                    ['8-way', '8-Way'],
                    ['4-way', '4-Way'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, mode: val }))}
                    className={`rounded-md py-1 font-semibold border ${
                      prefs.mode === val
                        ? 'bg-[#0F2547] text-white border-[#0F2547]'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Size */}
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Joystick Size</span>
                <span className="font-mono">{prefs.size}px</span>
              </div>
              <input
                type="range"
                min={84}
                max={172}
                step={4}
                value={prefs.size}
                onChange={(e) => setPrefs((p) => ({ ...p, size: Number(e.target.value) }))}
                className="w-full accent-[#0F2547]"
              />
            </div>

            {/* Opacity */}
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Opacity</span>
                <span className="font-mono">{Math.round(prefs.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={35}
                max={100}
                step={5}
                value={Math.round(prefs.opacity * 100)}
                onChange={(e) => setPrefs((p) => ({ ...p, opacity: Number(e.target.value) / 100 }))}
                className="w-full accent-[#0F2547]"
              />
            </div>

            {/* Walk Speed */}
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Walk Speed</span>
                <span className="font-mono">{prefs.speedMultiplier.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={prefs.speedMultiplier}
                onChange={(e) => setPrefs((p) => ({ ...p, speedMultiplier: Number(e.target.value) }))}
                className="w-full accent-[#0F2547]"
              />
            </div>

            {/* Deadzone */}
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Center Deadzone</span>
                <span className="font-mono">{Math.round(prefs.deadzone * 100)}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={35}
                step={1}
                value={Math.round(prefs.deadzone * 100)}
                onChange={(e) => setPrefs((p) => ({ ...p, deadzone: Number(e.target.value) / 100 }))}
                className="w-full accent-[#0F2547]"
              />
            </div>

            {/* Color Skin */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Joystick Style
              </label>
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(THEME_STYLES) as JoystickTheme[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, theme: t }))}
                    className={`rounded-md py-1 px-2 text-[11px] font-semibold border text-left ${
                      prefs.theme === t
                        ? 'bg-[#0F2547] text-white border-[#0F2547]'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {THEME_STYLES[t].label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setRepositioning(false);
                setPrefs(DEFAULT_PREFS);
              }}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 py-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Default Joystick
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
