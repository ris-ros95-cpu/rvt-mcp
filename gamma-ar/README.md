# Repère

Prototype de superposition des plans électriques sur le chantier, dans l'esprit de GAMMA AR. Il tourne dans le navigateur : iPad et iPhone en Safari, Android en Chrome, et l'ordinateur pour préparer le calage.

Le modèle reste à l'échelle 1. On ne l'agrandit pas pour « que ça rentre ».

## Ce que tu peux faire

- Ouvrir un **GLB** ou un **IFC** (murs, prises, luminaires, chemins de câbles, tableaux).
- N'afficher que l'électricité, voiler les murs, lire le nom, le circuit et la hauteur d'un élément.
- Caler le plan sur le réel avec **deux coins**, puis corriger la position, la rotation et la hauteur.
- Sur une tablette qui donne son orientation, superposer le plan à la caméra.
- Sur Android compatible, suivre tes déplacements en AR (WebXR).
- Sur iPhone et iPad, exporter un USDZ à l'échelle 1 avec deux piquets sur les coins, et le poser au sol avec l'AR d'Apple.
- Travailler **sans réseau** une fois le plan ouvert : il est gardé sur l'appareil.
- Noter un élément, joindre une photo, exporter un PDF ou un BCF simplifié.

Le mode d'emploi pour le chantier est dans [docs/MODE-EMPLOI.md](docs/MODE-EMPLOI.md). Le détail du calage est dans [docs/ALIGNEMENT.md](docs/ALIGNEMENT.md).

## Visite 360° par lien

`visite.html` ouvre une visite de point en point : maquette, plan d'étage, photos 360° projetées sur les murs du modèle, plan électrique par-dessus. `visite.html#piece-chambre` ouvre une pièce directement, c'est l'adresse mise dans le QR.

`releve.html` part des photos seules, sans modèle : on touche les angles, les portes et les appareils sur des photos 360°, l'outil calcule les pièces, les assemble par les portes et ouvre la visite. Le calcul est dans `src/releve.js` et `src/photo360.js`, sans DOM ni Three.js, donc testé. Une visite issue d'un relevé garde les points touchés dans `visite.json` (`releve`) : les murs sont recalculés à l'ouverture, sans fichier GLB.

`public/visites/releve/` est l'appartement de démonstration relevé à l'œil sur ses huit photos. `src/releve-demo.test.js` compare le résultat à l'appartement d'origine : cotes et positions des pièces à moins de 5 cm. Sur une vraie photo de chambre en basse définition (1024 px, appareil penché de 30°), l'écart était de 3 à 4 % sur les grands murs.

`node scripts/publier-visite.mjs <dossier de la visite> <sortie>` prépare une visite seule à mettre en ligne, `--releve <sortie>` prépare l'outil de relevé.

La visite de démonstration (`public/visites/demo/`) est un appartement inventé avec des photos de synthèse. Deux erreurs de pose y sont cachées : une prise décalée de 18 cm et une boîte absente. Pour refaire les photos : `node scripts/render-photos-demo.mjs`.

Pas testé : une vraie photo 360°, un vrai iPhone, un casque.

## Lancer

```bash
cd gamma-ar
npm install
npm test
npm run dev
```

Ouvre l'adresse affichée par Vite. Le premier écran charge l'atelier démo : une pièce avec prises T13, interrupteurs, spots, un chemin de câbles et un tableau.

`npm run build` produit `dist/`, avec un service worker qui garde l'application hors ligne.

## Pipeline IFC → GLB

Le navigateur lit le IFC directement (web-ifc). Pour préparer un fichier plus léger avant le chantier :

```bash
node scripts/ifc-to-glb.mjs plan.ifc plan.glb
node scripts/ifc-to-glb.mjs plan.ifc electricite.glb --electricite
```

`--electricite` ne garde que les prises, interrupteurs, luminaires, chemins de câbles et tableaux.

Avec IfcConvert (IfcOpenShell), la même préparation se fait hors de ce dépôt :

```bash
IfcConvert plan.ifc plan.glb
```

Le GLB doit être en mètres. Repère ne change pas l'échelle.

## Limites de ce prototype

- Ce n'est pas une application Xcode / TestFlight. Sur iPad, ajoute la page à l'écran d'accueil.
- Safari sur iPad ne suit pas les pas. Le plan reste juste à l'endroit du calage, l'application le dit et détecte quand tu marches. Le suivi complet en page web demande WebXR (Android). Sur iPad, l'AR d'Apple (USDZ) suit les pas, avec un calage à la main sur deux piquets.
- `ios/` est un squelette ARKit / RealityKit du calage deux coins. **Jamais compilé ni testé.**
- Sans boussole (un ordinateur de bureau), le calage se fait dans la vue 3D. C'est le même calcul, sur un sol virtuel.
- Un IFC lourd se lit dans un worker : l'onglet reste réactif et la barre affiche l'avancement. Pour un gros bâtiment, le script `ifc-to-glb.mjs` prépare un GLB plus léger, avec seulement l'électricité.
