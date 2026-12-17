// Source du contenu.
// - "local"    : content/site.json (par défaut, aucune dépendance).
// - "supabase" : même table que l'ancien site (site_settings, ligne id = 1, colonne JSON « data »).
//   Renseigner url + anonKey (clé publique « anon », lecture seule grâce aux règles RLS).
//   Si le backend ne répond pas en 4 s, le site garde le contenu local.
export const BACKEND = {
  provider: "local",
  url: "",
  anonKey: "",
  table: "site_settings",
  id: 1,
};
