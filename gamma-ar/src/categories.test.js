import assert from "node:assert/strict";
import test from "node:test";
import { categoryFor } from "./categories.js";

test("electrical types map before generic flow", () => {
  assert.equal(categoryFor({ typeName: "IFCOUTLET" }), "prise");
  assert.equal(categoryFor({ typeName: "IFCSWITCHINGDEVICE" }), "interrupteur");
  assert.equal(categoryFor({ typeName: "IFCLIGHTFIXTURE" }), "luminaire");
  assert.equal(categoryFor({ typeName: "IFCCABLECARRIERSEGMENT" }), "chemin");
  assert.equal(categoryFor({ typeName: "IFCELECTRICDISTRIBUTIONBOARD" }), "tableau");
});

test("names rescue proxies and keep radiators out of the sockets", () => {
  assert.equal(
    categoryFor({ typeName: "IFCBUILDINGELEMENTPROXY", name: "Prise T13 cuisine" }),
    "prise",
  );
  assert.equal(categoryFor({ typeName: "IFCAIRTERMINAL", name: "Radiateur salon" }), "autre");
  assert.equal(categoryFor({ typeName: "IFCFLOWTERMINAL", name: "Luminaire suspension" }), "luminaire");
});

test("structure stays structure", () => {
  assert.equal(categoryFor({ typeName: "IFCWALLSTANDARDCASE" }), "mur");
  assert.equal(categoryFor({ typeName: "IFCSLAB" }), "dalle");
  assert.equal(categoryFor({ typeName: "IFCSPACE" }), "limite");
});
