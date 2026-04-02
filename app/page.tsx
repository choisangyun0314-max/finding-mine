"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence, useAnimationControls } from "framer-motion";
import { 
  Trophy, 
  Bomb, 
  Flag, 
  Timer, 
  RotateCcw, 
  Gamepad2, 
  MousePointer2,
  Volume2,
  VolumeX,
  User,
  Medal,
  X,
  ChevronRight,
  Globe,
  Info,
  ChevronLeft,
  Sparkles
} from "lucide-react";
import confetti from "canvas-confetti";

// --- Types ---

type GameView = "home" | "difficulty" | "playing" | "help" | "rankings";
type DifficultyLevel = "초급" | "중급" | "고급";

interface Cell {
  x: number;
  y: number;
  isMine: boolean;
  isRevealed: boolean;
  isFlagged: boolean;
  neighborMines: number;
}

interface Difficulty {
  rows: number;
  cols: number;
  mines: number;
}

interface RankEntry {
  name: string;
  time: number;
  date?: string;
  difficulty?: string;
}

const DIFFICULTIES: Record<DifficultyLevel, Difficulty> = {
  초급: { rows: 9, cols: 9, mines: 10 },
  중급: { rows: 16, cols: 16, mines: 40 },
  고급: { rows: 16, cols: 30, mines: 99 },
};

// --- Google Apps Script API URL ---
const GAS_API_URL = process.env.NEXT_PUBLIC_SHEET_API_URL || ""; 

// --- Sound Manager ---

