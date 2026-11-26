-- Лучший результат игрока на каждой доске.
-- board: 'classic' — за всё время, 'daily:YYYY-MM-DD' — задание дня.
CREATE TABLE IF NOT EXISTS scores (
  board      TEXT    NOT NULL,
  user_id    INTEGER NOT NULL,
  name       TEXT    NOT NULL,
  username   TEXT,
  score      INTEGER NOT NULL,
  seconds    INTEGER NOT NULL,
  moves      INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (board, user_id)
);

-- Статистика игроков: попытки (сыгранные партии), победы, сделанные ходы.
-- last_gid — id последней учтённой партии, чтобы повторная отправка не считалась дважды.
CREATE TABLE IF NOT EXISTS players (
  user_id    INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  username   TEXT,
  games      INTEGER NOT NULL DEFAULT 0,
  wins       INTEGER NOT NULL DEFAULT 0,
  moves      INTEGER NOT NULL DEFAULT 0,
  last_gid   TEXT,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_players_moves ON players (moves DESC);

-- Покупки 🔀 за Telegram Stars.
-- status: pending → paid (→ refunded). claimed_at — когда 🔀 выданы в игру.
CREATE TABLE IF NOT EXISTS purchases (
  id         TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL,
  pack       TEXT    NOT NULL,
  stars      INTEGER NOT NULL,
  shuffles   INTEGER NOT NULL,
  status     TEXT    NOT NULL,
  charge_id  TEXT    UNIQUE,
  created_at INTEGER NOT NULL,
  paid_at    INTEGER,
  claimed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_purchases_claim ON purchases (user_id, status, claimed_at);

CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (board, score DESC, seconds ASC, updated_at ASC);
