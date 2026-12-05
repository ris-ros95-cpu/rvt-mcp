# Alignement

Le plan est en mètres. Repère le pose par une rotation autour de la verticale et un déplacement. Il ne change pas l'échelle : un écart entre la distance des deux coins sur le plan et la distance des deux coins sur le chantier est affiché, il n'est pas « corrigé » en étirant le modèle.

## Repère

Y est la hauteur. X et Z sont le sol. L'origine du modèle démo est le coin intérieur sud-ouest, au sol fini (le point nommé **Point zéro**).

## Deux points

Soient A et B deux points du modèle (repère local) et A′ et B′ les mêmes coins dans la pièce (repère du chantier).

1. Angle du vecteur horizontal B − A, puis de B′ − A′. Le lacet (yaw) est la différence.
2. La translation place A sur A′ après cette rotation.
3. La hauteur est celle de A′. B peut être plus haut : on ne bascule pas le plan (pas de tangage). Les deux coins doivent donc être à peu près à la même hauteur, typiquement deux angles au sol.

Le calcul est dans `src/align.js` (`alignYaw`, `composeAlignment`). Les corrections manuelles tournent et glissent autour du premier coin, toujours à l'échelle 1.

En dessous de 20 cm entre les deux coins, le calage est refusé : l'angle serait instable.

**Inverser le sens** ajoute 180° autour du premier coin. Le premier coin ne bouge pas, le plan passe de l'autre côté.

**Recaler** garde les deux coins du plan et redemande seulement les deux coins réels. C'est la correction de dérive : tu ne rechoisis pas le modèle, tu reposes les coins au sol.

**Recaler un coin** ne demande qu'un point : le coin A du plan vient sur le point touché au sol. Le lacet et l'inversion ne changent pas. Le plan glisse, il ne tourne pas. C'est la correction à faire après quelques pas.

**Le QR, après un calage**, ne change que la position : l'origine du plan vient sur la feuille. Le lacet reste. Le lacet de la feuille v2 n'est lu qu'au premier placement, quand il n'y a pas encore de calage. Une feuille inclinée ne bloque donc plus une correction de position.

## Caméra et suivi

Trois cas, détectés au démarrage (`src/tracking.js`, `trackingMode`) :

| Cas | Appareil | Ce que fait le plan |
| --- | --- | --- |
| `suivi` | WebXR `immersive-ar` (Android Chrome) | Reste sur les coins quand on marche. |
| `rotation` | Gyroscope seul (Safari iPad / iPhone) | Juste à l'endroit du calage. Décroche dès qu'on se déplace. |
| `aucun` | Ordinateur | Calage dans la vue 3D. |

En `rotation`, la caméra reste à la position du calage (hauteur des yeux réglable, 1,60 m par défaut) et seule la rotation suit le gyroscope. Les touches sur l'écran lancent un rayon jusqu'au sol y = 0. Repère n'invente pas de translation : l'accéléromètre d'une tablette dérive de plusieurs mètres en quelques secondes si on l'intègre.

L'accéléromètre sert seulement à **détecter** la marche (`createMoveDetector`) : au moins 3 pics d'accélération linéaire au-dessus de 1,3 m/s² en 2 s. Tenir la tablette ou tourner sur place reste sous ce seuil. Quand la marche est détectée après un calage, l'écran propose de revenir au point de calage ou de recaler.

Le mode WebXR (`AR suivi du déplacement`) utilise la détection de plan du téléphone. Le viseur jaune est le point touché au sol. Il faut avoir choisi les deux coins du plan avant d'entrer dans ce mode. Les coins réels sont reposés dans l'AR : le repère WebXR n'est pas celui de la caméra simple.

Le USDZ (`AR iPhone / iPad`) est écrit en coordonnées du plan, sans le calage (Quick Look pose lui-même le fichier). Il contient `Piquet_A` (2 m) et `Piquet_B` (1,2 m) sur les deux coins du plan, pour un calage à la main dans Quick Look. Le lien ajoute `#allowsContentScaling=0` : le pincement ne change pas la taille. La précision dépend de la main de l'utilisateur, pas d'un calcul.

Le dossier `ios/` contient un squelette ARKit qui refait le calage deux coins en natif. Il n'a jamais été compilé.

Le QR déplace l'origine du modèle sur le point de sol vu au centre du QR. Deux formats :

- `repere:zero:v1` (feuilles déjà imprimées) : seule l'origine bouge. Le lacet ne change pas.
- `repere:zero:v2` (feuille actuelle, avec la flèche « +X du plan ») : le bord haut du QR est l'axe +X. Repère projette les quatre coins sur le sol. Il en tire le lacet, à condition que les bords haut et bas soient d'accord à 10° près. Au-delà, la feuille est trop inclinée, le lacet reste celui d'avant, et Repère le dit.

Le lacet mesuré dépend du champ de vision de la caméra, que Repère ne connaît pas encore. Sur une simulation avec une feuille de taille réaliste, il s'écarte d'environ 6° d'une rotation de 30°. Non vérifié sur une vraie tablette : à contrôler avec la feuille à plat avant de s'y fier.

## Fichiers IFC

web-ifc fournit une géométrie déjà en Y vers le haut. Les familles sont classées par le type IFC, puis par le nom (une prise nommée ainsi reste une prise même si le type est un proxy). Les jeux de propriétés sont lus quand ils sont portés par `IfcRelDefinesByProperties` : circuit, hauteur, local, et le reste de la fiche.

La lecture se fait dans un worker (`src/ifc-worker.js`) : l'onglet reste réactif, et la barre affiche « Lecture du IFC… i / n ». Les meshes sont construits ensuite sur le fil principal (`src/ifc-scene.js`).

Un IfcSpace est rangé dans **Limites de pièce**, masqué par défaut : il remplit la pièce et cache le reste. Case « Pièces pleines (IfcSpace) » pour l'afficher. web-ifc ne renvoie pas les espaces dans son flux : Repère les lit un par un.

Si le fichier a des `IfcBuildingStorey`, le menu **Étage** filtre le plan par niveau, trié par altitude. Un élément sans étage est masqué quand un étage est choisi.

## QR de pièce

Format `repere:room:v1:<GlobalId>`, où le GlobalId est celui de l'IfcSpace. Le GlobalId ne change pas à une nouvelle version du nom de la pièce, s'il est gardé à l'export. Une pièce inconnue dans le fichier ouvert est refusée avec un message. Le scan ne change ni le calage ni le lacet.

## Fiche électrique

Type, circuit, local, étage, hauteur d'axe et repère sont lus dans le fichier. À défaut, la hauteur d'axe est mesurée sur le modèle (centre de la boîte moins altitude du niveau), et le local est la pièce qui contient ce centre. Ces mesures ne dépendent pas du calage. « Hauteur calée » reste la hauteur dans la pièce après calage.
