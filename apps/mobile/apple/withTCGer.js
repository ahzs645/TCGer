// Include the maintained Swift implementations in the Expo app. Only the Expo
// delegate owns startup. Keep all generated files inside the ignored iOS tree.
const fs = require("node:fs");
const path = require("node:path");
const {
  withXcodeProject,
  withPodfileProperties,
  withEntitlementsPlist,
  withInfoPlist,
} = require("expo/config-plugins");
const extension = "TCGerPreviewWidgets";
const suite = "group.com.ahmadjalil.tcger.preview";
const original = path.resolve(__dirname, "../../../mobile-apps/ios/TCGer");
const scheme = "tcger-preview";
const generated = "TCGerSupport";
const deploymentTarget = "26.0";

function files(folder) {
  return fs
    .readdirSync(folder, { recursive: true })
    .filter((name) => name.endsWith(".swift"))
    .sort();
}

function copySources(root, from, destination) {
  return files(from)
    .filter((file) => file !== "TCGerApp.swift")
    .map((file) => {
      const relative = path.join(destination, file);
      const output = path.join(root, relative);
      fs.mkdirSync(path.dirname(output), { recursive: true });
      const source = fs
        .readFileSync(path.join(from, file), "utf8")
        .replaceAll("group.firstform.TCGer.shared", suite)
        .replaceAll("tcger://", scheme + "://")
        .replaceAll('scheme == "tcger"', 'scheme == "' + scheme + '"');
      fs.writeFileSync(output, source);
      return relative;
    });
}
function settings(project, target, values) {
  const configs =
    project.pbxXCConfigurationList()[target.buildConfigurationList];
  for (const { value } of configs.buildConfigurations) {
    Object.assign(
      project.pbxXCBuildConfigurationSection()[value].buildSettings,
      values,
    );
  }
}
function install(project, root, bundle) {
  const host = project.getFirstTarget();
  const app = host.firstTarget;
  const group =
    project.findPBXGroupKey({ name: generated }) ||
    (() => {
      const item = project.addPbxGroup([], generated);
      project.addToPbxGroup(
        item.uuid,
        project.getFirstProject().firstProject.mainGroup,
      );
      return item.uuid;
    })();
  const objects = project.hash.project.objects;
  // node-xcode only links the extension when these optional sections exist.
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};
  const targets = Object.entries(project.pbxNativeTargetSection());
  let widgetId = targets.find(
    ([, value]) => value.name?.replaceAll('"', "") === extension,
  )?.[0];
  if (!widgetId) {
    widgetId = project.addTarget(
      extension,
      "app_extension",
      extension,
      bundle + ".widgets",
    ).uuid;
    for (const phase of ["Sources", "Resources", "Frameworks"]) {
      project.addBuildPhase([], "PBX" + phase + "BuildPhase", phase, widgetId);
    }
  }
  if (
    !app.dependencies.some(
      ({ value }) => objects.PBXTargetDependency[value]?.target === widgetId,
    )
  ) {
    project.addTargetDependency(host.uuid, [widgetId]);
  }
  const common = {
    IPHONEOS_DEPLOYMENT_TARGET: deploymentTarget,
    SWIFT_VERSION: "5.0",
    SWIFT_APPROACHABLE_CONCURRENCY: "YES",
    TARGETED_DEVICE_FAMILY: '"1,2"',
  };
  settings(project, app, {
    ...common,
    SWIFT_ACTIVE_COMPILATION_CONDITIONS: '"$(inherited) TCGER_SHARED_PREVIEW"',
    SWIFT_DEFAULT_ACTOR_ISOLATION: "MainActor",
  });
  settings(project, project.pbxNativeTargetSection()[widgetId], {
    ...common,
    CODE_SIGN_ENTITLEMENTS: extension + "/Widget.entitlements",
    INFOPLIST_FILE: extension + "/Info.plist",
    PRODUCT_BUNDLE_IDENTIFIER: bundle + ".widgets",
    APPLICATION_EXTENSION_API_ONLY: "YES",
    CURRENT_PROJECT_VERSION: "1",
    MARKETING_VERSION: "0.1.0",
    GENERATE_INFOPLIST_FILE: "NO",
  });
  const swift = copySources(root, path.join(original, "TCGer"), generated);
  const widgets = copySources(
    root,
    path.join(original, "TCGerWidgets"),
    extension,
  );
  for (const file of ["LibraryBridge.swift", "LibraryBridge.m"]) {
    fs.copyFileSync(
      path.join(__dirname, file),
      path.join(root, generated, file),
    );
    swift.push(generated + "/" + file);
  }
  for (const file of swift)
    project.addSourceFile(file, { target: host.uuid }, group);
  for (const file of widgets)
    project.addSourceFile(file, { target: widgetId }, group);
  fs.copyFileSync(
    path.join(original, "TCGerWidgets-Info.plist"),
    path.join(root, extension, "Info.plist"),
  );
  fs.writeFileSync(
    path.join(root, extension, "Widget.entitlements"),
    fs
      .readFileSync(path.join(original, "TCGerWidgets.entitlements"), "utf8")
      .replaceAll("group.firstform.TCGer.shared", suite),
  );
  fs.copyFileSync(
    path.join(original, "TCGerWidgets/PrivacyInfo.xcprivacy"),
    path.join(root, extension, "PrivacyInfo.xcprivacy"),
  );
  project.addResourceFile(
    extension + "/PrivacyInfo.xcprivacy",
    { target: widgetId },
    group,
  );

  const catalog = generated + "/TCGerArt.xcassets";
  fs.cpSync(
    path.join(original, "TCGer/Assets.xcassets"),
    path.join(root, catalog),
    {
      recursive: true,
      filter: (file) =>
        !file.endsWith("AppIcon.appiconset") &&
        !file.endsWith("AccentColor.colorset"),
    },
  );
  project.addResourceFile(catalog, { target: host.uuid }, group);
  const resources = path.join(original, "TCGer/Resources");
  for (const item of [
    "PackOpening.bundle",
    "Guides/system-guides.json",
    ...fs
      .readdirSync(path.join(resources, "ScanIndex"))
      .filter((x) => /\.(mlpackage|json|bin)$/.test(x))
      .map((x) => "ScanIndex/" + x),
  ]) {
    const file = path.relative(root, path.join(resources, item));
    if (item.endsWith(".mlpackage")) {
      project.addSourceFile(
        file,
        { target: host.uuid, lastKnownFileType: "folder.mlpackage" },
        group,
      );
    } else {
      project.addResourceFile(file, { target: host.uuid }, group);
    }
  }
  // Avoid a literal "undefined" group directory and conflicting file type
  // overrides in the OpenStep file written by Expo's xcode package.
  delete objects.PBXGroup[group].path;
  for (const ref of Object.values(objects.PBXFileReference)) {
    if (typeof ref !== "object") continue;
    for (const key of [
      "fileEncoding",
      "lastKnownFileType",
      "explicitFileType",
    ]) {
      if (ref[key] == null || ref[key] === "undefined") delete ref[key];
    }
    if (ref.lastKnownFileType === "unknown") {
      const ext = path.extname(ref.path.replaceAll('"', ""));
      ref.lastKnownFileType =
        { ".xcprivacy": "text.xml", ".json": "text.json" }[ext] ?? "file";
    }
  }
  return project;
}
module.exports = function withTCGer(config) {
  config.ios.privacyManifests = require("@expo/plist").default.parse(
    fs.readFileSync(path.join(original, "TCGer/PrivacyInfo.xcprivacy"), "utf8"),
  );
  config = withInfoPlist(config, (c) => {
    Object.assign(c.modResults, {
      TCGerCatalogBaseURL: "https://assets.tcger.ahmadjalil.com/catalogs",
      TCGerPackAssetBaseURL: "https://assets.tcger.ahmadjalil.com",
      TCGerScannerAssetBaseURL:
        "https://assets.tcger.ahmadjalil.com/ios/scan-assets",
      NSLocalNetworkUsageDescription: "Connect to your local TCGer server.",
      NSFaceIDUsageDescription:
        "Authenticate before opening your TCGer library.",
    });
    return c;
  });
  config = withEntitlementsPlist(config, (c) => {
    c.modResults["com.apple.security.application-groups"] = [suite];
    return c;
  });
  config = withPodfileProperties(config, (c) => {
    c.modResults["ios.deploymentTarget"] = deploymentTarget;
    return c;
  });
  return withXcodeProject(config, (c) => {
    install(
      c.modResults,
      c.modRequest.platformProjectRoot,
      c.ios.bundleIdentifier,
    );
    return c;
  });
};
