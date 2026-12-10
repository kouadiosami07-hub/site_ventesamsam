# Boutique de repas — structure du projet

Site statique en français, en FCFA, prévu pour Netlify et Supabase.

## Fichiers

- `index.html` : boutique et espace client.
- `admin.html` : interface d’administration protégée par Supabase Auth et le rôle `admin`.
- `css/styles.css` : styles mobile-first et thèmes clair/sombre.
- `js/config.js` : URL du projet Supabase et clé publique `anon`.
- `js/supabase-client.js` : connexion partagée à Supabase.
- `js/client.js` : parcours client.
- `js/admin.js` : outils d’administration.
- `assets/` : images et médias locaux éventuels.
- `outputs/01-supabase-schema.sql` : schéma SQL et règles RLS de l’étape 1.
- `netlify.toml` : configuration de publication Netlify.

## Partie client (étape 3)

La page `index.html` comprend le menu filtrable, le panier, les formulaires
d’inscription et de connexion, l’historique des commandes, les avis, les
promotions, le proverbe quotidien et les informations de la boutique.

La page `admin.html` est réservée aux comptes dont le rôle Supabase vaut
`admin`. Elle gère les commandes, les plats, les catégories, les promotions,
les avis et les paramètres de la boutique.

Sans configuration Supabase, la page s’ouvre en mode aperçu avec des plats
exemples; les commandes et les comptes restent désactivés.

## Mise en route

1. Exécuter le script SQL de `outputs/01-supabase-schema.sql` dans Supabase.
2. Renseigner l’URL Supabase et la clé publique `anon` dans `js/config.js`.
3. Publier la racine du dépôt comme site statique Netlify.

Aucune clé `service_role` ne doit être ajoutée au dépôt ou au navigateur.
