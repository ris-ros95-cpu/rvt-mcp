# Mode d'emploi — sur le chantier

Repère sert à voir où seront les prises, les interrupteurs, les luminaires, les chemins de câbles et le tableau, par-dessus la pièce réelle.

## Avant de partir

1. Ouvre Repère une fois, avec du réseau (Wi-Fi du bureau).
2. Touche **Ouvrir un plan** et choisis le fichier GLB ou IFC du lot électrique.
3. Attends la fin du chargement. Le plan est alors enregistré dans la tablette.
4. Sur iPad : bouton Partager, puis **Sur l'écran d'accueil**. L'icône Repère s'ouvre ensuite comme une application.
5. Coupe le réseau pour vérifier : le plan doit toujours être là.

## Étages et pièces

Si le IFC contient des étages, le menu **Étage** du Modèle n'affiche que ce niveau. **Tous les étages** remet tout. Les pièces pleines (IfcSpace) sont cachées par défaut, sinon elles masquent le reste : coche **Pièces pleines** pour les voir.

## La fiche d'un élément

Touche un élément, la fiche donne : nom, catégorie, type (T13, T23 quand le nom ou une propriété le dit), circuit, local, étage, hauteur d'axe, repère.

Une donnée qui manque dans le fichier est écrite « absent du fichier » en gris. Repère ne l'invente pas.

- **Hauteur d'axe** : si le fichier ne donne pas de hauteur, Repère la mesure sur le modèle : centre de l'élément moins l'altitude de son étage. Ça ne dépend pas du calage. C'est le centre de la boîte de l'appareil, pas l'origine du fichier.
- **Local** : la pièce dont la boîte contient le centre de l'élément.

## Trouver une pièce

Si le IFC contient les pièces, la section **Pièces** du Modèle liste chacune d'elles avec **Feuille QR**. Imprime la feuille, colle-la sur le plan papier, à côté du numéro de pièce.

Sur le chantier : **Caméra du chantier**, puis vise le QR. Repère ouvre la pièce : l'étage, la pièce cadrée (hors mode caméra) et la liste de ses éléments. Le QR est lisible même abîmé (correction d'erreur élevée), mais le numéro écrit à côté reste la solution de secours.

Les feuilles de pièces ne calent pas le plan. Le calage se fait comme avant, en deux points.

## Voir seulement l'électricité

Touche **Électricité seule**. Les murs deviennent un voile, les appareils restent pleins.

Le curseur **Voile des murs** règle la transparence du gros œuvre. 0 %, les murs disparaissent. Tu peux aussi décocher une famille (prises, luminaires, etc.).

Touche un nom dans la liste, ou touche l'objet dans la vue. La fiche donne le nom, le type, le circuit et la hauteur.

## Poser le plan au bon endroit

Le détail est dans [ALIGNEMENT.md](ALIGNEMENT.md). En bref :

1. **Caler en 2 points**.
2. Sur le plan, touche le premier coin (souvent l'angle de la pièce). Tu peux aussi toucher **Origine du plan**.
3. Touche un second coin, loin du premier. **Coin opposé** prend l'angle le plus éloigné de la maquette.
4. Sur le sol réel — ou sur le sol de la vue 3D si tu prépares au bureau — touche les deux mêmes coins, dans le même ordre.
5. Lis l'écart. S'il dépasse une dizaine de centimètres, les deux coins ne sont pas les bons : recommence.
6. **Inverser le sens** si le plan est retourné de l'autre côté du mur.
7. Les boutons X, Z, Haut et les flèches de rotation corrigent sans changer l'échelle. Coche **Pas fin** pour 1 cm et 1°.

## Corriger la dérive

Après quelques pas, le plan peut glisser. Deux corrections, sans rechoisir le plan :

- **Recaler un coin** : touche le sol à l'endroit réel du coin A. Le plan glisse, il ne tourne pas.
- **Feuille QR** : vise la feuille du point zéro, en mode caméra. Le plan se repose sur la feuille, le sens reste le même.

**Recaler** refait les deux coins si le plan est vraiment décalé.

## Caméra

**Caméra du chantier** demande l'accès à la caméra, à l'orientation et aux mouvements, en une seule fois. Accepte les trois.

Sur iPad, Safari ne mesure pas tes pas. Le plan suit la rotation de la tablette, pas tes déplacements. Il est juste seulement à l'endroit où tu as calé. L'onglet Calage le dit en une phrase.

Si tu marches avec la tablette, Repère le remarque et affiche **Vous avez bougé**. Deux choix :

- **Je suis revenu** : tu es de retour à l'endroit du calage.
- **Recaler** : tu gardes les coins du plan et tu reposes seulement les deux coins au sol, d'où tu es.

Sans l'accès aux mouvements, cet avertissement ne s'affiche pas. Le plan décroche quand même si tu bouges.

## Suivre ses pas

- **AR suivi du déplacement** : le téléphone mesure sa position. Le plan reste collé aux coins quand tu marches. Le bouton est grisé si l'appareil ne sait pas faire (aujourd'hui : iPad et iPhone en Safari, ordinateur).
- **AR iPhone / iPad** : choisis d'abord les deux coins du plan. Le fichier contient alors deux piquets jaunes : le grand sur le coin A, le petit sur le coin B. Touche **Voir au sol**. Dans la vue AR d'Apple, fais glisser le plan pour mettre le grand piquet sur le coin A réel, puis tourne-le jusqu'à ce que le petit piquet tombe sur B. Le pincement ne change pas la taille : l'échelle reste 1. Ensuite tu peux marcher, l'AR d'Apple suit tes pas. Pas de liste des circuits ni de fiche dans cette vue.

