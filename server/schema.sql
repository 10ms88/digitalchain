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

-- Записи партий задания дня (ходы проверены сервером). Хранится лучшая партия игрока за день:
-- сначала победная, затем больше очков, затем быстрее.
CREATE TABLE IF NOT EXISTS replays (
  day        TEXT    NOT NULL,
  user_id    INTEGER NOT NULL,
  name       TEXT    NOT NULL,
  won        INTEGER NOT NULL,
  score      INTEGER NOT NULL,
  seconds    INTEGER NOT NULL,
  moves      INTEGER NOT NULL,
  log        TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day, user_id)
);

CREATE INDEX IF NOT EXISTS idx_replays_leader ON replays (day, won DESC, score DESC, seconds ASC);

-- Купленные «ходы лидера»: какой день открыт покупкой (purchase_id → purchases.id).
CREATE TABLE IF NOT EXISTS leader_unlocks (
  purchase_id TEXT    PRIMARY KEY,
  user_id     INTEGER NOT NULL,
  day         TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leader_unlocks_user ON leader_unlocks (user_id, day);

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
