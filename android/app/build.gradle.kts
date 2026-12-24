plugins {
    id("com.android.application") version "9.5.3"
}

// What android/build-libraries.sh made.
val rust = "../../target/android"

android {
    namespace = "melodie.trial"
    compileSdk = 36
    defaultConfig {
        minSdk = 28
        targetSdk = 36
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // JNA comes with more ABIs than the core is built for.
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }
    sourceSets {
        named("main") {
            kotlin.directories.add("$rust/kotlin")
            jniLibs.directories.add("$rust/jniLibs")
        }
        named("androidTest") {
            assets.directories.add("$rust/assets")
        }
    }
}

dependencies {
    // How the Kotlin side of UniFFI calls the library.
    implementation("net.java.dev.jna:jna:5.19.1@aar")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
}
