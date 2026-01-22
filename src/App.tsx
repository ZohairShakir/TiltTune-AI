
import React, { useState, useRef } from 'react';
import { 
  CloudArrowUpIcon, 
  BoltIcon, 
  MusicalNoteIcon, 
  ChartBarIcon, 
  ArrowPathIcon,
  ExclamationTriangleIcon,
  TrophyIcon
} from '@heroicons/react/24/outline';
import { motion } from 'framer-motion';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { GoogleGenerativeAI, SchemaType } from "@google/generative-ai";
import type { AnalysisResult } from './types';

type MoodKey = 'calm' | 'focus' | 'energy';
type IntensityBand = 'recovery' | 'steady' | 'hype';

type PlaylistChoice = {
  id: string;
  name: string;
  mood: MoodKey;
  band: IntensityBand;
  bpm_range: string;
  spotify_genres: string[];
};

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function computeVolatility(episodes: Array<{ tilt_score: number }>) {
  if (!episodes.length) return 0;
  const deltas: number[] = [];
  for (let i = 1; i < episodes.length; i++) {
    deltas.push(Math.abs((episodes[i]?.tilt_score ?? 0) - (episodes[i - 1]?.tilt_score ?? 0)));
  }
  if (!deltas.length) return 0;
  const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  // Scale average delta (~0..1) into a 0..1 volatility score, with mild boost
  return clamp01(avg * 1.6);
}

function intensityBandFromSignals(opts: {
  overallTilt: number;
  volatility: number;
  panicStrafing?: number;
  crosshairDeviation?: number;
}): IntensityBand {
  const overall = clamp01(opts.overallTilt);
  const vol = clamp01(opts.volatility);
  const panic = clamp01(opts.panicStrafing ?? 0);
  const jitter = clamp01(opts.crosshairDeviation ?? 0);

  // Simple composite: sustained stress + instability -> recovery, low stress -> hype, else steady.
  const stress = clamp01(overall * 0.6 + vol * 0.2 + panic * 0.1 + jitter * 0.1);
  if (stress >= 0.72) return 'recovery';
  if (stress <= 0.32) return 'hype';
  return 'steady';
}

const PLAYLIST_CATALOG: Record<MoodKey, Record<IntensityBand, PlaylistChoice[]>> = {
  calm: {
    recovery: [
      { id: '37i9dQZF1DX8UebIWnu9S5', name: 'Lofi Beats', mood: 'calm', band: 'recovery', bpm_range: '60–90', spotify_genres: ['lofi', 'chillhop'] },
      { id: '37i9dQZF1DX4E3UdUs7fUx', name: 'Peaceful Piano', mood: 'calm', band: 'recovery', bpm_range: '50–80', spotify_genres: ['piano', 'ambient'] },
    ],
    steady: [
      { id: '37i9dQZF1DX3rxVfibe1L0', name: 'Chillout Lounge', mood: 'calm', band: 'steady', bpm_range: '70–105', spotify_genres: ['chill', 'downtempo'] },
      { id: '37i9dQZF1DX2yvmlOdMYzV', name: 'Deep Focus', mood: 'calm', band: 'steady', bpm_range: '60–100', spotify_genres: ['ambient', 'focus'] },
    ],
    hype: [
      { id: '37i9dQZF1DX6VdMW310YC7', name: 'Chill Hits', mood: 'calm', band: 'hype', bpm_range: '90–120', spotify_genres: ['chill pop', 'indie pop'] },
    ],
  },
  focus: {
    recovery: [
      { id: '37i9dQZF1DX2yvmlOdMYzV', name: 'Deep Focus', mood: 'focus', band: 'recovery', bpm_range: '60–100', spotify_genres: ['focus', 'ambient'] },
      { id: '37i9dQZF1DX4sWSpwq3LiO', name: 'Chill Lofi Study', mood: 'focus', band: 'recovery', bpm_range: '65–95', spotify_genres: ['lofi', 'study'] },
    ],
    steady: [
      { id: '37i9dQZF1DX3PFzdbtx1Us', name: 'lofi beats', mood: 'focus', band: 'steady', bpm_range: '70–100', spotify_genres: ['lofi', 'instrumental'] },
      { id: '37i9dQZF1DWZeKCadgRdKQ', name: 'Brain Food', mood: 'focus', band: 'steady', bpm_range: '80–115', spotify_genres: ['electronic', 'focus'] },
    ],
    hype: [
      { id: '37i9dQZF1DX4eRPd9frC1m', name: 'Mood Booster', mood: 'focus', band: 'hype', bpm_range: '110–140', spotify_genres: ['pop', 'uplifting'] },
    ],
  },
  energy: {
    recovery: [
      // “Energy” mood but recovery band = controlled hype (avoid full tilt spiral)
      { id: '37i9dQZF1DX0SM0LYsmbMT', name: 'Beast Mode', mood: 'energy', band: 'recovery', bpm_range: '120–150', spotify_genres: ['hip-hop', 'gym'] },
    ],
    steady: [
      { id: '37i9dQZF1DX76W9SwwE394', name: 'Phonk', mood: 'energy', band: 'steady', bpm_range: '120–160', spotify_genres: ['phonk'] },
      { id: '37i9dQZF1DX8tZsk68tuDw', name: 'Power Gaming', mood: 'energy', band: 'steady', bpm_range: '120–170', spotify_genres: ['gaming', 'electronic'] },
    ],
    hype: [
      { id: '37i9dQZF1DX0XUsuxWHRQd', name: 'RapCaviar', mood: 'energy', band: 'hype', bpm_range: '130–170', spotify_genres: ['hip-hop', 'trap'] },
      { id: '37i9dQZF1DX6GwdWRQMQpq', name: 'Rock This', mood: 'energy', band: 'hype', bpm_range: '140–180', spotify_genres: ['edm', 'festival'] },
    ],
  },
};