class SoundManager {
  private ctx: AudioContext | null = null;
  private init() {
    if (!this.ctx) this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  private playTone(freq: number, type: OscillatorType, duration: number, volume: number) {
    this.init();
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    gain.gain.setValueAtTime(volume, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }
  playClick() { this.playTone(800, "sine", 0.1, 0.05); }
  playFlag() { this.playTone(400, "triangle", 0.15, 0.03); }
  playExplosion() {
    this.init();
    if (!this.ctx) return;
    const duration = 0.8;
    const bufferSize = this.ctx.sampleRate * duration;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(400, this.ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(10, this.ctx.currentTime + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + duration);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start();
  }
  playWin() {
    this.playTone(523.25, "sine", 0.1, 0.05);
    setTimeout(() => this.playTone(659.25, "sine", 0.1, 0.05), 100);
    setTimeout(() => this.playTone(783.99, "sine", 0.1, 0.05), 200);
    setTimeout(() => this.playTone(1046.50, "sine", 0.3, 0.05), 300);
  }
}

const sounds = new SoundManager();

// --- Utils ---

const getNeighbors = (x: number, y: number, rows: number, cols: number) => {
  const neighbors: { x: number; y: number }[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < rows && ny >= 0 && ny < cols) neighbors.push({ x: nx, y: ny });
    }
  }
  return neighbors;
};

const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}초`;
  return `${m}분 ${s}초`;
};

// --- Main Component ---

export default function Minesweeper() {
  const [view, setView] = useState<GameView>("home");
  const [difficultyLevel, setDifficultyLevel] = useState<DifficultyLevel>("초급");
  const [difficulty, setDifficulty] = useState<Difficulty>(DIFFICULTIES["초급"]);
  const [board, setBoard] = useState<Cell[][]>([]);
  const [gameStatus, setGameStatus] = useState<"ready" | "playing" | "won" | "lost">("ready");
  const [timer, setTimer] = useState(0);
  const [minesRemaining, setMinesRemaining] = useState(difficulty.mines);
  const [firstClick, setFirstClick] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  
  const [showWinModal, setShowWinModal] = useState(false);
  const [playerName, setPlayerName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rankings, setRankings] = useState<Record<DifficultyLevel, RankEntry[]>>({
    초급: [], 중급: [], 고급: []
  });

  const controls = useAnimationControls();
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const processRankings = useCallback((data: any[]) => {
    const grouped: Record<DifficultyLevel, Record<string, RankEntry>> = {
      초급: {}, 중급: {}, 고급: {}
    };
    
    data.forEach((entry: any) => {
      const level = entry.difficulty as DifficultyLevel;
      if (grouped[level]) {
        const name = entry.name;
        const time = Number(entry.finishtime || entry.time);
        if (!grouped[level][name] || time < grouped[level][name].time) {
          grouped[level][name] = { name, time, date: entry.timestamp || entry.date };
        }
      }
    });

    const newRankings: Record<DifficultyLevel, RankEntry[]> = { 초급: [], 중급: [], 고급: [] };
    for (const level in grouped) {
      const levelEntries = Object.values(grouped[level as DifficultyLevel]);
      levelEntries.sort((a, b) => a.time - b.time);
      newRankings[level as DifficultyLevel] = levelEntries.slice(0, 10);
    }
    return newRankings;
  }, []);

  const fetchRankings = useCallback(async () => {
    if (GAS_API_URL) {
      try {
        const res = await fetch(GAS_API_URL);
        const data = await res.json();
        setRankings(processRankings(data));
      } catch (err) {
        console.error("Fetch failed:", err);
        const saved = localStorage.getItem("mines_ranking");
        if (saved) setRankings(processRankings(JSON.parse(saved)));
      }
    } else {
      const saved = localStorage.getItem("mines_ranking");
      if (saved) setRankings(processRankings(JSON.parse(saved)));
    }
  }, [processRankings]);

  useEffect(() => { fetchRankings(); }, [fetchRankings]);

  const initBoard = useCallback(() => {
    const { rows, cols, mines } = difficulty;
    const newBoard = Array.from({ length: rows }, (_, x) =>
      Array.from({ length: cols }, (_, y) => ({
        x, y, isMine: false, isRevealed: false, isFlagged: false, neighborMines: 0,
      }))
    );
    setBoard(newBoard);
    setGameStatus("ready");
    setTimer(0);
    setMinesRemaining(mines);
    setFirstClick(true);
    setShowWinModal(false);
    setIsSubmitting(false);
    if (timerRef.current) clearInterval(timerRef.current);
  }, [difficulty]);

  useEffect(() => { 
    if (view === "playing") initBoard(); 
  }, [view, initBoard]);

  useEffect(() => {
    if (gameStatus === "playing") {
      timerRef.current = setInterval(() => setTimer((t) => Math.min(t + 1, 9999)), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [gameStatus]);

  const shakeBoard = async () => {
    await controls.start({ x: [-5, 5, -5, 5, 0], transition: { duration: 0.3 } });
  };

  const placeMines = (initialX: number, initialY: number) => {
    const { rows, cols, mines } = difficulty;
    const newBoard = JSON.parse(JSON.stringify(board)) as Cell[][];
    let minesPlaced = 0;
    const forbidden = new Set();
    forbidden.add(`${initialX},${initialY}`);
    getNeighbors(initialX, initialY, rows, cols).forEach((n) => forbidden.add(`${n.x},${n.y}`));

    while (minesPlaced < mines) {
      if (minesPlaced >= rows * cols - forbidden.size) break;
      const rx = Math.floor(Math.random() * rows);
      const ry = Math.floor(Math.random() * cols);
      if (!newBoard[rx][ry].isMine && !forbidden.has(`${rx},${ry}`)) {
        newBoard[rx][ry].isMine = true;
        minesPlaced++;
      }
    }
    for (let x = 0; x < rows; x++) {
      for (let y = 0; y < cols; y++) {
        if (!newBoard[x][y].isMine) {
          const neighbors = getNeighbors(x, y, rows, cols);
          newBoard[x][y].neighborMines = neighbors.filter((n) => newBoard[n.x][n.y].isMine).length;
        }
      }
    }
    return newBoard;
  };

  const checkWin = (currentBoard: Cell[][]) => {
    const { rows, cols, mines } = difficulty;
    let revealedCount = 0;
    for (let x = 0; x < rows; x++) {
      for (let y = 0; y < cols; y++) if (currentBoard[x][y].isRevealed) revealedCount++;
    }
    if (revealedCount === rows * cols - mines) {
      setGameStatus("won");
      setShowWinModal(true);
      if (!isMuted) sounds.playWin();
      confetti({ particleCount: 150, spread: 80, origin: { y: 0.6 } });
      const finalBoard = [...currentBoard];
      for (let x = 0; x < rows; x++) {
        for (let y = 0; y < cols; y++) if (finalBoard[x][y].isMine) finalBoard[x][y].isFlagged = true;
      }
      setBoard(finalBoard);
      setMinesRemaining(0);
    }
  };

  const reveal = (x: number, y: number, currentBoard: Cell[][]): boolean => {
    if (currentBoard[x][y].isRevealed || currentBoard[x][y].isFlagged) return false;
    currentBoard[x][y].isRevealed = true;
    if (currentBoard[x][y].isMine) {
      setGameStatus("lost");
      if (!isMuted) sounds.playExplosion();
      shakeBoard();
      currentBoard.forEach((row) => row.forEach((cell) => { if (cell.isMine) cell.isRevealed = true; }));
      return true;
    }
    if (currentBoard[x][y].neighborMines === 0) {
      const neighbors = getNeighbors(x, y, difficulty.rows, difficulty.cols);
      neighbors.forEach((n) => reveal(n.x, n.y, currentBoard));
    }
    return false;
  };

  const handleCellClick = (x: number, y: number) => {
    if (gameStatus === "lost" || gameStatus === "won" || board[x][y].isFlagged) return;
    if (!isMuted && !board[x][y].isRevealed) sounds.playClick();
    let currentBoard = JSON.parse(JSON.stringify(board)) as Cell[][];
    if (firstClick) {
      currentBoard = placeMines(x, y);
      setFirstClick(false);
      setGameStatus("playing");
    }
    const mineHit = reveal(x, y, currentBoard);
    setBoard(currentBoard);
    if (!mineHit) checkWin(currentBoard);
  };

  const handleRightClick = (e: React.MouseEvent, x: number, y: number) => {
    e.preventDefault();
    if (gameStatus === "lost" || gameStatus === "won" || board[x][y].isRevealed) return;
    if (!isMuted) sounds.playFlag();
    const newBoard = [...board];
    const cell = newBoard[x][y];
    cell.isFlagged = !cell.isFlagged;
    setBoard(newBoard);
    setMinesRemaining((prev) => (cell.isFlagged ? prev - 1 : prev + 1));
  };

  const handleChord = (x: number, y: number) => {
    if (gameStatus !== "playing" || !board[x][y].isRevealed) return;
    const { rows, cols } = difficulty;
    const neighbors = getNeighbors(x, y, rows, cols);
    const flagCount = neighbors.filter((n) => board[n.x][n.y].isFlagged).length;

    if (flagCount === board[x][y].neighborMines) {
      if (!isMuted) sounds.playClick();
      const newBoard = JSON.parse(JSON.stringify(board)) as Cell[][];
      let mineHit = false;
      neighbors.forEach((n) => {
        if (!newBoard[n.x][n.y].isRevealed && !newBoard[n.x][n.y].isFlagged) {
          const hit = reveal(n.x, n.y, newBoard);
          if (hit) mineHit = true;
        }
      });
      setBoard(newBoard);
      if (mineHit) {
        if (!isMuted) sounds.playExplosion();
        shakeBoard();
      } else {
        checkWin(newBoard);
      }
    }
  };

  const handleRegister = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    const trimmedName = playerName.trim() || "익명";
    if (GAS_API_URL) {
      try {
        await fetch(GAS_API_URL, {
          method: "POST",
          body: JSON.stringify({ name: trimmedName, finishtime: timer, difficulty: difficultyLevel }),
        });
        await fetchRankings();
      } catch (err) { console.error("Register failed:", err); }
    } else {
      const saved = localStorage.getItem("mines_ranking");
      const currentList: any[] = saved ? JSON.parse(saved) : [];
      currentList.push({ name: trimmedName, time: timer, difficulty: difficultyLevel, date: new Date().toLocaleDateString() });
      localStorage.setItem("mines_ranking", JSON.stringify(currentList));
      setRankings(processRankings(currentList));
    }
    setPlayerName("");
    setIsSubmitting(false);
    setShowWinModal(false);
    setView("home");
  };

  const renderHome = () => (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="flex flex-col items-center gap-6 mt-12">
      <div className="relative mb-8">
        <motion.div animate={{ rotate: [0, 10, -10, 0] }} transition={{ repeat: Infinity, duration: 5 }} className="absolute -top-12 -left-12 text-blue-500/20"><Bomb size={120} /></motion.div>
        <h1 className="text-6xl sm:text-7xl font-black text-white tracking-tighter text-center leading-none">
          FINDING<br/><span className="text-blue-500 italic">MINE</span>
        </h1>
      </div>
      <div className="flex flex-col gap-4 w-full max-w-xs">
        <HomeButton onClick={() => setView("difficulty")} icon={<Gamepad2 />} label="게임 시작" variant="primary" />
        <HomeButton onClick={() => setView("help")} icon={<Info />} label="도움말" variant="secondary" />
        <HomeButton onClick={() => setView("rankings")} icon={<Trophy />} label="명예의 전당" variant="secondary" />
      </div>
    </motion.div>
  );

  const renderDifficultySelect = () => (
    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center gap-8 mt-12 w-full max-w-md">
      <div className="text-center">
        <h2 className="text-3xl font-black mb-2">난이도 선택</h2>
        <p className="text-zinc-500 text-sm">준비가 되었다면 도전하세요.</p>
      </div>
      <div className="grid gap-4 w-full">
        {(Object.keys(DIFFICULTIES) as DifficultyLevel[]).map(level => (
          <button
            key={level}
            onClick={() => {
              setDifficultyLevel(level);
              setDifficulty(DIFFICULTIES[level]);
              setView("playing");
            }}
            className="group relative bg-zinc-900 border border-zinc-800 p-6 rounded-3xl text-left hover:border-blue-500 hover:bg-zinc-800/50 transition-all overflow-hidden"
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 blur-3xl group-hover:bg-blue-500/10 transition-colors" />
            <div className="relative flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black text-white group-hover:text-blue-400 transition-colors">{level}</h3>
                <p className="text-zinc-500 text-xs mt-1">
                  {DIFFICULTIES[level].cols}x{DIFFICULTIES[level].rows} • 지뢰 {DIFFICULTIES[level].mines}개
                </p>
              </div>
              <ChevronRight className="text-zinc-700 group-hover:text-blue-500 group-hover:translate-x-1 transition-all" size={24} />
            </div>
          </button>
        ))}
      </div>
      <button onClick={() => setView("home")} className="flex items-center gap-2 text-zinc-500 font-bold hover:text-white transition-colors">
        <ChevronLeft size={18} /> 메인으로
      </button>
    </motion.div>
  );

  const renderHelp = () => (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-2xl bg-zinc-900/50 backdrop-blur-3xl border border-zinc-800 p-8 sm:p-12 rounded-[3rem] mt-8">
      <div className="flex items-center gap-4 mb-8">
        <div className="w-12 h-12 bg-blue-500/10 rounded-2xl flex items-center justify-center text-blue-500"><Info size={24} /></div>
        <h2 className="text-3xl font-black">게임 방법</h2>
      </div>
      <div className="space-y-6 text-zinc-300">
        <HelpItem title="지뢰 찾기 목표" desc="격자 속에 숨겨진 모든 지뢰를 피하고, 지뢰가 없는 모든 칸을 열면 승리합니다." />
        <HelpItem title="숫자의 의미" desc="칸을 열었을 때 나타나는 숫자는 해당 칸 주변 8개의 인접한 격자에 숨겨진 지뢰의 총 개수입니다." />
        <HelpItem title="조작 방법" list={[
          "좌클릭: 지뢰가 없는 칸을 안전하게 엽니다.",
          "우클릭: 지뢰로 의심되는 칸에 깃발을 꽂습니다.",
          "더블클릭/코드(Chord): 숫자와 주변 깃발 수가 같으면 남은 주변 칸을 동시에 엽니다."
        ]} />
      </div>
      <button onClick={() => setView("home")} className="mt-12 w-full py-4 bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 rounded-2xl font-black transition-all">메인으로 돌아가기</button>
    </motion.div>
  );

  const renderRankings = () => (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-4xl mt-8">
      <div className="flex items-center justify-between mb-10 px-4">
        <div className="flex flex-col">
          <div className="flex items-center gap-3">
            <Trophy className="text-yellow-500" size={32} />
            <h2 className="text-4xl font-black uppercase tracking-tight">명예의 전당</h2>
          </div>
          <p className="text-zinc-500 text-sm mt-1 ml-11">난이도별 최단 시간 기록 (인당 최고 기록만 표시)</p>
        </div>
        <button onClick={() => setView("home")} className="p-4 bg-zinc-900 border border-zinc-800 rounded-2xl hover:bg-zinc-800 transition-colors">
          <ChevronLeft size={24} />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {(Object.keys(rankings) as DifficultyLevel[]).map(level => (
          <div key={level} className="bg-zinc-900/30 backdrop-blur-3xl border border-zinc-800/50 rounded-[2.5rem] p-8">
            <div className="flex items-center justify-between mb-6">
              <span className="text-xs font-black text-blue-500 uppercase tracking-widest">{level}</span>
              <Sparkles size={16} className="text-zinc-700" />
            </div>
            <div className="space-y-4">
              {rankings[level].length > 0 ? (
                rankings[level].map((entry, i) => (
                  <div key={i} className="flex items-center justify-between group">
                    <div className="flex items-center gap-3">
                      <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black ${
                        i === 0 ? "bg-yellow-500/20 text-yellow-500" : 
                        i === 1 ? "bg-zinc-300/20 text-zinc-300" : 
                        i === 2 ? "bg-orange-500/20 text-orange-500" : "bg-zinc-800/50 text-zinc-600"
                      }`}>
                        {i + 1}
                      </div>
                      <span className="text-sm font-bold text-zinc-200">{entry.name}</span>
                    </div>
                    <span className="text-xs font-mono font-black text-zinc-500">{formatTime(entry.time)}</span>
                  </div>
                ))
              ) : (
                <div className="py-10 text-center text-zinc-700 font-bold italic text-sm">아직 기록이 없습니다</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );

  const renderGame = () => (
    <div className="w-full flex flex-col items-center">
      {/* Mini HUD Header */}
      <div className="w-full flex items-center justify-between mb-8 px-2">
        <button onClick={() => setView("home")} className="p-3 bg-zinc-900/50 rounded-2xl border border-zinc-800 hover:text-blue-500 transition-all flex items-center gap-2 text-xs font-black">
          <ChevronLeft size={16} /> 메뉴
        </button>
        <div className="flex items-center gap-3">
          <button onClick={() => setIsMuted(!isMuted)} className="p-3 bg-zinc-900 border border-zinc-800 rounded-full hover:bg-zinc-800 transition-colors text-zinc-400">
            {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <div className="px-4 py-2 bg-zinc-900/80 rounded-2xl border border-zinc-800 text-[10px] font-black text-blue-500 uppercase tracking-widest shadow-xl">
            {difficultyLevel} 모드
          </div>
        </div>
      </div>

      <div className="w-full max-w-2xl grid grid-cols-3 gap-4 mb-6">
        <CompactStat icon={<Flag size={14} className="text-red-500" />} label="지뢰" value={Math.max(minesRemaining, 0)} color="from-red-500/10" />
        <div className="flex items-center justify-center">
          <button
            onClick={initBoard}
            className={`w-14 h-14 rounded-2xl border-2 transition-all duration-300 shadow-xl active:scale-95 flex items-center justify-center ${
              gameStatus === "lost" ? "bg-red-500/90 border-red-400 rotate-12" : gameStatus === "won" ? "bg-emerald-500/90 border-emerald-400 -rotate-12" : "bg-zinc-800 border-zinc-700 hover:bg-zinc-700"
            }`}
          >
            {gameStatus === "lost" ? <RotateCcw size={24} className="text-white" /> : gameStatus === "won" ? <Trophy size={24} className="text-white" /> : <Gamepad2 size={24} className="text-white" />}
          </button>
        </div>
        <CompactStat icon={<Timer size={14} className="text-blue-500" />} label="시간" value={timer} color="from-blue-500/10" />
      </div>

      <div className="relative w-full flex items-start justify-center py-2 px-4">
        <motion.div animate={controls} className="bg-zinc-900/40 backdrop-blur-3xl border border-zinc-800/80 p-3 rounded-[2rem] shadow-2xl overflow-hidden">
          <div className="grid gap-1 select-none" style={{ gridTemplateColumns: `repeat(${difficulty.cols}, 1fr)` }} onContextMenu={(e) => e.preventDefault()}>
            {board.map((row, x) => row.map((cell, y) => (
              <MinerCell key={`${x}-${y}`} cell={cell} onClick={() => handleCellClick(x, y)} onContextMenu={(e) => handleRightClick(e, x, y)} onChord={() => handleChord(x, y)} />
            )))}
          </div>
        </motion.div>
      </div>

      <div className="mt-12 mb-12 flex gap-6 text-[10px] font-black tracking-widest text-zinc-600 uppercase">
        <span className="flex items-center gap-1.5"><MousePointer2 size={12} /> 열기 (L)</span>
        <span className="flex items-center gap-1.5"><Flag size={12} /> 깃발 (R)</span>
        <span className="flex items-center gap-1.5"><Gamepad2 size={12} /> 코드 (DBL)</span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 font-sans selection:bg-blue-500/30 overflow-x-hidden p-4 sm:p-8">
      {/* Background Decor */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] bg-blue-500/5 blur-[160px] rounded-full" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] bg-emerald-500/5 blur-[160px] rounded-full" />
      </div>

      <main className="relative z-10 mx-auto w-full max-w-5xl flex flex-col items-center">
        <AnimatePresence mode="wait">
          {view === "home" && renderHome()}
          {view === "difficulty" && renderDifficultySelect()}
          {view === "help" && renderHelp()}
          {view === "rankings" && renderRankings()}
          {view === "playing" && renderGame()}
        </AnimatePresence>
      </main>

      {/* Win Modal */}
      <AnimatePresence>
        {showWinModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/80 backdrop-blur-2xl" />
            <motion.div initial={{ opacity: 0, scale: 0.9, y: 40 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 40 }} className="relative w-full max-w-sm bg-zinc-950 border border-zinc-800/50 rounded-[3.5rem] p-10 shadow-3xl text-center overflow-hidden">
              <div className="absolute top-0 right-0 p-6"><button onClick={() => setShowWinModal(false)} className="text-zinc-600 hover:text-white transition-colors"><X size={24} /></button></div>
              <div className="flex flex-col items-center mb-8">
                <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center text-emerald-500 mb-4"><Trophy size={40} /></div>
                <h2 className="text-3xl font-black text-white">승리!</h2>
                <p className="text-zinc-500 text-sm mt-1"><span className="text-white font-bold">{formatTime(timer)}</span> 만에 지뢰를 모두 찾았습니다.</p>
              </div>
              <div className="space-y-4 mb-8">
                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-600" size={18} />
                  <input type="text" placeholder="이름을 입력하세요" value={playerName} onChange={(e) => setPlayerName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !isSubmitting && handleRegister()} disabled={isSubmitting} className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-12 pr-6 py-4 text-[10px] font-black uppercase tracking-widest text-white outline-none focus:border-blue-500 transition-all disabled:opacity-50" />
                </div>
              </div>
              <button 
                onClick={handleRegister} 
                disabled={isSubmitting} 
                className="w-full h-16 bg-white text-black font-black text-sm rounded-2xl shadow-xl hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2 group disabled:opacity-50"
              >
                {isSubmitting ? "등록 중..." : "기록 등록하기"} 
                {!isSubmitting && <ChevronRight size={16} className="group-hover:translate-x-1 transition-transform" />}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <style jsx global>{`
        body { background-color: #09090b; scrollbar-gutter: stable; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: #27272a; border-radius: 10px; }
        ::-webkit-scrollbar-thumb:hover { background: #3f3f46; }
      `}</style>
    </div>
  );
}

// --- Internal Helper Components ---

function HomeButton({ onClick, icon, label, variant }: { onClick: () => void, icon: React.ReactNode, label: string, variant: "primary" | "secondary" }) {
  return (
    <button 
      onClick={onClick}
      className={`group flex items-center justify-between p-5 rounded-2xl border transition-all active:scale-95 shadow-lg ${
        variant === "primary" ? "bg-white border-white text-black hover:bg-blue-500 hover:border-blue-500 hover:text-white" : "bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:border-zinc-500 hover:text-white"
      }`}
    >
      <div className="flex items-center gap-4">
        <span className="p-2 bg-zinc-800/10 rounded-xl group-hover:bg-white/10 transition-colors">{icon}</span>
        <span className="font-black tracking-tight">{label}</span>
      </div>
      <ChevronRight size={18} className="opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
    </button>
  );
}

function HelpItem({ title, desc, list }: { title: string, desc?: string, list?: string[] }) {
  return (
    <div className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-3xl">
      <h3 className="text-lg font-black text-white mb-2">{title}</h3>
      {desc && <p className="text-zinc-500 text-sm leading-relaxed">{desc}</p>}
      {list && (
        <ul className="mt-3 space-y-2">
          {list.map((item, i) => (
            <li key={i} className="flex gap-2 text-sm text-zinc-400">
              <span className="text-blue-500 font-bold">•</span> {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CompactStat({ icon, label, value, color }: { icon: React.ReactNode, label: string, value: number, color: string }) {
  return (
    <div className={`relative bg-zinc-900/40 border border-zinc-800/60 p-3 rounded-2xl flex flex-col items-center justify-center overflow-hidden`}>
      <div className={`absolute top-0 right-0 w-12 h-12 bg-gradient-to-bl ${color} to-transparent blur-2xl opacity-50`} />
      <span className="text-zinc-600 mb-0.5">{icon}</span>
      <span className="text-2xl font-mono font-black text-white">{String(value).padStart(3, "0")}</span>
      <span className="text-[8px] font-black text-zinc-600 mt-0.5 tracking-tighter">{label}</span>
    </div>
  );
}

function MinerCell({ cell, onClick, onContextMenu, onChord }: { cell: Cell; onClick: () => void; onContextMenu: (e: React.MouseEvent) => void; onChord: () => void }) {
  const { isRevealed, isMine, isFlagged, neighborMines } = cell;
  const getNumberColor = (n: number) => {
    const list = ["", "#60a5fa", "#34d399", "#fb7185", "#a78bfa", "#fb923c", "#22d3ee", "#e2e8f0", "#475569"];
    return list[n] || "#fff";
  };
  return (
    <motion.div
      onPointerDown={(e: React.PointerEvent) => e.buttons === 3 && onChord()}
      onDoubleClick={() => isRevealed && onChord()}
      onClick={() => { if (isRevealed && neighborMines > 0) onChord(); else onClick(); }}
      onContextMenu={onContextMenu}
      className={`relative w-6 h-6 sm:w-7 sm:h-7 rounded-md sm:rounded-lg flex items-center justify-center text-xs sm:text-sm font-black cursor-pointer select-none transition-all duration-200 ${isRevealed ? (isMine ? "bg-red-500 shadow-lg" : "bg-zinc-800/40 text-zinc-400 border border-zinc-800/30 shadow-inner") : "bg-zinc-800 border border-zinc-700/20 hover:bg-zinc-700 shadow-sm"}`}
      whileHover={!isRevealed ? { scale: 1.1, rotate: 2 } : {}}
      whileTap={!isRevealed ? { scale: 0.9 } : {}}
    >
      <AnimatePresence mode="popLayout">
        {isRevealed && isMine && <motion.div key="m" initial={{ scale: 0 }} animate={{ scale: 1.1 }} className="text-white"><Bomb size={14} fill="currentColor" /></motion.div>}
        {isRevealed && !isMine && neighborMines > 0 && <motion.span key="n" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} style={{ color: getNumberColor(neighborMines) }}>{neighborMines}</motion.span>}
        {!isRevealed && isFlagged && <motion.div key="f" initial={{ y: -5, opacity: 0, scale: 0.5 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ scale: 0 }} className="text-red-500"><Flag size={12} fill="currentColor" /></motion.div>}
      </AnimatePresence>
    </motion.div>
  );
}
