plugins { id("com.android.application"); kotlin("android") }
android {
    namespace = "com.mymemory.app"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.mymemory.app"
        minSdk = 26
        targetSdk = 34
        versionCode = (project.findProperty("vc") ?: "90").toString().toInt()
        versionName = (project.findProperty("vn") ?: "3.8.31-native").toString()
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("KS_PATH") ?: "android.keystore")
            storePassword = System.getenv("KS_PASS") ?: ""
            keyAlias = System.getenv("KS_ALIAS") ?: "mymemory"
            keyPassword = System.getenv("KS_PASS") ?: ""
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }
    testOptions { unitTests.isReturnDefaultValues = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:rules:1.6.1")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    testImplementation("org.json:json:20240303")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("cz.adaptech.tesseract4android:tesseract4android:4.9.0")
}
