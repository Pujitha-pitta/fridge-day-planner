// Phone sync connection. Leave both values empty to keep the app local-only (no sync button).
//
// To turn sync on, create a free Supabase project, run supabase/setup.sql in its SQL editor,
// then paste the Project URL and the public "anon" (publishable) key from
// Project Settings -> API below. The anon key is meant to be public: the database only
// answers requests that include a household's secret code (see supabase/setup.sql).
window.FRIDGE_SYNC = {
  url: 'https://aibjljffqwgocemlsjyj.supabase.co',
  anonKey: 'sb_publishable_v8f3_Q1c1QF1oL2G0UIAhg_-vAnAXIG'
};
