package expo.modules.tcgerscanner

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class TCGerScannerModule : Module() {
    private val scanner = lazy { Scanner(requireNotNull(appContext.reactContext).applicationContext) }

    override fun definition() = ModuleDefinition {
        Name("TCGerScanner")
        AsyncFunction("diagnostics") Coroutine { install: String?, verify: Boolean ->
            scanner.value.diagnostics(install, verify)
        }
        AsyncFunction("recognize") Coroutine { uri: String, game: String, hint: String ->
            scanner.value.recognize(uri, game, hint)
        }
        AsyncFunction("scanFooter") Coroutine { uri: String ->
            val bytes = scanner.value.footerInput(uri)
            com.ahmadjalil.tcger.data.scanner.OnDeviceCardTextRecognizer().readFooter(bytes)
        }
        AsyncFunction("crop") Coroutine { uri: String, points: List<Double> ->
            scanner.value.crop(uri, points)
        }
        OnDestroy {
            if (scanner.isInitialized()) {
                CoroutineScope(Dispatchers.IO).launch { scanner.value.close() }
            }
        }
    }
}
