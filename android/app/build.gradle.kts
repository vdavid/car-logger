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

android {
    namespace = "com.veszelovszki.car"
    compileSdk { version = release(37) }
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.veszelovszki.car"
        minSdk = 34
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "DEBUG_TOKEN", "\"$debugToken\"")
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
