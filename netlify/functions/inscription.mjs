// Messager entre le site et Systeme.io.
// Le site lui envoie { prenom, email, news } ; il crée (ou retrouve) le contact
// dans Systeme.io et lui pose l'étiquette « maison-her-era ».
//
// Réglages à faire dans Netlify (Project configuration > Environment variables) :
//   SYSTEME_API_KEY  : la clé API publique de Systeme.io (obligatoire, ne jamais la mettre dans le code)
//   SYSTEME_TAG      : nom de l'étiquette (facultatif, « maison-her-era » par défaut)

const API = 'https://api.systeme.io/api';
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const reponse = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export default async (req) => {
  if (req.method !== 'POST') return reponse(405, { ok: false });

  const cle = process.env.SYSTEME_API_KEY;
  if (!cle) {
    console.error('SYSTEME_API_KEY manquante dans Netlify');
    return reponse(500, { ok: false });
  }

  let donnees;
  try {
    donnees = await req.json();
  } catch {
    return reponse(400, { ok: false });
  }

  const email = String(donnees.email || '').trim().toLowerCase().slice(0, 254);
  const prenom = String(donnees.prenom || '').trim().slice(0, 24);
  if (!EMAIL_OK.test(email)) return reponse(400, { ok: false });

  const appel = (chemin, options = {}) =>
    fetch(API + chemin, {
      ...options,
      headers: {
        'X-API-Key': cle,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
    });

  try {
    // 1. Créer le contact, ou le retrouver s'il existe déjà
    let contactId;
    const champs = prenom ? [{ slug: 'first_name', value: prenom }] : [];
    const creation = await appel('/contacts', {
      method: 'POST',
      body: JSON.stringify({ email, fields: champs, locale: 'fr' }),
    });

    if (creation.ok) {
      contactId = (await creation.json()).id;
    } else {
      const recherche = await appel('/contacts?email=' + encodeURIComponent(email));
      const liste = recherche.ok ? await recherche.json() : { items: [] };
      const trouve = (liste.items || []).find((c) => (c.email || '').toLowerCase() === email);
      if (!trouve) {
        console.error('Création impossible', creation.status, await creation.text());
        return reponse(502, { ok: false });
      }
      contactId = trouve.id;
    }

    // 2. Retrouver l'étiquette par son nom
    const nomTag = process.env.SYSTEME_TAG || 'maison-her-era';
    const tags = await appel('/tags?query=' + encodeURIComponent(nomTag));
    const tag = tags.ok ? ((await tags.json()).items || []).find((t) => t.name === nomTag) : null;
    if (!tag) {
      console.error('Étiquette introuvable :', nomTag);
      return reponse(502, { ok: false });
    }

    // 3. Poser l'étiquette (si elle y est déjà, Systeme.io refuse poliment : pas grave)
    const pose = await appel(`/contacts/${contactId}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tagId: tag.id }),
    });
    if (!pose.ok && pose.status !== 422) {
      console.error('Étiquette non posée', pose.status, await pose.text());
      return reponse(502, { ok: false });
    }

    return reponse(200, { ok: true });
  } catch (e) {
    console.error('Erreur Systeme.io', e);
    return reponse(502, { ok: false });
  }
};
