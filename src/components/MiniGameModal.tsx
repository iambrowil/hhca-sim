import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { playPixelSfx } from '../lib/hardwareApis';
import type { GradeLevel } from '../types/campus';

interface MiniGameModalProps {
  gameId: 'basketball' | 'trivia' | 'canteen' | null;
  gradeLevel: GradeLevel;
  onClose: () => void;
  onFinish: (score: number) => void;
}

const TRIVIA_BANK = [
  { q: 'What is 12 × 8?', options: ['84', '96', '104', '88'], answer: 1 },
  { q: 'Which gas do plants absorb during photosynthesis?', options: ['Oxygen', 'Nitrogen', 'Carbon Dioxide', 'Helium'], answer: 2 },
  { q: 'What is the capital city of the Philippines?', options: ['Cebu', 'Davao', 'Manila', 'Quezon City'], answer: 2 },
  { q: 'In geometry, how many degrees are in a triangle?', options: ['90°', '180°', '270°', '360°'], answer: 1 },
  { q: 'Which organelle is known as the powerhouse of the cell?', options: ['Nucleus', 'Mitochondria', 'Ribosome', 'Vacuole'], answer: 1 },
  { q: 'Solve for x: 3x + 5 = 20', options: ['3', '4', '5', '6'], answer: 2 },
];

export const MiniGameModal: React.FC<MiniGameModalProps> = ({ gameId, gradeLevel, onClose, onFinish }) => {
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(20);
  const [done, setDone] = useState(false);

  // Basketball meter state
  const [meter, setMeter] = useState(50);
  const meterDirRef = useRef(1);
  const [lastShotNote, setLastShotNote] = useState('Tap Shoot when the marker hits the center gold zone!');

  // Trivia state
  const [qIdx, setQIdx] = useState(0);

  // Canteen catcher state
  const [trayX, setTrayX] = useState(50);
  const [snack, setSnack] = useState({ x: 35, y: 0 });

  useEffect(() => {
    setScore(0);
    setTimeLeft(20);
    setDone(false);
    setQIdx(0);
  }, [gameId]);

  useEffect(() => {
    if (!gameId || done) return;
    const timer = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setDone(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [gameId, done]);

  // Basketball animation loop
  useEffect(() => {
    if (gameId !== 'basketball' || done) return;
    const id = setInterval(() => {
      setMeter((m) => {
        let next = m + meterDirRef.current * 4.2;
        if (next >= 100) {
          next = 100;
          meterDirRef.current = -1;
        } else if (next <= 0) {
          next = 0;
          meterDirRef.current = 1;
        }
        return next;
      });
    }, 30);
    return () => clearInterval(id);
  }, [gameId, done]);

  // Canteen falling snack loop
  useEffect(() => {
    if (gameId !== 'canteen' || done) return;
    const id = setInterval(() => {
      setSnack((prev) => {
        const ny = prev.y + 6;
        if (ny >= 84) {
          if (Math.abs(prev.x - trayX) < 16) {
            playPixelSfx('coin');
            setScore((s) => s + 5);
          }
          return { x: 10 + Math.floor(Math.random() * 80), y: 0 };
        }
        return { ...prev, y: ny };
      });
    }, 65);
    return () => clearInterval(id);
  }, [gameId, done, trayX]);

  if (!gameId) return null;

  const shootFreeThrow = () => {
    if (done) return;
    const dist = Math.abs(meter - 50);
    if (dist <= 10) {
      playPixelSfx('swish');
      setScore((s) => s + 8);
      setLastShotNote('Swish! Perfect 3-pointer (+8)');
    } else if (dist <= 22) {
      playPixelSfx('coin');
      setScore((s) => s + 4);
      setLastShotNote('Bank shot in! (+4)');
    } else {
      setLastShotNote('Rim out — try timing near the center!');
    }
  };

  const answerTrivia = (choice: number) => {
    if (done) return;
    const item = TRIVIA_BANK[qIdx % TRIVIA_BANK.length];
    if (choice === item.answer) {
      playPixelSfx('success');
      setScore((s) => s + 7);
    }
    setQIdx((i) => i + 1);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {gameId === 'basketball'
                ? 'Roofdeck Free-Throw Shootout'
                : gameId === 'trivia'
                  ? '2F Library Speed Review Dash'
                  : 'Ground Canteen Tray Catcher'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {gradeLevel} · Earn Campus Coins, XP & Crafting Materials
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close mini-game"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between text-sm font-mono tabular-nums">
          <span className="font-semibold text-amber-600 dark:text-amber-400">Score: {score}</span>
          <span className="text-slate-600 dark:text-slate-300">Time: {timeLeft}s</span>
        </div>

        {!done ? (
          <div className="mt-4">
            {gameId === 'basketball' && (
              <div className="space-y-4">
                <div className="relative h-44 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                  <img
                    src="/src/assets/images/hhca_roofdeck_court_1797352073403.jpg"
                    alt="Roofdeck Basketball Court"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent flex items-end p-3">
                    <p className="text-xs font-medium text-white">{lastShotNote}</p>
                  </div>
                </div>
                <div className="relative h-6 w-full rounded-md bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="absolute inset-y-0 left-[40%] w-[20%] bg-amber-400/80" />
                  <div
                    className="absolute inset-y-0 w-2 bg-slate-900 dark:bg-white"
                    style={{ left: `calc(${meter}% - 4px)` }}
                  />
                </div>
                <button
                  onClick={shootFreeThrow}
                  className="w-full rounded-lg bg-[#0F2547] py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Shoot Basketball
                </button>
              </div>
            )}

            {gameId === 'trivia' && (
              <div className="space-y-3">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-4 border border-slate-200 dark:border-slate-700">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {TRIVIA_BANK[qIdx % TRIVIA_BANK.length].q}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {TRIVIA_BANK[qIdx % TRIVIA_BANK.length].options.map((opt, idx) => (
                    <button
                      key={opt}
                      onClick={() => answerTrivia(idx)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-amber-50 dark:hover:bg-slate-800 text-left"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {gameId === 'canteen' && (
              <div className="space-y-3">
                <div className="relative h-56 rounded-lg border border-slate-200 dark:border-slate-800 bg-amber-50 dark:bg-slate-950 overflow-hidden">
                  <div
                    className="absolute h-5 w-5 rounded-full bg-amber-500 border-2 border-amber-800"
                    style={{ left: `calc(${snack.x}% - 10px)`, top: `${snack.y}%` }}
                  />
                  <div
                    className="absolute bottom-3 h-4 w-20 rounded bg-[#0F2547] border border-amber-400"
                    style={{ left: `calc(${trayX}% - 40px)` }}
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setTrayX((x) => Math.max(10, x - 14))}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-sm font-semibold"
                  >
                    Move Left
                  </button>
                  <button
                    onClick={() => setTrayX((x) => Math.min(90, x + 14))}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-sm font-semibold"
                  >
                    Move Right
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 space-y-4 text-center">
            <p className="text-2xl font-bold text-slate-900 dark:text-white font-mono">Final Score: {score}</p>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Claim your Campus Coins, XP, and crafting material drop!
            </p>
            <button
              onClick={() => onFinish(score)}
              className="w-full rounded-lg bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
            >
              Claim Reward & Return
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
