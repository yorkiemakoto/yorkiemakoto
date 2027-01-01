CREATE TABLE public_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body))
);

-- An entire reservation rolls back if either the visitor or site check fails.
CREATE TABLE daily (
  day TEXT NOT NULL,
  actor TEXT NOT NULL,
  chats INTEGER NOT NULL CHECK (chats BETWEEN 0 AND 10),
  speech INTEGER NOT NULL CHECK (speech BETWEEN 0 AND 40),
  micro_cny INTEGER NOT NULL CHECK (micro_cny BETWEEN 0 AND 3000000),
  PRIMARY KEY (day, actor)
) WITHOUT ROWID;
