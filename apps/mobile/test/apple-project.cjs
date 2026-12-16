const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const xcode = require("xcode");
const root = path.resolve(__dirname, "../ios");
const project = path.join(root, "TCGerPreview.xcodeproj/project.pbxproj");
const objects = xcode.project(project).parseSync().hash.project.objects;
const clean = (value) => value.replaceAll('"', "");
const targets = Object.entries(objects.PBXNativeTarget).filter(
  ([, t]) => t.name,
);
const target = (name) => targets.find(([, t]) => clean(t.name) === name);
const [, app] = target("TCGerPreview");
const [widgetId, widget] = target("TCGerPreviewWidgets");
assert.ok(
  app.dependencies.some(
    ({ value }) => objects.PBXTargetDependency[value].target === widgetId,
  ),
);
assert.doesNotMatch(fs.readFileSync(project, "utf8"), / = undefined;/);
function phase(t, name) {
  return t.buildPhases.flatMap(({ value }) =>
    (objects["PBX" + name + "BuildPhase"]?.[value]?.files ?? []).map((f) => {
      const build = objects.PBXBuildFile[f.value];
      return clean(objects.PBXFileReference[build.fileRef].path);
    }),
  );
}
const sources = phase(app, "Sources");
const widgetSources = phase(widget, "Sources");
const resources = phase(app, "Resources");
assert.deepEqual(phase(app, "CopyFiles"), ["TCGerPreviewWidgets.appex"]);
const checkFiles = (files, folder, prefix) => {
  const expected = fs
    .readdirSync(path.resolve(__dirname, "../../../mobile-apps/ios/TCGer", folder), {
      recursive: true,
    })
    .filter((f) => f.endsWith(".swift") && f !== "TCGerApp.swift");
  for (const file of expected)
    assert.ok(files.includes(prefix + "/" + file), file);
  assert.equal(new Set(files).size, files.length);
  for (const file of files.filter((f) => f.startsWith(prefix + "/"))) {
    const text = fs.readFileSync(path.resolve(root, file), "utf8");
    assert.doesNotMatch(
      text,
      /group\.firstform\.TCGer\.shared|tcger:\/\//,
      file,
    );
    if (prefix === "TCGerSupport") assert.doesNotMatch(text, /^@main\b/m, file);
  }
};
checkFiles(sources, "TCGer", "TCGerSupport");
const registry = require("../../../mobile-parity/features.json");
for (const { id, ios } of registry.features) {
  const file = ios.implementation.path.replace(
    "mobile-apps/ios/TCGer/TCGer/",
    "TCGerSupport/",
  );
  assert.ok(sources.includes(file), "Missing registered iOS source for " + id);
  assert.ok(
    fs.readFileSync(path.join(root, file), "utf8").includes('"' + id + '"'),
    "Missing declaration for " + id,
  );
}
console.log(
  "Verified source inclusion for",
  registry.features.length,
  "iOS registrations.",
);
checkFiles(widgetSources, "TCGerWidgets", "TCGerPreviewWidgets");
for (const ext of ["swift", "m"])
  assert.ok(sources.includes("TCGerSupport/LibraryBridge." + ext));
assert.equal(
  resources.filter((file) => file.endsWith("PrivacyInfo.xcprivacy")).length,
  1,
);
assert.equal(
  phase(widget, "Resources").filter((file) =>
    file.endsWith("PrivacyInfo.xcprivacy"),
  ).length,
  1,
);
const models = sources.filter((f) => f.endsWith(".mlpackage"));
assert.equal(models.length, 3);
for (const model of models)
  assert.ok(fs.existsSync(path.resolve(root, model, "Manifest.json")));
for (const required of [
  "PackOpening.bundle",
  "system-guides.json",
  "TCGerArt.xcassets",
  "CardsIndexVectors.bin",
  "CardsIndexMetadata.json",
  "CardsIndexVectors-arcface.bin",
]) {
  const file = resources.find((f) => path.basename(f) === required);
  assert.ok(file && fs.existsSync(path.resolve(root, file)), required);
}
for (const t of [app, widget]) {
  const configs =
    objects.XCConfigurationList[t.buildConfigurationList].buildConfigurations;
  for (const { value } of configs) {
    const settings = objects.XCBuildConfiguration[value].buildSettings;
    assert.equal(settings.IPHONEOS_DEPLOYMENT_TARGET, "26.0");
    const entitlement = path.join(root, clean(settings.CODE_SIGN_ENTITLEMENTS));
    assert.match(
      fs.readFileSync(entitlement, "utf8"),
      /group\.com\.ahmadjalil\.tcger\.preview</,
    );
    if (t === app)
      assert.match(
        settings.SWIFT_ACTIVE_COMPILATION_CONDITIONS,
        /TCGER_SHARED_PREVIEW/,
      );
  }
}
console.log(
  "Verified iOS project structure with",
  sources.length,
  "app sources and models,",
  widgetSources.length,
  "widget sources and",
  resources.length,
  "resources.",
);
