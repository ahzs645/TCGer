package com.ahmadjalil.tcger.data.scanner.model

import com.ahmadjalil.tcger.data.gamepackage.InstalledGamePackage
import java.net.URI

/** The standalone app can also supply scanner manifests from installed game packages. */
fun ScannerAssetStore.setGamePackages(packages: List<InstalledGamePackage>) {
    setPackageSources(packages.filter { it.manifest.scanner?.android != null }
        .groupBy { it.manifest.game.id }
        .filterValues { it.size == 1 }
        .mapValues { (_, entries) ->
            val source = entries.single()
            val asset = source.manifest.scanner!!.android!!.manifest
            val url = URI(source.sourceUrl).resolve(asset.url).toString()
            url to ScannerAssetManifestFile("manifest.json", asset.bytes, asset.sha256)
        })
}
