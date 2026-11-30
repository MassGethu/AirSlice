CREATE TABLE leaderboard (
  mode TEXT NOT NULL,
  player_key TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (mode, player_key)
);
--> statement-breakpoint
CREATE INDEX leaderboard_rank ON leaderboard (mode, score DESC, updated_at, player_key);
