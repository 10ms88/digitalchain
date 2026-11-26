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

CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (board, score DESC, seconds ASC, updated_at ASC);