function selectPlaylist(opts: {
  mood: MoodKey;
  overallTilt: number;
  episodes: Array<{ tilt_score: number }>;
  panicStrafing?: number;
  crosshairDeviation?: number;
}): { choice: PlaylistChoice; explanation: string } {
  const volatility = computeVolatility(opts.episodes);
  const band = intensityBandFromSignals({
    overallTilt: opts.overallTilt,
    volatility,
    panicStrafing: opts.panicStrafing,
    crosshairDeviation: opts.crosshairDeviation,
  });

  const candidates = PLAYLIST_CATALOG[opts.mood][band];
  const choice = candidates[Math.floor(Math.random() * candidates.length)];

  const tiltPct = Math.round(clamp01(opts.overallTilt) * 100);
  const volPct = Math.round(clamp01(volatility) * 100);
  const explanation =
    band === 'recovery'
      ? `High stress detected (${tiltPct}%, volatility ${volPct}%). Switching to recovery-grade ${opts.mood} to reduce arousal.`
      : band === 'hype'
        ? `Low stress detected (${tiltPct}%, volatility ${volPct}%). Picking higher-energy ${opts.mood} to keep momentum.`
        : `Moderate stress (${tiltPct}%, volatility ${volPct}%). Choosing steady ${opts.mood} to stabilize performance.`;

  return { choice, explanation };
}

