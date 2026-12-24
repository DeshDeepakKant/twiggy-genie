-- Money is whole rupees. Every user-owned row carries user_id, and every query filters on it.
CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text UNIQUE,              -- null for users made by /api/eval/token
  password_hash  text,
  name           text NOT NULL DEFAULT 'Guest',
  diet           text NOT NULL DEFAULT 'nonveg' CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens      text[] NOT NULL DEFAULT '{}',
  default_budget int  NOT NULL DEFAULT 500 CHECK (default_budget > 0),
  address        text NOT NULL DEFAULT '',
  city           text NOT NULL,
  lat            double precision NOT NULL,
  lng            double precision NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Only the SHA-256 of a token is stored, so a database leak does not leak logins.
CREATE TABLE IF NOT EXISTS tokens (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('session','mcp','eval')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tokens_user ON tokens(user_id, kind);

CREATE TABLE IF NOT EXISTS restaurants (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  city        text NOT NULL,
  cuisine     text NOT NULL,
  rating      real NOT NULL DEFAULT 0,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  is_open     boolean NOT NULL,            -- decides who can take orders
  open_hours  text NOT NULL DEFAULT '',    -- shown to people only
  price_band  int NOT NULL DEFAULT 2,
  description text NOT NULL DEFAULT ''     -- UNTRUSTED: never sent to a model
);
CREATE INDEX IF NOT EXISTS restaurants_city ON restaurants(lower(city));

CREATE TABLE IF NOT EXISTS dishes (
  id            text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  veg_type      text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
  jain_friendly boolean NOT NULL,
  spice_level   int NOT NULL,
  allergens     text[] NOT NULL DEFAULT '{}',
  price         int NOT NULL CHECK (price >= 0),
  prep_minutes  int NOT NULL,
  rating        real NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id);

-- One cart per user, one restaurant per cart. version changes on every edit, so a
-- confirmation can tell whether the cart it was made for still exists.
CREATE TABLE IF NOT EXISTS carts (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id   text REFERENCES restaurants(id),
  version         int NOT NULL DEFAULT 0,
  extra_allergens text[] NOT NULL DEFAULT '{}',   -- limits stated for this order only
  diet_override   text CHECK (diet_override IN ('veg','jain','eggetarian')),
  max_total       int,                            -- hard limit the user gave, unlike default_budget
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id  uuid NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id  text NOT NULL REFERENCES dishes(id),
  quantity int  NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id           text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_version int  NOT NULL,
  total        int  NOT NULL,
  step         int  NOT NULL DEFAULT 1 CHECK (step IN (1,2)),  -- 2 = the "are you sure" id
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz
);
CREATE INDEX IF NOT EXISTS confirmations_user ON confirmations(user_id, created_at DESC);

-- The simulator writes the whole timeline when the order is placed. Status is then a
-- function of the clock, so no background worker is needed on serverless hosting.
CREATE TABLE IF NOT EXISTS orders (
  id               text PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  confirmation_id  text NOT NULL UNIQUE REFERENCES confirmations(id),
  restaurant_id    text NOT NULL REFERENCES restaurants(id),
  restaurant_name  text NOT NULL,
  items            jsonb NOT NULL,
  total            int NOT NULL,
  eta_minutes      int NOT NULL,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  accepted_at      timestamptz NOT NULL,
  preparing_at     timestamptz NOT NULL,
  out_at           timestamptz NOT NULL,
  delivered_at     timestamptz NOT NULL,
  cancelled_at     timestamptz
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, placed_at DESC);

-- One row per chat message, for the hourly limit that protects the shared LLM quota.
CREATE TABLE IF NOT EXISTS chat_turns (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_turns_user ON chat_turns(user_id, created_at);

-- Group orders. The code is the secret in the share link. It goes when the cart is emptied or ordered.
ALTER TABLE carts ADD COLUMN IF NOT EXISTS group_code text UNIQUE;
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS added_by text[] NOT NULL DEFAULT '{}';  -- friends' names, UNTRUSTED: never sent to a model
