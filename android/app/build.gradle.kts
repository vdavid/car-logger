import org.gradle.api.DefaultTask
import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.FileSystemOperations
import org.gradle.api.tasks.InputFiles
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.Properties
import javax.inject.Inject

plugins {
    id("com.android.application")
}

/** Empty when the file is missing: the app then has no debug server, and `scripts/car.sh` can't reach it. */
val debugToken: String = rootProject.file("debug-token.txt").let { file ->
    val token = if (file.exists()) file.readText().trim() else ""
    require(token.isEmpty() || Regex("[0-9a-f]{64}").matches(token)) {
        "android/debug-token.txt is malformed. Make a new one: openssl rand -hex 32 > debug-token.txt"
    }
    if (token.isEmpty()) logger.warn("No android/debug-token.txt: this build has no debug server")
    token
}

/** What's true for one owner only. The file is optional, and so is each line in it; `local.settings.example` lists them. */
val localSettings = Properties().apply {
    rootProject.file("local.settings").takeIf { it.exists() }?.reader()?.use(::load)
}
fun localSetting(name: String) = localSettings.getProperty(name).orEmpty().trim()

val serverUrl: String = localSetting("serverUrl").trimEnd('/').also {
    require(it.isEmpty() || Regex("https://[A-Za-z0-9.:/_-]+").matches(it)) { "serverUrl in android/local.settings should start with https://" }
    if (it.isEmpty()) logger.warn("No serverUrl in android/local.settings: this build won't upload")
}

/** Where the owner's CRM answers `/api/v1/car/phone`. Without it or its token, the app never mentions maintenance, costs, or a CRM. */
val crmUrl: String = localSetting("crmUrl").trimEnd('/').also {
    require(it.isEmpty() || Regex("https://[A-Za-z0-9.:/_-]+").matches(it)) { "crmUrl in android/local.settings should start with https://" }
}

/** A reading taken from the dashboard, and when. 0 without one: the first reading then passes unchecked. */
val baselineKm: Int = localSetting("odometerBaselineKm").ifEmpty { "0" }.toInt()
val baselineTs: Long = localSetting("odometerBaselineAt").let { if (it.isEmpty()) Instant.EPOCH else OffsetDateTime.parse(it).toInstant() }.toEpochMilli()

/** Empty when the file is missing: the app then keeps everything and says that uploads are off. */
val uploadToken: String = rootProject.file("upload-token.txt").let { file ->
    val token = if (file.exists()) file.readText().trim() else ""
    require(Regex("[A-Za-z0-9._~+/=-]*").matches(token)) {
        "android/upload-token.txt should hold the server's write token and nothing else"
    }
    if (token.isEmpty()) logger.warn("No android/upload-token.txt: this build won't upload")
    token
}

/** Opens that one page of the CRM and nothing else. */
val crmCarToken: String = rootProject.file("crm-car-token.txt").let { file ->
    val token = if (file.exists()) file.readText().trim() else ""
    require(Regex("[A-Za-z0-9._~+/=-]*").matches(token)) {
        "android/crm-car-token.txt should hold the CRM's car token and nothing else"
    }
    if (token.isEmpty() && crmUrl.isNotEmpty()) logger.warn("No android/crm-car-token.txt: this build won't show the CRM's car data")
    if (token.isNotEmpty() && crmUrl.isEmpty()) logger.warn("No crmUrl in android/local.settings: this build won't show the CRM's car data")
    token
}

android {
    namespace = "com.veszelovszki.car"
    compileSdk { version = release(37) }
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.veszelovszki.car"
        minSdk = 36
        targetSdk = 36
        versionCode = 29
        versionName = "0.18.0"
        buildConfigField("String", "DEBUG_TOKEN", "\"$debugToken\"")
        buildConfigField("String", "BUILT", "\"${LocalDate.now()}\"")
        buildConfigField("String", "UPLOAD_TOKEN", "\"$uploadToken\"")
        buildConfigField("String", "SERVER_URL", "\"$serverUrl\"")
        buildConfigField("String", "CRM_URL", "\"$crmUrl\"")
        buildConfigField("String", "CRM_CAR_TOKEN", "\"$crmCarToken\"")
        buildConfigField("int", "ODOMETER_BASELINE_KM", "$baselineKm")
        buildConfigField("long", "ODOMETER_BASELINE_TS", "${baselineTs}L")
    }

    buildFeatures { buildConfig = true }

    // Packed already, and read many times faster if nobody packs them again.
    androidResources { noCompress += "pack" }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    testOptions { unitTests.isIncludeAndroidResources = true }
}

/** Puts the catalog at `signals.json`, the private one, when there is one, at `private-signals.json`, and the built UI, the same, under `ui/`. */
abstract class BundleSharedAssets : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val catalog: ConfigurableFileCollection
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val privateCatalog: ConfigurableFileCollection
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val privateDiscovery: ConfigurableFileCollection
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val ui: ConfigurableFileCollection
    @get:OutputDirectory abstract val output: DirectoryProperty
    @get:Inject abstract val files: FileSystemOperations

    @TaskAction fun copy() {
        files.sync {
            into(output)
            from(catalog)
            from(privateCatalog) { rename { "private-signals.json" } }
            from(privateDiscovery) { rename { "private-discovery.json" } }
            from(ui) { into("ui") }
        }
        if (ui.none { it.name == "index.html" }) logger.warn("No ui/dist: the app shows its plain page")
    }
}

val bundleSharedAssets = tasks.register<BundleSharedAssets>("bundleSharedAssets") {
    catalog.from(rootProject.file("../catalog/signals.json"))
    privateCatalog.from(rootProject.file("../catalog/private/signals.json"))
    privateDiscovery.from(rootProject.file("../catalog/private/discovery.json"))
    ui.from(rootProject.fileTree("../ui/dist"))
}

androidComponents {
    onVariants { it.sources.assets?.addGeneratedSourceDirectory(bundleSharedAssets, BundleSharedAssets::output) }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("com.google.android.gms:play-services-location:21.4.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")
}

// Tests run with the real tokens in BuildConfig. This keeps them off the real server, whatever they do.
tasks.withType<Test>().configureEach {
    systemProperty("https.proxyHost", "127.0.0.1")
    systemProperty("https.proxyPort", "9")
    systemProperty("http.nonProxyHosts", "127.0.0.1|localhost|*.maven.org")
}