const App: React.FC = () => {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [loadingStage, setLoadingStage] = useState<string>("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spotifyReason, setSpotifyReason] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cacheRef = useRef<Map<string, AnalysisResult>>(new Map());
  const reasonCacheRef = useRef<Map<string, string>>(new Map());

  const analyzeVideo = async (file: File) => {
    // Raise limit but keep a hard stop to avoid huge uploads
    if (file.size > 50 * 1024 * 1024) {
      setError("Video file too large. Use a clip under 50MB (~60-90s).");
      return;
    }

    const apiKey = import.meta.env.VITE_API_KEY;
    if (!apiKey) {
      setError("Missing VITE_API_KEY. Add it to your .env file and restart the dev server.");
      return;
    }

    setIsAnalyzing(true);
    setError(null);
    setResult(null);
    setSpotifyReason("");
    setLoadingStage("Encoding Video Stream...");
    
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const base64Data = await fileToBase64(file);
      const base64 = base64Data.split(',')[1];

      // Deterministic hash to reuse responses for the same clip
      const clipHash = await hashFile(file);
      const cached = cacheRef.current.get(clipHash);
      if (cached) {
        setResult(cached);
        setSpotifyReason(reasonCacheRef.current.get(clipHash) ?? "");
        setIsAnalyzing(false);
        setLoadingStage("");
        return;
      }
      
      setLoadingStage("Gemini 1.5 Flash: Detecting Tilt Patterns...");

      const model = genAI.getGenerativeModel({
        // Use a model name that is available for generateContent on this API version
        model: "gemini-2.5-flash",
        generationConfig: {
          temperature: 0.2, // lower temp for more repeatable outputs
          responseMimeType: "application/json",
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              match_metadata: {
                type: SchemaType.OBJECT,
                properties: {
                  game_type: { type: SchemaType.STRING },
                  duration_seconds: { type: SchemaType.NUMBER },
                  kd_ratio: { type: SchemaType.NUMBER }
                },
                required: ["game_type", "duration_seconds", "kd_ratio"]
              },
              tilt_analysis: {
                type: SchemaType.OBJECT,
                properties: {
                  tilt_episodes: {
                    type: SchemaType.ARRAY,
                    items: {
                      type: SchemaType.OBJECT,
                      properties: {
                        timestamp: { type: SchemaType.STRING },
                        tilt_score: { type: SchemaType.NUMBER }
                      }
                    }
                  },
                  tilt_trends: {
                    type: SchemaType.OBJECT,
                    properties: {
                      overall_tilt: { type: SchemaType.NUMBER }
                    }
                  }
                },
                required: ["tilt_episodes", "tilt_trends"]
              },
              micro_movement_stats: {
                type: SchemaType.OBJECT,
                properties: {
                  crosshair_deviation: { type: SchemaType.NUMBER },
                  panic_strafing: { type: SchemaType.NUMBER }
                }
              },
              coaching_recommendations: {
                type: SchemaType.OBJECT,
                properties: {
                  aim_adjustments: {
                    type: SchemaType.ARRAY,
                    items: { type: SchemaType.STRING }
                  }
                },
                required: ["aim_adjustments"]
              },
              spotify_recommendations: {
                type: SchemaType.OBJECT,
                properties: {
                  primary_playlist: {
                    type: SchemaType.OBJECT,
                    properties: {
                      name: { type: SchemaType.STRING },
                      mood: { type: SchemaType.STRING },
                      bpm_range: { type: SchemaType.STRING },
                      spotify_genres: {
                        type: SchemaType.ARRAY,
                        items: { type: SchemaType.STRING }
                      }
                    },
                    required: ["name", "mood", "bpm_range", "spotify_genres"]
                  }
                },
                required: ["primary_playlist"]
              }
            },
            required: ["match_metadata", "tilt_analysis", "coaching_recommendations", "spotify_recommendations"]
          }
        }
      });

      const prompt = `ACT AS AN ELITE ESPORTS PERFORMANCE COACH. 
Analyze this gameplay for 'Tilt Indicators': erratic crosshair movement, panic ability usage, or jittery strafing.

MANDATORY: Return valid JSON matching the schema.
Mood mapping logic (CHOOSE ONE MOOD KEY: 'calm', 'focus', 'energy'): 
- Overall Tilt > 0.7: mood 'calm' (Lofi/Ambient).
- Overall Tilt 0.4-0.7: mood 'focus' (Chill/Study).
- Overall Tilt < 0.4: mood 'energy' (Phonk/Hype).`;

      const result = await model.generateContent([
        {
          inlineData: {
            data: base64,
            mimeType: file.type
          }
        },
        { text: prompt }
      ]);

      setLoadingStage("Generating Sonic Recovery Map...");
      const response = await result.response;
      const text = response.text();
      const data = JSON.parse(text) as AnalysisResult;
      
      const rawMood = data.spotify_recommendations?.primary_playlist?.mood?.toLowerCase() || 'focus';
      let moodKey: MoodKey = 'focus';
      if (rawMood.includes('calm')) moodKey = 'calm';
      else if (rawMood.includes('energy') || rawMood.includes('hype')) moodKey = 'energy';
      else if (rawMood.includes('focus') || rawMood.includes('chill')) moodKey = 'focus';

      const overallTiltFromAI = clamp01(data.tilt_analysis?.tilt_trends?.overall_tilt ?? 0);
      const episodesFromAI = data.tilt_analysis?.tilt_episodes ?? [];
      const panic = data.micro_movement_stats?.panic_strafing ?? 0;
      const jitter = data.micro_movement_stats?.crosshair_deviation ?? 0;

      const { choice, explanation } = selectPlaylist({
        mood: moodKey,
        overallTilt: overallTiltFromAI,
        episodes: episodesFromAI,
        panicStrafing: panic,
        crosshairDeviation: jitter,
      });
      
      // Use the standard widget URL which is more robust for iframes
      const embedUrl = `https://open.spotify.com/embed/playlist/${choice.id}?utm_source=generator&theme=0`;
      
      if (data.spotify_recommendations?.primary_playlist) {
        data.spotify_recommendations.primary_playlist.embed_url = embedUrl;
        data.spotify_recommendations.primary_playlist.mood = moodKey;
        data.spotify_recommendations.primary_playlist.name = choice.name;
        data.spotify_recommendations.primary_playlist.bpm_range = choice.bpm_range;
        data.spotify_recommendations.primary_playlist.spotify_genres = choice.spotify_genres;
      }
      setSpotifyReason(explanation);

      cacheRef.current.set(clipHash, data);
      reasonCacheRef.current.set(clipHash, explanation);

      setResult(data);
    } catch (err: any) {
      console.error("Analysis Error:", err);
      let message = "AI failed to decode the emotional state. Try a shorter clip or check your connection.";

      if (err?.message) {
        message += ` Details: ${err.message}`;
      } else if (err?.status) {
        message += ` (status ${err.status})`;
      }

      setError(message);
    } finally {
      setIsAnalyzing(false);
      setLoadingStage("");
    }
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = error => reject(error);
    });
  };

  const hashFile = async (file: File): Promise<string> => {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const bytes = Array.from(new Uint8Array(digest));
    return bytes.map(b => b.toString(16).padStart(2, '0')).join('');
  };

  const overallTilt = result?.tilt_analysis?.tilt_trends?.overall_tilt ?? 0;
  const episodes = result?.tilt_analysis?.tilt_episodes ?? [];
  const recommendations = result?.coaching_recommendations?.aim_adjustments ?? ["Stabilize breathing", "Reset crosshair"];
  const spotify = result?.spotify_recommendations?.primary_playlist;

  const saveAnalytics = () => {
    if (!result) return;
    const payload = {
      generated_at: new Date().toISOString(),
      analysis: result,
      playlist_explanation: spotifyReason,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "tilttune-analysis.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-12 md:px-8">
      <header className="flex flex-col md:flex-row justify-between items-center mb-16 gap-6">
        <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-purple-500 via-fuchsia-500 to-indigo-600 shadow-lg shadow-purple-500/40 flex items-center justify-center">
            <div className="w-10 h-10 rounded-xl bg-slate-950/70 border border-white/10 flex items-center justify-center relative overflow-hidden">
              <div className="absolute inset-0 opacity-40 bg-gradient-to-tr from-fuchsia-500 to-cyan-400" />
              <div className="relative text-white font-black text-lg tracking-tight">TT</div>
            </div>
          </div>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-purple-300 via-cyan-200 to-pink-300">
              TILTTUNE <span className="text-xs font-mono text-purple-200 border border-purple-400/80 px-1 rounded ml-1">AI</span>
            </h1>
            <p className="text-slate-400 text-sm">Tilt-aware mood & recovery engine</p>
          </div>
        </motion.div>

        <div className="flex items-center gap-2">
          {result && (
            <button
              onClick={saveAnalytics}
              className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 hover:bg-emerald-500/30 transition"
            >
              Save Analytics
            </button>
          )}
          <button onClick={() => window.location.reload()} className="p-3 glass rounded-full hover:bg-white/10 transition-all">
            <ArrowPathIcon className="w-6 h-6 text-slate-300" />
          </button>
        </div>
      </header>

      {!result && !isAnalyzing ? (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center justify-center max-w-2xl mx-auto text-center">
          <div 
            onClick={() => fileInputRef.current?.click()}
            className="w-full aspect-video glass rounded-[2rem] border-2 border-dashed border-purple-500/30 flex flex-col items-center justify-center cursor-pointer hover:border-purple-400/60 hover:bg-purple-500/5 transition-all group"
          >
            <div className="p-6 bg-purple-500/10 rounded-full mb-6 group-hover:scale-110 transition-transform">
              <CloudArrowUpIcon className="w-16 h-16 text-purple-400" />
            </div>
            <h2 className="text-2xl font-bold mb-2">Sync Your Gameplay</h2>
            <p className="text-slate-400 px-8 max-w-md text-sm">
              Our Vision AI analyzes micro-movement jitter to calculate your tilt index and suggests sonic recovery.
            </p>
            <input type="file" ref={fileInputRef} className="hidden" accept="video/*" onChange={(e) => e.target.files?.[0] && analyzeVideo(e.target.files[0])} />
          </div>
        </motion.div>
      ) : isAnalyzing ? (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="relative w-32 h-32 mb-8">
            <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }} className="absolute inset-0 border-4 border-t-purple-500 border-r-transparent border-b-purple-500 border-l-transparent rounded-full" />
            <div className="absolute inset-4 animate-pulse bg-purple-600/20 rounded-full flex items-center justify-center">
              <BoltIcon className="w-12 h-12 text-purple-400" />
            </div>
          </div>
          <h2 className="text-2xl font-bold mb-2 tracking-tight">{loadingStage}</h2>
          <p className="text-slate-500 text-xs font-mono uppercase tracking-widest">Processing via Gemini 1.5 Flash</p>
        </div>
      ) : result ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass p-8 rounded-[2rem] relative overflow-hidden">
                <div className="flex items-center justify-between mb-8">
                  <h3 className="text-sm font-bold uppercase tracking-widest text-purple-400 flex items-center gap-2">
                    <ExclamationTriangleIcon className="w-5 h-5" />
                    Tilt Intensity
                  </h3>
                  <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase ${overallTilt > 0.6 ? 'bg-red-500/20 text-red-400' : 'bg-green-500/20 text-green-400'}`}>
                    {overallTilt > 0.6 ? 'High Stress' : 'Flow State'}
                  </div>
                </div>
                <div className="flex items-baseline gap-2 mb-4">
                  <span className="text-7xl font-black text-white leading-none">
                    {Math.round(overallTilt * 100)}
                  </span>
                  <span className="text-xl text-slate-500 font-bold">%</span>
                </div>
                <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                  <motion.div initial={{ width: 0 }} animate={{ width: `${overallTilt * 100}%` }} className="h-full bg-gradient-to-r from-green-500 via-yellow-500 to-red-500" />
                </div>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass p-8 rounded-[2rem]">
                <h3 className="text-sm font-bold uppercase tracking-widest text-emerald-400 mb-6 flex items-center gap-2">
                  <TrophyIcon className="w-5 h-5" />
                  Performance Log
                </h3>
                <div className="space-y-3">
                  {recommendations.map((rec: string, i: number) => (
                    <div key={i} className="flex gap-3 p-3 glass rounded-xl items-start">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                      <p className="text-slate-300 text-sm">{rec}</p>
                    </div>
                  ))}
                </div>
              </motion.div>
            </div>

            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="glass p-8 rounded-[2rem]">
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-sm font-bold uppercase tracking-widest text-blue-400 flex items-center gap-2">
                  <ChartBarIcon className="w-5 h-5" />
                  Stress Heatmap
                </h3>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={episodes}>
                    <defs>
                      <linearGradient id="colorTilt" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ffffff0a" />
                    <XAxis dataKey="timestamp" stroke="#475569" fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 1]} hide />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '12px' }} />
                    <Area type="monotone" dataKey="tilt_score" stroke="#8b5cf6" strokeWidth={3} fillOpacity={1} fill="url(#colorTilt)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </motion.div>
          </div>

          <div className="lg:col-span-4 space-y-8">
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="glass p-8 rounded-[2rem] flex flex-col h-full border-t-2 border-emerald-500/30">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-sm font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-2">
                  <MusicalNoteIcon className="w-5 h-5" />
                  Audio Recovery
                </h3>
              </div>
              
              {spotify && (
                <>
                  <div className="mb-6">
                    <p className="text-xs font-mono text-slate-500 uppercase mb-1">Target Mood</p>
                    <h4 className="text-3xl font-black text-white tracking-tight">
                      {spotify.mood.toUpperCase()}
                    </h4>
                  </div>

                  <div className="p-4 bg-white/5 rounded-2xl mb-8 border border-white/5">
                    <p className="text-xs text-slate-300 leading-relaxed italic">
                      {spotifyReason || (overallTilt > 0.6
                        ? `Stress detected. Resetting neural arousal with ${spotify.mood} tracks.`
                        : `Flow state confirmed. Sustaining focus with ${spotify.mood} frequencies.`)}
                    </p>
                  </div>

                  {spotify.embed_url && (
                    <div className="rounded-2xl overflow-hidden shadow-2xl bg-black/20" style={{ height: '352px' }}>
                      <iframe 
                        src={spotify.embed_url} 
                        width="100%" 
                        height="352" 
                        frameBorder="0" 
                        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" 
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                        title="Spotify Recovery Player"
                        className="rounded-2xl"
                      />
                    </div>
                  )}
                </>
              )}
            </motion.div>
          </div>
        </div>
      ) : null}

      {error && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-8 p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-red-400 text-sm text-center">
          {error}
        </motion.div>
      )}
    </div>
  );
};

export default App;