## QR du point zéro

**Feuille QR du point zéro** imprime une feuille. Pose-la à plat sur le coin d'origine du plan, la flèche « +X du plan » le long du mur. Avec la caméra du chantier, vise la feuille : l'origine du plan vient sur la feuille, et le sens suit la flèche. Tiens-la à plat, sinon Repère garde le sens d'avant et te le dit. Les anciennes feuilles (v1) posent seulement l'origine, le sens ne change pas.

## Visite par lien (visite.html)

Rien à installer. Ouvre le lien, ou scanne le QR de la pièce avec l'appareil photo.

- Glisse pour regarder. Touche un cercle au sol pour avancer.
- Pousse le curseur vers **Plan** pour faire apparaître l'électricité dans la photo, puis les murs du modèle.
- Touche un appareil pour lire son type, son circuit et sa hauteur d'axe.
- **Mesurer** : touche deux points. La mesure se fait sur le modèle, pas sur la photo.
- **Maquette** et **Plan** montrent l'étage. Touche un nom de pièce pour y entrer.

La photo montre le chantier le jour de la prise de vue. Elle ne se met pas à jour toute seule.

Un cercle jaune entoure ce qui est **à poser**, un cercle rouge ce qui est **à déposer**. Dans **Calques**, décoche **Existant** pour ne voir que le travail à faire. Une hauteur suivie de « environ » est lue sur la photo : mesure avant de percer.

## Relevé sur photos (releve.html)

Tu n'as ni plan ni maquette. Tu fais des photos 360°, tu touches les angles, tu obtiens la maquette et la visite.

### Sur place

1. Prends une caméra 360° sur trépied, ou une application qui fait une vraie photo sphère 360° (image deux fois plus large que haute).
2. Mets l'objectif à une hauteur connue, 1.50 m. Garde la même partout.
3. Une photo au milieu de chaque pièce, portes ouvertes. Deux ou trois si la pièce dépasse 5 m, est en L, ou est encombrée.
4. Mesure un mur par pièce au laser, et la hauteur de plafond. Note-les.
5. Cage d'escalier : une photo par palier. Mesure la hauteur entre paliers.

Le panoramique de l'iPhone n'est pas une photo 360° : il coupe le sol et le plafond. Il s'importe, mais les cotes sont moins sûres.

### Dans l'outil

1. **Ajouter la première photo**. Si les murs penchent : **Photo penchée**, puis le haut et le bas de deux arêtes verticales sur deux murs différents.
2. **Angles** : fais le tour et touche chaque angle au sol. Zoome, un pixel compte. Angle caché par un meuble : touche-le au plafond. Puis **Plafond**, au-dessus d'un angle dont tu vois le sol.
3. **Portes** : touche un coin en bas, puis le coin opposé en haut. Dans **Donne sur**, choisis la porte de la pièce voisine. Les pièces s'assemblent.
4. **Appareils** : choisis la famille et l'état (existant, à poser, à déposer), puis touche l'endroit. Pour ce qui est à poser, saisis la hauteur d'axe.
5. **Tracés** : touche chaque changement de direction du tube.
6. **Plan** : touche un mur, donne sa cote au laser. Toute la pièce se recale. Pour un palier, saisis le niveau du sol.
7. **Voir la visite**, puis **Enregistrer**. Le fichier `.zip` contient le relevé et les photos.

### Ce que ça vaut

- Quelques centimètres sur une pièce de 4 m avec une bonne photo. L'erreur grandit vite avec la distance.
- C'est assez pour comprendre, préparer et compter. Pas pour commander une pièce sur mesure ni percer sans contrôler.
- Les meubles sont peints sur les murs et le sol, ils n'ont pas de volume. Les marches d'escalier ne sont pas modélisées.
- L'outil ne reconnaît rien tout seul. Un appareil non pointé n'existe pas dans la maquette.

Demande l'accord de l'occupant avant de partager les photos d'un logement. Ne mets jamais un lieu réel dans ce dépôt, il est public.

### Mettre une visite en ligne

`node scripts/publier-visite.mjs <dossier du .zip ouvert> <sortie>` prépare un dossier autonome avec cette seule visite.

### Préparer une visite sur un modèle existant (au bureau)

1. Prends les photos avec une caméra 360°, sur trépied, une à trois par pièce. Note l'emplacement sur le plan.
2. Mets le modèle GLB et un `visite.json` dans `public/visites/<nom>/`. Pars de celui de `demo`.
3. Ouvre `visite.html?v=<nom>&reglage`. Ajoute les points, choisis la photo de chacun.
4. Tourne le sens de la photo jusqu'à ce que les angles de murs tombent sur ceux du modèle. Règle la hauteur et la position.
5. Enregistre `visite.json` et range-le avec les photos à côté du modèle.

Refais les photos à chaque étape de chantier. Une vieille photo trompe plus qu'elle n'aide.

## Notes

Avec un élément sélectionné, **Noter cet élément**. Écris, ou prends une photo. Les notes restent sur la tablette.

**Exporter PDF** donne la liste. **Exporter BCF** donne un fichier `.bcfzip` avec le texte et la photo, lisible par les outils BIM qui ouvrent le BCF 2.1.

## Si ça ne s'affiche pas

- Fichier `.gltf` accompagné d'un `.bin` : exporte un seul `.glb` depuis ton logiciel.
- IFC très gros : convertis-le au bureau avec `node scripts/ifc-to-glb.mjs`, et n'emporte que l'électricité.
- La page reste blanche : reviens en Wi-Fi une fois, rouvre Repère, puis retourne sur le chantier.
