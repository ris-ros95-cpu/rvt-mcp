# Repère iOS (squelette, non testé)

**État : jamais compilé, jamais lancé.** Ce dossier a été écrit sur une machine Linux, sans Xcode ni iPad. Ne le présentez pas comme fonctionnel avant un essai réel.

## Pourquoi ce dossier

Safari sur iPad ne donne pas la position de la tablette à une page web. La page peut tourner avec le gyroscope, elle ne peut pas suivre vos pas. ARKit le fait. Ce squelette reprend le calage deux coins de `src/align.js` dans une app native, pour que le plan reste sur les coins quand on marche.

## Ce qu'il fait (sur le papier)

1. Ouvre le USDZ exporté par Repère (bouton « AR iPhone / iPad » après avoir choisi les deux coins du plan). Le fichier est en coordonnées du plan, en mètres, avec deux piquets : `Piquet_A` (2 m) et `Piquet_B` (1,2 m).
2. Repère les piquets par leur taille, pas par leur nom (l'exporteur USDZ ne garde pas les noms) : 2 m de haut pour A, 1,2 m pour B. Leur base est le coin A et le coin B du plan.
3. Demande de toucher le sol sur le coin réel A, puis B (raycast ARKit sur plan horizontal).
4. Calcule le lacet et la translation avec `Align.swift`, copie de `src/align.js`. Échelle 1, pas d'étirement. Affiche l'écart de distance.
5. Pose le modèle sur une ancre monde. ARKit suit les pas.

## Construire

```bash
brew install xcodegen
cd gamma-ar/ios
xcodegen generate
open Repere.xcodeproj
```

Choisissez votre équipe de signature, branchez l'iPad, lancez. iOS 17 minimum.

## À vérifier au premier essai

- La détection des piquets par taille (`findPoles`) : vérifier que les deux piquets sont trouvés. Un message d'erreur sinon.
- Le signe du lacet : poser A puis B, vérifier que B tombe sur le petit piquet. Si le plan part en miroir, comparer avec `src/align.test.js`.
- La dérive sur 10 m de marche dans une pièce vide (murs blancs = peu de repères visuels pour ARKit).

Pas de recalage par un coin, pas de QR, pas de notes dans ce squelette.
