export const CATEGORIES = [
  { id: "prise", label: "Prises", tone: "elec" },
  { id: "interrupteur", label: "Interrupteurs", tone: "elec" },
  { id: "luminaire", label: "Luminaires", tone: "elec" },
  { id: "chemin", label: "Chemins de câbles", tone: "elec" },
  { id: "tableau", label: "Tableaux", tone: "elec" },
  { id: "mur", label: "Murs", tone: "gros" },
  { id: "dalle", label: "Dalles et toits", tone: "gros" },
  { id: "limite", label: "Limites de pièce", tone: "gros" },
  { id: "autre", label: "Autres", tone: "autre" },
];

export const SWATCH = {
  prise: "#ff8a3d",
  interrupteur: "#ffd23f",
  luminaire: "#fff1c9",
  chemin: "#b7c4ce",
  tableau: "#ff5a36",
  mur: "#c5d0d6",
  dalle: "#8e9aa1",
  limite: "#3ddcff",
  autre: "#d0d4d8",
};

export const ELECTRICAL = new Set(["prise", "interrupteur", "luminaire", "chemin", "tableau"]);

const LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

export function categoryLabel(id) {
  return LABELS[id] || "Autres";
}

/**
 * Map an IFC entity to a site category. Names win over generic flow types,
 * so a proxy named "prise" stays a socket and a radiator does not.
 */
export function categoryFor({ typeName = "", name = "", objectType = "", props = {} } = {}) {
  const blob = `${typeName} ${name} ${objectType} ${Object.values(props).join(" ")}`.toUpperCase();
  const type = typeName.toUpperCase();

  if (type.includes("OUTLET") || /PRISE|SOCKET|STECKDOSE|T13|T23/.test(blob)) return "prise";
  if (type.includes("SWITCHING") || /INTERRUPTEUR|\bSWITCH\b/.test(blob)) return "interrupteur";
  if (
    type.includes("LIGHTFIXTURE") ||
    type.includes("LAMP") ||
    /LUMINAIRE|LEUCHTE|DOWNLIGHT|SPOT/.test(blob)
  ) {
    return "luminaire";
  }
  if (type.includes("CABLECARRIER") || type.includes("CABLESEGMENT") || /CHEMIN DE C|CABLE TRAY|KABELPRITSCHE|CHEMIN_CABLE/.test(blob)) {
    return "chemin";
  }
  if (
    type.includes("ELECTRICDISTRIBUTION") ||
    type.includes("JUNCTIONBOX") ||
    /TABLEAU|VERTEILER|DISTRIBUTION BOARD/.test(blob)
  ) {
    return "tableau";
  }
  if (type.includes("WALL")) return "mur";
  if (type.includes("SLAB") || type.includes("ROOF") || type.includes("COVERING")) return "dalle";
  if (type.includes("SPACE") || type.includes("BUILDINGSTOREY")) return "limite";
  return "autre";
}

/** Device type from the name or the properties: "T13", "T23"… Null when the file does not say. */
export function deviceType({ name = "", type = "", tag = "", props = {} } = {}) {
  const blob = `${name} ${type} ${tag} ${Object.values(props).join(" ")}`;
  const match = blob.match(/\bT\s?(13|23)\b/i);
  return match ? `T${match[1]}` : null;
}
