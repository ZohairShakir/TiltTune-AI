
export interface TiltEpisode {
    timestamp: string;
    tilt_score: number;
  }
  
  export interface MatchMetadata {
    game_type: string;
    duration_seconds: number;
    kd_ratio: number;
  }
  
  export interface SpotifyPlaylist {
    name: string;
    mood: string;
    bpm_range: string;
    spotify_genres: string[];
    embed_url?: string;
  }
  
  export interface AnalysisResult {
    match_metadata: MatchMetadata;
    tilt_analysis: {
      tilt_episodes: TiltEpisode[];
      tilt_trends: { overall_tilt: number };
    };
    micro_movement_stats: {
      crosshair_deviation: number;
      panic_strafing: number;
    };
    coaching_recommendations: {
      aim_adjustments: string[];
    };
    spotify_recommendations: {
      primary_playlist: SpotifyPlaylist;
    };
  }
  