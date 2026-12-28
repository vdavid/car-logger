buildscript {
    dependencies {
        // AGP 9 compiles Kotlin itself and bundles an older compiler. This line picks the version.
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
    }
}

plugins {
    id("com.android.application") version "9.5.3" apply false
}
