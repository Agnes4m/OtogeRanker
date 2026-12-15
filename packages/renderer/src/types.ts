import type { GameProfile, PlayerScoreSummary, DataSource } from '@or/core';

/** One normalized row of a score card. */
export interface ScoreRow {
  title: string;
  difficulty?: string;
  level?: string | number;
  rank?: string;
  accuracy?: number;
  rating?: number;
}

/** All inputs the renderer needs — assembled by each shell from core bundles. */
export interface CardData {
  game: GameProfile;
  playerName: string;
  playerScore: PlayerScoreSummary;
  source: DataSource;
  scores: ScoreRow[];
}

export interface CardOptions {
  width?: number;
}
