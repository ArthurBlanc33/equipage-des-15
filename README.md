# 15 photos

Une petite application web qui révèle une phrase après 15 photos envoyées depuis 15 navigateurs distincts.

## Lancer

Créez un fichier `.env` :

```env
SECRET_PHRASE=Votre phrase secrète
COOKIE_SECRET=remplacez-par-une-longue-valeur-secrete
```

Puis lancez :

```powershell
npm start
```

Ouvrez ensuite `http://localhost:3000`.

Le bouton « QR code » fabrique automatiquement un code pointant vers l'adresse courante. Après déploiement, définissez `PUBLIC_URL` avec l'adresse HTTPS publique pour garantir que le QR code pointe toujours vers le bon domaine.

## Mise en ligne sur Render

Le fichier `render.yaml` décrit un service Docker avec un disque persistant de 1 Go. Créez un Blueprint Render depuis ce dépôt, renseignez `SECRET_PHRASE` et `PUBLIC_URL`, puis déployez. Le disque persistant est indispensable : sans lui, les photos et le compteur pourraient être perdus au redémarrage.

Les photos sont enregistrées dans `data/uploads/`. L'identification repose sur un cookie signé. Elle évite une seconde participation normale depuis le même navigateur, mais ne peut pas empêcher une personne de vider ses cookies ou de changer de navigateur. Une garantie forte de téléphone physique distinct nécessite une application native et l'attestation Apple/Android.
