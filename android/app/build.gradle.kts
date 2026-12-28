import org.gradle.api.DefaultTask
import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.FileSystemOperations
import org.gradle.api.tasks.InputFiles
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction
import java.time.LocalDate
import javax.inject.Inject

plugins {
    id("com.android.application")
}

val debugToken: String = rootProject.file("debug-token.txt").let { file ->
    val token = if (file.exists()) file.readText().trim() else ""
    require(Regex("[0-9a-f]{64}").matches(token)) {
        "android/debug-token.txt is missing or malformed. Create it: openssl rand -hex 32 > debug-token.txt"
    }
    token
}

/** Empty when the file is missing: the app then keeps everything and says that uploads are off. */
val uploadToken: String = rootProject.file("upload-token.txt").let { file ->
    val token = if (file.exists()) file.readText().trim() else ""
    require(Regex("[A-Za-z0-9._~+/=-]*").matches(token)) {
        "android/upload-token.txt should hold the server's write token and nothing else"
    }
    if (token.isEmpty()) logger.warn("No android/upload-token.txt: this build won't upload")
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
        versionCode = 6
        versionName = "0.4.0"
        buildConfigField("String", "DEBUG_TOKEN", "\"$debugToken\"")
        buildConfigField("String", "BUILT", "\"${LocalDate.now()}\"")
        buildConfigField("String", "UPLOAD_TOKEN", "\"$uploadToken\"")
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    testOptions { unitTests.isIncludeAndroidResources = true }
}

/** Puts the catalog at `signals.json` and the built UI, when there is one, under `ui/`. */
abstract class BundleSharedAssets : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val catalog: ConfigurableFileCollection
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val ui: ConfigurableFileCollection
    @get:OutputDirectory abstract val output: DirectoryProperty
    @get:Inject abstract val files: FileSystemOperations

    @TaskAction fun copy() {
        files.sync {
            into(output)
            from(catalog)
            from(ui) { into("ui") }
        }
        if (ui.none { it.name == "index.html" }) logger.warn("No ui/dist: the app shows its plain page")
    }
}

val bundleSharedAssets = tasks.register<BundleSharedAssets>("bundleSharedAssets") {
    catalog.from(rootProject.file("../catalog/signals.json"))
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

// Tests run with the real upload token in BuildConfig. This keeps them off the real server, whatever they do.
tasks.withType<Test>().configureEach {
    systemProperty("https.proxyHost", "127.0.0.1")
    systemProperty("https.proxyPort", "9")
    systemProperty("http.nonProxyHosts", "127.0.0.1|localhost|*.maven.org")
}
